//! Commands of the settings for storage and backups (SET-01, SET-06, OFF-05). Folders are chosen
//! in system dialogs; the frontend never hands in a path of its own. Moving and restoring close
//! the workspace and open it again; the frontend reloads afterwards.

use std::path::{Path, PathBuf};

use notiz_core::CoreError;
use notiz_core::backup::{BackupEntry, BackupReason};
use notiz_core::location::{self, LocationKind};
use notiz_core::relocate::copy_closed_workspace;
use notiz_core::settings::{BACKUP_INTERVALS, NetworkSettings, Settings};
use notiz_core::workspace::{MirrorReport, Workspace};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use super::{CommandError, blocking, choose_file, invalid};
use crate::AppState;

/// Folders the app creates inside folders the user picks – never writing straight into them.
/// No colon in them: Windows forbids it in names (the app is shown as "al:turing").
const WORKSPACE_FOLDER: &str = "alturing";
const BACKUP_FOLDER: &str = "alturing-Backups";
/// The backup folder before the rename (D-103); a second place that already has one keeps it.
const OLD_BACKUP_FOLDER: &str = "Blattwerk-Backups";

/// Where the backups of a second place go: the old folder if only that one exists there.
fn backup_folder(second: &Path) -> PathBuf {
    let old = second.join(OLD_BACKUP_FOLDER);
    let new = second.join(BACKUP_FOLDER);
    if !new.exists() && old.is_dir() {
        old
    } else {
        new
    }
}

/// The folder of the backups at the second place, if one is set (the workspace's own folder in
/// there is named after its id).
pub(super) fn second_backup_root(state: &AppState) -> Result<Option<PathBuf>, CommandError> {
    Ok(state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .backup
        .second_location
        .as_deref()
        .map(backup_folder))
}

pub(super) fn failed(message: impl Into<String>) -> CommandError {
    CommandError {
        kind: "other",
        message: message.into(),
    }
}

pub(super) fn lock_error() -> CommandError {
    failed("app state is unavailable")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    workspace_dir: Option<String>,
    default_location: bool,
    location: Option<LocationKind>,
    /// False if the workspace could not be opened (e.g. its folder is not reachable).
    available: bool,
    open_error: Option<String>,
    backup_interval_minutes: u32,
    backup_intervals: Vec<u32>,
    second_location: Option<String>,
    second_location_kind: Option<LocationKind>,
    backup_problem: Option<String>,
    network: NetworkSettings,
    /// The welcome view was answered once (first start).
    welcome_done: bool,
}

pub(super) fn view(state: &AppState) -> Result<SettingsView, CommandError> {
    let settings = state.settings.lock().map_err(|_| lock_error())?.clone();
    let home = state.paths.as_ref().and_then(|paths| paths.home.clone());
    let classify = |path: &Path| location::classify(path, home.as_deref());
    let open_dir = state
        .workspace
        .read()
        .map_err(|_| lock_error())?
        .as_ref()
        .map(|workspace| workspace.dir().to_path_buf());
    let workspace_dir = open_dir.clone().or_else(|| {
        settings
            .workspace_dir
            .clone()
            .or_else(|| state.paths.as_ref().map(crate::AppPaths::default_workspace))
    });
    Ok(SettingsView {
        location: workspace_dir.as_deref().map(classify),
        workspace_dir: workspace_dir.map(|dir| dir.display().to_string()),
        default_location: settings.workspace_dir.is_none(),
        available: open_dir.is_some(),
        open_error: state.open_error.clone(),
        backup_interval_minutes: settings.backup.interval_minutes,
        backup_intervals: BACKUP_INTERVALS.to_vec(),
        second_location_kind: settings.backup.second_location.as_deref().map(classify),
        second_location: settings
            .backup
            .second_location
            .map(|dir| dir.display().to_string()),
        backup_problem: state
            .backup_problem
            .lock()
            .map_err(|_| lock_error())?
            .clone(),
        network: settings.network,
        welcome_done: settings.welcome_done,
    })
}

/// Changes the settings and stores them; nothing changes if storing fails.
pub(super) fn update(
    state: &AppState,
    change: impl FnOnce(&mut Settings),
) -> Result<(), CommandError> {
    try_update(state, |settings| {
        change(settings);
        Ok(())
    })
}

