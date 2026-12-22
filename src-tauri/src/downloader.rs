use crate::models::{AppSettings, BinariesCheck};
use crate::platform::{
    ArchiveFormat, bin_dir, child_path_env, configure_hidden_tokio_command,
    ffmpeg_download_source, ffmpeg_path, kill_process_tree, prepare_executable, ytdlp_download_url,
    ytdlp_path,
};
use crate::sanitize::{clean_path_string, normalize_for_cmp, sanitize_filename, unique_file_path};
use futures_util::StreamExt;
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, LazyLock, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

static RE_PROGRESS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+([^\s]+)(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([^\s]+))?").unwrap()
});
static RE_MERGE_QUOTED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"Merging formats into "([^"]+)""#).unwrap());
static RE_META_QUOTED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?:Adding metadata to|Embedding thumbnail in|Adding thumbnail to) "([^"]+)""#)
        .unwrap()
});
static RE_THUMB_CONVERT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"to "([^"]+)"|to (\S+)$"#).unwrap());
static RE_PRIVATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)private|login|forbidden|403|401|unauthorized|secret|protected").unwrap()
});
static RE_NEEDS_UPDATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)signature|extractor|403|HTTP Error|Forbidden|youtube|out of date|update")
        .unwrap()
});

#[derive(Default)]
pub struct ProcessRegistry {
    pids: Mutex<HashMap<String, u32>>,
    cancelled: Mutex<HashSet<String>>,
}

impl ProcessRegistry {
    pub fn register(&self, task_id: String, pid: u32) {
        if let Ok(mut map) = self.pids.lock() {
            map.insert(task_id, pid);
        }
    }
    pub fn remove(&self, task_id: &str) {
        if let Ok(mut map) = self.pids.lock() {
            map.remove(task_id);
        }
    }
    pub fn cancel(&self, task_id: &str) -> bool {
        if let Ok(mut set) = self.cancelled.lock() {
            set.insert(task_id.to_string());
        }
        let pid = self.pids.lock().ok().and_then(|mut m| m.remove(task_id));
        if let Some(pid) = pid {
            kill_process_tree(pid);
            true
        } else {
            false
        }
    }
    pub fn take_cancelled(&self, task_id: &str) -> bool {
        self.cancelled
            .lock()
            .map(|mut s| s.remove(task_id))
            .unwrap_or(false)
    }
    pub fn kill_all(&self) {
        let pids: Vec<u32> = self
            .pids
            .lock()
            .map(|mut m| m.drain().map(|(_, p)| p).collect())
            .unwrap_or_default();
        for pid in pids {
            kill_process_tree(pid);
        }
    }
}

pub fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(format!(
            "FlowDL/{} ({}; {})",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH
        ))
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

fn is_file_valid(path: &Path, min_bytes: u64) -> bool {
    fs::metadata(path)
        .map(|m| m.is_file() && m.len() >= min_bytes)
        .unwrap_or(false)
}

pub fn check_binaries() -> BinariesCheck {
    let yt = ytdlp_path();
    let ff = ffmpeg_path();
    if yt.exists() && !is_file_valid(&yt, 5 * 1024 * 1024) {
        let _ = fs::remove_file(&yt);
    }
    if ff.exists() && !is_file_valid(&ff, 10 * 1024 * 1024) {
        let _ = fs::remove_file(&ff);
    }
    let ytdlp = yt.exists();
    let ffmpeg = ff.exists();
    BinariesCheck {
        ytdlp,
        ffmpeg,
        ready: ytdlp && ffmpeg,
    }
}

pub async fn download_file_with_progress(
    url: &str,
    dest: &Path,
    mut on_progress: impl FnMut(u64, u64, u32),
) -> Result<(), String> {
    let client = http_client();
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Erreur réseau : {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Erreur de téléchargement : HTTP {}", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    let tmp = dest.with_extension("download.part");
    if let Some(parent) = tmp.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Création dossier impossible : {e}"))?;
    }
    let mut file = tokio::fs::File::create(&tmp)
        .await
        .map_err(|e| format!("Création fichier impossible : {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_pct: i32 = -1;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("Flux interrompu : {e}")
        })?;
        file.write_all(&bytes)
            .await
            .map_err(|e| format!("Erreur d'écriture : {e}"))?;
        downloaded += bytes.len() as u64;
        let pct = if total > 0 {
            ((downloaded as f64 / total as f64) * 100.0).round().clamp(0.0, 100.0) as u32
        } else {
            0
        };
        if pct as i32 != last_pct {
            last_pct = pct as i32;
            on_progress(downloaded, total, pct);
        }
    }
    file.flush()
        .await
        .map_err(|e| format!("Erreur finalisation fichier : {e}"))?;
    drop(file);
    if dest.exists() {
        let _ = fs::remove_file(dest);
    }
    fs::rename(&tmp, dest).map_err(|e| format!("Déplacement impossible : {e}"))?;
    Ok(())
}

