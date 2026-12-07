//! A running import (M9-1, BH-BIG-10, D-83): off the window's thread, with progress and a way to stop.

use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use notiz_core::import::markdown_archive::MarkdownArchive;
use notiz_core::import::{ImportControl, ImportLabels, ImportOutcome, ImportPhase, ImportProgress};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

use super::{CommandError, blocking, choose_file};

const SHOW_PROGRESS_EVERY: Duration = Duration::from_millis(100);

/// The cancel flag of the import running now; one at a time.
#[derive(Default)]
pub struct RunningImport(Mutex<Option<Arc<AtomicBool>>>);

/// Lets the user pick an archive and imports it; `null` if no file was chosen.
#[tauri::command]
pub async fn import_start(
    app: AppHandle,
    labels: ImportLabels,
) -> Result<Option<ImportOutcome>, CommandError> {
    // Debug builds only: the self-test has nobody to answer a file dialog (docs/TESTING.md §1).
    let given = std::env::var("NOTIZ_SELFTEST_IMPORT")
        .ok()
        .filter(|_| cfg!(debug_assertions))
        .map(std::path::PathBuf::from);
    let chosen = match given {
        Some(path) => Some(path),
        None => {
            choose_file(&app, |app| {
                app.dialog()
                    .file()
                    .add_filter("ZIP", &["zip"])
                    .blocking_pick_file()
            })
            .await?
        }
    };
    let Some(path) = chosen else {
        return Ok(None);
    };
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let state = app.state::<RunningImport>();
        let Ok(mut running) = state.0.lock() else {
            return Err(busy());
        };
        if running.is_some() {
            return Err(busy());
        }
        *running = Some(cancel.clone());
    }
    let emitter = app.clone();
    let result = blocking(app.clone(), move |workspace| {
        let last_shown = Mutex::new(None::<Instant>);
        let progress = move |step: ImportProgress| {
            // Fast enough to look alive; a window flooded with events would hold up the one writing.
            if let Ok(mut last) = last_shown.lock() {
                let due = last.is_none_or(|shown| shown.elapsed() >= SHOW_PROGRESS_EVERY);
                if !due && step.phase == ImportPhase::Reading {
                    return;
                }
                *last = Some(Instant::now());
            }
            // Only the display of how far it is: the import goes on without it.
            let _ = emitter.emit("import-progress", step);
        };
        workspace.run_import(
            &mut MarkdownArchive::new(&path),
            &labels,
            &ImportControl {
                cancel: &cancel,
                progress: &progress,
            },
        )
    })
    .await;
    if let Ok(mut running) = app.state::<RunningImport>().0.lock() {
        *running = None;
    }
    result.map(Some)
}

/// Asks the running import to stop; it does so at its next file.
#[tauri::command]
pub fn import_cancel(state: tauri::State<'_, RunningImport>) {
    if let Ok(running) = state.0.lock()
        && let Some(cancel) = running.as_ref()
    {
        cancel.store(true, Ordering::Relaxed);
    }
}

fn busy() -> CommandError {
    CommandError {
        kind: "other",
        message: "another import is still running".into(),
    }
}
