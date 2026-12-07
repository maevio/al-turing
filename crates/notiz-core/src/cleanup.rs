//! Attachments nothing refers to any more (roadmap M6-3, ARCHITECTURE §5.1, D-67).
//!
//! An attachment counts as used while the current state of any page (including the trash), any
//! version or any kept backup refers to it. A scan notes since when the others are unused; using
//! one again removes the note. Only attachments unused for [`UNUSED_FOR_MS`] are offered for
//! deletion, and they are deleted only after the user confirmed it (docs/DEVELOPMENT.md: no deleting user
//! data without confirmation). The change log is not used: until it is compacted it still holds
//! every attachment ever inserted.

use std::collections::BTreeSet;
use std::path::Path;

use rusqlite::{Connection, OpenFlags, TransactionBehavior, params};
use yrs::updates::decoder::Decode;
use yrs::{Doc, ReadTxn, StateVector, Transact, Update};

use crate::atomic;
use crate::attachments::AttachmentStore;
use crate::backup::BackupStore;
use crate::error::CoreError;
use crate::update_log;

/// How long an attachment has to be unused before it may be deleted: 90 days.
pub const UNUSED_FOR_MS: i64 = 90 * 24 * 60 * 60 * 1000;

const SCHEME: &[u8] = b"attachment:";
const HASH_LEN: usize = 64;

/// What the scan found, for the settings.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnusedAttachments {
    /// Unused for 90 days or longer: may be deleted after confirmation.
    pub due: usize,
    pub due_bytes: i64,
    /// Unused for a shorter time.
    pub waiting: usize,
    pub waiting_bytes: i64,
    /// When the last scan ran (ms since 1970), if ever.
    pub scanned_at: Option<i64>,
}

/// What a deletion removed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Deleted {
    pub files: usize,
    pub bytes: i64,
}

/// Every `attachment:<sha256>` in the bytes of an encoded document state.
fn hashes_in(bytes: &[u8], out: &mut BTreeSet<String>) {
    let mut at = 0;
    while let Some(found) = bytes[at..]
        .windows(SCHEME.len())
        .position(|window| window == SCHEME)
    {
        let start = at + found + SCHEME.len();
        let hash = bytes.get(start..start + HASH_LEN).filter(|candidate| {
            candidate
                .iter()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
        });
        if let Some(hash) = hash {
            out.insert(String::from_utf8_lossy(hash).into_owned());
        }
        at = start;
    }
}

/// References in a document as it is: encoded afresh, removed content is gone from the bytes.
pub(crate) fn references_of_doc(doc: &Doc, out: &mut BTreeSet<String>) {
    let state = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    hashes_in(&state, out);
}

/// References in a stored state (a version or snapshot).
fn references_of_state(state: &[u8], out: &mut BTreeSet<String>) -> Result<(), CoreError> {
    let doc = Doc::new();
    let update =
        Update::decode_v1(state).map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    doc.transact_mut()
        .apply_update(update)
        .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    references_of_doc(&doc, out);
    Ok(())
}

/// Attachments the current documents and their versions in one database refer to.
pub fn references_in(conn: &Connection) -> Result<BTreeSet<String>, CoreError> {
    let mut found = BTreeSet::new();
    let ids: Vec<String> = conn
        .prepare("SELECT id FROM doc")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    for id in ids {
        references_of_doc(&update_log::load_doc(conn, &id)?, &mut found);
    }
    let mut statement = conn.prepare("SELECT state FROM doc_snapshot")?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        references_of_state(&row.get::<_, Vec<u8>>(0)?, &mut found)?;
    }
    Ok(found)
}