fn find_ffmpeg_recursive(dir: &Path, target_name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(found) = find_ffmpeg_recursive(&p, target_name) {
                return Some(found);
            }
        } else if p
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case(target_name))
        {
            return Some(p);
        }
    }
    None
}

fn extract_ffmpeg_archive(archive: &Path, format: ArchiveFormat, dest_bin: &Path) -> Result<(), String> {
    let temp_dir = bin_dir().join("_ffmpeg_extract");
    if temp_dir.exists() {
        let _ = fs::remove_dir_all(&temp_dir);
    }
    fs::create_dir_all(&temp_dir).map_err(|e| format!("Création dossier extraction : {e}"))?;

    match format {
        ArchiveFormat::Zip => {
            let file = fs::File::open(archive).map_err(|e| format!("Ouverture ZIP : {e}"))?;
            let mut zip =
                zip::ZipArchive::new(file).map_err(|e| format!("Archive ZIP invalide : {e}"))?;
            for i in 0..zip.len() {
                let mut entry = zip.by_index(i).map_err(|e| format!("Lecture ZIP : {e}"))?;
                let Some(enclosed) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                    continue;
                };
                let out_path = temp_dir.join(enclosed);
                if entry.is_dir() {
                    let _ = fs::create_dir_all(&out_path);
                } else {
                    if let Some(parent) = out_path.parent() {
                        let _ = fs::create_dir_all(parent);
                    }
                    let mut out =
                        fs::File::create(&out_path).map_err(|e| format!("Extraction ZIP : {e}"))?;
                    io::copy(&mut entry, &mut out).map_err(|e| format!("Copie ZIP : {e}"))?;
                }
            }
        }
        ArchiveFormat::TarGz => {
            let file = fs::File::open(archive).map_err(|e| format!("Ouverture TAR.GZ : {e}"))?;
            let gz = flate2::read::GzDecoder::new(file);
            let mut tar = tar::Archive::new(gz);
            tar.unpack(&temp_dir)
                .map_err(|e| format!("Extraction TAR.GZ échouée : {e}"))?;
        }
    }

    let target_name = if cfg!(target_os = "windows") {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    let found = find_ffmpeg_recursive(&temp_dir, target_name)
        .ok_or_else(|| "Binaire FFmpeg introuvable dans l'archive.".to_string())?;
    if dest_bin.exists() {
        let _ = fs::remove_file(dest_bin);
    }
    if fs::rename(&found, dest_bin).is_err() {
        fs::copy(&found, dest_bin).map_err(|e| format!("Copie FFmpeg échouée : {e}"))?;
    }
    let _ = fs::remove_dir_all(&temp_dir);
    let _ = fs::remove_file(archive);
    prepare_executable(dest_bin);
    Ok(())
}

#[derive(Clone, Serialize)]
struct InitProgressPayload {
    task: String,
    progress: u32,
    status: String,
}

#[derive(Clone, Serialize)]
struct UpdateProgressPayload {
    progress: u32,
    status: String,
}

pub async fn download_binaries(app: &AppHandle) -> Result<(), String> {
    let yt = ytdlp_path();
    if !yt.exists() {
        let _ = app.emit(
            "init-progress",
            InitProgressPayload {
                task: "yt-dlp".into(),
                progress: 0,
                status: "Téléchargement de yt-dlp...".into(),
            },
        );
        let app_c = app.clone();
        download_file_with_progress(ytdlp_download_url(), &yt, move |_, _, pct| {
            let _ = app_c.emit(
                "init-progress",
                InitProgressPayload {
                    task: "yt-dlp".into(),
                    progress: pct,
                    status: format!("Téléchargement de yt-dlp : {pct}%"),
                },
            );
        })
        .await?;
        prepare_executable(&yt);
    }

    let ff = ffmpeg_path();
    if !ff.exists() {
        let (ff_url, format) = ffmpeg_download_source();
        let ext = match format {
            ArchiveFormat::Zip => "zip",
            ArchiveFormat::TarGz => "tar.gz",
        };
        let archive = bin_dir().join(format!("ffmpeg.{ext}"));
        let _ = app.emit(
            "init-progress",
            InitProgressPayload {
                task: "ffmpeg".into(),
                progress: 0,
                status: "Téléchargement de FFmpeg...".into(),
            },
        );
        let app_c = app.clone();
        download_file_with_progress(ff_url, &archive, move |_, _, pct| {
            let _ = app_c.emit(
                "init-progress",
                InitProgressPayload {
                    task: "ffmpeg".into(),
                    progress: pct,
                    status: format!("Téléchargement de FFmpeg : {pct}%"),
                },
            );
        })
        .await?;
        let _ = app.emit(
            "init-progress",
            InitProgressPayload {
                task: "ffmpeg".into(),
                progress: 100,
                status: "Extraction de FFmpeg...".into(),
            },
        );
        tokio::task::spawn_blocking(move || extract_ffmpeg_archive(&archive, format, &ff))
            .await
            .map_err(|e| format!("Erreur extraction : {e}"))??;
    }

    Ok(())
}

