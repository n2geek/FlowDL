use crate::models::{AppSettings, BinariesCheck};
use crate::platform::{
    ArchiveFormat, bin_dir, child_path_env, cleanup_task_staging, configure_hidden_tokio_command,
    ffmpeg_download_source, ffmpeg_path, kill_process_tree, prepare_executable, task_staging_dir,
    ytdlp_download_url, ytdlp_path,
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
static RE_DRM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:drm protected|is drm|cbc-encrypted|ctr-encrypted|widevine|fairplay|playready|encrypted-hls)",
    )
    .unwrap()
});
static RE_COOKIES_ERR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:could not find .* cookies|cookies database|database is locked|failed to decrypt|operation not permitted.*cookies|permission denied.*cookies|keychain)",
    )
    .unwrap()
});
static RE_AGE_OR_LOGIN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:sign in to confirm your age|confirm your age|age[- ]restricted|sign in to confirm|login required|authentication required|requires authentication|subscribers only|go\+\s*only|only available to .*subscribers|members[- ]only|join this channel)",
    )
    .unwrap()
});
static RE_GEO_BLOCKED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:not available in your country|unavailable in your country|geo[- ]?restricted|blocked it in your country|unavailable in your region|uploader has not made this video available in your country)",
    )
    .unwrap()
});
static RE_PRIVATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:this (?:video|track|playlist|set) is private|private (?:video|track|playlist|set)|video unavailable|has been removed|track not found|no longer available|does not exist)",
    )
    .unwrap()
});
static RE_NETWORK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:timed? ?out|connection reset|connection refused|network is unreachable|temporary failure in name resolution|could not resolve host|nodename nor servname|incomplete read|unexpected eof|eof occurred|broken pipe|http error 5\d\d|unable to download video data)",
    )
    .unwrap()
});
static RE_NEEDS_UPDATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:signature|extractor|403|forbidden|out of date|update yt-dlp|unable to extract|nsig extraction failed)")
        .unwrap()
});
static RE_RETRYABLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:403|forbidden|timed? ?out|connection reset|incomplete read|eof|unable to download|http error 5\d\d|temporary|ssl|fragment|no such format)",
    )
    .unwrap()
});

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DownloadErrorKind {
    Drm,
    CookiesError,
    AgeOrLogin,
    GeoBlocked,
    Private,
    Network,
    NeedsUpdate,
    Generic,
}

impl DownloadErrorKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Drm => "drm",
            Self::CookiesError => "cookies_error",
            Self::AgeOrLogin => "age_or_login",
            Self::GeoBlocked => "geo_blocked",
            Self::Private => "private",
            Self::Network => "network",
            Self::NeedsUpdate => "needs_update",
            Self::Generic => "generic",
        }
    }
}

pub fn normalize_cookies_browser(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "chrome" => Some("chrome"),
        "safari" => Some("safari"),
        "firefox" => Some("firefox"),
        "edge" => Some("edge"),
        "brave" => Some("brave"),
        "opera" => Some("opera"),
        _ => None,
    }
}

fn is_soundcloud_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("soundcloud.com") || lower.contains("snd.sc")
}

fn classify_error(log: &str) -> DownloadErrorKind {
    if RE_COOKIES_ERR.is_match(log) {
        DownloadErrorKind::CookiesError
    } else if RE_DRM.is_match(log) {
        DownloadErrorKind::Drm
    } else if RE_AGE_OR_LOGIN.is_match(log) {
        DownloadErrorKind::AgeOrLogin
    } else if RE_GEO_BLOCKED.is_match(log) {
        DownloadErrorKind::GeoBlocked
    } else if RE_PRIVATE.is_match(log) {
        DownloadErrorKind::Private
    } else if RE_NETWORK.is_match(log) {
        DownloadErrorKind::Network
    } else if RE_NEEDS_UPDATE.is_match(log) {
        DownloadErrorKind::NeedsUpdate
    } else {
        DownloadErrorKind::Generic
    }
}

fn should_retry_download(url: &str, log: &str) -> bool {
    matches!(
        classify_error(log),
        DownloadErrorKind::Network | DownloadErrorKind::NeedsUpdate | DownloadErrorKind::Generic
    ) && (is_soundcloud_url(url) || RE_RETRYABLE.is_match(log))
}

fn should_try_cookies(kind: DownloadErrorKind) -> bool {
    matches!(
        kind,
        DownloadErrorKind::AgeOrLogin
            | DownloadErrorKind::Private
            | DownloadErrorKind::NeedsUpdate
            | DownloadErrorKind::Generic
    )
}

fn normalize_audio_quality(raw: Option<&str>) -> &'static str {
    match raw.unwrap_or("audio-high") {
        "audio-high" => "320K",
        "audio-low" => "192K",
        "audio-light" => "128K",
        _ => "192K",
    }
}

