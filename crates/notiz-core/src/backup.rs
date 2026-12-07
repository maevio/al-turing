//! Verified backups of the workspace database (ARCHITECTURE §5.1, OFF-05, BH-SAVE-11).
//!
//! A backup is a consistent snapshot taken with SQLite's online backup API while editing goes on.
//! It is written to a temp file, verified (integrity check, counts, SHA-256) and only then renamed
//! and added to `manifest.json`. An interrupted backup therefore never counts as valid (DS-T03).

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use crate::atomic;
use crate::attachments::sha256_hex;
use crate::db::now_ms;
use crate::error::CoreError;
use crate::migrations;

const MANIFEST: &str = "manifest.json";
const HOUR_MS: i64 = 60 * 60 * 1000;
const DAY_MS: i64 = 24 * HOUR_MS;

/// Why a backup was taken. Pre-migration backups are never rotated away.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BackupReason {
    Regular,
    PreMigration,
}

/// One verified backup as listed in `manifest.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub file: String,
    pub created_at: i64,
    pub reason: BackupReason,
    pub size: u64,
    pub sha256: String,
    pub schema_version: i64,
    pub documents: i64,
    pub updates: i64,
    /// Highest update number ever handed out at backup time (never reused, migration 0002):
    /// a change counter that also works after compaction deleted old updates.
    #[serde(default)]
    pub change_counter: i64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Manifest {
    backups: Vec<BackupEntry>,
}

/// The `backups/` folder of a workspace.
pub struct BackupStore {
    dir: PathBuf,
}

impl BackupStore {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        BackupStore { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Takes, verifies and registers a backup of `source` (use a reader connection).
    pub fn create(
        &self,
        source: &Connection,
        reason: BackupReason,
    ) -> Result<BackupEntry, CoreError> {
        fs::create_dir_all(&self.dir)?;
        atomic::remove_temp_files(&self.dir)?;
        let created_at = now_ms();
        let suffix = match reason {
            BackupReason::Regular => "",
            BackupReason::PreMigration => "-pre-migration",
        };
        let file = format!("{}{suffix}.sqlite", timestamp_name(created_at));
        let temp = self.dir.join(format!(
            ".notiz-tmp-backup-{}-{created_at}",
            std::process::id()
        ));
        let _ = fs::remove_file(&temp);

        let result = (|| -> Result<BackupEntry, CoreError> {
            copy_database(source, &temp)?;
            let (schema_version, documents, updates) = check_database(&temp)?;
            let change_counter = change_counter_of(&temp)?;
            let bytes = fs::read(&temp)?;
            let entry = BackupEntry {
                file: file.clone(),
                created_at,
                reason,
                size: bytes.len() as u64,
                sha256: sha256_hex(&bytes),
                schema_version,
                documents,
                updates,
                change_counter,
            };
            atomic::sync_file(&temp)?;
            fs::rename(&temp, self.dir.join(&file))?;
            let mut manifest = self.read_manifest()?;
            manifest.backups.push(entry.clone());
            self.write_manifest(&manifest)?;
            Ok(entry)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result
    }

    /// Verified backups, oldest first. Files not in the manifest are ignored.
    pub fn list(&self) -> Result<Vec<BackupEntry>, CoreError> {
        let mut backups = self.read_manifest()?.backups;
        backups.sort_by_key(|entry| entry.created_at);
        Ok(backups)
    }

    /// Checks that a listed backup is still complete and readable.
    pub fn verify(&self, entry: &BackupEntry) -> Result<(), CoreError> {
        let path = self.path_of(entry)?;
        let bytes = fs::read(&path)?;
        if sha256_hex(&bytes) != entry.sha256 {
            return Err(CoreError::CorruptBackup(entry.file.clone()));
        }
        check_database(&path)?;
        Ok(())
    }

    /// Deletes backups that the rotation rules no longer need and returns their file names.
    pub fn rotate(&self, now: i64) -> Result<Vec<String>, CoreError> {
        let mut manifest = self.read_manifest()?;
        let remove: HashSet<String> = backups_to_rotate(&manifest.backups, now)
            .into_iter()
            .collect();
        if remove.is_empty() {
            return Ok(Vec::new());
        }
        // Manifest first: a crash in between leaves an unlisted file, never a listed missing one.
        manifest
            .backups
            .retain(|entry| !remove.contains(&entry.file));
        self.write_manifest(&manifest)?;
        let mut removed: Vec<String> = remove.into_iter().collect();
        removed.sort();
        for file in &removed {
            match fs::remove_file(self.dir.join(file)) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        Ok(removed)
    }

    /// Adds a backup of another store (e.g. to a second place, OFF-05): copied atomically, checked
    /// against its hash, then listed. Already listed backups are skipped. Returns whether it copied.
    pub fn add_copy(&self, source: &BackupStore, entry: &BackupEntry) -> Result<bool, CoreError> {
        if self.list()?.iter().any(|listed| listed.file == entry.file) {
            return Ok(false);
        }
        let bytes = fs::read(source.path_of(entry)?)?;
        if sha256_hex(&bytes) != entry.sha256 {
            return Err(CoreError::CorruptBackup(entry.file.clone()));
        }
        fs::create_dir_all(&self.dir)?;
        let target = self.path_of(entry)?;
        atomic::write(&target, &bytes)?;
        // Read back what the disk holds, not what was meant to be written.
        if sha256_hex(&fs::read(&target)?) != entry.sha256 {
            return Err(CoreError::CorruptBackup(entry.file.clone()));
        }
        let mut manifest = self.read_manifest()?;
        manifest.backups.push(entry.clone());
        self.write_manifest(&manifest)?;
        Ok(true)
    }

    pub fn path_of(&self, entry: &BackupEntry) -> Result<PathBuf, CoreError> {
        // Manifest entries are our own, but never let a file name leave the folder.
        if entry.file.contains(['/', '\\']) || entry.file.starts_with('.') {
            return Err(CoreError::CorruptBackup(entry.file.clone()));
        }
        Ok(self.dir.join(&entry.file))
    }

    fn read_manifest(&self) -> Result<Manifest, CoreError> {
        match fs::read(self.dir.join(MANIFEST)) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| CoreError::CorruptBackup(MANIFEST.to_owned())),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Manifest::default()),
            Err(error) => Err(error.into()),
        }
    }

