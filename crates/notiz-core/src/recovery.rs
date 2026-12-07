//! Recovery from a damaged workspace database (ARCHITECTURE §5, DS-T06).
//!
//! The damaged file is never deleted: it is moved, together with its WAL and shared-memory files,
//! into `recovered/`. Then the newest backup that still passes verification is put in place.

use std::fs;
use std::path::{Path, PathBuf};

use crate::atomic;
use crate::backup::{BackupEntry, BackupStore, timestamp_name};
use crate::db::now_ms;
use crate::error::CoreError;

/// What [`restore_latest_backup`] did, for the message shown to the user.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecoveryReport {
    /// Folder that now holds the damaged files.
    pub damaged_files: PathBuf,
    /// Backup that was restored, if one passed verification.
    pub restored_backup: Option<BackupEntry>,
}

/// Moves the database and its companion files into a new folder below `recovered_dir`.
/// The database must be closed. Returns that folder.
pub fn quarantine(database: &Path, recovered_dir: &Path) -> Result<PathBuf, CoreError> {
    let folder = recovered_dir.join(format!("{}-damaged", timestamp_name(now_ms())));
    fs::create_dir_all(&folder)?;
    for suffix in ["", "-wal", "-shm"] {
        let mut name = database.as_os_str().to_owned();
        name.push(suffix);
        let source = PathBuf::from(name);
        let Some(file_name) = source.file_name() else {
            continue;
        };
        let target = folder.join(file_name);
        match fs::rename(&source, &target) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
    }
    Ok(folder)
}

/// Newest backup that still passes verification; damaged backups are skipped.
pub fn latest_valid_backup(store: &BackupStore) -> Result<Option<BackupEntry>, CoreError> {
    let mut backups = store.list()?;
    backups.sort_by_key(|entry| std::cmp::Reverse(entry.created_at));
    Ok(backups
        .into_iter()
        .find(|entry| store.verify(entry).is_ok()))
}

/// Moves the damaged database aside and restores the newest valid backup in its place.
/// Without a valid backup the database is still moved aside (the app then starts with an empty
/// workspace and tells the user where the damaged files are).
pub fn restore_latest_backup(
    database: &Path,
    store: &BackupStore,
    recovered_dir: &Path,
) -> Result<RecoveryReport, CoreError> {
    let backup = latest_valid_backup(store)?;
    let damaged_files = quarantine(database, recovered_dir)?;
    if let Some(entry) = &backup {
        let bytes = fs::read(store.path_of(entry)?)?;
        atomic::write(database, &bytes)?;
    }
    Ok(RecoveryReport {
        damaged_files,
        restored_backup: backup,
    })
}
