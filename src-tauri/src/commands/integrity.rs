//! Follows the integrity check of the open workspace (D-63) and tells the window what the start
//! brought: damage found while the app already runs leads to a reopening with the check first
//! (newest backup restored, saves kept in the journal taken over); the window then reloads and
//! shows the start-up report like after any start with a recovery (BH-SAVE-07, DS-T06).

use std::sync::Arc;
use std::time::Duration;

use notiz_core::integrity::{IntegrityCheck, IntegrityStatus};
use notiz_core::workspace::StartupReport;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::{CommandError, blocking};
use crate::AppState;

/// The check takes under a second even for large workspaces; a short look interval keeps the time
/// in which saves go to the journal short.
const INTERVAL: Duration = Duration::from_millis(500);

/// Payload of the event `integrity`.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityEvent {
    /// `recovered` (reopened; reload to see the restored state) or `failed`.
    kind: &'static str,
    message: Option<String>,
}

/// What the start of the open workspace did that the user must know about.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupNotice {
    /// The database was damaged; it was moved into this folder.
    damaged_files: Option<String>,
    /// Time of the backup put in place of a damaged or missing database.
    restored_backup_at: Option<i64>,
    /// The database file was missing (not damaged).
    database_was_missing: bool,
    /// Changes from the emergency journal that are now in the database.
    replayed_changes: usize,
    /// The journal could not be taken over yet; it is kept for the next start.
    replay_problem: Option<String>,
    /// Pages with newer changes taken over from the damaged file (M5-10).
    salvaged_pages: usize,
    /// Pages the damaged file held but that could not be read there.
    unreadable_pages: usize,
    /// Their titles, as far as the page tree knows them.
    unreadable_titles: Vec<String>,
    /// The page tree itself could not be read from the damaged file.
    tree_unreadable: bool,
    /// Nothing at all could be read from the damaged file.
    salvage_problem: Option<String>,
}

impl From<&StartupReport> for StartupNotice {
    fn from(report: &StartupReport) -> Self {
        let restored = report
            .recovery
            .as_ref()
            .and_then(|recovery| recovery.restored_backup.as_ref())
            .or(report.restored_missing_database.as_ref());
        let salvage = report.salvage.as_ref();
        StartupNotice {
            damaged_files: report
                .recovery
                .as_ref()
                .map(|recovery| recovery.damaged_files.display().to_string()),
            restored_backup_at: restored.map(|entry| entry.created_at),
            database_was_missing: report.restored_missing_database.is_some(),
            replayed_changes: report.replay.entries,
            replay_problem: report.replay_error.clone(),
            salvaged_pages: salvage.map_or(0, |salvage| salvage.pages),
            unreadable_pages: salvage.map_or(0, |salvage| salvage.unreadable.len()),
            unreadable_titles: salvage
                .map(|salvage| {
                    salvage
                        .unreadable
                        .iter()
                        .filter_map(|page| page.title.clone())
                        .collect()
                })
                .unwrap_or_default(),
            tree_unreadable: salvage.is_some_and(|salvage| salvage.tree_unreadable),
            salvage_problem: salvage.and_then(|salvage| salvage.failed.clone()),
        }
    }
}

/// The start-up report, the first time the window asks for it after a start or reopening.
#[tauri::command]
pub async fn take_startup_notice(app: AppHandle) -> Result<Option<StartupNotice>, CommandError> {
    blocking(app, |workspace| {
        Ok(workspace.take_startup_notice().map(StartupNotice::from))
    })
    .await
}

fn notify(handle: &AppHandle, event: IntegrityEvent) {
    if let Err(error) = handle.emit("integrity", event) {
        eprintln!("could not tell the window about the integrity check: {error}");
    }
}

pub fn start_watch(handle: AppHandle) {
    let spawned = std::thread::Builder::new()
        .name("integrity-watch".into())
        .spawn(move || {
            // Each opening has its own check; every one is handled once.
            let mut handled: Option<Arc<IntegrityCheck>> = None;
            loop {
                std::thread::sleep(INTERVAL);
                let Some(state) = handle.try_state::<AppState>() else {
                    continue;
                };
                let Some(check) = current_check(&state) else {
                    continue;
                };
                if handled
                    .as_ref()
                    .is_some_and(|seen| Arc::ptr_eq(seen, &check))
                {
                    continue;
                }
                match check.status() {
                    IntegrityStatus::Pending => continue,
                    IntegrityStatus::Passed | IntegrityStatus::Stopped => {}
                    IntegrityStatus::Damaged(_) => recover(&handle, &state, &check),
                    IntegrityStatus::Failed(message) => notify(
                        &handle,
                        IntegrityEvent {
                            kind: "failed",
                            message: Some(message),
                        },
                    ),
                }
                handled = Some(check);
            }
        });
    if let Err(error) = spawned {
        eprintln!("the integrity check is not followed: {error}");
    }
}

fn current_check(state: &AppState) -> Option<Arc<IntegrityCheck>> {
    let guard = state.workspace.read().ok()?;
    guard.as_ref().map(|workspace| workspace.integrity())
}

fn recover(handle: &AppHandle, state: &AppState, check: &Arc<IntegrityCheck>) {
    let Some(paths) = state.paths.clone() else {
        return;
    };
    let Ok(mut guard) = state.workspace.write() else {
        return;
    };
    // Only the workspace whose check found the damage (not one switched to meanwhile).
    if !guard
        .as_ref()
        .is_some_and(|workspace| Arc::ptr_eq(&workspace.integrity(), check))
    {
        return;
    }
    let Some(workspace) = guard.take() else {
        return;
    };
    let event = match workspace.reopen_after_damage(&paths.journal()) {
        Ok(reopened) => {
            *guard = Some(reopened);
            IntegrityEvent {
                kind: "recovered",
                message: None,
            }
        }
        Err(error) => IntegrityEvent {
            kind: "failed",
            message: Some(error.to_string()),
        },
    };
    drop(guard);
    notify(handle, event);
}
