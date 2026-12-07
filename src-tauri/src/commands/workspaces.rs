//! Several workspaces (NAV-25, M5-5): list, create, open and switch. Switching backs up and closes
//! the open workspace, opens the other one and only then stores it as the current one; if anything
//! fails, the previous workspace opens again. The frontend reloads after a switch.

use std::path::{Path, PathBuf};

use notiz_core::export::file_name;
use notiz_core::profile::ProfileLook;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use super::storage::{failed, lock_error, try_update, update};
use super::{CommandError, choose_file, invalid};
use crate::AppState;

pub(super) const MAX_NAME_CHARS: usize = 100;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceEntry {
    path: String,
    name: String,
    current: bool,
    /// False if its folder is not reachable right now (e.g. an external drive).
    available: bool,
}

fn folder_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string())
}

pub(super) fn is_workspace(path: &Path) -> bool {
    path.join(DATABASE_FILE).is_file()
}

/// The workspace a deep link names (D-107): the open one or one opened on this device before,
/// found by its id without opening it. `None` if none has this id.
#[tauri::command]
pub async fn find_workspace(
    app: AppHandle,
    id: String,
) -> Result<Option<WorkspaceEntry>, CommandError> {
    on_blocking(app, move |state| {
        let entries = list_workspaces_of(state)?;
        Ok(entries.into_iter().find(|entry| {
            entry.available
                && notiz_core::db::workspace_id_of(&Path::new(&entry.path).join(DATABASE_FILE))
                    .ok()
                    .flatten()
                    .is_some_and(|found| found == id)
        }))
    })
    .await
}

