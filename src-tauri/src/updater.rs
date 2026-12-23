use crate::downloader::{download_file_with_progress, http_client};
use crate::models::{AppUpdateCheckResult, GITHUB_REPO, ReleaseNotes};
#[cfg(not(target_os = "windows"))]
use crate::platform::open_path;
use crate::platform::{update_asset_priority, update_cache_dir};
use crate::release_notes::fallback_from_markdown;
use crate::sanitize::is_newer_version;
use futures_util::future::join_all;
use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};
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
        .filter_map(|a| update_asset_priority(&a.name).map(|prio| (prio, a)))
        .min_by_key(|(prio, _)| *prio)
        .map(|(_, a)| a)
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

#[cfg(target_os = "macos")]
fn detect_macos_target_app() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors() {
            if ancestor.extension().and_then(|e| e.to_str()) == Some("app") {
                let s = ancestor.to_string_lossy();
                // Avoid trying to overwrite a read-only DMG mount or AppTranslocation bundle.
                if !s.starts_with("/Volumes/") && !s.contains("/AppTranslocation/") {
                    return ancestor.to_path_buf();
                }
                break;
            }
        }
    }
    let system_apps = PathBuf::from("/Applications/FlowDL.app");
    if is_dir_writable(Path::new("/Applications")) {
        return system_apps;
    }
    if let Some(home) = directories::BaseDirs::new().map(|b| b.home_dir().to_path_buf()) {
        let user_apps = home.join("Applications");
        let _ = fs::create_dir_all(&user_apps);
        if is_dir_writable(&user_apps) {
            return user_apps.join("FlowDL.app");
        }
    }
    system_apps
}

