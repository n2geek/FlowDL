mod downloader;
mod models;
mod platform;
mod release_notes;
mod sanitize;
mod storage;
mod updater;

use downloader::{ProcessRegistry, StartDownloadArgs};
use models::{
    AppSettings, AppUpdateCheckResult, BinariesCheck, GenericResult, HistoryItem, ReleaseNotes,
};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

struct AppState {
    registry: Arc<ProcessRegistry>,
    is_quitting: Arc<Mutex<bool>>,
    is_fullscreen: AtomicBool,
    tray_toggle_item: Mutex<Option<MenuItem<tauri::Wry>>>,
    tray_bg_item: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
    #[cfg(target_os = "macos")]
    tray_dock_item: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
}

pub fn send_native_notification(app: &AppHandle, title: &str, body: &str) {
    let app_c = app.clone();
    let title_s = title.to_string();
    let body_s = body.to_string();
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        let _ = app_c
            .notification()
            .builder()
            .title(title_s)
            .body(body_s)
            .show();
    }));
}

fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let path = platform::app_data_dir().join("crash.log");
        let ts = models::now_millis();
        let entry = format!("[{ts}] {info}\n");
        let _ = std::fs::write(&path, entry);
        eprintln!("FlowDL panic: {info}");
    }));
}

#[cfg(target_os = "macos")]
fn schedule_fullscreen_recheck(window: tauri::WebviewWindow) {
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        for delay_ms in [60_u64, 180, 420, 750, 1100] {
            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            let fs = window.is_fullscreen().unwrap_or(false);
            if let Some(state) = app.try_state::<AppState>() {
                let prev = state.is_fullscreen.swap(fs, Ordering::Relaxed);
                if prev != fs {
                    let _ = app.emit("window-fullscreen", fs);
                }
            }
        }
    });
}

fn check_and_emit_fullscreen(window: &tauri::WebviewWindow) {
    let app = window.app_handle();
    let fs = window.is_fullscreen().unwrap_or(false);
    if let Some(state) = app.try_state::<AppState>() {
        let prev = state.is_fullscreen.swap(fs, Ordering::Relaxed);
        if prev != fs {
            let _ = app.emit("window-fullscreen", fs);
        }
    }
}

fn build_tray_icon_image() -> Option<Image<'static>> {
    #[cfg(target_os = "macos")]
    let raw: &[u8] = include_bytes!("../icons/iconeTemplate.png");
    #[cfg(not(target_os = "macos"))]
    let raw: &[u8] = include_bytes!("../icons/icon.png");

    let img = image::load_from_memory(raw).ok()?.to_rgba8();
    let resized = image::imageops::resize(
        &img,
        if cfg!(target_os = "macos") { 36 } else { 32 },
        if cfg!(target_os = "macos") { 36 } else { 32 },
        image::imageops::FilterType::Lanczos3,
    );
    let (w, h) = resized.dimensions();
    Some(Image::new_owned(resized.into_raw(), w, h))
}

fn update_tray_visibility_label(app: &AppHandle, visible: bool) {
    if let Some(state) = app.try_state::<AppState>()
        && let Ok(guard) = state.tray_toggle_item.lock()
        && let Some(ref item) = *guard
    {
        let _ = item.set_text(if visible {
            "Masquer la fenêtre"
        } else {
            "Afficher FlowDL"
        });
    }
}

#[cfg(target_os = "macos")]
fn sync_macos_activation_policy(app: &AppHandle, window_visible: bool) {
    let settings = storage::load_settings();
    let hide_dock = settings.hide_dock_icon_when_hidden
        && settings.minimize_to_tray_on_close
        && settings.enable_tray_icon;
    let policy = if !window_visible && hide_dock {
        tauri::ActivationPolicy::Accessory
    } else {
        tauri::ActivationPolicy::Regular
    };
    let _ = app.set_activation_policy(policy);
}

fn show_main_window(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    sync_macos_activation_policy(app, true);

    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        update_tray_visibility_label(app, true);
    }
}