/// The open workspace first, then the others opened on this device, newest first.
#[tauri::command]
pub fn list_workspaces(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<WorkspaceEntry>, CommandError> {
    list_workspaces_of(&state)
}

fn list_workspaces_of(state: &AppState) -> Result<Vec<WorkspaceEntry>, CommandError> {
    let current = state
        .workspace
        .read()
        .map_err(|_| lock_error())?
        .as_ref()
        .map(|workspace| {
            let dir = workspace.dir().to_path_buf();
            let name = workspace
                .name()
                .ok()
                .flatten()
                .unwrap_or_else(|| folder_name(&dir));
            (dir, name)
        });
    let known = state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .workspaces
        .clone();
    let mut entries = Vec::new();
    if let Some((dir, name)) = &current {
        entries.push(WorkspaceEntry {
            path: dir.display().to_string(),
            name: name.clone(),
            current: true,
            available: true,
        });
    }
    for workspace in known {
        if current
            .as_ref()
            .is_some_and(|(dir, _)| *dir == workspace.path)
        {
            continue;
        }
        entries.push(WorkspaceEntry {
            available: is_workspace(&workspace.path),
            path: workspace.path.display().to_string(),
            name: workspace.name,
            current: false,
        });
    }
    Ok(entries)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchResult {
    path: String,
    name: String,
}

/// What a switch does to the profiles besides opening the workspace (D-136).
pub(super) enum ProfileStep {
    /// The workspace belongs to the active profile.
    Keep,
    /// The profile with this id becomes active; the workspace opened is its own.
    Activate(String),
    /// A new profile with this id becomes active; it starts with the new workspace opened.
    Add(String, ProfileLook),
}

/// Closes the open workspace (after a backup) and opens `target`; `new_name` names a new one. The
/// profile changes only together with the settings that store the new workspace.
pub(super) fn switch_to(
    state: &AppState,
    target: PathBuf,
    new_name: Option<String>,
    step: ProfileStep,
) -> Result<SwitchResult, CommandError> {
    let paths = state
        .paths
        .clone()
        .ok_or_else(|| failed("no data folder"))?;
    let mut guard = state.workspace.write().map_err(|_| lock_error())?;
    let previous = guard.take();
    let mut remembered: Option<(PathBuf, String)> = None;
    if let Some(old) = previous {
        let dir = old.dir().to_path_buf();
        let name = old
            .name()
            .ok()
            .flatten()
            .unwrap_or_else(|| folder_name(&dir));
        // Best effort: the data is saved either way; a backup is extra safety before leaving.
        if let Err(error) = old.backup_if_changed() {
            eprintln!("backup before switching failed: {error}");
        }
        old.close()?;
        remembered = Some((dir, name));
    }
    let back_to_previous = |guard: &mut Option<Workspace>, error: CommandError| {
        if let Some((dir, _)) = &remembered {
            match Workspace::open(dir, &paths.journal()) {
                Ok(old) => *guard = Some(old),
                Err(reopen) => {
                    return failed(format!(
                        "{}; the previous workspace could not be opened again: {reopen}",
                        error.message
                    ));
                }
            }
        }
        error
    };
    let opened = match Workspace::open(&target, &paths.journal()) {
        Ok(opened) => opened,
        Err(error) => return Err(back_to_previous(&mut guard, error.into())),
    };
    let named = new_name
        .as_deref()
        .map_or(Ok(false), |name| opened.init_meta(name));
    if let Err(error) = named {
        let _ = opened.close();
        return Err(back_to_previous(&mut guard, error.into()));
    }
    let name = opened
        .name()
        .ok()
        .flatten()
        .or(new_name)
        .unwrap_or_else(|| folder_name(&target));
    let default = target == paths.default_workspace();
    let stored = try_update(state, |settings| {
        // The workspace left goes into the list of the profile it belongs to, before that list is
        // put away with its profile.
        if let Some((dir, old_name)) = &remembered {
            settings.remember_workspace(dir, old_name);
        }
        match step {
            ProfileStep::Keep => {}
            ProfileStep::Activate(id) => settings.activate_profile(&id)?,
            ProfileStep::Add(id, look) => {
                settings.add_profile(id.clone(), look, target.clone());
                settings.activate_profile(&id)?;
            }
        }
        settings.remember_workspace(&target, &name);
        settings.workspace_dir = (!default).then(|| target.clone());
        Ok(())
    });
    if let Err(error) = stored {
        let _ = opened.close();
        return Err(back_to_previous(&mut guard, error));
    }
    *guard = Some(opened);
    Ok(SwitchResult {
        path: target.display().to_string(),
        name,
    })
}

pub(super) async fn on_blocking<T: Send + 'static>(
    app: AppHandle,
    action: impl FnOnce(&AppState) -> Result<T, CommandError> + Send + 'static,
) -> Result<T, CommandError> {
    tauri::async_runtime::spawn_blocking(move || action(&app.state::<AppState>()))
        .await
        .map_err(|_| failed("background task failed"))?
}

/// A new, empty workspace named `name` in a folder the user picks: the app creates a folder with
/// that name inside it. `None` if cancelled.
#[tauri::command]
pub async fn create_workspace(
    app: AppHandle,
    name: String,
) -> Result<Option<SwitchResult>, CommandError> {
    let name: String = name.trim().chars().take(MAX_NAME_CHARS).collect();
    if name.is_empty() {
        return Err(invalid("a workspace needs a name"));
    }
    let Some(parent) = choose_file(&app, |app| app.dialog().file().blocking_pick_folder()).await?
    else {
        return Ok(None);
    };
    let target = parent.join(file_name(&name, "Arbeitsbereich"));
    let occupied = target.exists()
        && std::fs::read_dir(&target).map_or(true, |mut entries| entries.next().is_some());
    if occupied {
        return Err(failed(format!(
            "{} exists already and is not empty",
            target.display()
        )));
    }
    on_blocking(app, move |state| {
        switch_to(state, target, Some(name), ProfileStep::Keep).map(Some)
    })
    .await
}

/// Opens a workspace from a folder the user picks: the folder itself or its "alturing" folder (or
/// "Blattwerk", the name before D-103) must hold one. A folder without a workspace is refused, never turned into a new one.
#[tauri::command]
pub async fn open_workspace_folder(app: AppHandle) -> Result<Option<SwitchResult>, CommandError> {
    let Some(folder) = choose_file(&app, |app| app.dialog().file().blocking_pick_folder()).await?
    else {
        return Ok(None);
    };
    let target = [
        folder.clone(),
        folder.join("alturing"),
        folder.join("Blattwerk"),
    ]
    .into_iter()
    .find(|candidate| is_workspace(candidate))
    .ok_or_else(|| failed(format!("there is no workspace in {}", folder.display())))?;
    on_blocking(app, move |state| {
        switch_to(state, target, None, ProfileStep::Keep).map(Some)
    })
    .await
}

/// Switches to a workspace opened on this device before.
#[tauri::command]
pub async fn switch_workspace(app: AppHandle, path: String) -> Result<SwitchResult, CommandError> {
    on_blocking(app, move |state| {
        let target = PathBuf::from(&path);
        let known = state
            .settings
            .lock()
            .map_err(|_| lock_error())?
            .workspaces
            .iter()
            .any(|workspace| workspace.path == target);
        // Only places this device knows; the frontend cannot name any other folder.
        if !known {
            return Err(invalid("unknown workspace"));
        }
        if !is_workspace(&target) {
            return Err(failed(format!("{path} is not reachable right now")));
        }
        switch_to(state, target, None, ProfileStep::Keep)
    })
    .await
}

/// The welcome view was answered; it does not come back.
#[tauri::command]
pub fn finish_welcome(state: tauri::State<'_, AppState>) -> Result<(), CommandError> {
    update(&state, |settings| settings.welcome_done = true)
}