/// Like `update`, for a change that can be refused: then nothing changes either.
pub(super) fn try_update<T>(
    state: &AppState,
    change: impl FnOnce(&mut Settings) -> Result<T, CommandError>,
) -> Result<T, CommandError> {
    let paths = state
        .paths
        .as_ref()
        .ok_or_else(|| failed("no settings folder"))?;
    let mut settings = state.settings.lock().map_err(|_| lock_error())?;
    let mut changed = settings.clone();
    let result = change(&mut changed)?;
    changed.save(&paths.settings)?;
    *settings = changed;
    Ok(result)
}

#[tauri::command]
pub fn get_settings(state: tauri::State<'_, AppState>) -> Result<SettingsView, CommandError> {
    view(&state)
}

#[tauri::command]
pub fn set_backup_interval(
    state: tauri::State<'_, AppState>,
    minutes: u32,
) -> Result<SettingsView, CommandError> {
    if !BACKUP_INTERVALS.contains(&minutes) {
        return Err(invalid("unsupported backup interval"));
    }
    update(&state, |settings| {
        settings.backup.interval_minutes = minutes
    })?;
    view(&state)
}

/// Lets the user pick a second place for backups (external disk, NAS, cloud folder). Backups are
/// closed files, so a sync service may copy them (D-20). `None` if cancelled.
#[tauri::command]
pub async fn choose_second_location(app: AppHandle) -> Result<Option<SettingsView>, CommandError> {
    let Some(folder) = choose_file(&app, |app| app.dialog().file().blocking_pick_folder()).await?
    else {
        return Ok(None);
    };
    let state = app.state::<AppState>();
    update(&state, |settings| {
        settings.backup.second_location = Some(folder)
    })?;
    view(&state).map(Some)
}

