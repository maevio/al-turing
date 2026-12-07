//! Projections: SQL tables derived from the CRDT documents (D-08). They can always be rebuilt.
//!
//! The page list mirrors the `pages` map of the workspace document written by the frontend
//! (`src/features/workspace/tree.ts`; contract test: `tests/fixtures/workspace-v1.bin`).
//! Parent ids are stored as written; cycle resolution is a display concern of the frontend.
//! Templates (`template: true`, D-108) are pages too, but stay out of this projection: nothing that
//! lists pages (search, backlinks, markers, recent edits, Markdown export) should show them.

use rusqlite::{Connection, TransactionBehavior, params};
use yrs::any::Number;
use yrs::{Any, Map, Out, Transact};

use crate::error::CoreError;
use crate::update_log;

/// One row of the `page` table.
#[derive(Debug, Clone, PartialEq)]
pub struct PageRow {
    pub id: String,
    pub parent_id: Option<String>,
    pub sort_key: String,
    pub title: String,
    pub icon: Option<String>,
    pub kind: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub trashed_at: Option<i64>,
    /// A template (D-108): kept out of the `page` table.
    pub template: bool,
}

/// Reads the page records of a workspace document.
pub fn pages_of_workspace(
    conn: &Connection,
    workspace_doc_id: &str,
) -> Result<Vec<PageRow>, CoreError> {
    let doc = update_log::load_doc(conn, workspace_doc_id)?;
    let pages = doc.get_or_insert_map("pages");
    let txn = doc.transact();
    let mut rows = Vec::new();
    for (id, value) in pages.iter(&txn) {
        let Out::YMap(entry) = value else {
            continue; // not a page record; never written by our frontend
        };
        let text = |key: &str| match entry.get(&txn, key) {
            Some(Out::Any(Any::String(value))) => Some(value.to_string()),
            _ => None,
        };
        let number = |key: &str| match entry.get(&txn, key) {
            Some(Out::Any(Any::Number(Number::Int(value)))) => Some(value),
            // Timestamps are whole milliseconds; truncating a float is safe here.
            Some(Out::Any(Any::Number(Number::Float(value)))) => Some(value as i64),
            _ => None,
        };
        rows.push(PageRow {
            id: id.to_owned(),
            parent_id: text("parentId"),
            sort_key: text("sortKey").unwrap_or_else(|| "a0".into()),
            title: text("title").unwrap_or_default(),
            icon: text("icon"),
            kind: text("kind").unwrap_or_else(|| "flow".into()),
            created_at: number("createdAt").unwrap_or(0),
            updated_at: number("updatedAt").unwrap_or(0),
            trashed_at: number("trashedAt"),
            template: matches!(entry.get(&txn, "template"), Some(Out::Any(Any::Bool(true)))),
        });
    }
    rows.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(rows)
}

/// Replaces the `page` table with the current content of the workspace document in one
/// transaction. Returns the number of pages (templates not counted). Writer thread only.
pub fn rebuild_pages(conn: &mut Connection, workspace_doc_id: &str) -> Result<usize, CoreError> {
    let mut rows = pages_of_workspace(conn, workspace_doc_id)?;
    rows.retain(|row| !row.template);
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute("DELETE FROM page", [])?;
    {
        let mut insert = tx.prepare(
            "INSERT INTO page (id, parent_id, sort_key, title, icon, kind, created_at, updated_at, trashed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )?;
        for row in &rows {
            insert.execute(params![
                row.id,
                row.parent_id,
                row.sort_key,
                row.title,
                row.icon,
                row.kind,
                row.created_at,
                row.updated_at,
                row.trashed_at
            ])?;
        }
    }
    tx.commit()?;
    Ok(rows.len())
}