pub async fn update_ytdlp(app: &AppHandle) -> Result<(), String> {
    let yt = ytdlp_path();
    let _ = app.emit(
        "update-progress",
        UpdateProgressPayload {
            progress: 10,
            status: "Téléchargement de la dernière version...".into(),
        },
    );
    let tmp = bin_dir().join(if cfg!(target_os = "windows") {
        "yt-dlp-update.exe"
    } else {
        "yt-dlp-update"
    });
    let app_c = app.clone();
    download_file_with_progress(ytdlp_download_url(), &tmp, move |_, _, pct| {
        let _ = app_c.emit(
            "update-progress",
            UpdateProgressPayload {
                progress: pct,
                status: format!("Mise à jour en cours : {pct}%"),
            },
        );
    })
    .await?;
    if yt.exists() {
        let _ = fs::remove_file(&yt);
    }
    fs::rename(&tmp, &yt).map_err(|e| format!("Remplacement yt-dlp impossible : {e}"))?;
    prepare_executable(&yt);
    Ok(())
}

pub async fn get_metadata(url: &str) -> Value {
    let mut cmd = Command::new(ytdlp_path());
    cmd.args(["--quiet", "--no-warnings", "--dump-json", "--no-playlist", url])
        .env("PATH", child_path_env())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_hidden_tokio_command(&mut cmd);

    let output = match cmd.output().await {
        Ok(o) => o,
        Err(e) => {
            return serde_json::json!({
                "success": false,
                "error": format!("Impossible de lancer yt-dlp: {e}")
            });
        }
    };

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let msg = if RE_PRIVATE.is_match(&stderr) {
            "Contenu ou lien privé / inaccessible".to_string()
        } else {
            stderr.trim().to_string()
        };
        return serde_json::json!({ "success": false, "error": msg });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let Ok(json) = serde_json::from_str::<Value>(first_line) else {
        return serde_json::json!({
            "success": false,
            "error": "Impossible de parser les métadonnées"
        });
    };

    let thumb = json
        .get("thumbnail")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .or_else(|| {
            json.get("thumbnails")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.last())
                .and_then(|t| t.get("url"))
                .and_then(|u| u.as_str())
                .map(str::to_string)
        });

    let duration = crate::models::format_duration(
        json.get("duration").and_then(|v| v.as_f64()),
        json.get("duration_string").and_then(|v| v.as_str()),
    );

    serde_json::json!({
        "success": true,
        "title": json.get("title").and_then(|v| v.as_str()).unwrap_or(""),
        "artist": json.get("artist").or_else(|| json.get("creator")).or_else(|| json.get("uploader")).and_then(|v| v.as_str()).unwrap_or(""),
        "track": json.get("track").and_then(|v| v.as_str()).unwrap_or(""),
        "duration": duration,
        "thumbnail": thumb,
        "thumbnails": json.get("thumbnails").cloned().unwrap_or(Value::Array(vec![])),
        "uploader": json.get("uploader").and_then(|v| v.as_str()).unwrap_or(""),
        "view_count": json.get("view_count").cloned().unwrap_or(Value::Null),
    })
}

fn normalize_entry_url(raw_url: &str, parent_url: &str) -> String {
    if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
        raw_url.to_string()
    } else if parent_url.contains("youtube") || parent_url.contains("youtu.be") {
        format!("https://www.youtube.com/watch?v={raw_url}")
    } else {
        raw_url.to_string()
    }
}

