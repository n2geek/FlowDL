use directories::{BaseDirs, ProjectDirs, UserDirs};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlatformOs {
    Windows,
    MacOs,
    Linux,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlatformArch {
    Arm64,
    X64,
    Other,
}

pub fn current_os() -> PlatformOs {
    if cfg!(target_os = "windows") {
        PlatformOs::Windows
    } else if cfg!(target_os = "macos") {
        PlatformOs::MacOs
    } else if cfg!(target_os = "linux") {
        PlatformOs::Linux
    } else {
        PlatformOs::Other
    }
}

pub fn current_arch() -> PlatformArch {
    if cfg!(target_arch = "aarch64") {
        PlatformArch::Arm64
    } else if cfg!(target_arch = "x86_64") {
        PlatformArch::X64
    } else {
        PlatformArch::Other
    }
}

pub fn platform_id_js() -> &'static str {
    if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    }
}

pub fn platform_display_label() -> &'static str {
    match (current_os(), current_arch()) {
        (PlatformOs::MacOs, PlatformArch::Arm64) => "macOS Apple Silicon (ARM64)",
        (PlatformOs::MacOs, PlatformArch::X64) => "macOS Intel (x86_64)",
        (PlatformOs::Windows, PlatformArch::Arm64) => "Windows ARM64",
        (PlatformOs::Windows, PlatformArch::X64) => "Windows 64-bit (x64)",
        (PlatformOs::Linux, PlatformArch::Arm64) => "Linux ARM64",
        (PlatformOs::Linux, PlatformArch::X64) => "Linux 64-bit (x64)",
        _ => "Desktop",
    }
}

pub fn app_data_dir() -> PathBuf {
    if let Some(proj) = ProjectDirs::from("com", "n2geek", "FlowDL") {
        let dir = proj.data_dir().to_path_buf();
        let _ = std::fs::create_dir_all(&dir);
        return dir;
    }
    let fallback = BaseDirs::new()
        .map(|b| b.data_dir().join("FlowDL"))
        .unwrap_or_else(|| PathBuf::from(".flowdl"));
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

pub fn app_cache_dir() -> PathBuf {
    if let Some(proj) = ProjectDirs::from("com", "n2geek", "FlowDL") {
        let dir = proj.cache_dir().to_path_buf();
        let _ = std::fs::create_dir_all(&dir);
        return dir;
    }
    let fallback = app_data_dir().join("cache");
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

pub fn staging_root_dir() -> PathBuf {
    let dir = app_cache_dir().join("staging");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn task_staging_dir(task_id: &str) -> PathBuf {
    let safe_id: String = task_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    let folder = if safe_id.is_empty() {
        "task_default".to_string()
    } else {
        safe_id
    };
    let dir = staging_root_dir().join(folder);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn cleanup_task_staging(task_id: &str) {
    let safe_id: String = task_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if safe_id.is_empty() {
        return;
    }
    let dir = staging_root_dir().join(safe_id);
    if dir.exists() {
        let _ = std::fs::remove_dir_all(&dir);
    }
}

pub fn cleanup_all_staging() {
    let root = app_cache_dir().join("staging");
    if root.exists() {
        let _ = std::fs::remove_dir_all(&root);
    }
    let _ = std::fs::create_dir_all(&root);
}

pub fn update_cache_dir() -> PathBuf {
    let dir = app_cache_dir().join("update");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Legacy Electron userData directory (`flow-dl`), used for one-time migration.
pub fn legacy_electron_data_dir() -> Option<PathBuf> {
    let base = BaseDirs::new()?;
    #[cfg(target_os = "macos")]
    let candidate = base.home_dir().join("Library/Application Support/flow-dl");
    #[cfg(target_os = "windows")]
    let candidate = base.data_dir().join("flow-dl");
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let candidate = base.config_dir().join("flow-dl");
    candidate.exists().then_some(candidate)
}

pub fn bin_dir() -> PathBuf {
    let dir = app_data_dir().join("bin");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn ytdlp_path() -> PathBuf {
    bin_dir().join(if cfg!(target_os = "windows") {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    })
}

pub fn ffmpeg_path() -> PathBuf {
    bin_dir().join(if cfg!(target_os = "windows") {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    })
}

pub fn default_downloads_dir() -> PathBuf {
    UserDirs::new()
        .and_then(|u| u.download_dir().map(|p| p.to_path_buf()))
        .or_else(|| BaseDirs::new().map(|b| b.home_dir().join("Downloads")))
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn ytdlp_download_url() -> &'static str {
    match current_os() {
        PlatformOs::Windows => {
            "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
        }
        PlatformOs::MacOs => {
            "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"
        }
        _ => "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
    }
}

#[derive(Debug, Clone, Copy)]
pub enum ArchiveFormat {
    Zip,
    TarGz,
}

pub fn ffmpeg_download_source() -> (&'static str, ArchiveFormat) {
    match (current_os(), current_arch()) {
        (PlatformOs::Windows, _) => (
            "https://github.com/ffbinaries/ffbinaries-prebuilt/releases/download/v6.1/ffmpeg-6.1-win-64.zip",
            ArchiveFormat::Zip,
        ),
        (PlatformOs::MacOs, PlatformArch::Arm64) => (
            "https://github.com/vanloctech/ffmpeg-macos/releases/latest/download/ffmpeg-macos-arm64.tar.gz",
            ArchiveFormat::TarGz,
        ),
        (PlatformOs::MacOs, PlatformArch::X64) => (
            "https://github.com/vanloctech/ffmpeg-macos/releases/latest/download/ffmpeg-macos-x64.tar.gz",
            ArchiveFormat::TarGz,
        ),
        _ => (
            "https://github.com/ffbinaries/ffbinaries-prebuilt/releases/download/v6.1/ffmpeg-6.1-linux-64.zip",
            ArchiveFormat::Zip,
        ),
    }
}

#[cfg_attr(not(unix), allow(unused_variables))]
pub fn prepare_executable(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = std::fs::set_permissions(path, perms);
        }
    }

    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("/usr/bin/xattr")
            .args(["-dr", "com.apple.quarantine"])
            .arg(path)
            .output();
    }
}

pub fn open_path(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err("Le fichier n'existe pas ou a été déplacé.".to_string());
    }
    open::that_detached(path).map_err(|e| format!("Impossible d'ouvrir le fichier : {e}"))
}

pub fn show_in_folder(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err("Le fichier n'existe pas ou a été déplacé.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|e| format!("Impossible d'ouvrir l'Explorateur : {e}"))?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Impossible d'ouvrir le Finder : {e}"))?;
        Ok(())
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let dir = path.parent().unwrap_or(path);
        open::that_detached(dir).map_err(|e| format!("Impossible d'ouvrir le dossier : {e}"))
    }
}

