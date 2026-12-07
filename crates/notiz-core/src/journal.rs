//! Emergency journal (ARCHITECTURE §5.3, BH-SAVE-05, BH-SAVE-07).
//!
//! When an update cannot be written to the database (disk full, no permission, drive gone), it is
//! appended to this file at a second location and flushed to disk. On the next start (or as soon as
//! the database is writable again) [`replay`] moves the entries into the update log and only then
//! clears the journal. Replaying twice is harmless because CRDT updates are idempotent.
//!
//! Record layout (little endian), checksummed so a torn last record after a crash is detected:
//! `u32 doc_id length | doc_id | u32 device length | device | i64 created_at | u32 data length | data |
//!  32 bytes SHA-256 over everything before`.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use sha2::{Digest, Sha256};

use crate::atomic;
use crate::canvas;
use crate::collection;
use crate::db::now_ms;
use crate::error::{CoreError, ErrorKind};
use crate::update_log::{self, DocKind};
use crate::writer::Writer;

/// One journaled update.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JournalEntry {
    pub doc_id: String,
    pub device_id: String,
    pub created_at: i64,
    pub data: Vec<u8>,
}

/// Contents of the journal file; `ignored_bytes` > 0 means a torn record at the end was skipped.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct JournalContents {
    pub entries: Vec<JournalEntry>,
    pub ignored_bytes: usize,
}

pub struct Journal {
    path: PathBuf,
}

impl Journal {
    /// `path` should not be inside the workspace folder (a second location, ARCHITECTURE §5.3).
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Journal { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Appends updates and flushes them to disk before returning.
    pub fn append(
        &self,
        doc_id: &str,
        device_id: &str,
        updates: &[Vec<u8>],
    ) -> Result<(), CoreError> {
        let directory = self.path.parent().unwrap_or(Path::new("."));
        fs::create_dir_all(directory)?;
        let mut buffer = Vec::new();
        let now = now_ms();
        for data in updates {
            encode_record(&mut buffer, doc_id, device_id, now, data);
        }
        let is_new = !self.path.exists();
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)?;
        file.write_all(&buffer)?;
        file.sync_all()?;
        if is_new {
            // A new file only survives a power loss once its folder entry is flushed too.
            atomic::sync_directory(directory)?;
        }
        Ok(())
    }

    /// Reads all complete records. A torn or damaged tail is skipped and reported.
    pub fn read(&self) -> Result<JournalContents, CoreError> {
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(JournalContents::default());
            }
            Err(error) => return Err(error.into()),
        };
        let mut entries = Vec::new();
        let mut position = 0;
        while position < bytes.len() {
            match decode_record(&bytes[position..]) {
                Some((entry, length)) => {
                    entries.push(entry);
                    position += length;
                }
                None => break,
            }
        }
        Ok(JournalContents {
            entries,
            ignored_bytes: bytes.len() - position,
        })
    }

    pub fn is_empty(&self) -> Result<bool, CoreError> {
        match fs::metadata(&self.path) {
            Ok(metadata) => Ok(metadata.len() == 0),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(true),
            Err(error) => Err(error.into()),
        }
    }

    fn clear(&self) -> Result<(), CoreError> {
        atomic::write(&self.path, &[])
    }
}

/// What happened to updates handed to [`save`].
#[derive(Debug)]
pub enum SaveOutcome {
    /// Durably in the database; the UI may show "saved".
    Saved { last_seq: i64 },
    /// The database refused (see `error`), but the updates are durably in the emergency journal.
    Journaled { error: CoreError },
}

/// Writes updates to the database; if that fails for a storage reason, writes them to the journal.
/// Errors that the journal cannot fix (invalid update, unknown document) and a failing journal are
/// returned as errors: then the caller must keep the updates in memory.
pub fn save(
    writer: &Writer,
    journal: &Journal,
    doc_id: &str,
    updates: Vec<Vec<u8>>,
    device_id: &str,
) -> Result<SaveOutcome, CoreError> {
    let (doc, device) = (doc_id.to_owned(), device_id.to_owned());
    let to_write = updates.clone();
    match writer.run(move |conn| update_log::append(conn, &doc, &to_write, &device)) {
        Ok(last_seq) => Ok(SaveOutcome::Saved { last_seq }),
        Err(error) if is_storage_problem(&error) => {
            journal.append(doc_id, device_id, &updates)?;
            Ok(SaveOutcome::Journaled { error })
        }
        Err(error) => Err(error),
    }
}

fn is_storage_problem(error: &CoreError) -> bool {
    matches!(
        error.kind(),
        ErrorKind::DiskFull
            | ErrorKind::PermissionDenied
            | ErrorKind::Locked
            | ErrorKind::Damaged
            | ErrorKind::Other
    ) && !matches!(
        error,
        CoreError::InvalidUpdate(_) | CoreError::UnknownDocument(_)
    )
}

/// Result of [`replay`], for the message "restored N changes" (BH-SAVE-07).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ReplayReport {
    pub entries: usize,
    pub documents: usize,
    /// Documents that were missing in the database and had to be created (kind "page").
    pub created_documents: Vec<String>,
    pub ignored_bytes: usize,
}