pub async fn get_playlist_info(url: &str) -> Value {
    let mut cmd = Command::new(ytdlp_path());
    cmd.args(["--quiet", "--no-warnings", "--flat-playlist", "--dump-json", url])
        .env("PATH", child_path_env())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_hidden_tokio_command(&mut cmd);

    let output = match cmd.output().await {
        Ok(o) => o,
        Err(e) => {
            return serde_json::json!({
                "success": false,
                "error": format!("Impossible de lancer yt-dlp: {e}")
            });
        }
    };

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let msg = if RE_PRIVATE.is_match(&stderr) {
            "Lien ou playlist privée : Ce contenu n'est pas accessible publiquement sans autorisation.".to_string()
        } else {
            stderr.trim().to_string()
        };
        return serde_json::json!({ "success": false, "error": msg });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let lines: Vec<&str> = stdout.lines().filter(|l| !l.trim().is_empty()).collect();
    if lines.is_empty() {
        return serde_json::json!({
            "success": true,
            "isPlaylist": false,
            "items": []
        });
    }

    let mut items = Vec::<Value>::new();
    let mut playlist_title = String::new();
    let mut uploader = String::new();

    if lines.len() == 1 {
        let Ok(parsed) = serde_json::from_str::<Value>(lines[0]) else {
            return serde_json::json!({ "success": false, "error": "Impossible de parser les titres de la playlist" });
        };
        let is_pl = parsed.get("_type").and_then(|v| v.as_str()) == Some("playlist")
            || parsed.get("entries").and_then(|v| v.as_array()).is_some();
        if is_pl {
            playlist_title = parsed
                .get("title")
                .or_else(|| parsed.get("playlist_title"))
                .and_then(|v| v.as_str())
                .unwrap_or("Playlist / Set")
                .to_string();
            uploader = parsed
                .get("uploader")
                .or_else(|| parsed.get("uploader_id"))
                .or_else(|| parsed.get("channel"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if let Some(entries) = parsed.get("entries").and_then(|v| v.as_array()) {
                for (idx, e) in entries.iter().enumerate() {
                    let raw_url = e.get("webpage_url").or_else(|| e.get("url")).and_then(|v| v.as_str()).unwrap_or(url);
                    items.push(serde_json::json!({
                        "id": e.get("id").and_then(|v| v.as_str()).map(str::to_string).unwrap_or_else(|| format!("item_{idx}")),
                        "title": e.get("title").and_then(|v| v.as_str()).map(str::to_string).unwrap_or_else(|| format!("Piste {}", idx + 1)),
                        "url": normalize_entry_url(raw_url, url),
                        "duration": crate::models::format_duration(e.get("duration").and_then(|v| v.as_f64()), e.get("duration_string").and_then(|v| v.as_str())),
                        "uploader": e.get("uploader").and_then(|v| v.as_str()).unwrap_or(&uploader),
                    }));
                }
            }
        } else {
            let raw_url = parsed.get("webpage_url").or_else(|| parsed.get("url")).and_then(|v| v.as_str()).unwrap_or(url);
            items.push(serde_json::json!({
                "id": parsed.get("id").and_then(|v| v.as_str()).unwrap_or("item_0"),
                "title": parsed.get("title").and_then(|v| v.as_str()).unwrap_or("Média"),
                "url": raw_url,
                "duration": crate::models::format_duration(parsed.get("duration").and_then(|v| v.as_f64()), parsed.get("duration_string").and_then(|v| v.as_str())),
                "uploader": parsed.get("uploader").and_then(|v| v.as_str()).unwrap_or(""),
            }));
        }
    } else {
        for (i, line) in lines.iter().enumerate() {
            let Ok(parsed) = serde_json::from_str::<Value>(line) else {
                continue;
            };
            if playlist_title.is_empty()
                && let Some(t) = parsed.get("playlist_title").and_then(|v| v.as_str())
            {
                playlist_title = t.to_string();
            }
            if uploader.is_empty()
                && let Some(u) = parsed.get("uploader").or_else(|| parsed.get("uploader_id")).and_then(|v| v.as_str())
            {
                uploader = u.to_string();
            }
            let raw_url = parsed.get("webpage_url").or_else(|| parsed.get("url")).and_then(|v| v.as_str()).unwrap_or(url);
            items.push(serde_json::json!({
                "id": parsed.get("id").and_then(|v| v.as_str()).map(str::to_string).unwrap_or_else(|| format!("item_{i}")),
                "title": parsed.get("title").and_then(|v| v.as_str()).map(str::to_string).unwrap_or_else(|| format!("Piste {}", i + 1)),
                "url": normalize_entry_url(raw_url, url),
                "duration": crate::models::format_duration(parsed.get("duration").and_then(|v| v.as_f64()), parsed.get("duration_string").and_then(|v| v.as_str())),
                "uploader": parsed.get("uploader").and_then(|v| v.as_str()).unwrap_or(&uploader),
            }));
        }
    }

    if playlist_title.is_empty() && url.contains("soundcloud.com") {
        let parts: Vec<&str> = url.split('/').collect();
        if let Some(idx) = parts.iter().position(|p| *p == "sets")
            && let Some(slug) = parts.get(idx + 1)
        {
            playlist_title = format!("Set SoundCloud: {}", slug.replace('-', " "));
        }
    }

    serde_json::json!({
        "success": true,
        "isPlaylist": items.len() > 1,
        "playlistTitle": if playlist_title.is_empty() { "Playlist / Album" } else { &playlist_title },
        "uploader": uploader,
        "count": items.len(),
        "items": items,
    })
}

pub fn check_existing_file(
    title: &str,
    mode: &str,
    format: Option<&str>,
    dest_dir: &str,
    url: Option<&str>,
) -> Value {
    let dir = Path::new(dest_dir);
    if dest_dir.is_empty() || !dir.exists() {
        return serde_json::json!({ "exists": false });
    }
    let default_ext = match mode {
        "audio" => "mp3",
        "thumbnail" => "jpg",
        _ => "mp4",
    };
    let ext = format
        .unwrap_or(default_ext)
        .trim_start_matches('.')
        .to_ascii_lowercase();
    let target_ext = format!(".{ext}");
    let settings = crate::storage::load_settings();
    let clean_title = if settings.clean_filenames_accents {
        sanitize_filename(title)
    } else {
        title.to_string()
    };

    let expected = dir.join(format!("{clean_title}{target_ext}"));
    if expected.exists() {
        return serde_json::json!({
            "exists": true,
            "filePath": expected.to_string_lossy(),
            "fileName": expected.file_name().map(|n| n.to_string_lossy()).unwrap_or_default(),
            "title": clean_title,
            "ext": ext,
        });
    }

    let norm_clean = clean_title.to_lowercase();
    let norm_raw = title.to_lowercase();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let f_ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| format!(".{}", e.to_ascii_lowercase()))
                .unwrap_or_default();
            if f_ext != target_ext {
                continue;
            }
            let f_base = p
                .file_stem()
                .and_then(|s| s.to_str())
                .map(|s| s.to_lowercase())
                .unwrap_or_default();
            if f_base == norm_clean
                || (!norm_raw.is_empty() && f_base == norm_raw)
                || f_base.starts_with(&format!("{norm_clean} ("))
                || (!norm_raw.is_empty() && f_base.starts_with(&format!("{norm_raw} (")))
            {
                return serde_json::json!({
                    "exists": true,
                    "filePath": p.to_string_lossy(),
                    "fileName": p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default(),
                    "title": clean_title,
                    "ext": ext,
                });
            }
        }
    }

    let history = crate::storage::load_history();
    let dest_norm = normalize_for_cmp(dir);
    for item in history {
        if item.file_path.is_empty() {
            continue;
        }
        let p = Path::new(&item.file_path);
        if !p.exists() {
            continue;
        }
        if let Some(parent) = p.parent()
            && normalize_for_cmp(parent) != dest_norm
        {
            continue;
        }
        let url_hit = url.is_some_and(|u| !u.is_empty() && item.url == u);
        let title_hit = !title.is_empty() && item.title.eq_ignore_ascii_case(title);
        if url_hit || title_hit {
            return serde_json::json!({
                "exists": true,
                "filePath": item.file_path,
                "fileName": p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default(),
                "title": clean_title,
                "ext": ext,
            });
        }
    }

    serde_json::json!({ "exists": false })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartDownloadArgs {
    pub task_id: String,
    pub url: String,
    pub mode: String,
    pub format: Option<String>,
    pub quality: Option<String>,
    pub dest_dir: String,
    pub embed_metadata: Option<bool>,
    pub embed_thumbnail: Option<bool>,
    pub conflict_action: Option<String>,
    pub thumbnail_url: Option<String>,
}

