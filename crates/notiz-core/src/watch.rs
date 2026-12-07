//! Changes to the database file by other programs while the app runs (BH-SAVE-09, OFF-07).
//!
//! Two cases, both checked by the writer thread before every write:
//! - **Replaced:** the path points to a different file (a sync service put its copy in place).
//!   Writing on would go into the old, detached file and be lost at the next start, so the writer
//!   refuses; saves go to the emergency journal until the workspace is opened again and both
//!   states are merged.
//! - **Written:** another process committed to the same file (`PRAGMA data_version` changed). SQLite
//!   keeps that consistent and CRDT updates only add up, so nothing is lost; the app reloads the open
//!   documents to show the other changes.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};

use rusqlite::Connection;
use serde::Serialize;

use crate::error::CoreError;

/// What makes a file the same file: on Unix device and inode, on Windows the creation time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileIdentity(u64, u64);

impl FileIdentity {
    pub fn of(path: &Path) -> std::io::Result<FileIdentity> {
        let metadata = std::fs::metadata(path)?;
        Ok(identity_of(&metadata))
    }
}

#[cfg(unix)]
fn identity_of(metadata: &std::fs::Metadata) -> FileIdentity {
    use std::os::unix::fs::MetadataExt;
    FileIdentity(metadata.dev(), metadata.ino())
}

#[cfg(windows)]
fn identity_of(metadata: &std::fs::Metadata) -> FileIdentity {
    use std::os::windows::fs::MetadataExt;
    FileIdentity(metadata.creation_time(), 0)
}

#[cfg(not(any(unix, windows)))]
fn identity_of(_metadata: &std::fs::Metadata) -> FileIdentity {
    FileIdentity(0, 0)
}

/// What other programs did to the database since it was opened (or since the last
/// acknowledgement of their writes).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutsideChange {
    pub replaced: bool,
    pub written: bool,
}

/// Watches the database file of one writer connection.
pub struct FileGuard {
    path: PathBuf,
    identity: FileIdentity,
    /// The write-ahead log and its index next to the file, as they were when it was opened.
    companions: Vec<(PathBuf, FileIdentity)>,
    replaced: AtomicBool,
    written: AtomicBool,
    data_version: AtomicI64,
}

fn data_version(conn: &Connection) -> Result<i64, CoreError> {
    Ok(conn.query_row("PRAGMA data_version", [], |row| row.get(0))?)
}

impl FileGuard {
    /// Remembers which file `conn` writes to, right after opening it.
    pub fn new(path: &Path, conn: &Connection) -> Result<FileGuard, CoreError> {
        let companions = ["-wal", "-shm"]
            .iter()
            .filter_map(|suffix| {
                let mut name = path.as_os_str().to_owned();
                name.push(suffix);
                let companion = PathBuf::from(name);
                FileIdentity::of(&companion)
                    .ok()
                    .map(|identity| (companion, identity))
            })
            .collect();
        Ok(FileGuard {
            path: path.to_path_buf(),
            identity: FileIdentity::of(path)?,
            companions,
            replaced: AtomicBool::new(false),
            written: AtomicBool::new(false),
            data_version: AtomicI64::new(data_version(conn)?),
        })
    }

    /// Runs before every write on the writer thread: refuses if the file was replaced or removed,
    /// notes commits by other processes.
    pub fn check(&self, conn: &Connection) -> Result<(), CoreError> {
        let same_file = FileIdentity::of(&self.path).is_ok_and(|now| now == self.identity);
        if !same_file || self.replaced.load(Ordering::SeqCst) {
            self.replaced.store(true, Ordering::SeqCst);
            return Err(CoreError::OutsideChange(format!(
                "{} was replaced or removed by another program",
                self.path.display()
            )));
        }
        let now = data_version(conn)?;
        // Our own commits never change the value on this connection; only other connections do.
        if self.data_version.swap(now, Ordering::SeqCst) != now {
            self.written.store(true, Ordering::SeqCst);
        }
        Ok(())
    }

    pub fn status(&self) -> OutsideChange {
        OutsideChange {
            replaced: self.replaced.load(Ordering::SeqCst),
            written: self.written.load(Ordering::SeqCst),
        }
    }

    /// The write-ahead log files that are still this connection's own. After the database file
    /// was replaced, SQLite does not fold its log into the old file when closing and leaves it
    /// next to the new one – where it would be read as part of the new file. These must be moved
    /// away before the new file is opened.
    pub fn own_leftovers(&self) -> Vec<PathBuf> {
        self.companions
            .iter()
            .filter(|(path, identity)| FileIdentity::of(path).is_ok_and(|now| now == *identity))
            .map(|(path, _)| path.clone())
            .collect()
    }

    /// The app has shown the writes of the other program.
    pub fn acknowledge_written(&self) {
        self.written.store(false, Ordering::SeqCst);
    }
}
