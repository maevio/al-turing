//! Profiles (D-136): the people who use the app on this device. Changing the profile is a switch of
//! the workspace (`workspaces::switch_to`): a profile becomes the active one only together with its
//! workspace, so a failure leaves everything as it was. The frontend reloads after a change.

use notiz_core::profile::ProfileLook;
use notiz_core::update_log::new_id;
use serde::Serialize;
use tauri::AppHandle;

use super::storage::{failed, lock_error, try_update};
use super::workspaces::{
    MAX_NAME_CHARS, ProfileStep, SwitchResult, is_workspace, on_blocking, switch_to,
};
use super::{CommandError, invalid};
use crate::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileEntry {
    id: String,
    name: String,
    picture: Option<String>,
    color: Option<String>,
    active: bool,
}

/// The profiles of this device in the order they were made. Empty only while the settings cannot
/// be read: profiles are not offered then.
#[tauri::command]
pub fn list_profiles(state: tauri::State<'_, AppState>) -> Result<Vec<ProfileEntry>, CommandError> {
    let settings = state.settings.lock().map_err(|_| lock_error())?;
    Ok(settings
        .profiles
        .iter()
        .map(|profile| ProfileEntry {
            active: settings.profile.as_deref() == Some(profile.id.as_str()),
            id: profile.id.clone(),
            name: profile.name.clone(),
            picture: profile.picture.clone(),
            color: profile.color.clone(),
        })
        .collect())
}

/// Refuses changes while there are no profiles: the settings of this device could not be read,
/// and storing anything now would overwrite them.
fn ensure_profiles(state: &AppState) -> Result<(), CommandError> {
    let known = state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .profile
        .is_some();
    if known {
        Ok(())
    } else {
        Err(failed(
            "profiles are not available while the settings cannot be read",
        ))
    }
}

/// A new profile that starts with a new, empty workspace named `workspace_name` in the app's data
/// folder, and becomes the active one.
#[tauri::command]
pub async fn create_profile(
    app: AppHandle,
    look: ProfileLook,
    workspace_name: String,
) -> Result<SwitchResult, CommandError> {
    let look = look.checked()?;
    if look.name.is_empty() {
        return Err(invalid("a new profile needs a name"));
    }
    let workspace_name: String = workspace_name.trim().chars().take(MAX_NAME_CHARS).collect();
    if workspace_name.is_empty() {
        return Err(invalid("a workspace needs a name"));
    }
    on_blocking(app, move |state| {
        ensure_profiles(state)?;
        let paths = state
            .paths
            .clone()
            .ok_or_else(|| failed("no data folder"))?;
        let id = new_id();
        let target = paths.profile_workspace(&id);
        switch_to(
            state,
            target,
            Some(workspace_name),
            ProfileStep::Add(id, look),
        )
    })
    .await
}

/// Changes the name, picture or color of a profile.
#[tauri::command]
pub fn update_profile(
    state: tauri::State<'_, AppState>,
    id: String,
    look: ProfileLook,
) -> Result<(), CommandError> {
    let look = look.checked()?;
    ensure_profiles(&state)?;
    try_update(&state, |settings| Ok(settings.set_profile_look(&id, look)?))
}

/// Takes a profile off this device's list; its workspaces stay where they are. The interface asks
/// first; the active profile is refused.
#[tauri::command]
pub fn remove_profile(state: tauri::State<'_, AppState>, id: String) -> Result<(), CommandError> {
    ensure_profiles(&state)?;
    try_update(&state, |settings| {
        settings.remove_profile(&id)?;
        Ok(())
    })
}

/// Makes another profile the active one by opening its workspace. A workspace that is not
/// reachable (an external drive) is refused rather than replaced by a new, empty one.
#[tauri::command]
pub async fn switch_profile(app: AppHandle, id: String) -> Result<SwitchResult, CommandError> {
    on_blocking(app, move |state| {
        let paths = state
            .paths
            .clone()
            .ok_or_else(|| failed("no data folder"))?;
        let folder = {
            let settings = state.settings.lock().map_err(|_| lock_error())?;
            if settings.profile.as_deref() == Some(id.as_str()) {
                return Err(invalid("this profile is active already"));
            }
            settings.profile_workspace(&id)?
        };
        let target = folder.unwrap_or_else(|| paths.default_workspace());
        if !is_workspace(&target) {
            return Err(failed(format!(
                "the workspace of this profile ({}) is not reachable right now",
                target.display()
            )));
        }
        switch_to(state, target, None, ProfileStep::Activate(id))
    })
    .await
}