/// Stops copying to the second place. What is there stays there.
#[tauri::command]
pub fn clear_second_location(
    state: tauri::State<'_, AppState>,
) -> Result<SettingsView, CommandError> {
    update(&state, |settings| settings.backup.second_location = None)?;
    view(&state)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupView {
    file: String,
    created_at: i64,
    size: u64,
    before_update: bool,
}

impl From<BackupEntry> for BackupView {
    fn from(entry: BackupEntry) -> Self {
        BackupView {
            before_update: entry.reason == BackupReason::PreMigration,
            file: entry.file,
            created_at: entry.created_at,
            size: entry.size,
        }
    }
}

#[tauri::command]
pub async fn list_backups(app: AppHandle) -> Result<Vec<BackupView>, CommandError> {
    blocking(app, |workspace| {
        Ok(workspace
            .backups()?
            .into_iter()
            .map(BackupView::from)
            .collect())
    })
    .await
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupNow {
    /// The new backup, or `None` if nothing changed since the newest one.
    created: Option<BackupView>,
    mirrored: Option<MirrorReport>,
    /// Why the copy to the second place failed; the backup itself is fine then.
    mirror_error: Option<String>,
}

/// Takes a backup if anything changed and copies it to the second place. Used by the timer and by
/// "back up now"; problems are remembered for the settings.
pub fn run_backup(state: &AppState) -> Result<BackupNow, CommandError> {
    let second = state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .backup
        .second_location
        .clone();
    let guard = state.workspace.read().map_err(|_| lock_error())?;
    let Some(workspace) = guard.as_ref() else {
        return Ok(BackupNow::default());
    };
    // The password vault lies next to the database (ENIGMA): its copies are as encrypted as it.
    // A vault that cannot be copied (e.g. a damaged file) is reported, but never stops the
    // backup of the database or its copy to the second place.
    let mut vault_problem: Option<String> = None;
    let mut copy_vault = |root: &Path| {
        if let Err(error) = workspace.backup_vault(root) {
            vault_problem.get_or_insert_with(|| format!("password vault: {error}"));
        }
    };
    let result = (|| -> Result<BackupNow, CoreError> {
        let created = workspace.backup_if_changed()?.map(BackupView::from);
        copy_vault(workspace.dir());
        let mut outcome = BackupNow {
            created,
            ..BackupNow::default()
        };
        if let Some(second) = second {
            let target = backup_folder(&second).join(workspace.workspace_id());
            match workspace.mirror_backups(&target) {
                Ok(report) => {
                    outcome.mirrored = Some(report);
                    copy_vault(&target);
                }
                Err(error) => outcome.mirror_error = Some(error.to_string()),
            }
        }
        Ok(outcome)
    })();
    let problem = match &result {
        Ok(outcome) => outcome.mirror_error.clone().or(vault_problem),
        Err(error) => Some(error.to_string()),
    };
    if let Ok(mut slot) = state.backup_problem.lock() {
        *slot = problem;
    }
    Ok(result?)
}

#[tauri::command]
pub async fn backup_now(app: AppHandle) -> Result<BackupNow, CommandError> {
    tauri::async_runtime::spawn_blocking(move || run_backup(&app.state::<AppState>()))
        .await
        .map_err(|_| failed("background task failed"))?
}

/// Test restore (SET-06): the backup is complete, unchanged and opens as a database.
#[tauri::command]
pub async fn verify_backup(app: AppHandle, file: String) -> Result<BackupView, CommandError> {
    blocking(app, move |workspace| {
        Ok(workspace.verify_backup(&file)?.into())
    })
    .await
}

/// Runs `action` with the workspace closed, then opens the folder it returns (or the old one if
/// the action failed) again. Returns the action's result.
fn with_workspace_closed<T>(
    state: &AppState,
    action: impl FnOnce(&Workspace) -> Result<(), CoreError>,
    after_close: impl FnOnce(&Path) -> Result<(T, PathBuf), CommandError>,
) -> Result<T, CommandError> {
    let paths = state
        .paths
        .clone()
        .ok_or_else(|| failed("no data folder"))?;
    let mut guard = state.workspace.write().map_err(|_| lock_error())?;
    let workspace = guard
        .take()
        .ok_or_else(|| failed("the workspace is not open"))?;
    let folder = workspace.dir().to_path_buf();
    if let Err(error) = action(&workspace) {
        *guard = Some(workspace);
        return Err(error.into());
    }
    workspace.close()?;
    let (result, open_dir) = match after_close(&folder) {
        Ok(done) => (Ok(done.0), done.1),
        Err(error) => (Err(error), folder.clone()),
    };
    match Workspace::open(&open_dir, &paths.journal()) {
        Ok(reopened) => *guard = Some(reopened),
        Err(error) => {
            return Err(failed(format!(
                "the workspace could not be opened again: {error}"
            )));
        }
    }
    result
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    /// Copy of the database as it was right before the restore.
    safety_copy: String,
}

/// Replaces the workspace with a backup (OFF-05). The current state becomes a backup of its own
/// first (so it is in the list) and is also copied to `recovered/`.
#[tauri::command]
pub async fn restore_backup(app: AppHandle, file: String) -> Result<RestoreResult, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        with_workspace_closed(
            &state,
            |workspace| workspace.backup_if_changed().map(|_| ()),
            |folder| {
                let safety = Workspace::restore_backup(folder, &file)?;
                Ok((
                    RestoreResult {
                        safety_copy: safety.display().to_string(),
                    },
                    folder.to_path_buf(),
                ))
            },
        )
    })
    .await
    .map_err(|_| failed("background task failed"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocationCheck {
    path: String,
    location: LocationKind,
    /// Why the folder cannot be used (`notEmpty`, `insideWorkspace`), or `None` if it can.
    problem: Option<&'static str>,
}

/// Lets the user pick where the workspace should move to and checks the place; a usable place is
/// remembered for `move_workspace`. The workspace goes into a new folder inside the chosen one.
#[tauri::command]
pub async fn choose_workspace_location(
    app: AppHandle,
) -> Result<Option<LocationCheck>, CommandError> {
    let Some(chosen) = choose_file(&app, |app| app.dialog().file().blocking_pick_folder()).await?
    else {
        return Ok(None);
    };
    let state = app.state::<AppState>();
    let target = chosen.join(WORKSPACE_FOLDER);
    let current = state
        .workspace
        .read()
        .map_err(|_| lock_error())?
        .as_ref()
        .map(|workspace| workspace.dir().to_path_buf())
        .ok_or_else(|| failed("the workspace is not open"))?;
    let problem = if target.starts_with(&current) || current.starts_with(&target) {
        Some("insideWorkspace")
    } else if target.exists()
        && std::fs::read_dir(&target).map_or(true, |mut entries| entries.next().is_some())
    {
        Some("notEmpty")
    } else {
        None
    };
    let home = state.paths.as_ref().and_then(|paths| paths.home.clone());
    *state.pending_move.lock().map_err(|_| lock_error())? =
        problem.is_none().then(|| target.clone());
    Ok(Some(LocationCheck {
        location: location::classify(&target, home.as_deref()),
        path: target.display().to_string(),
        problem,
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveResult {
    old_dir: String,
    new_dir: String,
}

/// Moves the workspace to the place checked last (SET-01): closes it, copies every file and checks
/// it, opens the copy and only then stores the new place. The old folder stays untouched; if any
/// step fails, the workspace opens at the old place again and the settings are unchanged.
#[tauri::command]
pub async fn move_workspace(app: AppHandle) -> Result<MoveResult, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let paths = state
            .paths
            .clone()
            .ok_or_else(|| failed("no data folder"))?;
        let target = state
            .pending_move
            .lock()
            .map_err(|_| lock_error())?
            .take()
            .ok_or_else(|| invalid("choose the new place first"))?;
        let mut guard = state.workspace.write().map_err(|_| lock_error())?;
        let workspace = guard
            .take()
            .ok_or_else(|| failed("the workspace is not open"))?;
        let folder = workspace.dir().to_path_buf();
        workspace.close()?;
        let back_to_old = |guard: &mut Option<Workspace>, error: CommandError| {
            match Workspace::open(&folder, &paths.journal()) {
                Ok(old) => *guard = Some(old),
                Err(reopen) => {
                    return failed(format!(
                        "{}; the workspace could not be opened again: {reopen}",
                        error.message
                    ));
                }
            }
            error
        };
        if let Err(error) = copy_closed_workspace(&folder, &target) {
            return Err(back_to_old(&mut guard, error.into()));
        }
        let moved = match Workspace::open(&target, &paths.journal()) {
            Ok(moved) => moved,
            Err(error) => return Err(back_to_old(&mut guard, error.into())),
        };
        if let Err(error) = update(&state, |settings| {
            settings.workspace_dir = Some(target.clone());
        }) {
            if let Err(close) = moved.close() {
                eprintln!("closing the copy failed: {close}");
            }
            return Err(back_to_old(&mut guard, error));
        }
        *guard = Some(moved);
        Ok(MoveResult {
            old_dir: folder.display().to_string(),
            new_dir: target.display().to_string(),
        })
    })
    .await
    .map_err(|_| failed("background task failed"))?
}

/// Goes back to the default place if the chosen one is not reachable; takes effect after a
/// restart. Only while no workspace is open, so no open workspace is ever swapped out.
#[tauri::command]
pub fn use_default_location(
    state: tauri::State<'_, AppState>,
) -> Result<SettingsView, CommandError> {
    if state.workspace.read().map_err(|_| lock_error())?.is_some() {
        return Err(invalid("the workspace is open; move it instead"));
    }
    update(&state, |settings| settings.workspace_dir = None)?;
    view(&state)
}

/// Shows a folder in the file manager: `workspace`, `backups` or `secondLocation`.
#[tauri::command]
pub fn reveal_folder(app: AppHandle, which: String) -> Result<(), CommandError> {
    let state = app.state::<AppState>();
    let folder = match which.as_str() {
        "secondLocation" => state
            .settings
            .lock()
            .map_err(|_| lock_error())?
            .backup
            .second_location
            .clone(),
        "workspace" | "backups" => state
            .workspace
            .read()
            .map_err(|_| lock_error())?
            .as_ref()
            .map(|workspace| {
                let dir = workspace.dir().to_path_buf();
                if which == "backups" {
                    dir.join("backups")
                } else {
                    dir
                }
            }),
        _ => return Err(invalid("unknown folder")),
    }
    .ok_or_else(|| failed("the folder is not set"))?;
    app.opener()
        .reveal_item_in_dir(&folder)
        .map_err(|error| failed(error.to_string()))
}
