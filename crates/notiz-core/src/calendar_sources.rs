//! Calendars from outside (M19-5, D-93): calendar files read on this device. The app keeps its own
//! copy of each file (written atomically), so the calendar still shows when the original is moved;
//! "read again" takes the original anew. Which calendars there are is a setting of this device and
//! never part of a workspace or its export. The app never writes to the original files.

use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

use crate::atomic;
use crate::error::CoreError;
use crate::ics;

/// Larger files are no calendars one reads by hand (and would only make the app slow).
pub const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;

/// Occurrences all calendars together give at most for one window.
const MAX_OCCURRENCES: usize = 5000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarSource {
    pub id: String,
    pub name: String,
    /// Where the file was read from, for reading it again.
    pub original: Option<PathBuf>,
    /// Milliseconds since 1970 when it was read last.
    pub read_at: i64,
}

/// One occurrence of a calendar from outside, for the calendar views (read only).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalEvent {
    pub source_id: String,
    pub source_name: String,
    pub uid: String,
    pub title: String,
    /// "2026-11-10" for a day, RFC 3339 for an instant (as the app stores dates).
    pub start: String,
    pub end: String,
    pub location: Option<String>,
}

/// The app's copy of a calendar. The id comes from the settings or the UI, so it must be one the
/// app made (letters, digits, dashes): "../" in an id would point outside the calendars' folder.
fn copy_path(dir: &Path, id: &str) -> Result<PathBuf, CoreError> {
    let valid = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !valid {
        return Err(CoreError::Calendar(format!("{id:?} is no calendar id")));
    }
    Ok(dir.join(format!("{id}.ics")))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}

/// Reads a calendar file whole; it must be one and not too large.
fn read_calendar(path: &Path) -> Result<String, CoreError> {
    let size = std::fs::metadata(path)?.len();
    if size > MAX_FILE_BYTES {
        return Err(CoreError::Calendar(format!(
            "{} is larger than {} MB",
            path.display(),
            MAX_FILE_BYTES / 1024 / 1024
        )));
    }
    let bytes = std::fs::read(path)?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    if !ics::is_calendar(&text) {
        return Err(CoreError::Calendar(format!(
            "{} is not a calendar file",
            path.display()
        )));
    }
    Ok(text)
}

/// Reads a calendar file into `dir` as a new calendar: named as the file names itself
/// (X-WR-CALNAME) or after the file. The caller remembers the source in the settings.
pub fn add_file(dir: &Path, path: &Path) -> Result<CalendarSource, CoreError> {
    let text = read_calendar(path)?;
    let id = uuid::Uuid::now_v7().to_string();
    atomic::write(&copy_path(dir, &id)?, text.as_bytes())?;
    let name = ics::calendar_name(&text)
        .or_else(|| {
            path.file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| id.clone());
    Ok(CalendarSource {
        id,
        name,
        original: Some(path.to_path_buf()),
        read_at: now_ms(),
    })
}

/// Takes the original file anew; the copy stays as it was if that fails.
pub fn read_again(dir: &Path, source: &mut CalendarSource) -> Result<(), CoreError> {
    let original = source
        .original
        .clone()
        .ok_or_else(|| CoreError::Calendar(format!("{} has no original file", source.name)))?;
    let text = read_calendar(&original)?;
    atomic::write(&copy_path(dir, &source.id)?, text.as_bytes())?;
    source.read_at = now_ms();
    Ok(())
}

/// Removes the app's copy (the original file is not touched). A missing copy is no error.
pub fn remove_copy(dir: &Path, id: &str) -> Result<(), CoreError> {
    match std::fs::remove_file(copy_path(dir, id)?) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}

/// The occurrences of all calendars in [from, to), sorted by start. A copy that cannot be read
/// gives nothing (and the others still show).
pub fn events(
    dir: &Path,
    sources: &[CalendarSource],
    from: DateTime<Utc>,
    to: DateTime<Utc>,
    local: Tz,
) -> Vec<ExternalEvent> {
    let mut found: Vec<ExternalEvent> = sources
        .iter()
        .flat_map(|source| {
            let text = copy_path(dir, &source.id)
                .and_then(|path| Ok(std::fs::read_to_string(path)?))
                .unwrap_or_default();
            ics::occurrences(&text, from, to, local, MAX_OCCURRENCES)
                .into_iter()
                .map(|occurrence| ExternalEvent {
                    source_id: source.id.clone(),
                    source_name: source.name.clone(),
                    uid: occurrence.uid,
                    title: occurrence.title,
                    start: occurrence.start.text(),
                    end: occurrence.end.text(),
                    location: occurrence.location,
                })
                .collect::<Vec<_>>()
        })
        .collect();
    found.sort_by(|a, b| a.start.cmp(&b.start).then_with(|| a.title.cmp(&b.title)));
    found.truncate(MAX_OCCURRENCES);
    found
}

/// [`events`] in the app's own units: milliseconds since 1970 and the IANA name of this device's
/// time zone (an unknown name reads as UTC).
pub fn events_between(
    dir: &Path,
    sources: &[CalendarSource],
    from_ms: i64,
    to_ms: i64,
    zone: &str,
) -> Vec<ExternalEvent> {
    let (Some(from), Some(to)) = (
        DateTime::from_timestamp_millis(from_ms),
        DateTime::from_timestamp_millis(to_ms),
    ) else {
        return Vec::new();
    };
    events(dir, sources, from, to, zone.parse().unwrap_or(Tz::UTC))
}