pub fn child_path_env() -> String {
    let bin = bin_dir();
    let existing = std::env::var("PATH").unwrap_or_default();
    let sep = if cfg!(target_os = "windows") { ';' } else { ':' };
    if existing.is_empty() {
        bin.to_string_lossy().into_owned()
    } else {
        format!("{}{sep}{existing}", bin.to_string_lossy())
    }
}

#[allow(unused_variables)]
pub fn configure_hidden_tokio_command(cmd: &mut tokio::process::Command) {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(unix)]
    {
        cmd.process_group(0);
    }
}

pub fn kill_process_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(unix)]
    {
        let pgid = -(pid as i32);
        unsafe {
            libc::kill(pgid, libc::SIGTERM);
        }
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(600));
            unsafe {
                libc::kill(pgid, libc::SIGKILL);
            }
        });
    }
}

pub fn is_windows_portable() -> bool {
    if !cfg!(target_os = "windows") {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let Some(dir) = exe.parent() else {
        return false;
    };
    // Inno Setup writes unins000.exe alongside the installed executable.
    !dir.join("unins000.exe").exists()
}

/// Lower number = preferred auto-update package for seamless silent install.
pub fn update_asset_priority(asset_name: &str) -> Option<u8> {
    let lower = asset_name.to_ascii_lowercase();
    match (current_os(), current_arch()) {
        (PlatformOs::Windows, _) => {
            let is_setup = lower.ends_with(".exe") && !lower.contains("arm64");
            let is_portable = lower.ends_with(".zip") && lower.contains("win") && !lower.contains("arm64");
            if is_windows_portable() {
                if is_portable {
                    Some(0)
                } else if is_setup {
                    Some(1)
                } else {
                    None
                }
            } else if is_setup {
                Some(0)
            } else if is_portable {
                Some(1)
            } else {
                None
            }
        }
        (PlatformOs::MacOs, PlatformArch::Arm64) => {
            let is_arm = lower.contains("arm64") || lower.contains("aarch64") || lower.contains("apple-silicon");
            if !is_arm {
                return None;
            }
            if lower.ends_with(".zip") {
                Some(0)
            } else if lower.ends_with(".dmg") {
                Some(1)
            } else {
                None
            }
        }
        _ => None,
    }
}
