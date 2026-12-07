//! The calendar (M19-2, D-93): the date values of all collections within a time window. Own events
//! are records of a collection "Termine"; every other collection with a date property shows too
//! ("connected everywhere"). Read from the projection of the records (`record_value`, index
//! `value_by_num`), never from the documents themselves.

use std::collections::HashMap;

use rusqlite::{Connection, params};
use serde::Serialize;

use crate::collection::{Value, date_ms};
use crate::error::CoreError;
use crate::search::{hidden_pages, page_tree};

/// How far before the window an event may start and still reach into it (long trips, terms).
const LOOKBACK_MS: f64 = 366.0 * 86_400_000.0;
/// More is never shown in one window; it also bounds the work.
const MAX_ITEMS: usize = 5000;

/// One date value of a record, as the calendar shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarItem {
    pub record_id: String,
    pub collection_id: String,
    pub collection_title: String,
    pub property_id: String,
    pub property_name: String,
    pub title: String,
    /// "2026-11-10" for a whole day (floating, G6), else ISO with offset ("2026-11-10T09:30:00+01:00").
    pub start: String,
    pub end: Option<String>,
    pub tz: Option<String>,
}

/// The date values that touch `[from_ms, to_ms)` (ms since 1970), in order of their start.
pub fn items(conn: &Connection, from_ms: f64, to_ms: f64) -> Result<Vec<CalendarItem>, CoreError> {
    let tree = page_tree(conn)?;
    let hidden = hidden_pages(conn)?;
    // Date properties of collections that can be seen (not in the trash, not below it).
    let properties: Vec<(String, String, String)> = conn
        .prepare(
            "SELECT collection_id, property_id, name FROM collection_property
             WHERE type = 'date' AND deleted_at IS NULL",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    let mut statement = conn.prepare_cached(
        "SELECT v.record_id, r.title, v.json FROM record_value v
         JOIN record r ON r.id = v.record_id
         WHERE v.property_id = ?1 AND v.kind = 'date' AND v.num >= ?2 AND v.num < ?3
           AND r.collection_id = ?4 AND r.trashed_at IS NULL",
    )?;
    let mut found = Vec::new();
    let mut seen_collections: HashMap<String, Option<String>> = HashMap::new();
    for (collection_id, property_id, property_name) in properties {
        let title = seen_collections
            .entry(collection_id.clone())
            .or_insert_with(|| {
                tree.get(&collection_id)
                    .filter(|_| !hidden.contains(&collection_id))
                    .map(|(_, title)| title.clone())
            })
            .clone();
        let Some(collection_title) = title else {
            continue;
        };
        let rows = statement.query_map(
            params![property_id, from_ms - LOOKBACK_MS, to_ms, collection_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )?;
        for row in rows {
            let (record_id, record_title, json) = row?;
            let Ok(Value::Date { start, end, tz }) = serde_json::from_str::<Value>(&json) else {
                continue;
            };
            if !touches(&start, end.as_deref(), from_ms, to_ms) {
                continue;
            }
            found.push(CalendarItem {
                record_id,
                collection_id: collection_id.clone(),
                collection_title: collection_title.clone(),
                property_id: property_id.clone(),
                property_name: property_name.clone(),
                title: record_title,
                start,
                end,
                tz,
            });
        }
    }
    found.sort_by(|a, b| {
        let key = |item: &CalendarItem| date_ms(&item.start).unwrap_or(f64::MAX);
        key(a)
            .total_cmp(&key(b))
            .then_with(|| a.record_id.cmp(&b.record_id))
    });
    found.truncate(MAX_ITEMS);
    Ok(found)
}

/// Whether a value from `start` to `end` overlaps the window. A whole day lasts until its end; a
/// value without end is a moment (or one day).
fn touches(start: &str, end: Option<&str>, from_ms: f64, to_ms: f64) -> bool {
    let Some(begin) = date_ms(start) else {
        return false;
    };
    let last = end.and_then(date_ms).unwrap_or(begin);
    // A day without time ends at midnight after it.
    let finish = if end.unwrap_or(start).len() == 10 {
        last + 86_400_000.0
    } else {
        last
    };
    begin < to_ms && finish > from_ms
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: f64 = 86_400_000.0;

    #[test]
    fn values_touch_the_window_by_their_whole_length() {
        let from = date_ms("2026-11-10").unwrap_or_default();
        let to = from + 7.0 * DAY;
        assert!(touches("2026-11-10", None, from, to), "a day at the start");
        assert!(
            !touches("2026-11-09", None, from, to),
            "the day before ends at midnight"
        );
        assert!(
            touches("2026-11-01", Some("2026-11-10"), from, to),
            "a stretch reaching in"
        );
        assert!(
            !touches("2026-11-17", None, from, to),
            "the day after the window"
        );
        assert!(
            touches("2026-11-16T23:30:00+00:00", None, from, to),
            "a moment inside"
        );
        assert!(!touches("not a date", None, from, to));
    }
}
