//! Tauri shell: windows, menus and IPC commands. All logic lives in `notiz-core` (D-12).

mod commands;
mod external;

use std::path::PathBuf;
use std::sync::{Mutex, RwLock};
use std::time::{Duration, Instant};

use notiz_core::settings::Settings;
use notiz_core::workspace::Workspace;
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

/// Shared state of the running app. Commands take the read lock (they run in parallel; the
/// workspace synchronizes internally); closing at exit, moving and restoring take the write lock.
/// `workspace` is `None` if opening failed; commands then report `open_error` instead of crashing.
pub struct AppState {
    workspace: RwLock<Option<Workspace>>,
    open_error: Option<String>,
    close: Mutex<CloseGuard>,
    /// Where settings, the journal and the default workspace live; `None` if not determinable.
    paths: Option<AppPaths>,
    settings: Mutex<Settings>,
    /// Folder checked by `choose_workspace_location`, waiting for `move_workspace`.
    pending_move: Mutex<Option<PathBuf>>,
    /// Why the last automatic backup or its copy to the second place failed, if it did.
    backup_problem: Mutex<Option<String>>,
}

/// The app id before the rename to al:turing (M22-2, D-103): its folders are copied over once.
const OLD_APP_ID: &str = "de.blattwerk.desktop";

/// Folders of this app on this device.
#[derive(Clone)]
pub struct AppPaths {
    data: PathBuf,
    /// Copies that can be made again at any time (macOS: ~/Library/Caches, D-35).
    cache: PathBuf,
    settings: PathBuf,
    home: Option<PathBuf>,
    /// Folders of the old app id and the new folders they are copied to (none in development).
    legacy: Vec<(PathBuf, PathBuf)>,
}

impl AppPaths {
    /// The journal lives outside every workspace folder (ARCHITECTURE §5.3).
    fn journal(&self) -> PathBuf {
        self.data.join("journal")
    }

    fn default_workspace(&self) -> PathBuf {
        self.data.join("workspaces").join("default")
    }

    /// The first workspace of a profile made later (D-136), next to the default one.
    fn profile_workspace(&self, id: &str) -> PathBuf {
        self.data.join("workspaces").join(id)
    }

    /// Read-only copies of attachments opened with other apps (D-65).
    fn opened(&self) -> PathBuf {
        self.cache.join("opened")
    }

    /// Smaller copies of large photos for display (D-66).
    fn previews(&self) -> PathBuf {
        self.cache.join("previews")
    }

    /// What each kept backup refers to, read once per backup (D-67).
    fn backup_refs(&self) -> PathBuf {
        self.cache.join("backup-refs")
    }

    /// The app's copies of calendar files (M19-5): data, not cache, since originals may be gone.
    fn calendars(&self) -> PathBuf {
        self.data.join("calendars")
    }
}

/// BH-SAVE-06: once the frontend has registered, closing waits until it confirms that every change
/// is written. Without a registered frontend (e.g. it failed to load) the app closes normally.
#[derive(Default)]
pub struct CloseGuard {
    registered: bool,
    confirmed: bool,
}

/// True if a close or quit request must first be confirmed by the frontend.
fn must_ask_frontend(handle: &tauri::AppHandle) -> bool {
    handle
        .try_state::<AppState>()
        .and_then(|state| {
            state
                .close
                .lock()
                .ok()
                .map(|guard| guard.registered && !guard.confirmed)
        })
        .unwrap_or(false)
}

fn ask_frontend_to_close(handle: &tauri::AppHandle) {
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.emit("close-requested", ());
    }
}

/// Folders for workspaces, the journal and settings. Debug builds honour NOTIZ_DATA_DIR so
/// development and test runs keep everything inside the project instead of the user's folders.
fn app_paths(app: &tauri::App) -> Option<AppPaths> {
    let home = app.path().home_dir().ok();
    if cfg!(debug_assertions)
        && let Ok(dir) = std::env::var("NOTIZ_DATA_DIR")
    {
        let data = PathBuf::from(dir);
        return Some(AppPaths {
            settings: data.join("settings.json"),
            cache: data.join("cache"),
            data,
            home,
            legacy: Vec::new(),
        });
    }
    let data = app.path().app_data_dir().ok()?;
    let config = app.path().app_config_dir().ok()?;
    // Data and settings share one folder on macOS and Windows, not on Linux.
    let mut legacy = Vec::new();
    for dir in [&data, &config] {
        if let Some(parent) = dir.parent() {
            let pair = (parent.join(OLD_APP_ID), dir.clone());
            if !legacy.contains(&pair) {
                legacy.push(pair);
            }
        }
    }
    Some(AppPaths {
        cache: app.path().app_cache_dir().ok()?,
        settings: config.join("settings.json"),
        data,
        home,
        legacy,
    })
}

