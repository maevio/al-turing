//! The marker overview (M14-7, NAV-21) and the search by marker (SR-10): every paragraph marker and
//! check list item on the visible pages and records, read from `block_marker`, which the indexer
//! keeps in step with the documents and which can always be rebuilt (DS-09). Ticking off happens in
//! the page documents (frontend); this only reads.

use std::collections::HashMap;

use rusqlite::{Connection, params};
use serde::Serialize;

use crate::backlinks::Places;
use crate::error::CoreError;
use crate::search_filter::{SearchFilter, allowed_pages};

/// A marker on a block, or a check list item (`marker_id` = [`crate::crdt_text::CHECKLIST`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkerPlace {
    pub page_id: String,
    pub title: String,
    /// Titles above the page (for a record: the way to its collection and the collection).
    pub path: Vec<String>,
    pub block_id: String,
    pub marker_id: String,
    /// When it was ticked off (ms since 1970); `None` while open; `Some(0)`: done, time unknown.
    pub done_at: Option<i64>,
    /// The block's text; page links in it stand as U+FFFC, target id, U+FFFC.
    pub context: String,
    /// When the page's content last changed (ms since 1970), for grouping by date.
    pub edited_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkerOverview {
    pub places: Vec<MarkerPlace>,
    /// More places exist than `limit` allowed; open ones come first.
    pub truncated: bool,
}

/// The markers and check list items on visible pages that the filter lets through (SR-07): open ones
/// before done ones, then by the page's place in the tree and the block's position. At most `limit`.
pub fn marker_places(
    conn: &Connection,
    limit: usize,
    filter: &SearchFilter,
) -> Result<MarkerOverview, CoreError> {
    let allowed = allowed_pages(conn, filter)?;
    let places = Places::read(conn)?;
    let mut statement = conn.prepare(
        "SELECT m.page_id, m.block_id, m.marker_id, m.done_at, m.context, a.edited_at, m.block_order
         FROM block_marker m LEFT JOIN page_activity a ON a.doc_id = m.page_id",
    )?;
    let rows = statement.query_map(params![], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<i64>>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, Option<i64>>(5)?,
            row.get::<_, i64>(6)?,
        ))
    })?;
    // Every page is looked up once, whatever the number of its markers.
    let mut shown: HashMap<String, Option<(String, Vec<String>)>> = HashMap::new();
    let mut found = Vec::new();
    for row in rows {
        let (page_id, block_id, marker_id, done_at, context, edited_at, order) = row?;
        if allowed
            .as_ref()
            .is_some_and(|allowed| !allowed.contains(&page_id))
        {
            continue;
        }
        if !shown.contains_key(&page_id) {
            let place = places.of(conn, &page_id)?;
            shown.insert(page_id.clone(), place);
        }
        let Some(Some((title, path))) = shown.get(&page_id) else {
            continue;
        };
        found.push((
            order,
            MarkerPlace {
                page_id,
                title: title.clone(),
                path: path.clone(),
                block_id,
                marker_id,
                done_at,
                context,
                edited_at,
            },
        ));
    }
    found.sort_by(|(order_a, a), (order_b, b)| {
        (
            a.done_at.is_some(),
            &a.path,
            &a.title,
            &a.page_id,
            order_a,
            &a.marker_id,
        )
            .cmp(&(
                b.done_at.is_some(),
                &b.path,
                &b.title,
                &b.page_id,
                order_b,
                &b.marker_id,
            ))
    });
    let truncated = found.len() > limit;
    found.truncate(limit);
    Ok(MarkerOverview {
        places: found.into_iter().map(|(_, place)| place).collect(),
        truncated,
    })
}
