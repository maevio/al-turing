//! Watches the open workspace for changes by other programs (BH-SAVE-09) and tells the frontend.
//! A replaced database file is handled at once: own state kept, file reopened, both merged.

use std::time::{Duration, Instant};

use notiz_core::workspace::RecoverError;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::AppState;

/// How often the file is checked; writes check it themselves before every transaction.
const INTERVAL: Duration = Duration::from_secs(2);
/// At most one automatic reopening per minute. A file system that reports a new identity on every
/// look (some network drives) would otherwise reopen the workspace every two seconds; meanwhile
/// writes stay refused and go to the journal, so nothing is lost while waiting.
const MIN_BETWEEN_RECOVERIES: Duration = Duration::from_secs(60);

/// Payload of the event `outside-change`.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OutsideChangeEvent {
    /// `written`, `replaced`, `replacedFailed` or `replacedAgain` (waiting before reopening).
    kind: &'static str,
    /// Copy of the own state before the file was replaced.
    own_copy: Option<String>,
    message: Option<String>,
}

fn notify(handle: &AppHandle, event: OutsideChangeEvent) {
    if let Err(error) = handle.emit("outside-change", event) {
        eprintln!("could not tell the window about an outside change: {error}");
    }
}

pub fn start_watch(handle: AppHandle) {
    let spawned = std::thread::Builder::new()
        .name("outside-change".into())
        .spawn(move || {
            let mut last_recovery: Option<Instant> = None;
            let mut told_waiting = false;
            loop {
                std::thread::sleep(INTERVAL);
                let Some(state) = handle.try_state::<AppState>() else {
                    continue;
                };
                let may_recover =
                    last_recovery.is_none_or(|at| at.elapsed() >= MIN_BETWEEN_RECOVERIES);
                match check(&handle, &state, may_recover) {
                    Checked::Recovered => {
                        last_recovery = Some(Instant::now());
                        told_waiting = false;
                    }
                    Checked::Waiting if !told_waiting => {
                        told_waiting = true;
                        notify(
                            &handle,
                            OutsideChangeEvent {
                                kind: "replacedAgain",
                                own_copy: None,
                                message: None,
                            },
                        );
                    }
                    _ => {}
                }
            }
        });
    if let Err(error) = spawned {
        eprintln!("outside changes are not watched: {error}");
    }
}

enum Checked {
    Nothing,
    Recovered,
    /// Replaced again too soon after the last reopening; waiting before the next one.
    Waiting,
}

fn check(handle: &AppHandle, state: &AppState, may_recover: bool) -> Checked {
    let change = {
        let Ok(guard) = state.workspace.read() else {
            return Checked::Nothing;
        };
        let Some(workspace) = guard.as_ref() else {
            return Checked::Nothing;
        };
        let change = workspace.check_outside_changes();
        if change.written && !change.replaced {
            workspace.acknowledge_outside_writes();
        }
        change
    };
    if change.replaced {
        if !may_recover {
            return Checked::Waiting;
        }
        recover(handle, state);
        return Checked::Recovered;
    }
    if change.written {
        notify(
            handle,
            OutsideChangeEvent {
                kind: "written",
                own_copy: None,
                message: None,
            },
        );
    }
    Checked::Nothing
}

fn recover(handle: &AppHandle, state: &AppState) {
    let Some(paths) = state.paths.clone() else {
        return;
    };
    let Ok(mut guard) = state.workspace.write() else {
        return;
    };
    let Some(workspace) = guard.take() else {
        return;
    };
    let event = match workspace.reopen_after_replacement(&paths.journal()) {
        Ok((reopened, recovered)) => {
            *guard = Some(reopened);
            OutsideChangeEvent {
                kind: "replaced",
                own_copy: Some(recovered.own_copy.display().to_string()),
                message: None,
            }
        }
        Err(RecoverError { workspace, error }) => {
            *guard = workspace.map(|workspace| *workspace);
            OutsideChangeEvent {
                kind: "replacedFailed",
                own_copy: None,
                message: Some(error.to_string()),
            }
        }
    };
    drop(guard);
    notify(handle, event);
}