fn matches_mode_ext(mode: &str, fp: &str) -> bool {
    let ext = Path::new(fp)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match mode {
        "audio" => matches!(ext.as_str(), "mp3" | "m4a" | "flac" | "wav" | "opus" | "aac" | "ogg"),
        "thumbnail" => matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp"),
        "video" => matches!(ext.as_str(), "mp4" | "mkv" | "webm" | "mov" | "avi"),
        _ => true,
    }
}

fn extract_candidate_path(line: &str, mode: &str) -> Option<String> {
    let mut candidate = String::new();
    if let Some(caps) = RE_MERGE_QUOTED.captures(line) {
        candidate = clean_path_string(caps.get(1)?.as_str());
    } else if let Some(caps) = RE_META_QUOTED.captures(line) {
        candidate = clean_path_string(caps.get(1)?.as_str());
    } else if let Some(idx) = line.find("[ExtractAudio] Destination:") {
        candidate = clean_path_string(&line[idx + 27..]);
    } else if line.contains("[ThumbnailsConvertor] Converting thumbnail")
        && let Some(caps) = RE_THUMB_CONVERT.captures(line)
    {
        candidate = clean_path_string(caps.get(1).or_else(|| caps.get(2))?.as_str());
    } else if mode == "thumbnail"
        && let Some(idx) = line.find("[info] Writing video thumbnail to:")
    {
        candidate = clean_path_string(&line[idx + 34..]);
    } else if let Some(rest) = line.strip_prefix("[download] Destination:") {
        let p = clean_path_string(rest);
        if !p.contains(".f") && !p.contains(".temp") && !p.contains(".part") && !p.contains(".ytdl") {
            candidate = p;
        }
    }

    if candidate.is_empty() {
        return None;
    }
    let ext = Path::new(&candidate)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let is_image = matches!(ext.as_str(), "jpg" | "jpeg" | "webp" | "png");
    let is_video = matches!(ext.as_str(), "webm" | "mp4" | "mkv");
    if (mode == "audio" || mode == "video") && is_image {
        return None;
    }
    if mode == "thumbnail" && is_video {
        return None;
    }
    Some(candidate)
}