/// Attachments the kept backups refer to. Backups never change, so what one refers to is kept in
/// `cache` (named by its checksum) and read only once. A backup that cannot be read stops the
/// scan: nothing it might refer to may be deleted.
pub fn references_in_backups(
    store: &BackupStore,
    cache: Option<&Path>,
) -> Result<BTreeSet<String>, CoreError> {
    let mut found = BTreeSet::new();
    for entry in store.list()? {
        let cached = cache.map(|folder| folder.join(format!("{}.refs", entry.sha256)));
        if let Some(text) = cached
            .as_ref()
            .and_then(|path| std::fs::read_to_string(path).ok())
        {
            found.extend(text.lines().map(str::to_owned));
            continue;
        }
        let conn =
            Connection::open_with_flags(store.path_of(&entry)?, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let references = references_in(&conn)?;
        if let Some(path) = cached {
            let text: String = references.iter().map(|hash| format!("{hash}\n")).collect();
            // Best effort: without the cache the backup is read again next time.
            let _ = atomic::write(&path, text.as_bytes());
        }
        found.extend(references);
    }
    Ok(found)
}

/// Notes the result of a scan: unused attachments get a date (once), used ones lose theirs.
pub fn record(conn: &mut Connection, used: &BTreeSet<String>, now: i64) -> Result<(), CoreError> {
    let stored: Vec<String> = conn
        .prepare("SELECT hash FROM attachment")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for hash in stored {
        if used.contains(&hash) {
            tx.execute("DELETE FROM attachment_unused WHERE hash = ?1", [&hash])?;
        } else {
            tx.execute(
                "INSERT OR IGNORE INTO attachment_unused (hash, since) VALUES (?1, ?2)",
                params![hash, now],
            )?;
        }
    }
    tx.execute(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('attachments_scanned_at', ?1)",
        [now.to_string()],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn report(conn: &Connection, now: i64) -> Result<UnusedAttachments, CoreError> {
    let cutoff = now - UNUSED_FOR_MS;
    let mut report = conn.query_row(
        "SELECT
           count(*) FILTER (WHERE u.since <= ?1), coalesce(sum(a.size) FILTER (WHERE u.since <= ?1), 0),
           count(*) FILTER (WHERE u.since > ?1), coalesce(sum(a.size) FILTER (WHERE u.since > ?1), 0)
         FROM attachment_unused u JOIN attachment a ON a.hash = u.hash",
        [cutoff],
        |row| {
            Ok(UnusedAttachments {
                due: row.get::<_, i64>(0)?.try_into().unwrap_or(0),
                due_bytes: row.get(1)?,
                waiting: row.get::<_, i64>(2)?.try_into().unwrap_or(0),
                waiting_bytes: row.get(3)?,
                scanned_at: None,
            })
        },
    )?;
    report.scanned_at =
        crate::db::meta_value(conn, "attachments_scanned_at")?.and_then(|value| value.parse().ok());
    Ok(report)
}

/// Deletes the attachments unused for 90 days: rows in one transaction, then the files. Run on
/// the writer thread right after a fresh [`record`], so storing the same content again either
/// comes first (and keeps it) or finds the file gone and writes it anew (Workspace::put_attachment).
pub fn delete_due(
    conn: &mut Connection,
    store: &AttachmentStore,
    now: i64,
) -> Result<Deleted, CoreError> {
    let cutoff = now - UNUSED_FOR_MS;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let due: Vec<(String, i64)> = tx
        .prepare(
            "SELECT u.hash, a.size FROM attachment_unused u JOIN attachment a ON a.hash = u.hash
             WHERE u.since <= ?1",
        )?
        .query_map([cutoff], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (hash, _) in &due {
        tx.execute("DELETE FROM attachment_unused WHERE hash = ?1", [hash])?;
        tx.execute("DELETE FROM attachment_ref WHERE hash = ?1", [hash])?;
        tx.execute("DELETE FROM attachment WHERE hash = ?1", [hash])?;
    }
    tx.commit()?;
    // Rows first: a file without a row is harmless, a row without its file is not.
    let mut deleted = Deleted::default();
    for (hash, size) in due {
        match store.remove(&hash) {
            Ok(()) => {
                deleted.files += 1;
                deleted.bytes += size;
            }
            // A file left behind is harmless: no row refers to it any more.
            Err(_) => continue,
        }
    }
    Ok(deleted)
}