    fn write_manifest(&self, manifest: &Manifest) -> Result<(), CoreError> {
        let json = serde_json::to_vec_pretty(manifest)
            .map_err(|_| CoreError::CorruptBackup(MANIFEST.to_owned()))?;
        atomic::write(&self.dir.join(MANIFEST), &json)
    }
}

/// Copies the whole database in one step, so the copy is one consistent point in time.
pub(crate) fn copy_database(source: &Connection, target: &Path) -> Result<(), CoreError> {
    let mut destination = Connection::open(target)?;
    {
        let backup = Backup::new(source, &mut destination)?;
        let mut attempts = 0;
        loop {
            match backup.step(-1)? {
                StepResult::Done => break,
                StepResult::More => {}
                StepResult::Busy | StepResult::Locked => {
                    attempts += 1;
                    if attempts > 100 {
                        return Err(CoreError::Sqlite(rusqlite::Error::SqliteFailure(
                            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY),
                            Some("database stayed busy during backup".into()),
                        )));
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                _ => {}
            }
        }
    }
    // A self-contained file: no WAL next to the backup.
    destination.pragma_update(None, "journal_mode", "DELETE")?;
    Ok(())
}

/// Opens a backup read-only and checks integrity; returns (schema version, documents, updates).
fn check_database(path: &Path) -> Result<(i64, i64, i64), CoreError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if integrity != "ok" {
        return Err(CoreError::CorruptBackup(path.display().to_string()));
    }
    let schema_version = migrations::schema_version(&conn)?;
    let documents: i64 = conn.query_row("SELECT count(*) FROM doc", [], |row| row.get(0))?;
    let updates: i64 = conn.query_row("SELECT count(*) FROM doc_update", [], |row| row.get(0))?;
    Ok((schema_version, documents, updates))
}

/// Highest update number ever handed out in a database (0 if none yet). Databases from before
/// migration 0002 have no `sqlite_sequence`; the highest stored number is the best we know there.
pub fn change_counter(conn: &Connection) -> Result<i64, CoreError> {
    let has_sequence: bool = conn.query_row(
        "SELECT count(*) > 0 FROM sqlite_schema WHERE name = 'sqlite_sequence'",
        [],
        |row| row.get(0),
    )?;
    let sql = if has_sequence {
        "SELECT max(coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'doc_update'), 0),
                    coalesce((SELECT max(seq) FROM doc_update), 0))"
    } else {
        "SELECT coalesce(max(seq), 0) FROM doc_update"
    };
    Ok(conn.query_row(sql, [], |row| row.get(0))?)
}

fn change_counter_of(path: &Path) -> Result<i64, CoreError> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    change_counter(&conn)
}

/// Replaces the workspace database with a verified backup. The database must be closed (writer
/// stopped). The current state is saved to `recovered_dir` first and its path returned.
pub fn restore(
    store: &BackupStore,
    entry: &BackupEntry,
    database: &Path,
    recovered_dir: &Path,
) -> Result<PathBuf, CoreError> {
    store.verify(entry)?;
    fs::create_dir_all(recovered_dir)?;

    // Safety copy of the current state, including anything still in its WAL.
    let safety = recovered_dir.join(format!(
        "{}-before-restore.sqlite",
        timestamp_name(now_ms())
    ));
    {
        let current = Connection::open(database)?;
        copy_database(&current, &safety)?;
        atomic::sync_file(&safety)?;
    }

    // A stale WAL or shared-memory file would be applied to the restored copy and corrupt it.
    for suffix in ["-wal", "-shm"] {
        let mut name = database.as_os_str().to_owned();
        name.push(suffix);
        match fs::remove_file(PathBuf::from(name)) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
    }
    let bytes = fs::read(store.path_of(entry)?)?;
    atomic::write(database, &bytes)?;
    Ok(safety)
}

