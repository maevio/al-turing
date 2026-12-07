//! Backlinks (M14-1, NAV-16): the places that link to a page, and mentions of its title that do not
//! link yet, as suggestions. Both are read from projections of the documents (`page_link`,
//! `page_fts`), which the indexer keeps up to date and which can always be rebuilt (DS-09).

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::error::CoreError;
use crate::search::{excerpt, hidden_pages, page_tree, path_of, terms};
use crate::search_text::normalize;

/// Mentions shown at most; more are rarely useful as suggestions.
const MENTIONS: usize = 20;
/// Titles shorter than this (letters and digits) would be found everywhere.
const MENTION_MIN_CHARS: usize = 3;

/// A block on another page that links to this one.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub page_id: String,
    pub title: String,
    /// Titles of the ancestors, from the top of the tree down to the parent.
    pub path: Vec<String>,
    /// The block with the link (empty if it stands outside a block).
    pub block_id: String,
    /// The block's text; page links in it stand as U+FFFC, target id, U+FFFC.
    pub context: String,
}

/// A page whose text names this page's title without linking to it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mention {
    pub page_id: String,
    pub title: String,
    pub path: Vec<String>,
    pub excerpt: String,
    /// Character ranges `[start, end)` of the title in the excerpt.
    pub excerpt_highlights: Vec<(usize, usize)>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Backlinks {
    /// The page's current title, as the mentions were looked for (empty if it has none).
    pub title: String,
    pub links: Vec<Backlink>,
    pub mentions: Vec<Mention>,
}

/// Where a page or record is shown, if it is visible at all (not in the trash, not below it).
pub(crate) struct Places {
    tree: HashMap<String, (Option<String>, String)>,
    hidden: HashSet<String>,
}

impl Places {
    pub(crate) fn read(conn: &Connection) -> Result<Self, CoreError> {
        Ok(Self {
            tree: page_tree(conn)?,
            hidden: hidden_pages(conn)?,
        })
    }

    /// Title and path of a visible page or record; a record's place is its collection.
    pub(crate) fn of(
        &self,
        conn: &Connection,
        id: &str,
    ) -> Result<Option<(String, Vec<String>)>, CoreError> {
        if let Some((_, title)) = self.tree.get(id) {
            return Ok(
                (!self.hidden.contains(id)).then(|| (title.clone(), path_of(&self.tree, id)))
            );
        }
        let record: Option<(String, String)> = conn
            .query_row(
                "SELECT title, collection_id FROM record WHERE id = ?1 AND trashed_at IS NULL",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        Ok(record.and_then(|(title, collection)| {
            let (_, collection_title) = self.tree.get(&collection)?;
            if self.hidden.contains(&collection) {
                return None;
            }
            let mut path = path_of(&self.tree, &collection);
            path.push(collection_title.clone());
            Some((title, path))
        }))
    }
}

/// The links to `page_id` from visible pages (in tree order of their pages, then as stored), and
/// the mentions of its title on visible pages that do not link to it yet.
pub fn backlinks(conn: &Connection, page_id: &str) -> Result<Backlinks, CoreError> {
    let places = Places::read(conn)?;
    let mut links = Vec::new();
    let mut linking = HashSet::new();
    let mut statement = conn.prepare(
        "SELECT src_page, src_block, context FROM page_link
         WHERE dst_page = ?1 AND src_page <> ?1 ORDER BY src_page, rowid",
    )?;
    let rows = statement.query_map([page_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
        ))
    })?;
    for row in rows {
        let (source, block_id, context) = row?;
        linking.insert(source.clone());
        if let Some((title, path)) = places.of(conn, &source)? {
            links.push(Backlink {
                page_id: source,
                title,
                path,
                block_id,
                context,
            });
        }
    }
    links.sort_by(|a, b| (&a.path, &a.title, &a.page_id).cmp(&(&b.path, &b.title, &b.page_id)));
    let title = title_of(conn, &places, page_id)?.unwrap_or_default();
    let mentions = mentions(conn, &places, page_id, &title, &linking)?;
    Ok(Backlinks {
        title,
        links,
        mentions,
    })
}

fn mentions(
    conn: &Connection,
    places: &Places,
    page_id: &str,
    title: &str,
    linking: &HashSet<String>,
) -> Result<Vec<Mention>, CoreError> {
    let folded = normalize(title);
    if folded.chars().filter(|c| c.is_alphanumeric()).count() < MENTION_MIN_CHARS {
        return Ok(Vec::new());
    }
    // The whole title as one phrase, in the text only: a page with the same title is no mention.
    let query = format!("{{body}} : \"{}\"", folded.replace('"', "\"\""));
    let candidates: Vec<String> = conn
        .prepare(
            "SELECT page_id FROM page_fts WHERE page_fts MATCH ?1 ORDER BY bm25(page_fts) LIMIT ?2",
        )?
        .query_map(params![query, (MENTIONS * 4) as i64], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let words = terms(title);
    let mut found = Vec::new();
    for source in candidates {
        if source == page_id || linking.contains(&source) {
            continue;
        }
        let Some((source_title, path)) = places.of(conn, &source)? else {
            continue;
        };
        let body: String = conn.query_row(
            "SELECT body FROM page_text WHERE page_id = ?1",
            [&source],
            |row| row.get(0),
        )?;
        let (excerpt, excerpt_highlights) = excerpt(&body, &words);
        found.push(Mention {
            page_id: source,
            title: source_title,
            path,
            excerpt,
            excerpt_highlights,
        });
        if found.len() == MENTIONS {
            break;
        }
    }
    Ok(found)
}

/// The current title of a visible page or record.
fn title_of(conn: &Connection, places: &Places, id: &str) -> Result<Option<String>, CoreError> {
    Ok(places
        .of(conn, id)?
        .map(|(title, _)| title)
        .filter(|title| !title.trim().is_empty()))
}
