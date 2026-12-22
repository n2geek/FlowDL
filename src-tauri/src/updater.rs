use crate::downloader::{download_file_with_progress, http_client};
use crate::models::{AppUpdateCheckResult, GITHUB_REPO, ReleaseNotes};
use crate::platform::{open_path, update_asset_matches};
use crate::release_notes::fallback_from_markdown;
use crate::sanitize::is_newer_version;
use serde::Deserialize;
use tauri::{AppHandle, Emitter};

#[derive(Deserialize)]
struct GhRelease {
    tag_name: Option<String>,
    name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
}

pub async fn check_app_update(current_version: &str) -> AppUpdateCheckResult {
    let client = http_client();
    let latest_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let release: Option<GhRelease> = match client
        .get(&latest_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => res.json().await.ok(),
        _ => match client
            .get(format!("https://api.github.com/repos/{GITHUB_REPO}/releases"))
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
        {
            Ok(res) if res.status().is_success() => {
                res.json::<Vec<GhRelease>>().await.ok().and_then(|v| v.into_iter().next())
            }
            _ => None,
        },
    };

    let Some(rel) = release else {
        return AppUpdateCheckResult {
            update_available: false,
            latest_version: None,
            download_url: None,
            asset_name: None,
            asset_size: None,
            release_url: None,
            release_notes: None,
        };
    };

    let raw_tag = rel.tag_name.or(rel.name).unwrap_or_default();
    let latest = raw_tag.trim().trim_start_matches(['v', 'V']).to_string();
    if latest.is_empty() || !is_newer_version(current_version, &latest) {
        return AppUpdateCheckResult {
            update_available: false,
            latest_version: None,
            download_url: None,
            asset_name: None,
            asset_size: None,
            release_url: None,
            release_notes: None,
        };
    }

    let Some(asset) = rel.assets.iter().find(|a| update_asset_matches(&a.name)) else {
        return AppUpdateCheckResult {
            update_available: false,
            latest_version: None,
            download_url: None,
            asset_name: None,
            asset_size: None,
            release_url: None,
            release_notes: None,
        };
    };

    // Fetch rich structured `release-notes.json` (with remote images!) attached to the release.
    let mut notes: Option<ReleaseNotes> = None;
    if let Some(rn_asset) = rel
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("release-notes.json"))
        && let Ok(resp) = client.get(&rn_asset.browser_download_url).send().await
        && resp.status().is_success()
        && let Ok(mut parsed) = resp.json::<ReleaseNotes>().await
    {
        if parsed.version.is_empty() {
            parsed.version = latest.clone();
        }
        notes = Some(parsed);
    }

    let notes = notes.unwrap_or_else(|| {
        fallback_from_markdown(&latest, rel.body.as_deref().unwrap_or_default())
    });

    AppUpdateCheckResult {
        update_available: true,
        latest_version: Some(latest),
        download_url: Some(asset.browser_download_url.clone()),
        asset_name: Some(asset.name.clone()),
        asset_size: asset.size,
        release_url: rel.html_url,
        release_notes: Some(notes),
    }
}

pub async fn download_and_launch_update(
    app: &AppHandle,
    download_url: &str,
    asset_name: Option<&str>,
) -> Result<(), String> {
    let fallback_name = if cfg!(target_os = "macos") {
        "FlowDL-Update.dmg"
    } else {
        "FlowDL-Update-Setup.exe"
    };
    let filename = asset_name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or(fallback_name);
    let dest = std::env::temp_dir().join(filename);
    if dest.exists() {
        let _ = std::fs::remove_file(&dest);
    }

    let app_c = app.clone();
    download_file_with_progress(download_url, &dest, move |_, _, pct| {
        let _ = app_c.emit(
            "app-update-progress",
            serde_json::json!({
                "percent": pct,
                "status": format!("Téléchargement : {pct}%")
            }),
        );
    })
    .await?;

    let _ = app.emit(
        "app-update-progress",
        serde_json::json!({
            "percent": 100,
            "status": if cfg!(target_os = "macos") {
                "Ouverture du fichier DMG..."
            } else {
                "Démarrage de l'installation..."
            }
        }),
    );

    open_path(&dest)?;

    #[cfg(target_os = "windows")]
    {
        let app_quit = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
            app_quit.exit(0);
        });
    }

    Ok(())
}
