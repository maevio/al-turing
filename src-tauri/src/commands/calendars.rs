//! Calendars from outside (M19-5, D-93): read a calendar file, read it again, remove it, and what
//! they hold for a time window. They are settings of this device, not part of the workspace.

use notiz_core::calendar_sources::{self, CalendarSource, ExternalEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use super::storage::{failed, lock_error, update};
use super::{CommandError, choose_file, invalid};
use crate::AppState;

fn calendars_dir(state: &AppState) -> Result<std::path::PathBuf, CommandError> {
    state
        .paths
        .as_ref()
        .map(|paths| paths.calendars())
        .ok_or_else(|| failed("no data folder"))
}

#[tauri::command]
pub fn calendar_sources(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<CalendarSource>, CommandError> {
    Ok(state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .calendars
        .clone())
}

/// Lets the user choose a calendar file and keeps it as a calendar; `None` if nothing was chosen.
#[tauri::command]
pub async fn add_calendar_file(app: AppHandle) -> Result<Option<CalendarSource>, CommandError> {
    // Debug builds only: the self-test has nobody to answer a file dialog (docs/TESTING.md §1).
    let given = std::env::var("NOTIZ_SELFTEST_CALENDAR")
        .ok()
        .filter(|_| cfg!(debug_assertions))
        .map(std::path::PathBuf::from);
    let chosen = match given {
        Some(path) => Some(path),
        None => {
            choose_file(&app, |app| {
                app.dialog()
                    .file()
                    .add_filter("iCalendar", &["ics", "ical", "ifb", "icalendar"])
                    .blocking_pick_file()
            })
            .await?
        }
    };
    let Some(path) = chosen else {
        return Ok(None);
    };
    let state = app.state::<AppState>();
    let dir = calendars_dir(&state)?;
    let source =
        tauri::async_runtime::spawn_blocking(move || calendar_sources::add_file(&dir, &path))
            .await
            .map_err(|_| failed("background task failed"))??;
    update(&state, |settings| settings.calendars.push(source.clone()))?;
    Ok(Some(source))
}

/// Takes the original file of a calendar anew.
#[tauri::command]
pub fn read_calendar_again(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<CalendarSource, CommandError> {
    let dir = calendars_dir(&state)?;
    let mut source = state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .calendars
        .iter()
        .find(|source| source.id == id)
        .cloned()
        .ok_or_else(|| invalid("unknown calendar"))?;
    calendar_sources::read_again(&dir, &mut source)?;
    let read = source.clone();
    update(&state, move |settings| {
        if let Some(known) = settings
            .calendars
            .iter_mut()
            .find(|known| known.id == read.id)
        {
            *known = read;
        }
    })?;
    Ok(source)
}

/// Takes a calendar out of the app (after the confirmation in the app); its file stays untouched.
#[tauri::command]
pub fn remove_calendar(state: tauri::State<'_, AppState>, id: String) -> Result<(), CommandError> {
    let dir = calendars_dir(&state)?;
    // Only a calendar the app knows: the id becomes part of a file name.
    let known = state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .calendars
        .iter()
        .any(|source| source.id == id);
    if !known {
        return Err(invalid("unknown calendar"));
    }
    update(&state, |settings| {
        settings.calendars.retain(|source| source.id != id)
    })?;
    calendar_sources::remove_copy(&dir, &id)?;
    Ok(())
}

/// What the calendars from outside hold in [from, to); `zone` is this device's time zone (IANA).
#[tauri::command]
pub async fn external_events(
    app: AppHandle,
    from_ms: f64,
    to_ms: f64,
    zone: String,
) -> Result<Vec<ExternalEvent>, CommandError> {
    let state = app.state::<AppState>();
    let dir = calendars_dir(&state)?;
    let sources = state
        .settings
        .lock()
        .map_err(|_| lock_error())?
        .calendars
        .clone();
    // Whole milliseconds are all a calendar window needs.
    #[allow(clippy::cast_possible_truncation)]
    let (from, to) = (from_ms as i64, to_ms as i64);
    tauri::async_runtime::spawn_blocking(move || {
        calendar_sources::events_between(&dir, &sources, from, to, &zone)
    })
    .await
    .map_err(|_| failed("background task failed"))
}