fn hide_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
        update_tray_visibility_label(app, false);
    }
    #[cfg(target_os = "macos")]
    sync_macos_activation_policy(app, false);
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let settings = storage::load_settings();
    if !settings.enable_tray_icon {
        return Ok(());
    }
    if app.tray_by_id("flowdl-tray").is_some() {
        return Ok(());
    }

    let header = MenuItem::with_id(app, "header", "FlowDL", false, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "Masquer la fenêtre", true, None::<&str>)?;
    let paste = MenuItem::with_id(
        app,
        "paste",
        "Télécharger le lien copié",
        true,
        None::<&str>,
    )?;
    let bg = CheckMenuItem::with_id(
        app,
        "bg",
        "Garder en arrière-plan",
        true,
        settings.minimize_to_tray_on_close,
        None::<&str>,
    )?;
    #[cfg(target_os = "macos")]
    let hide_dock = CheckMenuItem::with_id(
        app,
        "hide_dock",
        "Masquer du Dock en arrière-plan",
        true,
        settings.hide_dock_icon_when_hidden,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quitter FlowDL", true, None::<&str>)?;

    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let sep3 = PredefinedMenuItem::separator(app)?;

    #[cfg(target_os = "macos")]
    let menu = Menu::with_items(
        app,
        &[&header, &sep1, &toggle, &paste, &sep2, &bg, &hide_dock, &sep3, &quit],
    )?;
    #[cfg(not(target_os = "macos"))]
    let menu = Menu::with_items(app, &[&header, &sep1, &toggle, &paste, &sep2, &bg, &sep3, &quit])?;

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut g) = state.tray_toggle_item.lock() {
            *g = Some(toggle.clone());
        }
        if let Ok(mut g) = state.tray_bg_item.lock() {
            *g = Some(bg.clone());
        }
        #[cfg(target_os = "macos")]
        if let Ok(mut g) = state.tray_dock_item.lock() {
            *g = Some(hide_dock.clone());
        }
    }

    let mut builder = TrayIconBuilder::with_id("flowdl-tray")
        .menu(&menu)
        .tooltip("FlowDL")
        .show_menu_on_left_click(false);

    if let Some(icon) = build_tray_icon_image() {
        #[cfg(target_os = "macos")]
        {
            builder = builder.icon_templated(icon);
        }
        #[cfg(not(target_os = "macos"))]
        {
            builder = builder.icon(icon);
        }
    }

    builder
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => {
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        hide_main_window(app);
                    } else {
                        show_main_window(app);
                    }
                }
            }
            "paste" => {
                if let Ok(text) = app.clipboard().read_text() {
                    let t = text.trim().to_string();
                    if t.starts_with("http://") || t.starts_with("https://") {
                        show_main_window(app);
                        let _ = app.emit("tray-download-url", t);
                    }
                }
            }
            "bg" => {
                let mut current = storage::load_settings();
                current.minimize_to_tray_on_close = !current.minimize_to_tray_on_close;
                let _ = storage::save_settings(&current);
                if let Some(state) = app.try_state::<AppState>()
                    && let Ok(guard) = state.tray_bg_item.lock()
                    && let Some(ref item) = *guard
                {
                    let _ = item.set_checked(current.minimize_to_tray_on_close);
                }
                #[cfg(target_os = "macos")]
                {
                    let visible = app
                        .get_webview_window("main")
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(true);
                    sync_macos_activation_policy(app, visible);
                }
                let _ = app.emit("settings-updated", current);
            }
            #[cfg(target_os = "macos")]
            "hide_dock" => {
                let mut current = storage::load_settings();
                current.hide_dock_icon_when_hidden = !current.hide_dock_icon_when_hidden;
                if current.hide_dock_icon_when_hidden {
                    current.minimize_to_tray_on_close = true;
                    current.enable_tray_icon = true;
                }
                let _ = storage::save_settings(&current);
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(guard) = state.tray_dock_item.lock()
                        && let Some(ref item) = *guard
                    {
                        let _ = item.set_checked(current.hide_dock_icon_when_hidden);
                    }
                    if let Ok(guard) = state.tray_bg_item.lock()
                        && let Some(ref item) = *guard
                    {
                        let _ = item.set_checked(current.minimize_to_tray_on_close);
                    }
                }
                let visible = app
                    .get_webview_window("main")
                    .and_then(|w| w.is_visible().ok())
                    .unwrap_or(true);
                sync_macos_activation_policy(app, visible);
                let _ = app.emit("settings-updated", current);
            }
            "quit" => {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut q) = state.is_quitting.lock() {
                        *q = true;
                    }
                    state.registry.kill_all();
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } => {
                    if let Some(win) = app.get_webview_window("main") {
                        if win.is_visible().unwrap_or(false) && win.is_focused().unwrap_or(false) {
                            hide_main_window(app);
                        } else {
                            show_main_window(app);
                        }
                    }
                }
                TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                } => {
                    show_main_window(app);
                }
                _ => {}
            }
        })
        .build(app)?;

    Ok(())
}