fn build_download_args(
    args: &StartDownloadArgs,
    settings: &AppSettings,
    bin: &Path,
    staging_dir: &Path,
    retry_attempt: bool,
    use_cookies: bool,
) -> Vec<String> {
    let dest_template = "%(title)s.%(ext)s".to_string();
    let staging_str = staging_dir.to_string_lossy().into_owned();
    let conflict = args.conflict_action.as_deref().unwrap_or("replace");
    let is_resume = retry_attempt || use_cookies || args.is_resume.unwrap_or(false);
    let is_sc = is_soundcloud_url(&args.url);
    let effective_mode = if is_sc && args.mode == "video" {
        "audio"
    } else {
        args.mode.as_str()
    };

    let mut proc_args: Vec<String> = vec![
        "--ffmpeg-location".into(),
        bin.to_string_lossy().into_owned(),
        "-P".into(),
        format!("home:{staging_str}"),
        "-P".into(),
        format!("temp:{staging_str}"),
        "--newline".into(),
        "--progress".into(),
        "--continue".into(),
        "--no-playlist".into(),
        "--no-write-playlist-metafiles".into(),
        "--retries".into(),
        "5".into(),
        "--fragment-retries".into(),
        "5".into(),
        "--extractor-retries".into(),
        "3".into(),
        "--retry-sleep".into(),
        "linear=1::2".into(),
        "--concurrent-fragments".into(),
        "4".into(),
    ];
    if use_cookies
        && let Some(browser) = normalize_cookies_browser(&settings.cookies_browser)
    {
        proc_args.extend(["--cookies-from-browser".into(), browser.into()]);
    }
    if retry_attempt {
        proc_args.push("--force-ipv4".into());
    }
    // Never pass --force-overwrites during resume so yt-dlp keeps and continues .part files.
    if !is_resume && (conflict == "replace" || conflict == "keep_both") {
        proc_args.push("--force-overwrites".into());
    }

    match effective_mode {
        "audio" => {
            let fmt = if is_sc && args.mode == "video" {
                "mp3".to_string()
            } else {
                args.format.as_deref().unwrap_or("mp3").to_ascii_lowercase()
            };
            let audio_sel = if is_sc {
                if retry_attempt {
                    "bestaudio[format_id!*=preview][protocol^=http]/bestaudio[format_id!*=preview]/bestaudio/best"
                } else {
                    "bestaudio[format_id!*=preview]/bestaudio/best"
                }
            } else {
                "bestaudio/best"
            };
            proc_args.extend([
                "-f".into(),
                audio_sel.into(),
                "-x".into(),
                "--audio-format".into(),
                fmt.clone(),
            ]);
            if fmt == "mp3" || fmt == "m4a" {
                proc_args.extend([
                    "--audio-quality".into(),
                    normalize_audio_quality(args.quality.as_deref()).into(),
                ]);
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

    proc_args
}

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

async fn read_lossy_lines<R, F>(reader: R, mut on_line: F)
where
    R: tokio::io::AsyncRead + Unpin,
    F: FnMut(String),
{
    const MAX_LINE_BYTES: usize = 64 * 1024;
    let mut br = BufReader::new(reader);
    let mut buf = Vec::with_capacity(512);
    loop {
        buf.clear();
        match br.read_until(b'\n', &mut buf).await {
            Ok(0) => break,
            Ok(_) => {
                if buf.len() > MAX_LINE_BYTES {
                    buf.truncate(MAX_LINE_BYTES);
                }
                let line = String::from_utf8_lossy(&buf)
                    .trim_end_matches(&['\r', '\n'][..])
                    .to_string();
                on_line(line);
            }
            Err(_) => break,
        }
    }
}

async fn run_ytdlp_capture(
    cmd: &mut Command,
    timeout_secs: u64,
) -> Result<std::process::Output, String> {
    cmd.kill_on_drop(true);
    let dur = std::time::Duration::from_secs(timeout_secs);
    match tokio::time::timeout(dur, cmd.output()).await {
        Ok(Ok(out)) => Ok(out),
        Ok(Err(e)) => Err(format!("Impossible de lancer l'outil : {e}")),
        Err(_) => Err("Délai dépassé lors de l'analyse du lien.".to_string()),
    }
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
                status: "Téléchargement des outils...".into(),
            },
        );
        let app_c = app.clone();
        download_file_with_progress(ytdlp_download_url(), &yt, move |_, _, pct| {
            let _ = app_c.emit(
                "init-progress",
                InitProgressPayload {
                    task: "yt-dlp".into(),
                    progress: pct,
                    status: format!("Téléchargement des outils : {pct}%"),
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
                status: "Téléchargement du moteur média...".into(),
            },
        );
        let app_c = app.clone();
        download_file_with_progress(ff_url, &archive, move |_, _, pct| {
            let _ = app_c.emit(
                "init-progress",
                InitProgressPayload {
                    task: "ffmpeg".into(),
                    progress: pct,
                    status: format!("Téléchargement du moteur média : {pct}%"),
                },
            );
        })
        .await?;
        let _ = app.emit(
            "init-progress",
            InitProgressPayload {
                task: "ffmpeg".into(),
                progress: 100,
                status: "Préparation des outils...".into(),
            },
        );
        tauri::async_runtime::spawn_blocking(move || extract_ffmpeg_archive(&archive, format, &ff))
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
    fs::rename(&tmp, &yt).map_err(|e| format!("Remplacement des outils impossible : {e}"))?;
    prepare_executable(&yt);
    Ok(())
}

async fn run_ytdlp_query_with_fallback(
    base_args: &[&str],
    url: &str,
    cookies_browser: &str,
    timeout_secs: u64,
) -> Result<std::process::Output, (DownloadErrorKind, String)> {
    // Always try without cookies first (avoids browser DB locks and permission prompts).
    let mut cmd = Command::new(ytdlp_path());
    cmd.args(base_args)
        .arg(url)
        .env("PATH", child_path_env())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_hidden_tokio_command(&mut cmd);

    let first_out = run_ytdlp_capture(&mut cmd, timeout_secs)
        .await
        .map_err(|m| (DownloadErrorKind::Network, m))?;
    if first_out.status.success() {
        return Ok(first_out);
    }

    let first_err = String::from_utf8_lossy(&first_out.stderr).into_owned();
    let first_kind = classify_error(&first_err);
    if should_try_cookies(first_kind)
        && let Some(browser) = normalize_cookies_browser(cookies_browser)
    {
        let mut cmd2 = Command::new(ytdlp_path());
        cmd2.args(base_args)
            .args(["--cookies-from-browser", browser, url])
            .env("PATH", child_path_env())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_hidden_tokio_command(&mut cmd2);

        if let Ok(second_out) = run_ytdlp_capture(&mut cmd2, timeout_secs).await {
            if second_out.status.success() {
                return Ok(second_out);
            }
            let second_err = String::from_utf8_lossy(&second_out.stderr).into_owned();
            let second_kind = classify_error(&second_err);
            // If cookies failed to read, report clearly without masking DRM/age issues.
            if second_kind == DownloadErrorKind::CookiesError {
                return Err((second_kind, "Lecture de la session navigateur impossible.".to_string()));
            }
            return Err((second_kind, second_err));
        }
    }

    Err((first_kind, first_err))
}

pub async fn get_metadata(url: &str, cookies_browser: &str) -> Value {
    let output = match run_ytdlp_query_with_fallback(
        &["--quiet", "--no-warnings", "--dump-json", "--no-playlist"],
        url,
        cookies_browser,
        30,
    )
    .await
    {
        Ok(o) => o,
        Err((kind, raw_err)) => {
            let msg = match kind {
                DownloadErrorKind::CookiesError => {
                    "Lecture de la session navigateur impossible.".to_string()
                }
                DownloadErrorKind::Drm => "Contenu protégé non téléchargeable.".to_string(),
                DownloadErrorKind::AgeOrLogin => {
                    "Contenu soumis à une limite d'âge ou réservé aux membres.".to_string()
                }
                DownloadErrorKind::GeoBlocked => {
                    "Contenu indisponible dans votre région.".to_string()
                }
                DownloadErrorKind::Private => "Contenu ou lien privé.".to_string(),
                DownloadErrorKind::Network => "Connexion interrompue.".to_string(),
                _ => raw_err.trim().to_string(),
            };
            return serde_json::json!({ "success": false, "errorKind": kind.as_str(), "error": msg });
        }
    };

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
    } else if raw_url.starts_with('/') && is_soundcloud_url(parent_url) {
        format!("https://soundcloud.com{raw_url}")
    } else if parent_url.contains("youtube") || parent_url.contains("youtu.be") {
        format!("https://www.youtube.com/watch?v={raw_url}")
    } else {
        raw_url.to_string()
    }
}

pub async fn get_playlist_info(url: &str, cookies_browser: &str) -> Value {
    let output = match run_ytdlp_query_with_fallback(
        &["--quiet", "--no-warnings", "--flat-playlist", "--dump-json"],
        url,
        cookies_browser,
        35,
    )
    .await
    {
        Ok(o) => o,
        Err((kind, raw_err)) => {
            let msg = match kind {
                DownloadErrorKind::CookiesError => {
                    "Lecture de la session navigateur impossible.".to_string()
                }
                DownloadErrorKind::Drm => "Contenu protégé non téléchargeable.".to_string(),
                DownloadErrorKind::AgeOrLogin => {
                    "Contenu soumis à une limite d'âge ou réservé aux membres.".to_string()
                }
                DownloadErrorKind::GeoBlocked => {
                    "Contenu indisponible dans votre région.".to_string()
                }
                DownloadErrorKind::Private => "Lien ou playlist privée.".to_string(),
                DownloadErrorKind::Network => "Connexion interrompue.".to_string(),
                _ => raw_err.trim().to_string(),
            };
            return serde_json::json!({ "success": false, "errorKind": kind.as_str(), "error": msg });
        }
    };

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
        let Some(first) = lines.first() else {
            return serde_json::json!({ "success": true, "isPlaylist": false, "items": [] });
        };
        let Ok(parsed) = serde_json::from_str::<Value>(first) else {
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
    pub is_resume: Option<bool>,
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
    } else if let Some((_, rest)) = line.split_once("[ExtractAudio] Destination:") {
        candidate = clean_path_string(rest);
    } else if line.contains("[ThumbnailsConvertor] Converting thumbnail")
        && let Some(caps) = RE_THUMB_CONVERT.captures(line)
    {
        candidate = clean_path_string(caps.get(1).or_else(|| caps.get(2))?.as_str());
    } else if mode == "thumbnail"
        && let Some((_, rest)) = line.split_once("[info] Writing video thumbnail to:")
    {
        candidate = clean_path_string(rest);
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

fn move_file_cross_volume(src: &Path, target: &Path) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Dossier de destination inaccessible : {e}"))?;
    }
    if fs::rename(src, target).is_ok() {
        return Ok(());
    }
    // Cross-volume fallback: copy into a hidden sibling temp file, then atomically rename.
    let tmp_name = format!(
        ".flowdl-tmp-{}-{}",
        std::process::id(),
        target.file_name().and_then(|n| n.to_str()).unwrap_or("file")
    );
    let tmp_target = target.with_file_name(tmp_name);
    fs::copy(src, &tmp_target).map_err(|e| {
        let _ = fs::remove_file(&tmp_target);
        format!("Copie vers le dossier final impossible : {e}")
    })?;
    if target.exists() {
        let _ = fs::remove_file(target);
    }
    fs::rename(&tmp_target, target).map_err(|e| {
        let _ = fs::remove_file(&tmp_target);
        format!("Déplacement vers le dossier final impossible : {e}")
    })?;
    let _ = fs::remove_file(src);
    Ok(())
}

fn finalize_staged_file(
    src: &Path,
    dest_dir: &Path,
    conflict: &str,
    clean_accents: bool,
) -> Result<PathBuf, String> {
    if !dest_dir.exists() {
        fs::create_dir_all(dest_dir)
            .map_err(|_| "Le dossier de destination est inaccessible.".to_string())?;
    }
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("fichier");
    let ext = src
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let target = if conflict == "keep_both" {
        unique_file_path(dest_dir, stem, ext, clean_accents, None)
    } else {
        let base = if clean_accents {
            sanitize_filename(stem)
        } else {
            stem.to_string()
        };
        if ext.is_empty() {
            dest_dir.join(base)
        } else {
            dest_dir.join(format!("{base}.{ext}"))
        }
    };
    if target.exists() && conflict == "replace" {
        let _ = fs::remove_file(&target);
    }
    move_file_cross_volume(src, &target)?;
    Ok(target)
}

async fn run_ytdlp_attempt(
    app: &AppHandle,
    args: &StartDownloadArgs,
    settings: &AppSettings,
    registry: &Arc<ProcessRegistry>,
    staging_dir: &Path,
    retry_attempt: bool,
    use_cookies: bool,
) -> Result<(bool, bool, String, String), String> {
    let bin = bin_dir();
    let proc_args = build_download_args(args, settings, &bin, staging_dir, retry_attempt, use_cookies);
    let effective_mode = if is_soundcloud_url(&args.url) && args.mode == "video" {
        "audio".to_string()
    } else {
        args.mode.clone()
    };

    let mut cmd = Command::new(ytdlp_path());
    cmd.args(&proc_args)
        .env("PATH", child_path_env())
        .kill_on_drop(true)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_hidden_tokio_command(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Impossible de démarrer le téléchargement : {e}"))?;

    if let Some(pid) = child.id() {
        registry.register(args.task_id.clone(), pid);
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_o = app.clone();
    let tid_o = args.task_id.clone();
    let mode_o = effective_mode;
    let out_handle = tauri::async_runtime::spawn(async move {
        let mut log = String::new();
        let mut final_path = String::new();
        if let Some(out) = stdout {
            read_lossy_lines(out, |line| {
                let trimmed = line.trim().to_string();
                if trimmed.is_empty() {
                    return;
                }
                if log.len() < 128 * 1024 {
                    log.push_str(&trimmed);
                    log.push('\n');
                }
                let _ = app_o.emit(
                    "download-raw-log",
                    serde_json::json!({ "taskId": tid_o, "log": trimmed }),
                );
                if let Some(caps) = RE_PROGRESS.captures(&trimmed) {
                    let percent = caps
                        .get(1)
                        .and_then(|m| m.as_str().parse::<f64>().ok())
                        .unwrap_or(0.0);
                    let dl_label = match mode_o.as_str() {
                        "audio" => "Téléchargement audio...",
                        "thumbnail" => "Téléchargement de l'image...",
                        _ => "Téléchargement vidéo...",
                    };
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "percent": percent,
                            "size": caps.get(2).map(|m| m.as_str()),
                            "speed": caps.get(3).map(|m| m.as_str()),
                            "eta": caps.get(4).map(|m| m.as_str()),
                            "stage": "downloading",
                            "status": dl_label
                        }),
                    );
                } else if trimmed.contains("Resuming download at byte") {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "stage": "resuming",
                            "status": "Reprise du téléchargement..."
                        }),
                    );
                } else if trimmed.contains("[Merger]") {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "percent": 94,
                            "stage": "merging",
                            "status": "Assemblage de la vidéo..."
                        }),
                    );
                } else if trimmed.contains("[ExtractAudio]") {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "percent": 92,
                            "stage": "converting",
                            "status": "Conversion audio..."
                        }),
                    );
                } else if trimmed.contains("[Metadata]") || trimmed.contains("Adding metadata to") {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "percent": 96,
                            "stage": "metadata",
                            "status": "Ajout des informations..."
                        }),
                    );
                } else if trimmed.contains("[EmbedThumbnail]")
                    || trimmed.contains("Embedding thumbnail in")
                    || trimmed.contains("Adding thumbnail to")
                {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "percent": 98,
                            "stage": "thumbnail",
                            "status": "Ajout de la pochette..."
                        }),
                    );
                } else if trimmed.contains("[ThumbnailsConvertor]") {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "percent": 90,
                            "stage": "thumbnail",
                            "status": "Préparation de la miniature..."
                        }),
                    );
                } else if trimmed.starts_with("[download] Destination:") {
                    let _ = app_o.emit(
                        "download-progress",
                        serde_json::json!({
                            "taskId": tid_o,
                            "stage": "starting",
                            "status": "Réception du flux..."
                        }),
                    );
                }
                if let Some(c) = extract_candidate_path(&trimmed, &mode_o) {
                    final_path = c;
                }
            })
            .await;
        }
        (log, final_path)
    });

    let app_e = app.clone();
    let tid_e = args.task_id.clone();
    let err_handle = tauri::async_runtime::spawn(async move {
        let mut log = String::new();
        if let Some(err) = stderr {
            read_lossy_lines(err, |line| {
                let t = line.trim().to_string();
                if !t.is_empty() {
                    if log.len() < 128 * 1024 {
                        log.push_str(&t);
                        log.push('\n');
                    }
                    let _ = app_e.emit(
                        "download-raw-log",
                        serde_json::json!({ "taskId": tid_e, "log": t }),
                    );
                }
            })
            .await;
        }
        log
    });

    let status = child.wait().await;
    registry.remove(&args.task_id);
    let (out_log, final_path) = out_handle.await.unwrap_or_default();
    let err_log = err_handle.await.unwrap_or_default();
    let full_log = format!("{out_log}\n{err_log}");
    let cancelled = registry.take_cancelled(&args.task_id);
    let ok = status.map(|s| s.success()).unwrap_or(false);
    Ok((ok, cancelled, clean_path_string(&final_path), full_log))
}