#[cfg(target_os = "macos")]
fn is_dir_writable(dir: &Path) -> bool {
    if !dir.exists() {
        return false;
    }
    let probe = dir.join(format!(".flowdl-write-test-{}", std::process::id()));
    match fs::write(&probe, b"") {
        Ok(()) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[cfg(target_os = "macos")]
fn find_app_bundle(dir: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() && p.extension().and_then(|e| e.to_str()) == Some("app") {
            return Some(p);
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn sh_quote(p: &Path) -> String {
    let raw = p.to_string_lossy();
    format!("'{}'", raw.replace('\'', "'\\''"))
}

#[cfg(target_os = "macos")]
fn apply_macos_zip_update(zip_path: &Path, work_dir: &Path) -> Result<bool, String> {
    let extract_dir = work_dir.join("extracted");
    if extract_dir.exists() {
        let _ = fs::remove_dir_all(&extract_dir);
    }
    fs::create_dir_all(&extract_dir).map_err(|e| format!("Préparation impossible : {e}"))?;

    let status = std::process::Command::new("/usr/bin/ditto")
        .args(["-x", "-k"])
        .arg(zip_path)
        .arg(&extract_dir)
        .status()
        .map_err(|e| format!("Extraction impossible : {e}"))?;
    if !status.success() {
        return Err("L'archive de mise à jour est incomplète ou invalide.".to_string());
    }

    let new_app = find_app_bundle(&extract_dir)
        .ok_or_else(|| "Application introuvable dans la mise à jour.".to_string())?;
    let target_app = detect_macos_target_app();
    let Some(parent) = target_app.parent() else {
        return Err("Emplacement de l'application introuvable.".to_string());
    };
    if !is_dir_writable(parent) {
        // Fallback cleanly: reveal the extracted app so the user isn't stuck.
        let _ = open_path(&extract_dir);
        return Ok(false);
    }

    let backup_app = parent.join(".FlowDL.app.backup");
    let pid = std::process::id();
    let script_path = work_dir.join("apply_update.sh");
    let script = format!(
        "#!/bin/sh\n\
PID={pid}\n\
NEW_APP={new_app}\n\
TARGET={target}\n\
BACKUP={backup}\n\
WORK_DIR={work_dir}\n\
i=0\n\
while kill -0 \"$PID\" 2>/dev/null && [ \"$i\" -lt 40 ]; do\n\
  sleep 0.25\n\
  i=$((i+1))\n\
done\n\
rm -rf \"$BACKUP\"\n\
if [ -e \"$TARGET\" ]; then\n\
  mv \"$TARGET\" \"$BACKUP\" || exit 1\n\
fi\n\
if mv \"$NEW_APP\" \"$TARGET\"; then\n\
  rm -rf \"$BACKUP\"\n\
else\n\
  [ -e \"$BACKUP\" ] && mv \"$BACKUP\" \"$TARGET\"\n\
  exit 1\n\
fi\n\
/usr/bin/xattr -dr com.apple.quarantine \"$TARGET\" 2>/dev/null || true\n\
/usr/bin/open -n \"$TARGET\"\n\
rm -rf \"$WORK_DIR\"\n",
        pid = pid,
        new_app = sh_quote(&new_app),
        target = sh_quote(&target_app),
        backup = sh_quote(&backup_app),
        work_dir = sh_quote(work_dir),
    );
    fs::write(&script_path, script).map_err(|e| format!("Script de mise à jour : {e}"))?;

    use std::os::unix::process::CommandExt;
    let mut cmd = std::process::Command::new("/bin/sh");
    cmd.arg(&script_path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .process_group(0);
    cmd.spawn()
        .map_err(|e| format!("Lancement de la mise à jour impossible : {e}"))?;
    Ok(true)
}

#[cfg(target_os = "windows")]
fn apply_windows_portable_update(zip_path: &Path, work_dir: &Path) -> Result<(), String> {
    let extract_dir = work_dir.join("extracted");
    if extract_dir.exists() {
        let _ = fs::remove_dir_all(&extract_dir);
    }
    fs::create_dir_all(&extract_dir).map_err(|e| format!("Préparation impossible : {e}"))?;

    let file = fs::File::open(zip_path).map_err(|e| format!("Ouverture ZIP : {e}"))?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("Archive invalide : {e}"))?;
    let mut found_exe: Option<PathBuf> = None;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| format!("Lecture ZIP : {e}"))?;
        let Some(name) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        if name
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("FlowDL.exe"))
        {
            let out_exe = extract_dir.join("FlowDL.exe");
            let mut out = fs::File::create(&out_exe).map_err(|e| format!("Extraction : {e}"))?;
            std::io::copy(&mut entry, &mut out).map_err(|e| format!("Copie : {e}"))?;
            found_exe = Some(out_exe);
            break;
        }
    }
    let new_exe = found_exe.ok_or_else(|| "Exécutable introuvable dans la mise à jour.".to_string())?;
    let current_exe = std::env::current_exe().map_err(|e| format!("Chemin introuvable : {e}"))?;
    let script_path = work_dir.join("apply_update.cmd");
    let script = format!(
        "@echo off\r\n\
set \"NEW_EXE={new_exe}\"\r\n\
set \"TARGET={target}\"\r\n\
set \"WORK_DIR={work_dir}\"\r\n\
set /a tries=0\r\n\
:wait\r\n\
ping -n 2 127.0.0.1 >nul\r\n\
move /Y \"%NEW_EXE%\" \"%TARGET%\" >nul 2>&1\r\n\
if errorlevel 1 (\r\n\
  set /a tries+=1\r\n\
  if %tries% lss 20 goto wait\r\n\
  exit /b 1\r\n\
)\r\n\
start \"\" \"%TARGET%\"\r\n\
rmdir /S /Q \"%WORK_DIR%\" >nul 2>&1\r\n",
        new_exe = new_exe.to_string_lossy(),
        target = current_exe.to_string_lossy(),
        work_dir = work_dir.to_string_lossy(),
    );
    fs::write(&script_path, script).map_err(|e| format!("Script de mise à jour : {e}"))?;

    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    std::process::Command::new("cmd.exe")
        .args(["/C", &script_path.to_string_lossy()])
        .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
        .spawn()
        .map_err(|e| format!("Lancement de la mise à jour impossible : {e}"))?;
    Ok(())
}

pub async fn download_and_launch_update(
    app: &AppHandle,
    download_url: &str,
    asset_name: Option<&str>,
) -> Result<(), String> {
    let fallback_name = if cfg!(target_os = "macos") {
        "FlowDL-macOS-arm64.zip"
    } else {
        "FlowDL_Setup_x64.exe"
    };
    let filename = asset_name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or(fallback_name);
    let work_dir = update_cache_dir();
    if work_dir.exists() {
        let _ = fs::remove_dir_all(&work_dir);
    }
    fs::create_dir_all(&work_dir).map_err(|e| format!("Préparation impossible : {e}"))?;

    let dest = work_dir.join(filename);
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

    let lower_name = filename.to_ascii_lowercase();

    #[cfg(target_os = "macos")]
    {
        if lower_name.ends_with(".zip") {
            let _ = app.emit(
                "app-update-progress",
                serde_json::json!({
                    "percent": 100,
                    "status": "Installation et redémarrage..."
                }),
            );
            let auto_restarted = apply_macos_zip_update(&dest, &work_dir)?;
            if auto_restarted {
                let app_quit = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    crate::prepare_for_update_exit(&app_quit);
                    app_quit.exit(0);
                });
            } else {
                let _ = app.emit(
                    "app-update-progress",
                    serde_json::json!({
                        "percent": 100,
                        "status": "Dossier ouvert pour installation manuelle.",
                        "done": true
                    }),
                );
            }
            return Ok(());
        }
        let _ = app.emit(
            "app-update-progress",
            serde_json::json!({
                "percent": 100,
                "status": "Ouverture de la mise à jour...",
                "done": true
            }),
        );
        open_path(&dest)?;
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        let _ = app.emit(
            "app-update-progress",
            serde_json::json!({
                "percent": 100,
                "status": "Installation et redémarrage..."
            }),
        );
        if lower_name.ends_with(".zip") {
            apply_windows_portable_update(&dest, &work_dir)?;
        } else {
            use std::os::windows::process::CommandExt;
            const DETACHED_PROCESS: u32 = 0x0000_0008;
            std::process::Command::new(&dest)
                .args([
                    "/VERYSILENT",
                    "/SUPPRESSMSGBOXES",
                    "/NORESTART",
                    "/CLOSEAPPLICATIONS",
                    "/FORCECLOSEAPPLICATIONS",
                    "/AUTORESTART=1",
                ])
                .creation_flags(DETACHED_PROCESS)
                .spawn()
                .map_err(|e| format!("Lancement de l'installateur impossible : {e}"))?;
        }
        let app_quit = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            crate::prepare_for_update_exit(&app_quit);
            app_quit.exit(0);
        });
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = lower_name;
        open_path(&dest)?;
        Ok(())
    }
}
