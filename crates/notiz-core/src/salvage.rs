//! Rescue from a damaged database (roadmap M5-10, R-25, D-64).
//!
//! After the newest backup was put in place of a damaged database (DS-T06), everything that can
//! still be read from the damaged file is merged in (CRDT, like D-60): changes since the backup
//! are kept, and saves from the emergency journal that build on them become visible again.
//! Documents whose pages are damaged are skipped and reported; the damaged file itself is only
//! read, never changed, and stays in `recovered/`. Without any backup the readable documents go
//! into the new, empty database, which also takes over the workspace's identity.

use std::path::Path;

use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use yrs::Doc;

use crate::error::CoreError;
use crate::projection;
use crate::update_log::{self, DocKind, Merged};

/// Documents merged per transaction: bounded memory for large workspaces.
const BATCH: usize = 200;

/// A page that could not be read from the damaged file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnreadablePage {
    pub id: String,
    /// Its title in the page tree; `None` if the tree does not know the page (newer than the
    /// backup, and the tree's newer state was unreadable too).
    pub title: Option<String>,
}

/// What [`salvage`] took over.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SalvageReport {
    /// Pages with changes from the damaged file that the workspace did not have.
    pub pages: usize,
    pub unreadable: Vec<UnreadablePage>,
    /// The page tree could not be read: pages created since the backup are missing from it.
    pub tree_unreadable: bool,
    /// Nothing could be read at all (e.g. the file header is destroyed).
    pub failed: Option<String>,
}

/// Merges every readable document of `damaged` into `conn` (a checked database, before the writer
/// starts). Never fails: what cannot be done is in the report.
pub fn salvage(
    conn: &mut Connection,
    damaged: &Path,
    device_id: &str,
    adopt_identity: bool,
) -> SalvageReport {
    let mut report = SalvageReport::default();
    if let Err(error) = run(conn, damaged, device_id, adopt_identity, &mut report) {
        report.failed = Some(error.to_string());
    }
    report
}

fn run(
    conn: &mut Connection,
    damaged: &Path,
    device_id: &str,
    adopt_identity: bool,
    report: &mut SalvageReport,
) -> Result<(), CoreError> {
    let source = Connection::open_with_flags(damaged, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    // Without a readable schema nothing can be found in the file; say so once instead of naming
    // every page as unreadable.
    source.query_row("SELECT count(*) FROM sqlite_schema", [], |_| Ok(()))?;
    // The damaged file's list of documents; if that is unreadable, at least the documents the
    // restored state knows.
    let documents = list_documents(&source).or_else(|_| list_documents(conn))?;
    let tree_id = meta(&source, "workspace_doc_id").or_else(|_| meta(conn, "workspace_doc_id"))?;

    for batch in documents.chunks(BATCH) {
        let mut readable: Vec<(&str, DocKind, Doc)> = Vec::with_capacity(batch.len());
        for (id, kind) in batch {
            match update_log::load_doc(&source, id) {
                Ok(doc) => readable.push((id, *kind, doc)),
                Err(_) if tree_id.as_deref() == Some(id.as_str()) => report.tree_unreadable = true,
                Err(_) => report.unreadable.push(UnreadablePage {
                    id: id.clone(),
                    title: None,
                }),
            }
        }
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        for (id, kind, doc) in &readable {
            let merged = update_log::merge_into(&tx, id, *kind, doc, device_id)?;
            if *kind == DocKind::Page && merged != Merged::Unchanged {
                report.pages += 1;
            }
        }
        tx.commit()?;
    }
    copy_attachment_rows(&source, conn)?;
    if adopt_identity {
        adopt(&source, conn, tree_id.as_deref(), report.tree_unreadable)?;
    }
    name_unreadable(conn, &mut report.unreadable);
    Ok(())
}

/// Titles from the page tree as it is now (backup plus what was taken over); best effort.
fn name_unreadable(conn: &Connection, unreadable: &mut [UnreadablePage]) {
    if unreadable.is_empty() {
        return;
    }
    let Ok(Some(tree_id)) = meta(conn, "workspace_doc_id") else {
        return;
    };
    let Ok(pages) = projection::pages_of_workspace(conn, &tree_id) else {
        return;
    };
    for page in unreadable {
        page.title = pages
            .iter()
            .find(|row| row.id == page.id)
            .map(|row| row.title.clone());
    }
}

fn list_documents(conn: &Connection) -> Result<Vec<(String, DocKind)>, CoreError> {
    let rows: Vec<(String, String)> = conn
        .prepare("SELECT id, kind FROM doc ORDER BY id")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    Ok(rows
        .into_iter()
        .filter_map(|(id, kind)| DocKind::parse(&kind).map(|kind| (id, kind)))
        .collect())
}

fn meta(conn: &Connection, key: &str) -> Result<Option<String>, CoreError> {
    Ok(conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()?)
}

/// Attachment files live next to the database and are untouched; only their rows come along.
fn copy_attachment_rows(source: &Connection, conn: &mut Connection) -> Result<(), CoreError> {
    type Row = (String, i64, String, Option<String>, i64);
    // Best effort: a damaged attachment table leaves the files in place for a later look.
    let Ok(rows) = source
        .prepare("SELECT hash, size, mime, original_name, created_at FROM attachment")
        .and_then(|mut statement| {
            statement
                .query_map([], |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                })?
                .collect::<Result<Vec<Row>, _>>()
        })
    else {
        return Ok(());
    };
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for (hash, size, mime, name, created_at) in &rows {
        tx.execute(
            "INSERT OR IGNORE INTO attachment (hash, size, mime, original_name, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params![hash, size, mime, name, created_at],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Without a backup the new database takes over the workspace's identity: its id (the emergency
/// journal is named after it), its name and – if it could be read – its page tree.
fn adopt(
    source: &Connection,
    conn: &mut Connection,
    tree_id: Option<&str>,
    tree_unreadable: bool,
) -> Result<(), CoreError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut keys = vec!["workspace_id", "created_at", "name"];
    if tree_id.is_some() && !tree_unreadable {
        keys.push("workspace_doc_id");
    }
    for key in keys {
        if let Ok(Some(value)) = meta(source, key) {
            tx.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)",
                [key, value.as_str()],
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}
