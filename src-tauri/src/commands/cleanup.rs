//! Unused attachments (M6-3, D-67), the check of the whole workspace (OFF-06) and the app's cache
//! folders. A scan runs in the background about
//! once a day and on request; deleting happens only on the user's explicit confirmation. Old
//! copies for opening and old previews are cache and go on their own.

use std::time::Duration;

use notiz_core::cleanup::{Deleted, UnusedAttachments};
use notiz_core::db::now_ms;
use notiz_core::inventory::InventoryReport;
use notiz_core::{opening, previews};
use tauri::{AppHandle, Manager};

use super::{CommandError, blocking};
use crate::AppState;

/// First look a while after the start, so it does not compete with opening the app.
const FIRST_LOOK_AFTER: Duration = Duration::from_secs(3 * 60);
const LOOK_EVERY: Duration = Duration::from_secs(60 * 60);
const SCAN_EVERY_MS: i64 = 23 * 60 * 60 * 1000;

fn backup_refs(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.state::<AppState>()
        .paths
        .as_ref()
        .map(|paths| paths.backup_refs())
}

/// What the last scan found.
#[tauri::command]
pub async fn unused_attachments(app: AppHandle) -> Result<UnusedAttachments, CommandError> {
    blocking(app, |workspace| workspace.unused_attachments(now_ms())).await
}

/// Scans now (seconds for large workspaces).
#[tauri::command]
pub async fn scan_attachments(app: AppHandle) -> Result<UnusedAttachments, CommandError> {
    let cache = backup_refs(&app);
    blocking(app, move |workspace| {
        workspace.scan_attachments(cache.as_deref(), now_ms())
    })
    .await
}

/// Checks the database in full and every attachment against its name (OFF-06, D-128). Only reads;
/// seconds to minutes for large workspaces.
#[tauri::command]
pub async fn check_inventory(app: AppHandle) -> Result<InventoryReport, CommandError> {
    blocking(app, |workspace| workspace.check_inventory(now_ms())).await
}

/// Deletes the attachments unused for 90 days. The window asks the user first.
#[tauri::command]
pub async fn delete_unused_attachments(app: AppHandle) -> Result<Deleted, CommandError> {
    let cache = backup_refs(&app);
    blocking(app, move |workspace| {
        workspace.delete_unused_attachments(cache.as_deref(), now_ms())
    })
    .await
}

pub fn start(handle: AppHandle) {
    let spawned = std::thread::Builder::new()
        .name("cleanup".into())
        .spawn(move || {
            std::thread::sleep(FIRST_LOOK_AFTER);
            if let Some(paths) = handle
                .try_state::<AppState>()
                .and_then(|state| state.paths.clone())
            {
                // Cache only; failures just leave files for the next start.
                let _ = opening::tidy(&paths.opened(), opening::COPIES_KEPT_FOR);
                let _ = previews::tidy(&paths.previews(), previews::PREVIEWS_KEPT_FOR);
            }
            loop {
                scan_if_due(&handle);
                std::thread::sleep(LOOK_EVERY);
            }
        });
    if let Err(error) = spawned {
        eprintln!("unused attachments are not looked for: {error}");
    }
}

fn scan_if_due(handle: &AppHandle) {
    let Some(state) = handle.try_state::<AppState>() else {
        return;
    };
    let cache = state.paths.as_ref().map(|paths| paths.backup_refs());
    let Ok(guard) = state.workspace.read() else {
        return;
    };
    let Some(workspace) = guard.as_ref() else {
        return;
    };
    let now = now_ms();
    let due = workspace
        .unused_attachments(now)
        .map(|report| report.scanned_at.is_none_or(|at| now - at > SCAN_EVERY_MS))
        .unwrap_or(false);
    if due && let Err(error) = workspace.scan_attachments(cache.as_deref(), now) {
        eprintln!("looking for unused attachments failed: {error}");
    }
}