// =====================================================================
// COMMANDS
// =====================================================================

#[tauri::command]
fn get_platform() -> &'static str {
    platform::platform_id_js()
}

#[tauri::command]
fn is_fullscreen(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
fn get_platform_label() -> &'static str {
    platform::platform_display_label()
}

#[tauri::command]
fn get_release_notes() -> ReleaseNotes {
    release_notes::embedded_release_notes()
}

#[tauri::command]
fn get_release_history() -> Vec<ReleaseNotes> {
    release_notes::embedded_release_history()
}

#[tauri::command]
fn get_release_notes_since(last_seen: Option<String>) -> Vec<ReleaseNotes> {
    release_notes::embedded_release_notes_since(last_seen.as_deref())
}

#[tauri::command]
fn mark_release_notes_seen(version: String) -> GenericResult {
    let mut s = storage::load_settings();
    s.last_seen_version = Some(version);
    match storage::save_settings(&s) {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn get_settings() -> AppSettings {
    storage::load_settings()
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> GenericResult {
    let previous = storage::load_settings();
    if previous.launch_at_login != settings.launch_at_login
        && let Err(e) = platform::set_launch_at_login(settings.launch_at_login)
    {
        return GenericResult::err(e);
    }
    let res = storage::save_settings(&settings);
    if settings.enable_tray_icon {
        let _ = setup_tray(&app);
        if let Ok(guard) = state.tray_bg_item.lock()
            && let Some(ref item) = *guard
        {
            let _ = item.set_checked(settings.minimize_to_tray_on_close);
        }
        #[cfg(target_os = "macos")]
        if let Ok(guard) = state.tray_dock_item.lock()
            && let Some(ref item) = *guard
        {
            let _ = item.set_checked(settings.hide_dock_icon_when_hidden);
        }
    } else if let Some(tray) = app.remove_tray_by_id("flowdl-tray") {
        drop(tray);
    }
    #[cfg(target_os = "macos")]
    {
        let visible = app
            .get_webview_window("main")
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(true);
        sync_macos_activation_policy(&app, visible);
    }
    match res {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn get_history() -> Vec<HistoryItem> {
    storage::load_history()
}

#[tauri::command]
fn add_history_item(item: HistoryItem) -> GenericResult {
    match storage::upsert_history_item(item) {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn remove_history_item(id: String) -> GenericResult {
    match storage::remove_history_item(&id) {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn clear_history() -> GenericResult {
    match storage::clear_history() {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn get_default_download_dir() -> String {
    let s = storage::load_settings();
    if !s.download_dir.trim().is_empty() {
        s.download_dir
    } else {
        platform::default_downloads_dir()
            .to_string_lossy()
            .into_owned()
    }
}

#[tauri::command]
async fn select_download_dir(app: AppHandle) -> Option<String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Choisir le dossier de téléchargement")
        .pick_folder(move |folder| {
            let _ = tx.send(folder.map(|f| f.to_string()));
        });
    rx.await.ok().flatten()
}

#[tauri::command]
fn get_clipboard_text(app: AppHandle) -> String {
    app.clipboard().read_text().unwrap_or_default()
}

#[tauri::command]
fn check_file_exists(file_path: String) -> serde_json::Value {
    let clean = sanitize::clean_path_string(&file_path);
    serde_json::json!({ "exists": !clean.is_empty() && Path::new(&clean).exists() })
}

#[tauri::command]
fn check_existing_file(
    title: String,
    mode: String,
    format: Option<String>,
    dest_dir: String,
    url: Option<String>,
) -> serde_json::Value {
    downloader::check_existing_file(&title, &mode, format.as_deref(), &dest_dir, url.as_deref())
}

#[tauri::command]
fn delete_file(file_path: String) -> GenericResult {
    let clean = sanitize::clean_path_string(&file_path);
    let p = Path::new(&clean);
    if p.exists()
        && let Err(e) = std::fs::remove_file(p)
    {
        return GenericResult::err(e.to_string());
    }
    GenericResult::ok()
}

#[tauri::command]
fn open_file(file_path: String) -> GenericResult {
    match platform::open_path(Path::new(&sanitize::clean_path_string(&file_path))) {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn show_in_folder(file_path: String) -> GenericResult {
    match platform::show_in_folder(Path::new(&sanitize::clean_path_string(&file_path))) {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn rename_file(old_path: String, new_name: String) -> serde_json::Value {
    downloader::rename_file(&old_path, &new_name)
}

#[tauri::command]
fn check_binaries() -> BinariesCheck {
    downloader::check_binaries()
}

#[tauri::command]
async fn download_binaries(app: AppHandle) -> GenericResult {
    match downloader::download_binaries(&app).await {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
async fn update_ytdlp(app: AppHandle) -> GenericResult {
    match downloader::update_ytdlp(&app).await {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn get_installed_browsers() -> Vec<serde_json::Value> {
    let mut browsers = vec![serde_json::json!({ "id": "none", "label": "Désactivé", "detected": true })];
    #[cfg(target_os = "macos")]
    let candidates: &[(&str, &str, &str)] = &[
        ("safari", "Safari", "/Applications/Safari.app"),
        ("chrome", "Google Chrome", "/Applications/Google Chrome.app"),
        ("firefox", "Firefox", "/Applications/Firefox.app"),
        ("brave", "Brave", "/Applications/Brave Browser.app"),
        ("edge", "Microsoft Edge", "/Applications/Microsoft Edge.app"),
        ("opera", "Opera", "/Applications/Opera.app"),
    ];
    #[cfg(target_os = "windows")]
    let candidates: Vec<(&str, &str, Vec<String>)> = {
        let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
        let pf = std::env::var("PROGRAMFILES").unwrap_or_else(|_| r"C:\Program Files".into());
        let pf86 = std::env::var("PROGRAMFILES(X86)").unwrap_or_else(|_| r"C:\Program Files (x86)".into());
        vec![
            ("chrome", "Google Chrome", vec![
                format!(r"{pf}\Google\Chrome\Application\chrome.exe"),
                format!(r"{pf86}\Google\Chrome\Application\chrome.exe"),
                format!(r"{local}\Google\Chrome\Application\chrome.exe"),
            ]),
            ("edge", "Microsoft Edge", vec![
                format!(r"{pf86}\Microsoft\Edge\Application\msedge.exe"),
                format!(r"{pf}\Microsoft\Edge\Application\msedge.exe"),
            ]),
            ("firefox", "Firefox", vec![
                format!(r"{pf}\Mozilla Firefox\firefox.exe"),
                format!(r"{pf86}\Mozilla Firefox\firefox.exe"),
            ]),
            ("brave", "Brave", vec![
                format!(r"{pf}\BraveSoftware\Brave-Browser\Application\brave.exe"),
                format!(r"{local}\BraveSoftware\Brave-Browser\Application\brave.exe"),
            ]),
            ("opera", "Opera", vec![
                format!(r"{pf}\Opera\opera.exe"),
                format!(r"{local}\Programs\Opera\opera.exe"),
            ]),
        ]
    };
    #[cfg(target_os = "windows")]
    for (id, label, app_paths) in candidates {
        let detected = app_paths.iter().any(|p| !p.is_empty() && Path::new(p).exists());
        browsers.push(serde_json::json!({ "id": id, "label": label, "detected": detected }));
    }
    #[cfg(not(target_os = "windows"))]
    for (id, label, app_path) in candidates {
        let detected = !app_path.is_empty() && Path::new(app_path).exists();
        browsers.push(serde_json::json!({ "id": id, "label": label, "detected": detected }));
    }
    browsers
}

#[tauri::command]
async fn get_metadata(url: String) -> serde_json::Value {
    let cookies = storage::load_settings().cookies_browser;
    downloader::get_metadata(&url, &cookies).await
}

#[tauri::command]
async fn get_playlist_info(url: String) -> serde_json::Value {
    let cookies = storage::load_settings().cookies_browser;
    downloader::get_playlist_info(&url, &cookies).await
}

#[tauri::command]
fn start_download(
    app: AppHandle,
    state: State<'_, AppState>,
    args: StartDownloadArgs,
) -> serde_json::Value {
    let settings = storage::load_settings();
    downloader::spawn_download(app, args, settings, state.registry.clone());
    serde_json::json!({ "started": true })
}

#[tauri::command]
fn cancel_download(state: State<'_, AppState>, task_id: String) -> bool {
    state.registry.cancel(&task_id)
}

#[tauri::command]
fn cleanup_task_cache(task_id: String) {
    platform::cleanup_task_staging(&task_id);
}

#[tauri::command]
async fn check_app_update(app: AppHandle) -> AppUpdateCheckResult {
    let ver = app.package_info().version.to_string();
    updater::check_app_update(&ver).await
}

#[tauri::command]
fn notify_update_available(app: AppHandle, version: String) {
    let clean = version.trim().trim_start_matches(['v', 'V']);
    if !clean.is_empty() {
        send_native_notification(
            &app,
            "Mise à jour disponible",
            &format!("FlowDL v{clean} est disponible."),
        );
    }
}

pub fn prepare_for_update_exit(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut q) = state.is_quitting.lock() {
            *q = true;
        }
        state.registry.kill_all();
    }
}

#[tauri::command]
async fn download_app_update(
    app: AppHandle,
    download_url: String,
    asset_name: Option<String>,
) -> GenericResult {
    match updater::download_and_launch_update(&app, &download_url, asset_name.as_deref()).await {
        Ok(()) => GenericResult::ok(),
        Err(e) => GenericResult::err(e),
    }
}

#[tauri::command]
fn window_minimize(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.minimize();
    }
}

#[tauri::command]
fn window_toggle_maximize(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if win.is_maximized().unwrap_or(false) {
            let _ = win.unmaximize();
        } else {
            let _ = win.maximize();
        }
    }
}

#[tauri::command]
fn window_close(app: AppHandle, state: State<'_, AppState>) {
    let settings = storage::load_settings();
    let quitting = state.is_quitting.lock().map(|q| *q).unwrap_or(false);
    if !quitting && settings.minimize_to_tray_on_close && app.tray_by_id("flowdl-tray").is_some() {
        hide_main_window(&app);
        return;
    }
    if let Ok(mut q) = state.is_quitting.lock() {
        *q = true;
    }
    state.registry.kill_all();
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    install_panic_hook();
    storage::migrate_legacy_electron_data();
    platform::cleanup_all_staging();

    let registry = Arc::new(ProcessRegistry::default());
    let is_quitting = Arc::new(Mutex::new(false));
    let reg_for_exit = registry.clone();

    let builder = tauri::Builder::default()
        .manage(AppState {
            registry,
            is_quitting: is_quitting.clone(),
            is_fullscreen: AtomicBool::new(false),
            tray_toggle_item: Mutex::new(None),
            tray_bg_item: Mutex::new(None),
            #[cfg(target_os = "macos")]
            tray_dock_item: Mutex::new(None),
        })
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                use tauri::menu::Submenu;
                let app_menu = Submenu::with_items(
                    app,
                    "FlowDL",
                    true,
                    &[
                        &PredefinedMenuItem::about(app, Some("À propos de FlowDL"), None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::services(app, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::hide(app, None)?,
                        &PredefinedMenuItem::hide_others(app, None)?,
                        &PredefinedMenuItem::show_all(app, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::quit(app, None)?,
                    ],
                )?;
                let edit_menu = Submenu::with_items(
                    app,
                    "Édition",
                    true,
                    &[
                        &PredefinedMenuItem::undo(app, None)?,
                        &PredefinedMenuItem::redo(app, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::cut(app, None)?,
                        &PredefinedMenuItem::copy(app, None)?,
                        &PredefinedMenuItem::paste(app, None)?,
                        &PredefinedMenuItem::select_all(app, None)?,
                    ],
                )?;
                let win_menu = Submenu::with_items(
                    app,
                    "Fenêtre",
                    true,
                    &[
                        &PredefinedMenuItem::minimize(app, None)?,
                        &PredefinedMenuItem::maximize(app, None)?,
                        &PredefinedMenuItem::separator(app)?,
                        &PredefinedMenuItem::fullscreen(app, Some("Plein écran"))?,
                    ],
                )?;
                let menu = Menu::with_items(app, &[&app_menu, &edit_menu, &win_menu])?;
                app.set_menu(menu)?;
            }

            if let Some(cfg) = app.config().app.windows.first() {
                let win_builder = WebviewWindowBuilder::from_config(app.handle(), cfg)?;
                #[cfg(target_os = "macos")]
                let win_builder = win_builder
                    .decorations(true)
                    .title("")
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true)
                    .traffic_light_position(tauri::LogicalPosition::new(18.0, 23.5));
                #[cfg(not(target_os = "macos"))]
                let win_builder = win_builder.decorations(false);
                win_builder.build()?;
            }

            let _ = setup_tray(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                let app = window.app_handle();
                let settings = storage::load_settings();
                let quitting = app
                    .try_state::<AppState>()
                    .and_then(|s| s.is_quitting.lock().ok().map(|q| *q))
                    .unwrap_or(false);
                if !quitting
                    && settings.minimize_to_tray_on_close
                    && app.tray_by_id("flowdl-tray").is_some()
                {
                    api.prevent_close();
                    hide_main_window(app);
                } else if let Some(state) = app.try_state::<AppState>() {
                    state.registry.kill_all();
                }
            }
            WindowEvent::Resized(_) => {
                if let Some(win) = window.app_handle().get_webview_window(window.label()) {
                    check_and_emit_fullscreen(&win);
                    #[cfg(target_os = "macos")]
                    schedule_fullscreen_recheck(win);
                }
            }
            WindowEvent::Moved(_) | WindowEvent::Focused(_) => {
                if let Some(win) = window.app_handle().get_webview_window(window.label()) {
                    check_and_emit_fullscreen(&win);
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_platform,
            is_fullscreen,
            get_platform_label,
            get_app_version,
            get_release_notes,
            get_release_history,
            get_release_notes_since,
            mark_release_notes_seen,
            get_settings,
            save_settings,
            get_history,
            add_history_item,
            remove_history_item,
            clear_history,
            get_default_download_dir,
            select_download_dir,
            get_clipboard_text,
            check_file_exists,
            check_existing_file,
            delete_file,
            open_file,
            show_in_folder,
            rename_file,
            check_binaries,
            download_binaries,
            update_ytdlp,
            get_metadata,
            get_playlist_info,
            get_installed_browsers,
            start_download,
            cancel_download,
            cleanup_task_cache,
            check_app_update,
            notify_update_available,
            download_app_update,
            window_minimize,
            window_toggle_maximize,
            window_close,
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building FlowDL");

    app.run(move |app_handle, event| match event {
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
            reg_for_exit.kill_all();
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => {
            show_main_window(app_handle);
        }
        _ => {
            let _ = app_handle;
        }
    });
}
