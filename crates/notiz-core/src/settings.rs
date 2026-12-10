//! Settings of this device (SET-01, SET-06, SET-10): where the workspace lives, how often it is
//! backed up and where to, and which network features are on. Kept in the app's own folder,
//! never inside a workspace – the workspace's place is itself a setting. Written atomically.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::app_folder;
use crate::atomic;
use crate::calendar_sources::CalendarSource;
use crate::error::CoreError;
use crate::profile::Profile;

/// The largest preferences file the app reads (D-149): a file of keyboard shortcuts is a few
/// kilobytes, so anything far larger is not one.
pub const MAX_PREFERENCES_FILE: u64 = 1024 * 1024;

/// Reads a preferences file the user chose, e.g. their keyboard shortcuts (D-149), as text. The
/// interface checks what it holds; here only that it is a small text file.
pub fn read_preferences_file(path: &Path) -> Result<String, CoreError> {
    use std::io::Read;

    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    // One byte more than allowed tells a file at the limit from a larger one.
    file.take(MAX_PREFERENCES_FILE + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_PREFERENCES_FILE {
        return Err(CoreError::Settings(format!(
            "{} is larger than {} KiB",
            path.display(),
            MAX_PREFERENCES_FILE / 1024
        )));
    }
    String::from_utf8(bytes)
        .map_err(|_| CoreError::Settings(format!("{} is not a text file", path.display())))
}

/// Minutes between automatic backups the user can choose; the default is one hour (§5.1).
pub const BACKUP_INTERVALS: [u32; 5] = [15, 30, 60, 240, 1440];
const DEFAULT_INTERVAL: u32 = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Folder of the workspace; `None` keeps it in the app's data folder (D-20).
    pub workspace_dir: Option<PathBuf>,
    pub backup: BackupSettings,
    pub network: NetworkSettings,
    /// Workspaces opened on this device, for switching between them (NAV-25).
    pub workspaces: Vec<KnownWorkspace>,
    /// The welcome view was answered once (first start, M5-5).
    pub welcome_done: bool,
    /// Calendars from outside shown on this device (M19-5, D-93); not part of any workspace.
    pub calendars: Vec<CalendarSource>,
    /// People who use the app on this device (D-136). The active one's workspaces are
    /// `workspace_dir` and `workspaces` above; the others keep theirs in their entry.
    pub profiles: Vec<Profile>,
    /// Id of the active profile.
    pub profile: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownWorkspace {
    pub path: PathBuf,
    /// Name as last seen; the workspace itself is the source.
    pub name: String,
}

impl Settings {
    /// Moves every stored path below `from` to below `to` – after the app folders were copied to a
    /// new app id (M22-2), so nothing points into the old folders any more. Returns whether
    /// anything changed.
    pub fn rebase(&mut self, from: &Path, to: &Path) -> bool {
        let mut changed = false;
        let mut fix = |path: &mut PathBuf| {
            if let Some(moved) = app_folder::rebased(path, from, to) {
                *path = moved;
                changed = true;
            }
        };
        if let Some(dir) = self.workspace_dir.as_mut() {
            fix(dir);
        }
        for known in &mut self.workspaces {
            fix(&mut known.path);
        }
        if let Some(second) = self.backup.second_location.as_mut() {
            fix(second);
        }
        for calendar in &mut self.calendars {
            if let Some(original) = calendar.original.as_mut() {
                fix(original);
            }
        }
        for profile in &mut self.profiles {
            if let Some(dir) = profile.workspace_dir.as_mut() {
                fix(dir);
            }
            for known in &mut profile.workspaces {
                fix(&mut known.path);
            }
        }
        changed
    }

    /// Notes that `path` was opened under `name`: newest first, each folder once.
    pub fn remember_workspace(&mut self, path: &Path, name: &str) {
        self.workspaces.retain(|known| known.path != path);
        self.workspaces.insert(
            0,
            KnownWorkspace {
                path: path.to_path_buf(),
                name: name.to_owned(),
            },
        );
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupSettings {
    pub interval_minutes: u32,
    /// A second place (external disk, NAS, cloud folder) that gets a copy of every backup.
    pub second_location: Option<PathBuf>,
}

impl Default for BackupSettings {
    fn default() -> Self {
        BackupSettings {
            interval_minutes: DEFAULT_INTERVAL,
            second_location: None,
        }
    }
}

/// Every network access is off unless the user turns it on (SET-10). None of these features
/// exists yet; the switches are stored so that they start off when the features come.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct NetworkSettings {
    pub link_previews: bool,
    pub remote_images: bool,
    pub update_check: bool,
}

impl Settings {
    /// Reads the settings; a missing file gives the defaults. A damaged file is an error rather
    /// than silently using the defaults: they could point to a different, empty workspace.
    pub fn load(path: &Path) -> Result<Settings, CoreError> {
        let bytes = match std::fs::read(path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Settings::default());
            }
            Err(error) => return Err(error.into()),
        };
        let mut settings: Settings = serde_json::from_slice(&bytes).map_err(|error| {
            CoreError::Settings(format!("{} cannot be read: {error}", path.display()))
        })?;
        if !BACKUP_INTERVALS.contains(&settings.backup.interval_minutes) {
            settings.backup.interval_minutes = DEFAULT_INTERVAL;
        }
        Ok(settings)
    }

    pub fn save(&self, path: &Path) -> Result<(), CoreError> {
        let mut json = serde_json::to_vec_pretty(self)
            .map_err(|error| CoreError::Settings(error.to_string()))?;
        json.push(b'\n');
        atomic::write(path, &json)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn defaults_without_a_file_and_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut settings = Settings::load(&path).unwrap();
        assert_eq!(settings, Settings::default());
        assert_eq!(settings.backup.interval_minutes, 60);
        assert!(!settings.network.update_check);

        settings.workspace_dir = Some(dir.path().join("Notizen"));
        settings.backup.second_location = Some(PathBuf::from("/Volumes/Backup"));
        settings.remember_workspace(Path::new("/a"), "Privat");
        settings.remember_workspace(Path::new("/b"), "Beruf");
        settings.remember_workspace(Path::new("/a"), "Privat neu");
        let names: Vec<&str> = settings
            .workspaces
            .iter()
            .map(|known| known.name.as_str())
            .collect();
        assert_eq!(names, vec!["Privat neu", "Beruf"]);
        settings.save(&path).unwrap();
        assert_eq!(Settings::load(&path).unwrap(), settings);
    }

    #[test]
    fn preferences_files_are_read_as_small_text_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shortcuts.json");
        std::fs::write(&path, "{\"format\": \"notiz-shortcuts\"}\n").unwrap();
        assert_eq!(
            read_preferences_file(&path).unwrap(),
            "{\"format\": \"notiz-shortcuts\"}\n"
        );

        let limit = usize::try_from(MAX_PREFERENCES_FILE).unwrap();
        std::fs::write(&path, vec![b' '; limit]).unwrap();
        assert_eq!(read_preferences_file(&path).unwrap().len(), limit);
        std::fs::write(&path, vec![b' '; limit + 1]).unwrap();
        assert!(matches!(
            read_preferences_file(&path),
            Err(CoreError::Settings(_))
        ));

        std::fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        assert!(matches!(
            read_preferences_file(&path),
            Err(CoreError::Settings(_))
        ));
        assert!(read_preferences_file(&dir.path().join("missing.json")).is_err());
    }

    #[test]
    fn damaged_files_are_reported_and_unknown_intervals_reset() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, b"{ kaputt").unwrap();
        assert!(matches!(Settings::load(&path), Err(CoreError::Settings(_))));
        std::fs::write(
            &path,
            br#"{"backup": {"intervalMinutes": 7}, "zukunft": true}"#,
        )
        .unwrap();
        assert_eq!(Settings::load(&path).unwrap().backup.interval_minutes, 60);
    }
}
