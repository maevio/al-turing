//! The pages changed last (NAV-07, M14-3): from `page_activity`, which the indexer keeps. Pages in
//! the trash (and below it) stay out; records are not in the tree and not listed here.

use rusqlite::{Connection, params};
use serde::Serialize;

use crate::error::CoreError;
use crate::search::hidden_pages;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentEdit {
    pub page_id: String,
    /// Milliseconds since 1970.
    pub edited_at: i64,
}

/// The `limit` pages of the tree whose content changed last, newest first.
pub fn recently_edited(conn: &Connection, limit: usize) -> Result<Vec<RecentEdit>, CoreError> {
    let hidden = hidden_pages(conn)?;
    let mut statement = conn.prepare(
        "SELECT a.doc_id, a.edited_at FROM page_activity a JOIN page p ON p.id = a.doc_id
         ORDER BY a.edited_at DESC, a.doc_id",
    )?;
    let rows = statement.query_map(params![], |row| {
        Ok(RecentEdit {
            page_id: row.get(0)?,
            edited_at: row.get(1)?,
        })
    })?;
    let mut found = Vec::new();
    for row in rows {
        let row = row?;
        if hidden.contains(&row.page_id) {
            continue;
        }
        found.push(row);
        if found.len() >= limit {
            break;
        }
    }
    Ok(found)
}
