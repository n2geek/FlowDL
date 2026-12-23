use crate::downloader::{download_file_with_progress, http_client};
use crate::models::{AppUpdateCheckResult, GITHUB_REPO, ReleaseNotes};
use crate::platform::{open_path, update_asset_matches};
use crate::release_notes::fallback_from_markdown;
use crate::sanitize::is_newer_version;
use futures_util::future::join_all;
use serde::Deserialize;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Deserialize)]
struct GhRelease {
    tag_name: Option<String>,
    name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Clone, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
}

fn clean_version(rel: &GhRelease) -> String {
    rel.tag_name
        .clone()
        .or_else(|| rel.name.clone())
        .unwrap_or_default()
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string()
}

fn empty_result() -> AppUpdateCheckResult {
    AppUpdateCheckResult {
        update_available: false,
        latest_version: None,
        download_url: None,
        asset_name: None,
        asset_size: None,
        release_url: None,
        release_notes: None,
        release_notes_list: Vec::new(),
    }
}

async fn fetch_release_note(client: &reqwest::Client, rel: &GhRelease, ver: &str) -> ReleaseNotes {
    if let Some(rn_asset) = rel
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("release-notes.json"))
        && let Ok(resp) = client.get(&rn_asset.browser_download_url).send().await
        && resp.status().is_success()
        && let Ok(mut parsed) = resp.json::<ReleaseNotes>().await
    {
        if parsed.version.is_empty() {
            parsed.version = ver.to_string();
        }
        if parsed.date.is_empty()
            && let Some(ref pub_at) = rel.published_at
        {
            parsed.date = pub_at.chars().take(10).collect();
        }
        return parsed;
    }

    let mut fallback = fallback_from_markdown(ver, rel.body.as_deref().unwrap_or_default());
    if fallback.date.is_empty()
        && let Some(ref pub_at) = rel.published_at
    {
        fallback.date = pub_at.chars().take(10).collect();
    }
    fallback
}

pub async fn check_app_update(current_version: &str) -> AppUpdateCheckResult {
    let client = http_client();
    let list_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases?per_page=25");
    let releases: Vec<GhRelease> = match client
        .get(&list_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => {
            res.json::<Vec<GhRelease>>().await.unwrap_or_default()
        }
        _ => match client
            .get(format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest"))
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
        {
            Ok(res) if res.status().is_success() => {
                res.json::<GhRelease>().await.into_iter().collect()
            }
            _ => Vec::new(),
        },
    };

    let mut newer: Vec<(String, GhRelease)> = releases
        .into_iter()
        .filter(|r| !r.draft && !r.prerelease)
        .filter_map(|r| {
            let ver = clean_version(&r);
            (!ver.is_empty() && is_newer_version(current_version, &ver)).then_some((ver, r))
        })
        .collect();

    if newer.is_empty() {
        return empty_result();
    }

    // Sort newest first so release notes appear in descending order.
    newer.sort_by(|a, b| {
        if is_newer_version(&a.0, &b.0) {
            std::cmp::Ordering::Greater
        } else if is_newer_version(&b.0, &a.0) {
            std::cmp::Ordering::Less
        } else {
            std::cmp::Ordering::Equal
        }
    });

    let Some((latest, latest_rel)) = newer.first().cloned() else {
        return empty_result();
    };
    let Some(asset) = latest_rel
        .assets
        .iter()
        .find(|a| update_asset_matches(&a.name))
    else {
        return empty_result();
    };

    // Fetch every skipped release's structured notes in parallel.
    let futures = newer
        .iter()
        .take(15)
        .map(|(ver, rel)| fetch_release_note(&client, rel, ver));
    let notes_list: Vec<ReleaseNotes> = join_all(futures).await;
    let first_note = notes_list.first().cloned();

    AppUpdateCheckResult {
        update_available: true,
        latest_version: Some(latest),
        download_url: Some(asset.browser_download_url.clone()),
        asset_name: Some(asset.name.clone()),
        asset_size: asset.size,
        release_url: latest_rel.html_url,
        release_notes: first_note,
        release_notes_list: notes_list,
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
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
            app_quit.exit(0);
        });
    }

    Ok(())
}
