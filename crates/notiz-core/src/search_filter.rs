//! Filters of the search (SR-07, D-137): below a page, by kind, by the time of the last change or of
//! the creation, and by tags (D-144). They narrow the search by words and the search by marker alike.
//! The window in time comes from the frontend as a moment, because only the frontend knows where
//! "today" starts for the user; tags come as the pages that carry them, because the tags live in the
//! workspace document the frontend holds.

use std::collections::HashSet;

use rusqlite::{Connection, params};
use serde::Deserialize;

use crate::error::CoreError;

/// The kinds of pages a search can be narrowed to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PageKind {
    /// A page of blocks.
    Flow,
    /// A collection, together with its records.
    Database,
    /// A canvas.
    Canvas,
}

impl PageKind {
    /// The kind as the page table names it.
    fn name(self) -> &'static str {
        match self {
            Self::Flow => "flow",
            Self::Database => "database",
            Self::Canvas => "canvas",
        }
    }
}

/// What a search is narrowed to; a field left out narrows nothing.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct SearchFilter {
    /// Only this page, the pages below it and the records of the collections among them.
    pub under: Option<String>,
    pub kind: Option<PageKind>,
    /// Only what changed at this moment or later (ms since 1970): content, title, place or icon.
    pub changed_since: Option<i64>,
    /// Only what was created at this moment or later (ms since 1970).
    pub created_since: Option<i64>,
    /// Only these pages and the records of the collections among them: the pages with the tags
    /// asked for (D-144).
    pub only_pages: Option<Vec<String>>,
    /// Not these pages, nor the records of the collections among them: the pages with the tags to
    /// leave out (D-144).
    pub except_pages: Option<Vec<String>>,
}

impl SearchFilter {
    /// Whether the filter leaves anything out at all.
    pub fn narrows(&self) -> bool {
        self.under.is_some()
            || self.kind.is_some()
            || self.changed_since.is_some()
            || self.created_since.is_some()
            || self.only_pages.is_some()
            || self.except_pages.is_some()
    }

    fn in_time(&self, created: i64, changed: i64) -> bool {
        self.created_since.is_none_or(|since| created >= since)
            && self.changed_since.is_none_or(|since| changed >= since)
    }
}

/// The pages and records the filter lets through; `None` if it narrows nothing. Pages in the trash
/// may be among them: leaving those out stays the business of each search.
pub fn allowed_pages(
    conn: &Connection,
    filter: &SearchFilter,
) -> Result<Option<HashSet<String>>, CoreError> {
    if !filter.narrows() {
        return Ok(None);
    }
    let below = match &filter.under {
        Some(root) => Some(below(conn, root)?),
        None => None,
    };
    let inside = |id: &str| below.as_ref().is_none_or(|below| below.contains(id));
    let only: Option<HashSet<&str>> = filter
        .only_pages
        .as_ref()
        .map(|ids| ids.iter().map(String::as_str).collect());
    let except: HashSet<&str> = filter
        .except_pages
        .iter()
        .flatten()
        .map(String::as_str)
        .collect();
    // A record counts where its collection stands, like below a page and by kind.
    let tagged = |ids: &[&str]| {
        only.as_ref()
            .is_none_or(|only| ids.iter().any(|id| only.contains(id)))
            && !ids.iter().any(|id| except.contains(id))
    };
    let mut allowed = HashSet::new();

    // The last change of a page is the later one of its entry in the tree and of its content.
    let mut pages = conn.prepare(
        "SELECT p.id, p.kind, p.created_at, MAX(p.updated_at, COALESCE(a.edited_at, 0))
         FROM page p LEFT JOIN page_activity a ON a.doc_id = p.id",
    )?;
    let rows = pages.query_map(params![], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, i64>(3)?,
        ))
    })?;
    for row in rows {
        let (id, kind, created, changed) = row?;
        if inside(&id)
            && tagged(&[id.as_str()])
            && filter.kind.is_none_or(|wanted| wanted.name() == kind)
            && filter.in_time(created, changed)
        {
            allowed.insert(id);
        }
    }

    // Records are not in the tree: they count where their collection stands, and as a collection.
    if filter
        .kind
        .is_none_or(|wanted| wanted == PageKind::Database)
    {
        let mut records = conn.prepare(
            "SELECT r.id, r.collection_id, r.created_at, MAX(r.updated_at, COALESCE(a.edited_at, 0))
             FROM record r LEFT JOIN page_activity a ON a.doc_id = r.id",
        )?;
        let rows = records.query_map(params![], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })?;
        for row in rows {
            let (id, collection, created, changed) = row?;
            if (inside(&collection) || inside(&id))
                && tagged(&[collection.as_str(), id.as_str()])
                && filter.in_time(created, changed)
            {
                allowed.insert(id);
            }
        }
    }
    Ok(Some(allowed))
}

/// A page (or record) and every page below it.
fn below(conn: &Connection, root: &str) -> Result<HashSet<String>, CoreError> {
    let ids = conn
        .prepare(
            // UNION (not UNION ALL) stops at pages already seen, so even a cycle ends.
            "WITH RECURSIVE below(id) AS (
               SELECT ?1
               UNION SELECT p.id FROM page p JOIN below b ON p.parent_id = b.id)
             SELECT id FROM below",
        )?
        .query_map([root], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_frontend_sends_and_refuses_the_rest() {
        let filter: SearchFilter = serde_json::from_str(
            r#"{"under":"p1","kind":"database","changedSince":10,"createdSince":null,
                "onlyPages":["p2"],"exceptPages":[]}"#,
        )
        .unwrap();
        assert_eq!(
            filter,
            SearchFilter {
                under: Some("p1".into()),
                kind: Some(PageKind::Database),
                changed_since: Some(10),
                created_since: None,
                only_pages: Some(vec!["p2".into()]),
                except_pages: Some(Vec::new()),
            }
        );
        assert!(filter.narrows());
        assert!(!SearchFilter::default().narrows());
        assert!(serde_json::from_str::<SearchFilter>(r#"{"kind":"folder"}"#).is_err());
        assert!(serde_json::from_str::<SearchFilter>(r#"{"owner":"x"}"#).is_err());
    }

    #[test]
    fn a_window_in_time_counts_from_its_start() {
        let filter = SearchFilter {
            changed_since: Some(100),
            created_since: Some(50),
            ..SearchFilter::default()
        };
        assert!(filter.in_time(50, 100));
        assert!(!filter.in_time(49, 200));
        assert!(!filter.in_time(60, 99));
    }
}
