//! Append-only log of CRDT updates per document (D-08). Rows in `doc_update` are never changed;
//! only compaction in the `snapshot` module may delete rows that a snapshot already covers.

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use yrs::updates::decoder::Decode;
use yrs::{Doc, ReadTxn, StateVector, Transact, Update};

use crate::db::now_ms;
use crate::error::CoreError;

/// Kinds of documents (ARCHITECTURE §3.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocKind {
    Workspace,
    Page,
    Canvas,
    Database,
}

impl DocKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            DocKind::Workspace => "workspace",
            DocKind::Page => "page",
            DocKind::Canvas => "canvas",
            DocKind::Database => "database",
        }
    }

    pub(crate) fn parse(kind: &str) -> Option<DocKind> {
        [
            DocKind::Workspace,
            DocKind::Page,
            DocKind::Canvas,
            DocKind::Database,
        ]
        .into_iter()
        .find(|candidate| candidate.as_str() == kind)
    }
}

/// New globally unique, time-ordered id (UUIDv7) for documents.
pub fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

/// Registers a new document. Writer thread only.
pub fn create_doc(conn: &Connection, id: &str, kind: DocKind) -> Result<(), CoreError> {
    conn.execute(
        "INSERT INTO doc (id, kind, created_at) VALUES (?1, ?2, ?3)",
        params![id, kind.as_str(), now_ms()],
    )?;
    Ok(())
}

/// Appends updates to a document in one durable transaction and returns the last sequence number.
/// Every update is decoded first, so corrupt bytes are rejected instead of stored. Writer thread only.
pub fn append(
    conn: &mut Connection,
    doc_id: &str,
    updates: &[Vec<u8>],
    device_id: &str,
) -> Result<i64, CoreError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let last_seq = append_in(&tx, doc_id, updates, device_id)?;
    tx.commit()?;
    Ok(last_seq)
}

/// [`append`] inside a transaction the caller holds, e.g. to store several documents at once.
/// Writer thread only.
pub fn append_in(
    tx: &Connection,
    doc_id: &str,
    updates: &[Vec<u8>],
    device_id: &str,
) -> Result<i64, CoreError> {
    for update in updates {
        Update::decode_v1(update).map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    }
    let exists = tx
        .query_row("SELECT 1 FROM doc WHERE id = ?1", [doc_id], |_| Ok(()))
        .optional()?
        .is_some();
    if !exists {
        return Err(CoreError::UnknownDocument(doc_id.to_owned()));
    }
    let now = now_ms();
    let mut last_seq = 0;
    let mut insert = tx.prepare_cached(
        "INSERT INTO doc_update (doc_id, data, device_id, created_at) VALUES (?1, ?2, ?3, ?4)",
    )?;
    for update in updates {
        insert.execute(params![doc_id, update, device_id, now])?;
        last_seq = tx.last_insert_rowid();
    }
    Ok(last_seq)
}

/// Rebuilds the current state of a document: newest snapshot plus all later updates.
///
/// All parts are merged with `merge_updates_v1` first and applied in one step. Applying updates one
/// by one in a different order than they were created can leave yrs 0.28 with items that never get
/// integrated (found by the DS-T11 property test, D-33); merging first is order-independent.
pub fn load_doc(conn: &Connection, doc_id: &str) -> Result<Doc, CoreError> {
    // One statement, so snapshot and updates come from the same state of the database: read in
    // two steps, a compaction in between (snapshot added, old updates removed) would make the
    // updates between the two snapshots disappear from the loaded document.
    let mut statement = conn.prepare_cached(
        "WITH newest AS (
           SELECT state, upto_seq FROM doc_snapshot WHERE doc_id = ?1
           ORDER BY upto_seq DESC LIMIT 1)
         SELECT state FROM (
           SELECT 0 AS part, 0 AS seq, state FROM newest
           UNION ALL
           SELECT 1, seq, data FROM doc_update
           WHERE doc_id = ?1 AND seq > COALESCE((SELECT upto_seq FROM newest), 0))
         ORDER BY part, seq",
    )?;
    let parts = statement
        .query_map([doc_id], |row| row.get::<_, Vec<u8>>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    let doc = Doc::new();
    if !parts.is_empty() {
        let merged = yrs::merge_updates_v1(parts.iter().map(Vec::as_slice))
            .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
        let mut txn = doc.transact_mut();
        apply(&mut txn, &merged)?;
    }
    Ok(doc)
}

/// What [`merge_into`] did with one document.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Merged {
    /// The document was new here and was created.
    Added,
    /// It existed; the other copy had changes this one lacked, now appended.
    Changed,
    /// Nothing new.
    Unchanged,
}

/// Brings another copy of a document in (CRDT merge, D-60): creates it if missing, otherwise
/// appends only what this database does not have yet. Nothing is removed or replaced.
pub fn merge_into(
    tx: &Connection,
    doc_id: &str,
    kind: DocKind,
    other: &Doc,
    device_id: &str,
) -> Result<Merged, CoreError> {
    let exists = tx
        .query_row("SELECT 1 FROM doc WHERE id = ?1", [doc_id], |_| Ok(()))
        .optional()?
        .is_some();
    let ours = if exists {
        load_doc(tx, doc_id)?.transact().state_vector()
    } else {
        create_doc(tx, doc_id, kind)?;
        StateVector::default()
    };
    let missing = other.transact().encode_state_as_update_v1(&ours);
    let empty = Update::decode_v1(&missing)
        .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?
        .is_empty();
    if !empty {
        append_in(tx, doc_id, &[missing], device_id)?;
    }
    Ok(match (exists, empty) {
        (false, _) => Merged::Added,
        (true, false) => Merged::Changed,
        (true, true) => Merged::Unchanged,
    })
}

/// The full current state as one update (what the frontend loads into its Yjs document).
pub fn load_state(conn: &Connection, doc_id: &str) -> Result<Vec<u8>, CoreError> {
    let doc = load_doc(conn, doc_id)?;
    let txn = doc.transact();
    Ok(txn.encode_state_as_update_v1(&StateVector::default()))
}

fn apply(txn: &mut yrs::TransactionMut<'_>, data: &[u8]) -> Result<(), CoreError> {
    let update =
        Update::decode_v1(data).map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    txn.apply_update(update)
        .map_err(|error| CoreError::InvalidUpdate(error.to_string()))
}