fn find_most_recent_matching(dir: &Path, mode: &str) -> Option<PathBuf> {
    let now = std::time::SystemTime::now();
    let mut best: Option<(std::time::Duration, PathBuf)> = None;
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() || !matches_mode_ext(mode, &p.to_string_lossy()) {
            continue;
        }
        let Ok(mtime) = entry.metadata().and_then(|m| m.modified()) else {
            continue;
        };
        let Ok(age) = now.duration_since(mtime) else {
            continue;
        };
        if age.as_secs() < 180 && best.as_ref().is_none_or(|(b, _)| age < *b) {
            best = Some((age, p));
        }
    }
    best.map(|(_, p)| p)
}

pub fn spawn_download(
    app: AppHandle,
    args: StartDownloadArgs,
    settings: AppSettings,
    registry: Arc<ProcessRegistry>,
) {
    tokio::spawn(async move {
        let bin = bin_dir();
        let dest_template = Path::new(&args.dest_dir)
            .join("%(title)s.%(ext)s")
            .to_string_lossy()
            .into_owned();
        let conflict = args.conflict_action.as_deref().unwrap_or("replace");

        let mut proc_args: Vec<String> = vec![
            "--ffmpeg-location".into(),
            bin.to_string_lossy().into_owned(),
            "--newline".into(),
            "--progress".into(),
            "--no-playlist".into(),
        ];
        if conflict == "replace" || conflict == "keep_both" {
            proc_args.push("--force-overwrites".into());
        }

        match args.mode.as_str() {
            "audio" => {
                let fmt = args.format.as_deref().unwrap_or("mp3").to_ascii_lowercase();
                proc_args.extend(["-x".into(), "--audio-format".into(), fmt.clone()]);
                if fmt == "mp3" || fmt == "m4a" {
                    let q = match args.quality.as_deref().unwrap_or("audio-high") {
                        "audio-high" => "320",
                        "audio-low" => "192",
                        "audio-light" => "128",
                        _ => "192",
                    };
                    proc_args.extend(["--audio-quality".into(), q.into()]);
                }
                let thumb_ok = matches!(fmt.as_str(), "mp3" | "m4a" | "flac" | "opus" | "ogg");
                let meta_ok = matches!(fmt.as_str(), "mp3" | "m4a" | "flac" | "opus" | "ogg" | "aac");
                if args.embed_metadata.unwrap_or(true) && settings.auto_embed_metadata && meta_ok {
                    proc_args.push("--embed-metadata".into());
                }
                if args.embed_thumbnail.unwrap_or(true) && settings.auto_embed_thumbnail && thumb_ok {
                    proc_args.push("--embed-thumbnail".into());
                }
                proc_args.extend(["-o".into(), dest_template, args.url.clone()]);
            }
            "thumbnail" => {
                let fmt = args.format.as_deref().unwrap_or("jpg");
                proc_args.extend([
                    "--write-thumbnail".into(),
                    "--skip-download".into(),
                    "--convert-thumbnails".into(),
                    fmt.into(),
                    "-o".into(),
                    dest_template,
                    args.url.clone(),
                ]);
            }
            _ => {
                let fmt = args.format.as_deref().unwrap_or("mp4");
                let sel = match args.quality.as_deref().unwrap_or("best") {
                    "video-4k" => "bv*[height<=2160]+ba/b[height<=2160]",
                    "video-1080p" => "bv*[height<=1080]+ba/b[height<=1080]",
                    "video-720p" => "bv*[height<=720]+ba/b[height<=720]",
                    "video-480p" => "bv*[height<=480]+ba/b[height<=480]",
                    _ => "bv+ba/b",
                };
                proc_args.extend([
                    "-f".into(),
                    sel.into(),
                    "--merge-output-format".into(),
                    fmt.into(),
                    "-o".into(),
                    dest_template,
                    args.url.clone(),
                ]);
            }
        }

        let mut cmd = Command::new(ytdlp_path());
        cmd.args(&proc_args)
            .env("PATH", child_path_env())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_hidden_tokio_command(&mut cmd);

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                let msg = format!("Impossible de démarrer yt-dlp: {e}");
                crate::send_native_notification(&app, "FlowDL - Échec du téléchargement", &msg);
                let _ = app.emit(
                    "download-status",
                    serde_json::json!({
                        "taskId": args.task_id,
                        "success": false,
                        "error": msg,
                        "status": "Échoué"
                    }),
                );
                return;
            }
        };

        if let Some(pid) = child.id() {
            registry.register(args.task_id.clone(), pid);
        }

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let app_o = app.clone();
        let tid_o = args.task_id.clone();
        let mode_o = args.mode.clone();
        let out_handle = tokio::spawn(async move {
            let mut log = String::new();
            let mut final_path = String::new();
            if let Some(out) = stdout {
                let mut lines = BufReader::new(out).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let trimmed = line.trim().to_string();
                    if trimmed.is_empty() {
                        continue;
                    }
                    log.push_str(&trimmed);
                    log.push('\n');
                    let _ = app_o.emit(
                        "download-raw-log",
                        serde_json::json!({ "taskId": tid_o, "log": trimmed }),
                    );
                    if let Some(caps) = RE_PROGRESS.captures(&trimmed) {
                        let percent = caps.get(1).and_then(|m| m.as_str().parse::<f64>().ok()).unwrap_or(0.0);
                        let _ = app_o.emit(
                            "download-progress",
                            serde_json::json!({
                                "taskId": tid_o,
                                "percent": percent,
                                "size": caps.get(2).map(|m| m.as_str()),
                                "speed": caps.get(3).map(|m| m.as_str()),
                                "eta": caps.get(4).map(|m| m.as_str()),
                                "status": "Téléchargement..."
                            }),
                        );
                    } else if trimmed.contains("[Merger]") {
                        let _ = app_o.emit(
                            "download-progress",
                            serde_json::json!({
                                "taskId": tid_o,
                                "percent": 95,
                                "status": "Assemblage audio/vidéo (FFmpeg)..."
                            }),
                        );
                    } else if trimmed.contains("[ExtractAudio]") {
                        let _ = app_o.emit(
                            "download-progress",
                            serde_json::json!({
                                "taskId": tid_o,
                                "percent": 95,
                                "status": "Extraction/Conversion Audio..."
                            }),
                        );
                    }
                    if let Some(c) = extract_candidate_path(&trimmed, &mode_o) {
                        final_path = c;
                    }
                }
            }
            (log, final_path)
        });

        let app_e = app.clone();
        let tid_e = args.task_id.clone();
        let err_handle = tokio::spawn(async move {
            let mut log = String::new();
            if let Some(err) = stderr {
                let mut lines = BufReader::new(err).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let t = line.trim().to_string();
                    if !t.is_empty() {
                        log.push_str(&t);
                        log.push('\n');
                        let _ = app_e.emit(
                            "download-raw-log",
                            serde_json::json!({ "taskId": tid_e, "log": t }),
                        );
                    }
                }
            }
            log
        });

        let status = child.wait().await;
        registry.remove(&args.task_id);
        let (out_log, mut final_path) = out_handle.await.unwrap_or_default();
        let err_log = err_handle.await.unwrap_or_default();
        let full_log = format!("{out_log}\n{err_log}");

        if registry.take_cancelled(&args.task_id) {
            let _ = app.emit(
                "download-status",
                serde_json::json!({
                    "taskId": args.task_id,
                    "success": false,
                    "cancelled": true,
                    "status": "Annulé par l'utilisateur",
                    "error": "Téléchargement annulé par l'utilisateur"
                }),
            );
            return;
        }

        let mut success = status.map(|s| s.success()).unwrap_or(false);
        final_path = clean_path_string(&final_path);

        if args.mode == "thumbnail"
            && (final_path.is_empty()
                || !Path::new(&final_path).exists()
                || !matches_mode_ext("thumbnail", &final_path))
            && let Some(ref thumb_url) = args.thumbnail_url
            && thumb_url.starts_with("http")
        {
            let fallback = unique_file_path(
                Path::new(&args.dest_dir),
                "miniature",
                args.format.as_deref().unwrap_or("jpg"),
                settings.clean_filenames_accents,
                None,
            );
            if download_file_with_progress(thumb_url, &fallback, |_, _, _| {})
                .await
                .is_ok()
                && fallback.exists()
            {
                final_path = fallback.to_string_lossy().into_owned();
                success = true;
            }
        }

        if success {
            if (final_path.is_empty()
                || !Path::new(&final_path).exists()
                || !matches_mode_ext(&args.mode, &final_path))
                && let Some(found) = find_most_recent_matching(Path::new(&args.dest_dir), &args.mode)
            {
                final_path = found.to_string_lossy().into_owned();
            }

            if !final_path.is_empty() && Path::new(&final_path).exists() {
                let src = PathBuf::from(&final_path);
                if let (Some(dir), Some(stem), Some(ext)) = (
                    src.parent(),
                    src.file_stem().and_then(|s| s.to_str()),
                    src.extension().and_then(|s| s.to_str()),
                ) {
                    let target = if conflict == "keep_both" {
                        unique_file_path(dir, stem, ext, settings.clean_filenames_accents, Some(&src))
                    } else {
                        let base = if settings.clean_filenames_accents {
                            sanitize_filename(stem)
                        } else {
                            stem.to_string()
                        };
                        dir.join(format!("{base}.{ext}"))
                    };
                    if normalize_for_cmp(&target) != normalize_for_cmp(&src) {
                        if target.exists() && conflict == "replace" {
                            let _ = fs::remove_file(&target);
                        }
                        if !target.exists() && fs::rename(&src, &target).is_ok() {
                            final_path = target.to_string_lossy().into_owned();
                        }
                    }
                }
            }

            let base_display = Path::new(&final_path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            crate::send_native_notification(
                &app,
                "FlowDL - Téléchargement terminé",
                &format!("Le fichier \"{base_display}\" a été téléchargé avec succès."),
            );
            let _ = app.emit(
                "download-status",
                serde_json::json!({
                    "taskId": args.task_id,
                    "success": true,
                    "status": "Terminé",
                    "filePath": final_path
                }),
            );
        } else {
            let is_private = RE_PRIVATE.is_match(&full_log);
            let needs_update = RE_NEEDS_UPDATE.is_match(&full_log) && !is_private;
            let msg = if args.mode == "thumbnail" {
                if args.url.to_lowercase().contains("tiktok") {
                    "Miniature TikTok non disponible : Cette vidéo ne fournit pas de miniature téléchargeable séparément.".to_string()
                } else if args.url.to_lowercase().contains("twitch") {
                    "Miniature Twitch non disponible : Les flux en direct Twitch ne disposent pas de miniature fixe téléchargeable.".to_string()
                } else {
                    "Miniature non disponible : La plateforme ou ce lien ne fournit pas de miniature téléchargeable.".to_string()
                }
            } else if is_private {
                "Lien ou playlist privée : Ce contenu n'est pas accessible publiquement.".to_string()
            } else {
                "Erreur lors du téléchargement. Vérifiez le lien ou le journal.".to_string()
            };
            crate::send_native_notification(
                &app,
                "FlowDL - Échec du téléchargement",
                if is_private {
                    "Ce lien est privé ou restreint."
                } else {
                    &msg
                },
            );
            let _ = app.emit(
                "download-status",
                serde_json::json!({
                    "taskId": args.task_id,
                    "success": false,
                    "error": msg,
                    "needsUpdate": needs_update,
                    "status": "Échoué"
                }),
            );
        }
    });
}