/// Moves all journal entries into the update log in one transaction, then clears the journal.
/// Writer thread only (or before the writer starts).
pub fn replay(conn: &mut Connection, journal: &Journal) -> Result<ReplayReport, CoreError> {
    let contents = journal.read()?;
    if contents.entries.is_empty() {
        if contents.ignored_bytes > 0 {
            journal.clear()?;
        }
        return Ok(ReplayReport {
            ignored_bytes: contents.ignored_bytes,
            ..ReplayReport::default()
        });
    }
    let mut report = ReplayReport {
        entries: contents.entries.len(),
        ignored_bytes: contents.ignored_bytes,
        ..ReplayReport::default()
    };
    let mut documents = std::collections::BTreeSet::new();
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for entry in &contents.entries {
        let exists = tx
            .query_row("SELECT 1 FROM doc WHERE id = ?1", [&entry.doc_id], |_| {
                Ok(())
            })
            .optional()?
            .is_some();
        if !exists {
            // Better a page with the rescued content than losing it.
            tx.execute(
                "INSERT INTO doc (id, kind, created_at) VALUES (?1, ?2, ?3)",
                params![entry.doc_id, DocKind::Page.as_str(), now_ms()],
            )?;
            report.created_documents.push(entry.doc_id.clone());
        }
        documents.insert(entry.doc_id.clone());
    }
    tx.commit()?;
    for doc_id in &documents {
        let updates: Vec<Vec<u8>> = contents
            .entries
            .iter()
            .filter(|entry| &entry.doc_id == doc_id)
            .map(|entry| entry.data.clone())
            .collect();
        let device = contents
            .entries
            .iter()
            .find(|entry| &entry.doc_id == doc_id)
            .map_or("journal", |entry| entry.device_id.as_str());
        update_log::append(conn, doc_id, &updates, device)?;
        if report.created_documents.contains(doc_id) {
            let kind = kind_by_content(&update_log::load_doc(conn, doc_id)?);
            conn.execute(
                "UPDATE doc SET kind = ?2 WHERE id = ?1",
                params![doc_id, kind.as_str()],
            )?;
        }
    }
    // Only now, with everything committed, may the journal be emptied.
    journal.clear()?;
    report.documents = documents.len();
    Ok(report)
}

/// What a rescued document is, which the journal does not note: a wrong kind would hide it from the
/// search, and the export refuses a page with other content.
fn kind_by_content(doc: &yrs::Doc) -> DocKind {
    use yrs::{ReadTxn, Transact};

    let txn = doc.transact();
    let names: Vec<&str> = txn.root_refs().map(|(name, _)| name).collect();
    if names.contains(&canvas::ELEMENTS) {
        DocKind::Canvas
    } else if names.contains(&collection::PROPERTIES) {
        DocKind::Database
    } else {
        DocKind::Page
    }
}

fn encode_record(
    buffer: &mut Vec<u8>,
    doc_id: &str,
    device_id: &str,
    created_at: i64,
    data: &[u8],
) {
    let start = buffer.len();
    for part in [doc_id.as_bytes(), device_id.as_bytes()] {
        buffer.extend_from_slice(&(part.len() as u32).to_le_bytes());
        buffer.extend_from_slice(part);
    }
    buffer.extend_from_slice(&created_at.to_le_bytes());
    buffer.extend_from_slice(&(data.len() as u32).to_le_bytes());
    buffer.extend_from_slice(data);
    let checksum = Sha256::digest(&buffer[start..]);
    buffer.extend_from_slice(&checksum);
}

/// Reads fixed-size pieces from a byte slice; every read fails cleanly at the end of the data.
struct Cursor<'a> {
    bytes: &'a [u8],
    position: usize,
}

impl<'a> Cursor<'a> {
    fn take(&mut self, length: usize) -> Option<&'a [u8]> {
        let end = self.position.checked_add(length)?;
        let slice = self.bytes.get(self.position..end)?;
        self.position = end;
        Some(slice)
    }

    fn u32(&mut self) -> Option<usize> {
        Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?) as usize)
    }

    fn string(&mut self) -> Option<String> {
        let length = self.u32()?;
        String::from_utf8(self.take(length)?.to_vec()).ok()
    }
}

/// Decodes one record; `None` for a torn, truncated or damaged record.
fn decode_record(bytes: &[u8]) -> Option<(JournalEntry, usize)> {
    let mut cursor = Cursor { bytes, position: 0 };
    let doc_id = cursor.string()?;
    let device_id = cursor.string()?;
    let created_at = i64::from_le_bytes(cursor.take(8)?.try_into().ok()?);
    let data_length = cursor.u32()?;
    let data = cursor.take(data_length)?.to_vec();
    let body_length = cursor.position;
    let checksum = cursor.take(32)?;
    if Sha256::digest(&bytes[..body_length]).as_slice() != checksum {
        return None;
    }
    Some((
        JournalEntry {
            doc_id,
            device_id,
            created_at,
            data,
        },
        cursor.position,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_round_trip() {
        let mut buffer = Vec::new();
        encode_record(&mut buffer, "doc", "device", 42, &[1, 2, 3]);
        encode_record(&mut buffer, "doc2", "d", 43, &[]);
        let (first, length) = decode_record(&buffer).unwrap();
        assert_eq!(first.doc_id, "doc");
        assert_eq!(first.data, vec![1, 2, 3]);
        let (second, _) = decode_record(&buffer[length..]).unwrap();
        assert_eq!((second.doc_id.as_str(), second.created_at), ("doc2", 43));
    }

    #[test]
    fn torn_or_damaged_records_are_rejected() {
        let mut buffer = Vec::new();
        encode_record(&mut buffer, "doc", "device", 42, &[9; 100]);
        for cut in [1, 10, buffer.len() - 1] {
            assert!(decode_record(&buffer[..cut]).is_none(), "cut at {cut}");
        }
        let middle = buffer.len() / 2;
        buffer[middle] ^= 0xff;
        assert!(decode_record(&buffer).is_none());
    }
}
