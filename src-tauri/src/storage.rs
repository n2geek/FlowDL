use crate::models::{AppSettings, HistoryItem, now_millis};
use crate::platform::{app_data_dir, bin_dir, legacy_electron_data_dir};
use crate::sanitize::{clean_path_string, normalize_for_cmp};
use std::fs;
use std::path::{Path, PathBuf};

fn settings_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

fn history_path() -> PathBuf {
    app_data_dir().join("history.json")
}

fn atomic_write_json<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Création dossier impossible : {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Erreur sérialisation JSON : {e}"))?;
    fs::write(&tmp, data).map_err(|e| format!("Erreur écriture temporaire : {e}"))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| format!("Erreur remplacement fichier : {e}"))?;
    Ok(())
}

pub fn migrate_legacy_electron_data() {
    let Some(legacy_dir) = legacy_electron_data_dir() else {
        return;
    };
    let dst_settings = settings_path();
    let src_settings = legacy_dir.join("settings.json");
    if !dst_settings.exists() && src_settings.exists() {
        let _ = fs::copy(&src_settings, &dst_settings);
    }
    let dst_history = history_path();
    let src_history = legacy_dir.join("history.json");
    if !dst_history.exists() && src_history.exists() {
        let _ = fs::copy(&src_history, &dst_history);
    }

    #[cfg(target_os = "windows")]
    {
        let src_bin = legacy_dir.join("bin");
        let dst_bin = bin_dir();
        for name in ["yt-dlp.exe", "ffmpeg.exe"] {
            let s = src_bin.join(name);
            let d = dst_bin.join(name);
            if s.exists() && !d.exists() {
                let _ = fs::copy(&s, &d);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = bin_dir();
}

pub fn load_settings() -> AppSettings {
    let path = settings_path();
    if let Ok(raw) = fs::read_to_string(&path)
        && let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&raw)
    {
        if parsed.download_dir.trim().is_empty() {
            parsed.download_dir = crate::platform::default_downloads_dir()
                .to_string_lossy()
                .into_owned();
        }
        return parsed;
    }
    AppSettings::default()
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    atomic_write_json(&settings_path(), settings)
}

pub fn load_history() -> Vec<HistoryItem> {
    let path = history_path();
    let Ok(raw) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    let Ok(mut items) = serde_json::from_str::<Vec<HistoryItem>>(&raw) else {
        return Vec::new();
    };
    for item in &mut items {
        let cleaned = clean_path_string(&item.file_path);
        item.file_exists = !cleaned.is_empty() && Path::new(&cleaned).exists();
        item.file_path = cleaned;
    }
    items
}

pub fn upsert_history_item(mut item: HistoryItem) -> Result<(), String> {
    let mut list = load_history();
    item.file_path = clean_path_string(&item.file_path);
    item.file_exists = !item.file_path.is_empty() && Path::new(&item.file_path).exists();
    if item.timestamp == 0 {
        item.timestamp = now_millis();
    }
    if let Some(pos) = list.iter().position(|i| i.id == item.id) {
        if let Some(slot) = list.get_mut(pos) {
            *slot = item;
        }
    } else {
        list.insert(0, item);
    }
    atomic_write_json(&history_path(), &list)
}

pub fn remove_history_item(id: &str) -> Result<(), String> {
    let mut list = load_history();
    list.retain(|i| i.id != id);
    atomic_write_json(&history_path(), &list)
}

pub fn clear_history() -> Result<(), String> {
    let empty: Vec<HistoryItem> = Vec::new();
    atomic_write_json(&history_path(), &empty)
}

pub fn update_history_file_path(old_path: &str, new_path: &str, new_name: &str) {
    let mut list = load_history();
    let old_norm = normalize_for_cmp(Path::new(&clean_path_string(old_path)));
    let mut changed = false;
    for item in &mut list {
        let item_norm = normalize_for_cmp(Path::new(&clean_path_string(&item.file_path)));
        if item_norm == old_norm {
            item.file_path = new_path.to_string();
            item.title = new_name.to_string();
            changed = true;
        }
    }
    if changed {
        let _ = atomic_write_json(&history_path(), &list);
    }
}