pub fn rename_file(old_path: &str, new_name: &str) -> Value {
    let old = PathBuf::from(clean_path_string(old_path));
    if !old.exists() {
        return serde_json::json!({
            "success": false,
            "error": "Le fichier d'origine n'existe plus."
        });
    }
    let Some(dir) = old.parent() else {
        return serde_json::json!({ "success": false, "error": "Répertoire invalide." });
    };
    let ext = old
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    let settings = crate::storage::load_settings();
    let mut clean = if settings.clean_filenames_accents {
        sanitize_filename(new_name)
    } else {
        new_name.trim().to_string()
    };
    if clean.is_empty() {
        return serde_json::json!({ "success": false, "error": "Le nom de fichier n'est pas valide." });
    }
    if !ext.is_empty() && !clean.to_ascii_lowercase().ends_with(&ext.to_ascii_lowercase()) {
        clean.push_str(&ext);
    }
    let target = dir.join(&clean);
    if target.exists() && normalize_for_cmp(&target) != normalize_for_cmp(&old) {
        return serde_json::json!({
            "success": false,
            "error": "Un fichier portant ce nom existe déjà dans le dossier."
        });
    }
    if let Err(e) = fs::rename(&old, &target) {
        return serde_json::json!({ "success": false, "error": e.to_string() });
    }
    let new_path = target.to_string_lossy().into_owned();
    crate::storage::update_history_file_path(old_path, &new_path, &clean);
    serde_json::json!({ "success": true, "newPath": new_path, "newName": clean })
}