/// Backups the rotation rules no longer need (D-21 style, ARCHITECTURE §5.1):
/// the newest per hour for the last 24 hours, per day for 14 days, per month for 12 months and
/// per year forever. Pre-migration backups and the newest backup always stay.
pub fn backups_to_rotate(entries: &[BackupEntry], now: i64) -> Vec<String> {
    let mut keep: HashSet<&str> = HashSet::new();
    if let Some(newest) = entries.iter().max_by_key(|entry| entry.created_at) {
        keep.insert(&newest.file);
    }
    type Bucket = fn(i64) -> i64;
    let rules: [(i64, Bucket); 4] = [
        (24 * HOUR_MS, |ms| ms.div_euclid(HOUR_MS)),
        (14 * DAY_MS, |ms| ms.div_euclid(DAY_MS)),
        (366 * DAY_MS, |ms| {
            let (year, month, _) = civil_from_days(ms.div_euclid(DAY_MS));
            year * 12 + i64::from(month)
        }),
        (i64::MAX, |ms| civil_from_days(ms.div_euclid(DAY_MS)).0),
    ];
    for (window, bucket_of) in rules {
        let mut newest_per_bucket: std::collections::HashMap<i64, &BackupEntry> =
            Default::default();
        for entry in entries {
            if now.saturating_sub(entry.created_at) > window {
                continue;
            }
            let bucket = bucket_of(entry.created_at);
            let current = newest_per_bucket.entry(bucket).or_insert(entry);
            if entry.created_at > current.created_at {
                *current = entry;
            }
        }
        keep.extend(newest_per_bucket.values().map(|entry| entry.file.as_str()));
    }
    entries
        .iter()
        .filter(|entry| {
            entry.reason == BackupReason::Regular && !keep.contains(entry.file.as_str())
        })
        .map(|entry| entry.file.clone())
        .collect()
}

/// "2026-10-27_08-30-15-123" in UTC: sortable and valid on every file system.
pub fn timestamp_name(ms: i64) -> String {
    let days = ms.div_euclid(DAY_MS);
    let (year, month, day) = civil_from_days(days);
    let in_day = ms.rem_euclid(DAY_MS);
    format!(
        "{year:04}-{month:02}-{day:02}_{:02}-{:02}-{:02}-{:03}",
        in_day / HOUR_MS,
        in_day % HOUR_MS / 60_000,
        in_day % 60_000 / 1000,
        in_day % 1000
    )
}

/// Gregorian date from days since 1970-01-01 (algorithm by Howard Hinnant, public domain).
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let mp = (5 * day_of_year + 2) / 153;
    let day = (day_of_year - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(file: &str, created_at: i64, reason: BackupReason) -> BackupEntry {
        BackupEntry {
            file: file.into(),
            created_at,
            reason,
            size: 0,
            sha256: String::new(),
            schema_version: 2,
            documents: 0,
            updates: 0,
            change_counter: 0,
        }
    }

    #[test]
    fn formats_utc_timestamps() {
        assert_eq!(timestamp_name(0), "1970-01-01_00-00-00-000");
        // 2026-10-27 08:30:15.123 UTC
        assert_eq!(timestamp_name(1_793_089_815_123), "2026-10-27_08-30-15-123");
        assert_eq!(civil_from_days(-1), (1969, 12, 31));
        assert_eq!(civil_from_days(19_782), (2024, 2, 29));
    }

    #[test]
    fn keeps_one_per_hour_today_and_rotates_the_rest() {
        let now: i64 = 1_793_089_815_123;
        let hour = now - now.rem_euclid(HOUR_MS);
        let entries = vec![
            entry("a", hour - HOUR_MS + 10, BackupReason::Regular),
            entry("b", hour - HOUR_MS + 20, BackupReason::Regular),
            entry("c", hour + 10, BackupReason::Regular),
        ];
        assert_eq!(backups_to_rotate(&entries, now), vec!["a".to_string()]);
    }

    #[test]
    fn keeps_newest_per_month_and_per_year_and_all_pre_migration() {
        let now: i64 = 1_793_089_815_123;
        let entries = vec![
            entry("old-1", now - 800 * DAY_MS, BackupReason::Regular),
            entry("old-2", now - 799 * DAY_MS, BackupReason::Regular),
            entry("month-1", now - 100 * DAY_MS, BackupReason::Regular),
            entry(
                "month-2",
                now - 100 * DAY_MS + HOUR_MS,
                BackupReason::Regular,
            ),
            entry("migration", now - 900 * DAY_MS, BackupReason::PreMigration),
            entry("newest", now, BackupReason::Regular),
        ];
        let mut rotated = backups_to_rotate(&entries, now);
        rotated.sort();
        assert_eq!(rotated, vec!["month-1".to_string(), "old-1".to_string()]);
    }

    #[test]
    fn never_rotates_the_only_backup() {
        let entries = vec![entry("only", 0, BackupReason::Regular)];
        assert!(backups_to_rotate(&entries, 10_000 * DAY_MS).is_empty());
    }
}