pub fn spawn_download(
    app: AppHandle,
    args: StartDownloadArgs,
    settings: AppSettings,
    registry: Arc<ProcessRegistry>,
) {
    // CRITICAL: Must use tauri::async_runtime::spawn (NOT tokio::spawn) because
    // start_download is a sync command invoked outside any Tokio thread context.
    tauri::async_runtime::spawn(async move {
        let effective_mode = if is_soundcloud_url(&args.url) && args.mode == "video" {
            "audio"
        } else {
            args.mode.as_str()
        };
        let conflict = args.conflict_action.as_deref().unwrap_or("replace");
        let staging_dir = task_staging_dir(&args.task_id);
        let dest_dir = PathBuf::from(&args.dest_dir);

        // Attempt 1: ALWAYS without browser cookies (clean, fast, zero DB lock errors).
        let (mut success, cancelled, mut final_path, mut full_log) =
            match run_ytdlp_attempt(&app, &args, &settings, &registry, &staging_dir, false, false).await {
                Ok(res) => res,
                Err(msg) => {
                    cleanup_task_staging(&args.task_id);
                    crate::send_native_notification(&app, "FlowDL - Échec", &msg);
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

        if cancelled {
            let _ = app.emit(
                "download-status",
                serde_json::json!({
                    "taskId": args.task_id,
                    "success": false,
                    "cancelled": true,
                    "status": "Annulé",
                    "error": "Annulé"
                }),
            );
            return;
        }

        // Attempt 2: Network/IPv4/SoundCloud transient retry (still cookieless, resuming .part in cache).
        if !success && should_retry_download(&args.url, &full_log) {
            let _ = app.emit(
                "download-progress",
                serde_json::json!({
                    "taskId": args.task_id,
                    "stage": "retrying",
                    "status": "Nouvelle tentative (reprise)..."
                }),
            );
            if let Ok((ok2, cancelled2, path2, log2)) =
                run_ytdlp_attempt(&app, &args, &settings, &registry, &staging_dir, true, false).await
            {
                if cancelled2 {
                    let _ = app.emit(
                        "download-status",
                        serde_json::json!({
                            "taskId": args.task_id,
                            "success": false,
                            "cancelled": true,
                            "status": "Annulé",
                            "error": "Annulé"
                        }),
                    );
                    return;
                }
                success = ok2;
                if ok2 || !path2.is_empty() {
                    final_path = path2;
                }
                full_log = format!("{full_log}\n{log2}");
            }
        }

        // Attempt 3: Cookie fallback ONLY if cookieless failed with an eligible error AND user picked a browser.
        let mut used_cookies = false;
        if !success
            && should_try_cookies(classify_error(&full_log))
            && normalize_cookies_browser(&settings.cookies_browser).is_some()
        {
            used_cookies = true;
            let _ = app.emit(
                "download-progress",
                serde_json::json!({
                    "taskId": args.task_id,
                    "stage": "retrying",
                    "status": "Nouvelle tentative avec votre session..."
                }),
            );
            if let Ok((ok3, cancelled3, path3, log3)) =
                run_ytdlp_attempt(&app, &args, &settings, &registry, &staging_dir, false, true).await
            {
                if cancelled3 {
                    let _ = app.emit(
                        "download-status",
                        serde_json::json!({
                            "taskId": args.task_id,
                            "success": false,
                            "cancelled": true,
                            "status": "Annulé",
                            "error": "Annulé"
                        }),
                    );
                    return;
                }
                success = ok3;
                if ok3 || !path3.is_empty() {
                    final_path = path3;
                }
                full_log = if ok3 {
                    log3
                } else {
                    format!("{log3}\n{full_log}")
                };
            }
        }

        if args.mode == "thumbnail"
            && (final_path.is_empty()
                || !Path::new(&final_path).exists()
                || !matches_mode_ext("thumbnail", &final_path))
            && let Some(ref thumb_url) = args.thumbnail_url
            && thumb_url.starts_with("http")
        {
            let ext = args.format.as_deref().unwrap_or("jpg");
            let staged_thumb = staging_dir.join(format!("miniature.{ext}"));
            if download_file_with_progress(thumb_url, &staged_thumb, |_, _, _| {})
                .await
                .is_ok()
                && staged_thumb.exists()
            {
                final_path = staged_thumb.to_string_lossy().into_owned();
                success = true;
            }
        }

        if success {
            // Look in staging cache (never pollute dest_dir).
            if (final_path.is_empty()
                || !Path::new(&final_path).exists()
                || !matches_mode_ext(effective_mode, &final_path))
                && let Some(found) = find_most_recent_matching(&staging_dir, effective_mode)
            {
                final_path = found.to_string_lossy().into_owned();
            }

            if final_path.is_empty() || !Path::new(&final_path).exists() {
                cleanup_task_staging(&args.task_id);
                let msg = "Le fichier final est introuvable après téléchargement.".to_string();
                crate::send_native_notification(&app, "FlowDL - Échec", &msg);
                let _ = app.emit(
                    "download-status",
                    serde_json::json!({
                        "taskId": args.task_id,
                        "success": false,
                        "error": msg,
                        "errorKind": "generic",
                        "status": "Échoué"
                    }),
                );
                return;
            }

            let _ = app.emit(
                "download-progress",
                serde_json::json!({
                    "taskId": args.task_id,
                    "percent": 99,
                    "stage": "moving",
                    "status": "Finalisation dans le dossier..."
                }),
            );

            let src = PathBuf::from(&final_path);
            let moved_path = match finalize_staged_file(&src, &dest_dir, conflict, settings.clean_filenames_accents) {
                Ok(target) => target,
                Err(msg) => {
                    // Keep staging cache intact so the user can retry after fixing folder access!
                    crate::send_native_notification(&app, "FlowDL - Échec", &msg);
                    let _ = app.emit(
                        "download-status",
                        serde_json::json!({
                            "taskId": args.task_id,
                            "success": false,
                            "error": msg,
                            "errorKind": "generic",
                            "status": "Échoué"
                        }),
                    );
                    return;
                }
            };

            // Always wipe the staging cache immediately once final file is safely in dest_dir.
            cleanup_task_staging(&args.task_id);

            let final_str = moved_path.to_string_lossy().into_owned();
            let base_display = moved_path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            crate::send_native_notification(
                &app,
                "FlowDL - Téléchargement terminé",
                &format!("\"{base_display}\" est prêt."),
            );
            let _ = app.emit(
                "download-status",
                serde_json::json!({
                    "taskId": args.task_id,
                    "success": true,
                    "status": "Terminé",
                    "filePath": final_str
                }),
            );
        } else {
            let err_kind = classify_error(&full_log);
            // Only clean staging cache for permanently impossible errors (DRM / private / geo); keep .part for resume!
            if matches!(err_kind, DownloadErrorKind::Drm | DownloadErrorKind::GeoBlocked) {
                cleanup_task_staging(&args.task_id);
            }
            let needs_update = matches!(err_kind, DownloadErrorKind::NeedsUpdate);
            let msg = if args.mode == "thumbnail"
                && !matches!(
                    err_kind,
                    DownloadErrorKind::CookiesError
                        | DownloadErrorKind::AgeOrLogin
                        | DownloadErrorKind::GeoBlocked
                        | DownloadErrorKind::Network
                )
            {
                if args.url.to_lowercase().contains("tiktok") {
                    "Miniature TikTok indisponible pour ce lien.".to_string()
                } else if args.url.to_lowercase().contains("twitch") {
                    "Miniature Twitch indisponible pour ce lien.".to_string()
                } else {
                    "Miniature indisponible pour ce lien.".to_string()
                }
            } else {
                match err_kind {
                    DownloadErrorKind::CookiesError => {
                        if used_cookies {
                            "Session navigateur illisible. Fermez le navigateur puis réessayez."
                                .to_string()
                        } else {
                            "Lecture de la session navigateur impossible. Choisissez un autre navigateur dans Paramètres."
                                .to_string()
                        }
                    }
                    DownloadErrorKind::Drm => {
                        "Contenu protégé par le diffuseur, téléchargement impossible.".to_string()
                    }
                    DownloadErrorKind::AgeOrLogin => {
                        "Contenu soumis à une limite d'âge ou réservé aux membres.".to_string()
                    }
                    DownloadErrorKind::GeoBlocked => {
                        "Ce contenu n'est pas disponible dans votre région.".to_string()
                    }
                    DownloadErrorKind::Private => {
                        "Ce lien est privé, supprimé ou inaccessible.".to_string()
                    }
                    DownloadErrorKind::Network => {
                        "Connexion interrompue. Cliquez sur Réessayer pour reprendre.".to_string()
                    }
                    DownloadErrorKind::NeedsUpdate => {
                        "Téléchargement bloqué. Mettez à jour les outils puis réessayez."
                            .to_string()
                    }
                    DownloadErrorKind::Generic => {
                        "Téléchargement impossible. Vérifiez le lien ou réessayez.".to_string()
                    }
                }
            };
            crate::send_native_notification(&app, "FlowDL - Échec", &msg);
            let _ = app.emit(
                "download-status",
                serde_json::json!({
                    "taskId": args.task_id,
                    "success": false,
                    "error": msg,
                    "errorKind": err_kind.as_str(),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn soundcloud_errors_not_misclassified_as_private() {
        assert_eq!(
            classify_error("ERROR: [soundcloud] secret-track: HTTP Error 403: Forbidden"),
            DownloadErrorKind::NeedsUpdate
        );
        assert_eq!(
            classify_error("ERROR: [soundcloud] 123: This video is DRM protected"),
            DownloadErrorKind::Drm
        );
        assert_eq!(
            classify_error("ERROR: [soundcloud] 123: This track is private"),
            DownloadErrorKind::Private
        );
        assert!(should_retry_download(
            "https://soundcloud.com/artist/track/s-abc",
            "HTTP Error 403: Forbidden"
        ));
        assert!(!should_retry_download(
            "https://soundcloud.com/artist/track",
            "This video is DRM protected"
        ));
    }

    #[test]
    fn soundcloud_args_use_audio_bitrate_and_retries() {
        let args = StartDownloadArgs {
            task_id: "t1".into(),
            url: "https://soundcloud.com/artist/track".into(),
            mode: "video".into(),
            format: Some("mp4".into()),
            quality: Some("audio-high".into()),
            dest_dir: "/tmp".into(),
            embed_metadata: Some(true),
            embed_thumbnail: Some(true),
            conflict_action: Some("replace".into()),
            thumbnail_url: None,
            is_resume: Some(false),
        };
        let settings = AppSettings::default();
        let staging = Path::new("/tmp/flowdl-test-staging");
        let built = build_download_args(&args, &settings, Path::new("/bin"), staging, true, false);
        assert!(built.contains(&"-P".to_string()));
        assert!(built.iter().any(|a| a.starts_with("home:") && a.contains("flowdl-test-staging")));
        assert!(built.iter().any(|a| a.starts_with("temp:") && a.contains("flowdl-test-staging")));
        assert!(built.contains(&"-x".to_string()));
        assert!(built.contains(&"320K".to_string()));
        assert!(built.contains(&"--force-ipv4".to_string()));
        assert!(built.contains(&"--continue".to_string()));
        assert!(!built.contains(&"--force-overwrites".to_string()));
        assert!(built.iter().any(|a| a.contains("format_id!*=preview")));
        assert!(!built.contains(&"--cookies-from-browser".to_string()));
    }

    #[test]
    fn cookies_browser_and_error_diagnostics() {
        let args = StartDownloadArgs {
            task_id: "t2".into(),
            url: "https://www.youtube.com/watch?v=abc".into(),
            mode: "video".into(),
            format: Some("mp4".into()),
            quality: Some("best".into()),
            dest_dir: "/tmp".into(),
            embed_metadata: Some(false),
            embed_thumbnail: Some(false),
            conflict_action: Some("replace".into()),
            thumbnail_url: None,
            is_resume: Some(true),
        };
        let mut settings = AppSettings::default();
        settings.cookies_browser = "Firefox".into();
        let staging = Path::new("/tmp/flowdl-test-staging");

        // Cookieless first even when browser is configured.
        let built_no_cookies = build_download_args(&args, &settings, Path::new("/bin"), staging, false, false);
        assert!(!built_no_cookies.contains(&"--cookies-from-browser".to_string()));

        // Fallback pass includes cookies.
        let built = build_download_args(&args, &settings, Path::new("/bin"), staging, false, true);
        assert!(built.contains(&"--cookies-from-browser".to_string()));
        assert!(built.contains(&"firefox".to_string()));
        assert!(built.contains(&"--continue".to_string()));
        assert!(!built.contains(&"--force-overwrites".to_string()));

        assert!(should_try_cookies(DownloadErrorKind::AgeOrLogin));
        assert!(should_try_cookies(DownloadErrorKind::NeedsUpdate));
        assert!(!should_try_cookies(DownloadErrorKind::Drm));
        assert!(!should_try_cookies(DownloadErrorKind::GeoBlocked));
        assert!(!should_try_cookies(DownloadErrorKind::Network));

        assert_eq!(
            classify_error("Sign in to confirm your age"),
            DownloadErrorKind::AgeOrLogin
        );
        assert_eq!(
            classify_error("Video unavailable in your country"),
            DownloadErrorKind::GeoBlocked
        );
        assert_eq!(
            classify_error("Read timed out while downloading fragment"),
            DownloadErrorKind::Network
        );
        assert_eq!(
            classify_error("ERROR: Could not find chrome cookies database"),
            DownloadErrorKind::CookiesError
        );
        assert_eq!(normalize_cookies_browser("unknown"), None);
    }

    #[test]
    fn finalize_staged_file_moves_cleanly_and_handles_collisions() {
        let base = std::env::temp_dir().join(format!("flowdl-stage-test-{}", std::process::id()));
        let stage = base.join("staging");
        let dest = base.join("dest");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&stage).unwrap();
        fs::create_dir_all(&dest).unwrap();

        let src = stage.join("Été track.mp3");
        fs::write(&src, b"hello").unwrap();
        let moved = finalize_staged_file(&src, &dest, "keep_both", true).unwrap();
        assert!(moved.exists());
        assert!(!src.exists());

        let src2 = stage.join("Été track.mp3");
        fs::write(&src2, b"world").unwrap();
        let moved2 = finalize_staged_file(&src2, &dest, "keep_both", true).unwrap();
        assert!(moved2.exists());
        assert_ne!(moved, moved2);
        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn lossy_lines_handles_invalid_utf8_and_crlf() {
        let data: &[u8] = b"first line\r\nCaf\xe9 track\nlast line";
        let mut collected = Vec::new();
        read_lossy_lines(data, |l| collected.push(l)).await;
        assert_eq!(collected.len(), 3);
        assert_eq!(collected[0], "first line");
        assert!(collected[1].starts_with("Caf"));
        assert_eq!(collected[2], "last line");
    }

    #[test]
    fn extract_candidate_path_handles_unicode_and_windows_paths() {
        let p = extract_candidate_path(
            r"[ExtractAudio] Destination: C:\Users\Demo\Music\Été 🔥.mp3",
            "audio",
        );
        assert_eq!(p.as_deref(), Some(r"C:\Users\Demo\Music\Été 🔥.mp3"));
        let t = extract_candidate_path(
            r#"[info] Writing video thumbnail to: /tmp/été.jpg"#,
            "thumbnail",
        );
        assert_eq!(t.as_deref(), Some("/tmp/été.jpg"));
    }

    #[test]
    fn tauri_async_runtime_spawn_works_without_tokio_context() {
        // Simulates a sync #[tauri::command] thread with NO Tokio runtime active.
        let handle = std::thread::spawn(|| {
            let j = tauri::async_runtime::spawn(async { 42usize });
            tauri::async_runtime::block_on(j)
        });
        assert_eq!(handle.join().unwrap().unwrap(), 42);
    }
}
