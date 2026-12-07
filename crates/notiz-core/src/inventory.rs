//! Checking the whole workspace on request (OFF-06, DS-08, D-128): the full structural check of
//! the database and every attachment read again against its SHA-256 name. Only reads and reports;
//! repairing stays a decision of the user (restoring a backup), never something done silently.
//!
//! The check at start (`integrity.rs`) uses `quick_check`, which skips the comparison of indexes
//! and tables; this one runs `integrity_check` and reads every attachment byte, so it takes seconds
//! to minutes on large workspaces and runs on a connection of its own, outside the writer thread.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::{ErrorKind, Read};

use rusqlite::Connection;
use sha2::{Digest, Sha256};

use crate::attachments::AttachmentStore;
use crate::cleanup;
use crate::db;
use crate::error::CoreError;
use crate::update_log;

/// At most this many lines of the database check are reported; SQLite can list thousands.
pub const MAX_DATABASE_LINES: usize = 20;
/// At most this many pages are named per attachment.
pub const MAX_PAGES_PER_ATTACHMENT: usize = 5;

/// What the check found, for the settings.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryReport {
    /// What SQLite reported; empty when the database is sound.
    pub database_problems: Vec<String>,
    /// Attachments read and compared with their names.
    pub attachments_checked: usize,
    pub attachment_bytes: u64,
    /// Attachments a page or the attachment table names, but whose file is gone.
    pub missing: Vec<AttachmentProblem>,
    /// Attachments whose content no longer matches their name.
    pub damaged: Vec<AttachmentProblem>,
    /// When the check ran (ms since 1970).
    pub checked_at: i64,
}

impl InventoryReport {
    pub fn is_sound(&self) -> bool {
        self.database_problems.is_empty() && self.missing.is_empty() && self.damaged.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentProblem {
    pub hash: String,
    /// The file name at insertion, if the app knew it.
    pub name: Option<String>,
    /// Pages whose current content uses the attachment (the first few).
    pub pages: Vec<PageRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRef {
    pub id: String,
    pub title: String,
}

enum FileState {
    Sound(u64),
    Missing,
    Damaged,
}

/// Checks the database `conn` belongs to and the attachments in `store`. `conn` should be a
/// read-only connection of its own: the check reads everything once.
pub fn check(
    conn: &Connection,
    store: &AttachmentStore,
    now: i64,
) -> Result<InventoryReport, CoreError> {
    let mut report = InventoryReport {
        checked_at: now,
        ..InventoryReport::default()
    };
    match db::integrity_check(conn) {
        Ok(lines) => report.database_problems = lines,
        // A file too damaged to run the check on is a finding, not a failure of the check.
        Err(error) => report.database_problems.push(error.to_string()),
    }

    let names = match recorded_attachments(conn) {
        Ok(names) => names,
        Err(error) => {
            report.database_problems.push(error.to_string());
            BTreeMap::new()
        }
    };
    let users = match pages_using_attachments(conn) {
        Ok(users) => users,
        Err(error) => {
            report.database_problems.push(error.to_string());
            BTreeMap::new()
        }
    };
    report.database_problems.truncate(MAX_DATABASE_LINES);

    let hashes: BTreeSet<&String> = names.keys().chain(users.keys()).collect();
    for hash in hashes {
        let problem = || AttachmentProblem {
            hash: hash.clone(),
            name: names.get(hash).cloned().flatten(),
            pages: users.get(hash).cloned().unwrap_or_default(),
        };
        match file_state(store, hash) {
            FileState::Sound(size) => {
                report.attachments_checked += 1;
                report.attachment_bytes += size;
            }
            FileState::Missing => report.missing.push(problem()),
            FileState::Damaged => report.damaged.push(problem()),
        }
    }
    Ok(report)
}

/// Every attachment the table knows, with the file name it was inserted under.
fn recorded_attachments(conn: &Connection) -> Result<BTreeMap<String, Option<String>>, CoreError> {
    let mut statement = conn.prepare("SELECT hash, original_name FROM attachment")?;
    let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Which pages use which attachment, from the current state of every document. Documents that
/// are not pages (the workspace document) count as well, without a title.
fn pages_using_attachments(conn: &Connection) -> Result<BTreeMap<String, Vec<PageRef>>, CoreError> {
    let docs: Vec<(String, Option<String>)> = conn
        .prepare("SELECT d.id, p.title FROM doc d LEFT JOIN page p ON p.id = d.id ORDER BY d.id")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut users: BTreeMap<String, Vec<PageRef>> = BTreeMap::new();
    for (id, title) in docs {
        let mut found = BTreeSet::new();
        cleanup::references_of_doc(&update_log::load_doc(conn, &id)?, &mut found);
        for hash in found {
            let pages = users.entry(hash).or_default();
            if let Some(title) = &title
                && pages.len() < MAX_PAGES_PER_ATTACHMENT
            {
                pages.push(PageRef {
                    id: id.clone(),
                    title: title.clone(),
                });
            }
        }
    }
    Ok(users)
}

/// Reads the file in pieces, so a large video does not have to fit into memory at once. A file
/// that cannot be read counts as damaged: its content can no longer be vouched for.
fn file_state(store: &AttachmentStore, hash: &str) -> FileState {
    let Ok(path) = store.path_of(hash) else {
        // A malformed name in the table can never have a file.
        return FileState::Missing;
    };
    let mut file = match File::open(&path) {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return FileState::Missing,
        Err(_) => return FileState::Damaged,
    };
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    let mut size = 0u64;
    loop {
        match file.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                hasher.update(&buffer[..read]);
                size += read as u64;
            }
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(_) => return FileState::Damaged,
        }
    }
    let actual: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if actual == hash {
        FileState::Sound(size)
    } else {
        FileState::Damaged
    }
}
