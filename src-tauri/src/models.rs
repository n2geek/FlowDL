use serde::{Deserialize, Serialize};

pub const GITHUB_REPO: &str = "n2geek/FlowDL";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_true")]
    pub minimize_to_tray_on_close: bool,
    #[serde(default = "default_true")]
    pub enable_tray_icon: bool,
    #[serde(default)]
    pub download_dir: String,
    #[serde(default = "default_true")]
    pub auto_embed_metadata: bool,
    #[serde(default = "default_true")]
    pub auto_embed_thumbnail: bool,
    #[serde(default = "default_true")]
    pub clean_filenames_accents: bool,
    #[serde(default)]
    pub hide_dock_icon_when_hidden: bool,
    #[serde(default)]
    pub launch_at_login: bool,
    #[serde(default)]
    pub show_console_log: bool,
    #[serde(default = "default_video_format")]
    pub default_video_format: String,
    #[serde(default = "default_video_quality")]
    pub default_video_quality: String,
    #[serde(default = "default_audio_format")]
    pub default_audio_format: String,
    #[serde(default = "default_audio_quality")]
    pub default_audio_quality: String,
    /// Maximum simultaneous downloads in the queue (1..=5).
    #[serde(default = "default_max_concurrent")]
    pub max_concurrent_downloads: u32,
    /// Optional browser name used to read local session cookies ("none", "chrome", "safari", "firefox", "edge", "brave", "opera").
    #[serde(default = "default_cookies_browser")]
    pub cookies_browser: String,
    /// Tracks the last FlowDL version whose "Nouveautés" dialog the user dismissed.
    #[serde(default)]
    pub last_seen_version: Option<String>,
}

fn default_true() -> bool {
    true
}
fn default_video_format() -> String {
    "mp4".to_string()
}
fn default_video_quality() -> String {
    "best".to_string()
}
fn default_audio_format() -> String {
    "mp3".to_string()
}
fn default_audio_quality() -> String {
    "audio-high".to_string()
}
fn default_max_concurrent() -> u32 {
    2
}
fn default_cookies_browser() -> String {
    "none".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            minimize_to_tray_on_close: true,
            enable_tray_icon: true,
            hide_dock_icon_when_hidden: false,
            launch_at_login: false,
            download_dir: crate::platform::default_downloads_dir()
                .to_string_lossy()
                .into_owned(),
            auto_embed_metadata: true,
            auto_embed_thumbnail: true,
            clean_filenames_accents: true,
            show_console_log: false,
            default_video_format: default_video_format(),
            default_video_quality: default_video_quality(),
            default_audio_format: default_audio_format(),
            default_audio_quality: default_audio_quality(),
            max_concurrent_downloads: default_max_concurrent(),
            cookies_browser: default_cookies_browser(),
            last_seen_version: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub id: String,
    pub title: String,
    pub url: String,
    #[serde(default)]
    pub file_path: String,
    #[serde(default = "default_video_format")]
    pub mode: String,
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub thumbnail: Option<String>,
    #[serde(default)]
    pub timestamp: u64,
    #[serde(default)]
    pub file_exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseHighlight {
    #[serde(default)]
    pub tag: String,
    #[serde(default = "default_tag_type")]
    pub tag_type: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub image: String,
}

fn default_tag_type() -> String {
    "new".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseNotes {
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub hero_image: String,
    #[serde(default)]
    pub highlights: Vec<ReleaseHighlight>,
    #[serde(default)]
    pub improvements: Vec<String>,
    #[serde(default)]
    pub fixes: Vec<String>,
    #[serde(default)]
    pub markdown_fallback: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateCheckResult {
    pub update_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_notes: Option<ReleaseNotes>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub release_notes_list: Vec<ReleaseNotes>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinariesCheck {
    pub ytdlp: bool,
    pub ffmpeg: bool,
    pub ready: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct GenericResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl GenericResult {
    pub fn ok() -> Self {
        Self {
            success: true,
            error: None,
        }
    }
    pub fn err(msg: impl Into<String>) -> Self {
        Self {
            success: false,
            error: Some(msg.into()),
        }
    }
}

pub fn format_duration(secs: Option<f64>, raw: Option<&str>) -> String {
    if let Some(s) = raw
        && !s.trim().is_empty()
    {
        return s.trim().to_string();
    }
    if let Some(total) = secs {
        let t = total.max(0.0).round() as u64;
        let h = t / 3600;
        let m = (t % 3600) / 60;
        let s = t % 60;
        if h > 0 {
            return format!("{h}:{m:02}:{s:02}");
        }
        return format!("{m}:{s:02}");
    }
    String::new()
}

pub fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