/// Copies the folders of the old app id once (D-103) and points stored paths at the new ones.
/// On failure nothing is opened: an empty new workspace would hide the data still in the old one.
fn adopt_old_app_folders(paths: &AppPaths) -> Result<(), String> {
    for (old, new) in &paths.legacy {
        notiz_core::app_folder::adopt_old_folder(old, new).map_err(|error| {
            format!(
                "the data in {} could not be copied to {}: {error}; the old folder is unchanged",
                old.display(),
                new.display()
            )
        })?;
    }
    // On every start, not only right after a copy: a start that stopped between copying and saving
    // the settings would otherwise keep pointing into the old folders. Paths already moved stay.
    if paths.legacy.is_empty() || !paths.settings.is_file() {
        return Ok(());
    }
    let mut settings = Settings::load(&paths.settings).map_err(|error| error.to_string())?;
    let mut changed = false;
    for (old, new) in &paths.legacy {
        changed |= settings.rebase(old, new);
    }
    if changed {
        settings
            .save(&paths.settings)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn open_workspace(app: &tauri::App) -> AppState {
    let paths = app_paths(app);
    let state =
        |workspace: Option<Workspace>, error: Option<String>, settings: Settings| AppState {
            workspace: RwLock::new(workspace),
            open_error: error,
            close: Mutex::default(),
            paths: paths.clone(),
            settings: Mutex::new(settings),
            pending_move: Mutex::new(None),
            backup_problem: Mutex::new(None),
        };
    let Some(paths) = paths.clone() else {
        return state(
            None,
            Some("no application data folder".into()),
            Settings::default(),
        );
    };
    if let Err(error) = adopt_old_app_folders(&paths) {
        return state(None, Some(error), Settings::default());
    }
    // Damaged settings are reported instead of falling back to another (empty) workspace.
    let mut settings = match Settings::load(&paths.settings) {
        Ok(settings) => settings,
        Err(error) => return state(None, Some(error.to_string()), Settings::default()),
    };
    // The first start with profiles (D-136) gives the device its first one, holding the workspaces
    // it knows; nothing else changes. If storing fails, the next change of a setting stores it.
    if settings.ensure_profile(notiz_core::update_log::new_id)
        && let Err(error) = settings.save(&paths.settings)
    {
        eprintln!("the first profile could not be stored yet: {error}");
    }
    let folder = settings
        .workspace_dir
        .clone()
        .unwrap_or_else(|| paths.default_workspace());
    // A chosen folder that is gone (external drive not connected) must not quietly become a new,
    // empty workspace: the data is still there, just not reachable right now.
    if settings.workspace_dir.is_some() && !folder.is_dir() {
        let error = format!(
            "the workspace folder {} is not available (is an external drive not connected?); nothing was changed",
            folder.display()
        );
        return state(None, Some(error), settings);
    }
    match Workspace::open(&folder, &paths.journal()) {
        Ok(workspace) => state(Some(workspace), None, settings),
        Err(error) => state(None, Some(error.to_string()), settings),
    }
}

/// Automatic backups (OFF-05, ARCHITECTURE §5.1): every `interval` minutes if anything changed,
/// with a copy to the second place if one is set. Checks twice a minute whether one is due.
fn start_backup_timer(handle: tauri::AppHandle) {
    let spawned = std::thread::Builder::new()
        .name("backup-timer".into())
        .spawn(move || {
            let mut last = Instant::now();
            loop {
                std::thread::sleep(Duration::from_secs(30));
                let Some(state) = handle.try_state::<AppState>() else {
                    continue;
                };
                let minutes = state
                    .settings
                    .lock()
                    .map(|settings| settings.backup.interval_minutes)
                    .unwrap_or(60);
                if last.elapsed() < Duration::from_secs(u64::from(minutes) * 60) {
                    continue;
                }
                last = Instant::now();
                let _ = commands::storage::run_backup(&state);
            }
        });
    if let Err(error) = spawned {
        eprintln!("automatic backups are off: {error}");
    }
}

/// Brings the main window into view: shown, no longer minimized, in front. A second launch does
/// this, on Windows also when the window sits minimized in the taskbar.
fn bring_to_front(handle: &tauri::AppHandle) {
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Shows the main window if it is still hidden, without bringing it to the front.
fn show_if_hidden(handle: &tauri::AppHandle) {
    if let Some(window) = handle.get_webview_window("main")
        && window.is_visible().is_ok_and(|visible| !visible)
    {
        let _ = window.show();
    }
}

/// Whether the main window is set to open hidden (on Windows: tauri.windows.conf.json, D-146).
fn opens_hidden(handle: &tauri::AppHandle) -> bool {
    handle
        .config()
        .app
        .windows
        .iter()
        .any(|window| window.label == "main" && !window.visible)
}

/// A window that opens hidden shows once the app has drawn (D-146). Should the app never get that
/// far, it shows after a few seconds all the same. A window that opens visible is left alone, so a
/// window minimized or hidden right after the start stays that way.
fn show_window_later(handle: tauri::AppHandle) {
    if !opens_hidden(&handle) {
        return;
    }
    let fallback = handle.clone();
    let spawned = std::thread::Builder::new()
        .name("show-window".into())
        .spawn(move || {
            std::thread::sleep(Duration::from_secs(4));
            show_if_hidden(&handle);
        });
    if spawned.is_err() {
        show_if_hidden(&fallback);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    commands::mark_process_start();
    let app = tauri::Builder::default()
        // A second launch focuses the running window instead of opening the workspace twice.
        // Must come first; with its deep-link feature it hands links opened while the app runs to
        // the deep-link plugin below (D-107).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            bring_to_front(app);
        }))
        // Deep links `alturing://…` (NAV-23): registered with the system by the installed package
        // only; development builds register nothing. Used from Rust only, no frontend permissions.
        .plugin(tauri_plugin_deep_link::init())
        // Links open in the system browser only through `open_external`; the frontend gets no
        // opener permissions of its own, and the webview may not navigate away from the app.
        .plugin(tauri_plugin_opener::init())
        // Used only from Rust (save dialog for the rescue file); no frontend permissions.
        .plugin(tauri_plugin_dialog::init())
        .plugin(external::navigation_guard())
        // Images straight from the attachment store, loaded by the webview when shown (D-66).
        .register_asynchronous_uri_scheme_protocol(
            commands::files::SCHEME,
            |context, request, responder| {
                let app = context.app_handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    responder.respond(commands::files::serve(&app, &request));
                });
            },
        )
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && must_ask_frontend(window.app_handle())
            {
                api.prevent_close();
                ask_frontend_to_close(window.app_handle());
            }
        })
        .setup(|app| {
            let state = open_workspace(app);
            app.manage(state);
            app.manage(commands::upload::Uploads::default());
            app.manage(commands::collections::PendingCsv::default());
            app.manage(commands::import::RunningImport::default());
            app.manage(commands::enigma::VaultState::default());
            app.manage(commands::mail::MailState::default());
            app.manage(commands::links::DeepLinks::default());
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    commands::links::accept(&handle, event.urls().iter().map(ToString::to_string));
                });
                // Started by a link: it is there before anyone listens.
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    commands::links::accept(app.handle(), urls.iter().map(ToString::to_string));
                }
            }
            show_window_later(app.handle().clone());
            commands::enigma::start_idle_watch(app.handle().clone());
            start_backup_timer(app.handle().clone());
            commands::outside::start_watch(app.handle().clone());
            commands::integrity::start_watch(app.handle().clone());
            commands::cleanup::start(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::integrity::take_startup_notice,
            commands::files::attachment_details,
            commands::collections::create_records,
            commands::collections::create_record_template,
            commands::collections::copy_record,
            commands::collections::copy_records_into,
            commands::collections::record_templates,
            commands::collections::set_record_title,
            commands::collections::set_record_cover,
            commands::collections::trash_records,
            commands::collections::query_view,
            commands::collections::record_position,
            commands::collections::summarize_column,
            commands::collections::set_record_value,
            commands::collections::type_change_preview,
            commands::collections::refresh_collection,
            commands::collections::record_info,
            commands::collections::find_records,
            commands::collections::trashed_records,
            commands::collections::delete_records_forever,
            commands::collections::csv_pick,
            commands::collections::csv_import,
            commands::collections::csv_export,
            commands::upload::upload_begin,
            commands::upload::upload_chunk,
            commands::upload::upload_finish,
            commands::upload::upload_abort,
            commands::cleanup::unused_attachments,
            commands::cleanup::scan_attachments,
            commands::cleanup::delete_unused_attachments,
            commands::cleanup::check_inventory,
            commands::files::open_attachment,
            commands::files::reveal_attachment,
            commands::workspace_info,
            commands::create_doc,
            commands::append_update,
            commands::load_doc,
            commands::put_attachment,
            commands::load_attachment,
            commands::open_external,
            commands::backup_status,
            commands::search,
            commands::backlinks,
            commands::calendar_items,
            commands::recently_edited,
            commands::marker_places,
            commands::calendars::calendar_sources,
            commands::calendars::add_calendar_file,
            commands::calendars::read_calendar_again,
            commands::calendars::remove_calendar,
            commands::calendars::external_events,
            commands::list_versions,
            commands::load_version,
            commands::create_version,
            commands::version_point,
            commands::export_workspace,
            commands::import_workspace,
            commands::import::import_start,
            commands::import::import_cancel,
            commands::export_markdown,
            commands::export_html,
            commands::storage::get_settings,
            commands::storage::set_backup_interval,
            commands::storage::choose_second_location,
            commands::storage::clear_second_location,
            commands::storage::list_backups,
            commands::storage::backup_now,
            commands::storage::verify_backup,
            commands::storage::restore_backup,
            commands::storage::choose_workspace_location,
            commands::storage::move_workspace,
            commands::storage::use_default_location,
            commands::storage::reveal_folder,
            commands::workspaces::list_workspaces,
            commands::workspaces::find_workspace,
            commands::links::take_deep_links,
            commands::workspaces::create_workspace,
            commands::workspaces::open_workspace_folder,
            commands::workspaces::switch_workspace,
            commands::workspaces::finish_welcome,
            commands::profiles::list_profiles,
            commands::profiles::create_profile,
            commands::profiles::update_profile,
            commands::profiles::remove_profile,
            commands::profiles::switch_profile,
            commands::enigma::enigma_status,
            commands::enigma::enigma_touch,
            commands::enigma::enigma_create,
            commands::enigma::enigma_unlock,
            commands::enigma::enigma_lock,
            commands::enigma::enigma_entries,
            commands::enigma::enigma_entry,
            commands::enigma::enigma_reveal,
            commands::enigma::enigma_save_entry,
            commands::enigma::enigma_trash,
            commands::enigma::enigma_purge,
            commands::enigma::enigma_totp,
            commands::enigma::enigma_copy,
            commands::enigma::enigma_generate,
            commands::enigma::enigma_strength,
            commands::enigma::enigma_set_settings,
            commands::enigma::enigma_change_password,
            commands::enigma::enigma_export,
            commands::enigma::enigma_import_csv,
            commands::enigma::enigma_pick_vault,
            commands::enigma::enigma_import_vault,
            commands::mail::mail_accounts,
            commands::mail::mail_save_account,
            commands::mail::mail_remove_account,
            commands::mail::mail_folders,
            commands::mail::mail_sync,
            commands::mail::mail_list,
            commands::mail::mail_search,
            commands::mail::mail_message,
            commands::mail::mail_set_flag,
            commands::mail::mail_move,
            commands::mail::mail_delete,
            commands::mail::mail_delete_forever,
            commands::mail::mail_load_older,
            commands::mail::mail_save_attachment,
            commands::mail::mail_open_attachment,
            commands::mail::mail_pick_files,
            commands::mail::mail_send,
            commands::mail::mail_save_draft,
            commands::mail::mail_drafts,
            commands::mail::mail_delete_draft,
            commands::save_rescue_file,
            commands::save_shortcuts_file,
            commands::open_shortcuts_file,
            commands::register_close_guard,
            commands::confirm_close,
            commands::selftest_scenario,
            commands::selftest_mark,
            commands::selftest_report
        ])
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(error) => {
            eprintln!("error while starting the application: {error}");
            std::process::exit(1);
        }
    };
    app.run(|handle, event| match event {
        // Cmd+Q / quit from the menu: same confirmation as closing the window.
        RunEvent::ExitRequested { api, .. } if must_ask_frontend(handle) => {
            api.prevent_exit();
            ask_frontend_to_close(handle);
        }
        RunEvent::Exit => {
            // A password copied from ENIGMA does not outlive the app in the clipboard.
            commands::enigma::clear_clipboard(handle);
            close_workspace(handle);
        }
        _ => {}
    });
}

/// Backs up if anything changed, then waits for all queued writes and closes the database.
/// The frontend has already flushed its queues at this point (close guard).
fn close_workspace(handle: &tauri::AppHandle) {
    let Some(state) = handle.try_state::<AppState>() else {
        return;
    };
    let Ok(mut guard) = state.workspace.write() else {
        return;
    };
    if let Some(workspace) = guard.take() {
        if let Err(error) = workspace.backup_if_changed() {
            eprintln!("backup on quit failed: {error}");
        }
        if let Err(error) = workspace.close() {
            eprintln!("error while closing the workspace: {error}");
        }
    }
}
