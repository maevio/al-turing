//! Full-text search (M4-2, SR-01, SR-03, SR-04): turns what the user typed into a safe FTS5 query,
//! ranks the hits (title hits before content hits), leaves out pages in the trash and what a filter
//! does not let through (SR-07, `search_filter`) and cuts excerpts with highlighted hits from the
//! original text.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::crdt_text::stored_day;
use crate::error::CoreError;
use crate::search_filter::{SearchFilter, allowed_pages};
use crate::search_text::{fold_with_positions, normalize};

/// Characters of an excerpt; roughly two lines in the result list.
const EXCERPT_CHARS: usize = 160;
/// Context shown before the first hit.
const EXCERPT_LEAD: usize = 40;
/// Candidates fetched before ordering (title hits first); more than any list shows.
const CANDIDATES: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub page_id: String,
    pub title: String,
    /// Character ranges `[start, end)` of hits in the title.
    pub title_highlights: Vec<(usize, usize)>,
    /// Titles of the ancestors, from the top of the tree down to the parent.
    pub path: Vec<String>,
    pub excerpt: String,
    /// Character ranges `[start, end)` of hits in the excerpt.
    pub excerpt_highlights: Vec<(usize, usize)>,
}

/// One piece of the user's input: a word, or a phrase in double quotes. With `-` in front it leaves
/// out the pages that contain it, after `titel:` or `title:` it counts in the title only (SR-06).
#[derive(Debug, Clone, PartialEq, Eq)]
struct Piece {
    text: String,
    phrase: bool,
    excluded: bool,
    title_only: bool,
}

/// What restricts a piece to the title, in German and English and any letter case.
const TITLE_PREFIXES: [&str; 2] = ["titel:", "title:"];
/// Quotes around a phrase: straight ones, and the typographic ones of German („…“) and English
/// (“…”) text, which keyboards and pasted text bring along.
const OPENING_QUOTES: [char; 3] = ['"', '„', '“'];
const CLOSING_QUOTES: [char; 3] = ['"', '“', '”'];

/// Whether something follows at the start of `rest` that a sign in front of it can belong to.
fn followed(rest: &str) -> bool {
    rest.chars()
        .next()
        .is_some_and(|next| !next.is_whitespace())
}

fn pieces(input: &str) -> Vec<Piece> {
    let mut found = Vec::new();
    let mut rest = input;
    while let Some(start) = rest.find(|c: char| !c.is_whitespace()) {
        rest = &rest[start..];
        // A sign only counts in front of something: a `-` or `titel:` alone is text.
        let excluded = match rest.strip_prefix('-') {
            Some(after) if followed(after) => {
                rest = after;
                true
            }
            _ => false,
        };
        let prefix = TITLE_PREFIXES.iter().find(|prefix| {
            rest.get(..prefix.len())
                .is_some_and(|head| head.eq_ignore_ascii_case(prefix))
                && followed(&rest[prefix.len()..])
        });
        let title_only = prefix.is_some();
        if let Some(prefix) = prefix {
            rest = &rest[prefix.len()..];
        }
        if let Some(inner) = rest.strip_prefix(OPENING_QUOTES) {
            // An unclosed quote takes the rest of the input as the phrase.
            let (text, after) = match inner.find(CLOSING_QUOTES) {
                Some(end) => {
                    let quote = inner[end..].chars().next().map_or(0, char::len_utf8);
                    (&inner[..end], &inner[end + quote..])
                }
                None => (inner, ""),
            };
            found.push(Piece {
                text: text.to_owned(),
                phrase: true,
                excluded,
                title_only,
            });
            rest = after;
        } else {
            let end = rest.find(char::is_whitespace).unwrap_or(rest.len());
            found.push(Piece {
                text: rest[..end].to_owned(),
                phrase: false,
                excluded,
                title_only,
            });
            rest = &rest[end..];
        }
    }
    // Pieces without a letter or digit (like "*" or "-") would be empty to the index.
    found.retain(|piece| piece.text.chars().any(char::is_alphanumeric));
    found
}

/// A piece for an FTS5 query: quoted, so that nothing in it is an operator.
fn fts_part(text: &str, title_only: bool, prefix: bool) -> String {
    let quoted = format!("\"{}\"", text.replace('"', "\"\""));
    let quoted = if prefix { format!("{quoted}*") } else { quoted };
    if title_only {
        format!("{{title}} : {quoted}")
    } else {
        quoted
    }
}

/// Both ways of writing a day typed as "2026-12-04" or "04.12.2026" (also "4.12.2026"): dates in the
/// text of pages are in the index as "04.12.2026" (crdt_text.rs), and whoever has the interface write
/// days as ISO 8601 (SET-12) searches them that way. `None` for anything that is no day.
fn day_forms(text: &str) -> Option<[String; 2]> {
    let (year, month, day) = stored_day(text).or_else(|| {
        let mut parts = text.split('.');
        let (day, month, year) = (parts.next()?, parts.next()?, parts.next()?);
        if parts.next().is_some() {
            return None;
        }
        stored_day(&format!("{year}-{month:0>2}-{day:0>2}"))
    })?;
    Some([
        format!("{year}-{month:02}-{day:02}"),
        format!("{day:02}.{month:02}.{year}"),
    ])
}

/// Like `fts_part`, but a day stands for both ways of writing it (`day_forms`). A whole day needs no
/// prefix while typing.
fn fts_piece(text: &str, title_only: bool, prefix: bool) -> String {
    let Some([iso, dotted]) = day_forms(text) else {
        return fts_part(text, title_only, prefix);
    };
    let either = format!(
        "({} OR {})",
        fts_part(&iso, false, false),
        fts_part(&dotted, false, false)
    );
    if title_only {
        format!("{{title}} : {either}")
    } else {
        either
    }
}

/// The FTS5 query for the input, or `None` if there is nothing to search for. Every piece is
/// quoted, so operators the user types (`AND`, `NEAR(`, `*`, `:`) are plain text and never a syntax
/// error; only `-` and `titel:` in front of a piece mean something (SR-06). Pieces to leave out need
/// something to leave them out of: without any other piece there is nothing to search for. While
/// typing, the last word also matches longer words (prefix) – never a word to leave out, which
/// would hide more and more pages until it is typed to its end.
pub fn fts_query(input: &str) -> Option<String> {
    let pieces = pieces(input);
    let typing = !input.ends_with(char::is_whitespace) && !input.trim_end().ends_with('"');
    let growing = typing
        && pieces
            .last()
            .is_some_and(|last| !last.excluded && !last.phrase);
    let (excluded, wanted): (Vec<&Piece>, Vec<&Piece>) =
        pieces.iter().partition(|piece| piece.excluded);
    let last = wanted.len().checked_sub(1)?;
    let wanted: Vec<String> = wanted
        .iter()
        .enumerate()
        .map(|(index, piece)| {
            fts_piece(
                &normalize(&piece.text),
                piece.title_only,
                growing && index == last,
            )
        })
        .collect();
    // An explicit AND: FTS5 joins phrases without one, but not a phrase and a group in brackets
    // (the two ways of writing a day).
    let mut query = wanted.join(" AND ");
    if !excluded.is_empty() {
        query = format!("({query})");
        for piece in excluded {
            query.push_str(" NOT ");
            query.push_str(&fts_piece(&normalize(&piece.text), piece.title_only, false));
        }
    }
    Some(query)
}

/// The pieces to leave out as one query that finds the pages containing any of them; `None` if there
/// are none. The search for parts of words leaves out what this finds: a word to exclude counts as a
/// whole word there too, not as a part of longer words.
fn excluded_query(input: &str) -> Option<String> {
    let parts: Vec<String> = pieces(input)
        .iter()
        .filter(|piece| piece.excluded)
        .map(|piece| fts_piece(&normalize(&piece.text), piece.title_only, false))
        .collect();
    (!parts.is_empty()).then(|| parts.join(" OR "))
}

/// The query for the search of parts of words (M14-4): every word quoted, all of them at least three
/// characters long (a shorter one has no triple of letters to look for; then there is no such query).
fn trigram_query(input: &str) -> Option<String> {
    // A phrase stays one piece (its words in this order), a word stays a word. What is to be left out
    // is left out afterwards (`excluded_query`).
    let parts: Vec<(String, bool)> = pieces(input)
        .iter()
        .filter(|piece| !piece.excluded)
        .flat_map(|piece| {
            let text = normalize(&piece.text);
            let words: Vec<String> = if piece.phrase {
                vec![text.split_whitespace().collect::<Vec<_>>().join(" ")]
            } else {
                text.split(|c: char| !c.is_alphanumeric())
                    .filter(|word| !word.is_empty())
                    .map(str::to_owned)
                    .collect()
            };
            words.into_iter().map(|word| (word, piece.title_only))
        })
        .collect();
    if parts.is_empty() || parts.iter().any(|(part, _)| part.chars().count() < 3) {
        return None;
    }
    let quoted: Vec<String> = parts
        .iter()
        .map(|(part, title_only)| fts_part(part, *title_only, false))
        .collect();
    Some(quoted.join(" "))
}

/// Searches the pages that are not in the trash; at most `limit` hits, best first.
pub fn search(
    conn: &Connection,
    input: &str,
    limit: usize,
    filter: &SearchFilter,
) -> Result<Vec<SearchHit>, CoreError> {
    let Some(query) = fts_query(input) else {
        // Nothing to search for, but pages named: a query of tags alone lists them (D-144).
        return match filter.only_pages {
            Some(_) => listing(conn, input, limit, filter),
            None => Ok(Vec::new()),
        };
    };
    let allowed = allowed_pages(conn, filter)?;
    let lets_through = |page: &str| {
        allowed
            .as_ref()
            .is_none_or(|allowed| allowed.contains(page))
    };
    // A filter may let only a few of the best hits through: then all hits are read, in order, until
    // there are enough (-1: no limit in SQLite).
    let cap = if allowed.is_some() {
        -1
    } else {
        CANDIDATES as i64
    };
    let hidden = hidden_pages(conn)?;
    let candidates: Vec<(i64, String)> = conn
        .prepare(
            // Title hits weigh far more than body hits (SR-03); bm25 is lower for better hits.
            "SELECT rowid, page_id FROM page_fts WHERE page_fts MATCH ?1
             ORDER BY bm25(page_fts, 0.0, 10.0, 1.0) LIMIT ?2",
        )?
        .query_map(params![query, cap], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })?
        .filter(|row| row.as_ref().map_or(true, |(_, page)| lets_through(page)))
        .take(CANDIDATES)
        .collect::<Result<_, _>>()?;
    let title_query = format!("{{title}} : ({query})");
    let in_title: HashSet<i64> = conn
        .prepare("SELECT rowid FROM page_fts WHERE page_fts MATCH ?1")?
        .query_map([title_query], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    let tree = page_tree(conn)?;
    // A record is not in the tree: its collection is its place, and it is hidden with it.
    let mut record_place =
        conn.prepare("SELECT collection_id FROM record WHERE id = ?1 AND trashed_at IS NULL")?;
    let mut places: HashMap<String, String> = HashMap::new();
    let mut ordered: Vec<(i64, String)> = Vec::with_capacity(candidates.len());
    for (rowid, page) in candidates {
        if tree.contains_key(&page) {
            if !hidden.contains(&page) {
                ordered.push((rowid, page));
            }
            continue;
        }
        let collection: Option<String> = record_place
            .query_row([&page], |row| row.get(0))
            .optional()?;
        if let Some(collection) =
            collection.filter(|id| tree.contains_key(id) && !hidden.contains(id))
        {
            places.insert(page.clone(), collection);
            ordered.push((rowid, page));
        }
    }
    // Stable: within both groups the bm25 order stays.
    ordered.sort_by_key(|(rowid, _)| !in_title.contains(rowid));
    ordered.truncate(limit);

    // Then pages that contain the words only as parts of longer words (M14-4).
    let mut inner_hits: HashSet<String> = HashSet::new();
    if ordered.len() < limit
        && let Some(parts) = trigram_query(input)
    {
        let known: HashSet<i64> = ordered.iter().map(|(rowid, _)| *rowid).collect();
        let left_out: HashSet<String> = match excluded_query(input) {
            Some(excluded) => conn
                .prepare("SELECT page_id FROM page_fts WHERE page_fts MATCH ?1")?
                .query_map([excluded], |row| row.get(0))?
                .collect::<Result<_, _>>()?,
            None => HashSet::new(),
        };
        let found: Vec<(i64, String)> = conn
            .prepare(
                // The index keeps no text of its own: the page comes from page_text (same rowid).
                "SELECT t.rowid, p.page_id FROM page_trigram t JOIN page_text p ON p.rowid = t.rowid
                 WHERE page_trigram MATCH ?1 ORDER BY bm25(page_trigram, 10.0, 1.0) LIMIT ?2",
            )?
            .query_map(params![parts, CANDIDATES as i64], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })?
            .collect::<Result<_, _>>()?;
        let title_parts = format!("{{title}} : ({parts})");
        let parts_in_title: HashSet<i64> = conn
            .prepare("SELECT rowid FROM page_trigram WHERE page_trigram MATCH ?1")?
            .query_map([title_parts], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let mut more: Vec<(i64, String)> = Vec::new();
        for (rowid, page) in found {
            if known.contains(&rowid) || left_out.contains(&page) || !lets_through(&page) {
                continue;
            }
            if tree.contains_key(&page) {
                if !hidden.contains(&page) {
                    more.push((rowid, page));
                }
                continue;
            }
            let collection: Option<String> = record_place
                .query_row([&page], |row| row.get(0))
                .optional()?;
            if let Some(collection) =
                collection.filter(|id| tree.contains_key(id) && !hidden.contains(id))
            {
                places.insert(page.clone(), collection);
                more.push((rowid, page));
            }
        }
        more.sort_by_key(|(rowid, _)| !parts_in_title.contains(rowid));
        let room = limit - ordered.len();
        for entry in more.into_iter().take(room) {
            inner_hits.insert(entry.1.clone());
            ordered.push(entry);
        }
    }

    let terms = terms(input);
    let mut hits = Vec::with_capacity(ordered.len());
    for (_, page_id) in ordered {
        let inner = inner_hits.contains(&page_id);
        let (title, body): (String, String) = conn.query_row(
            "SELECT title, body FROM page_text WHERE page_id = ?1",
            [&page_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let (excerpt, excerpt_highlights) = excerpt_with(&body, &terms, inner);
        hits.push(SearchHit {
            title_highlights: marks(&title, &terms, inner),
            path: match places.get(&page_id) {
                Some(collection) => {
                    let mut path = path_of(&tree, collection);
                    if let Some((_, title)) = tree.get(collection) {
                        path.push(title.clone());
                    }
                    path
                }
                None => path_of(&tree, &page_id),
            },
            page_id,
            title,
            excerpt,
            excerpt_highlights,
        });
    }
    Ok(hits)
}

/// The pages a filter names when there is nothing to search for – a query of tags alone (D-144):
/// pages of the tree, not records, the most recently changed first. Words to leave out still count.
fn listing(
    conn: &Connection,
    input: &str,
    limit: usize,
    filter: &SearchFilter,
) -> Result<Vec<SearchHit>, CoreError> {
    let allowed = allowed_pages(conn, filter)?.unwrap_or_default();
    let hidden = hidden_pages(conn)?;
    let left_out: HashSet<String> = match excluded_query(input) {
        Some(excluded) => conn
            .prepare("SELECT page_id FROM page_fts WHERE page_fts MATCH ?1")?
            .query_map([excluded], |row| row.get(0))?
            .collect::<Result<_, _>>()?,
        None => HashSet::new(),
    };
    let shown =
        |id: &String| allowed.contains(id) && !hidden.contains(id) && !left_out.contains(id);
    let pages: Vec<String> = conn
        .prepare(
            "SELECT p.id FROM page p LEFT JOIN page_activity a ON a.doc_id = p.id
             ORDER BY MAX(p.updated_at, COALESCE(a.edited_at, 0)) DESC, p.id",
        )?
        .query_map([], |row| row.get::<_, String>(0))?
        .filter(|row| row.as_ref().map_or(true, shown))
        .take(limit)
        .collect::<Result<_, _>>()?;
    let tree = page_tree(conn)?;
    let mut text = conn.prepare("SELECT body FROM page_text WHERE page_id = ?1")?;
    let mut hits = Vec::with_capacity(pages.len());
    for page_id in pages {
        // A page whose content was never indexed (an empty canvas) still has its title.
        let body: String = text
            .query_row([&page_id], |row| row.get(0))
            .optional()?
            .unwrap_or_default();
        let (excerpt, excerpt_highlights) = excerpt_with(&body, &[], false);
        hits.push(SearchHit {
            title: tree
                .get(&page_id)
                .map(|(_, title)| title.clone())
                .unwrap_or_default(),
            title_highlights: Vec::new(),
            path: path_of(&tree, &page_id),
            page_id,
            excerpt,
            excerpt_highlights,
        });
    }
    Ok(hits)
}

/// Pages in the trash and everything below them.
pub(crate) fn hidden_pages(conn: &Connection) -> Result<HashSet<String>, CoreError> {
    let ids = conn
        .prepare(
            // UNION (not UNION ALL) stops at pages already seen, so even a cycle ends.
            "WITH RECURSIVE hidden(id) AS (
               SELECT id FROM page WHERE trashed_at IS NOT NULL
               UNION SELECT p.id FROM page p JOIN hidden h ON p.parent_id = h.id)
             SELECT id FROM hidden",
        )?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(ids)
}

/// id -> (parent id, title) of every page.
pub(crate) fn page_tree(
    conn: &Connection,
) -> Result<HashMap<String, (Option<String>, String)>, CoreError> {
    let tree = conn
        .prepare("SELECT id, parent_id, title FROM page")?
        .query_map([], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))?
        .collect::<Result<_, _>>()?;
    Ok(tree)
}

pub(crate) fn path_of(
    tree: &HashMap<String, (Option<String>, String)>,
    page_id: &str,
) -> Vec<String> {
    let mut path = Vec::new();
    let mut seen = HashSet::from([page_id.to_owned()]);
    let mut current = tree.get(page_id).and_then(|(parent, _)| parent.clone());
    while let Some(id) = current {
        // A cycle from concurrent moves must not loop forever.
        if !seen.insert(id.clone()) {
            break;
        }
        let Some((parent, title)) = tree.get(&id) else {
            break;
        };
        path.push(title.clone());
        current = parent.clone();
    }
    path.reverse();
    path
}

/// The words of the input, folded like the index, for highlighting.
pub(crate) fn terms(input: &str) -> Vec<Vec<char>> {
    pieces(input)
        .iter()
        // What is left out is not in the page, so there is nothing of it to mark.
        .filter(|piece| !piece.excluded)
        .flat_map(|piece| {
            // A day is marked as a whole, in both ways of writing it, not every number that starts
            // like one of its parts.
            if let Some(forms) = day_forms(&normalize(&piece.text)) {
                return forms.iter().map(|form| form.chars().collect()).collect();
            }
            fold_with_positions(&piece.text)
                .0
                .split(|c| !c.is_alphanumeric())
                .filter(|word| !word.is_empty())
                .map(<[char]>::to_vec)
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Hit ranges in `text` (characters of the original): every word that starts with a term. With
/// `inner`, a term also counts inside a word (a hit of the search for parts of words, M14-4): then
/// just the part is marked, not the whole word.
fn marks(text: &str, terms: &[Vec<char>], inner: bool) -> Vec<(usize, usize)> {
    let (folded, positions) = fold_with_positions(text);
    let original_len = text.chars().count();
    let mut ranges = Vec::new();
    for start in 0..folded.len() {
        let word_start = start == 0 || !folded[start - 1].is_alphanumeric();
        if !word_start && !inner {
            continue;
        }
        let Some(term) = terms
            .iter()
            .filter(|term| folded[start..].starts_with(term))
            .max_by_key(|term| term.len())
        else {
            continue;
        };
        // The whole word is marked, also when only its beginning was typed.
        let mut end = start + term.len();
        while !inner && end < folded.len() && folded[end].is_alphanumeric() {
            end += 1;
        }
        let from = positions[start];
        // Up to the next original character after the word (an "ae" or "ß" may span two).
        let to = positions.get(end).copied().unwrap_or(original_len);
        ranges.push((from, to));
    }
    ranges.dedup_by(|later, earlier| later.0 < earlier.1);
    ranges
}

/// About two lines of the body around the first hit, with the hit ranges inside it.
pub(crate) fn excerpt(body: &str, terms: &[Vec<char>]) -> (String, Vec<(usize, usize)>) {
    excerpt_with(body, terms, false)
}

fn excerpt_with(body: &str, terms: &[Vec<char>], inner: bool) -> (String, Vec<(usize, usize)>) {
    let chars: Vec<char> = body.chars().collect();
    let all = marks(body, terms, inner);
    let first = all.first().map_or(0, |(start, _)| *start);
    let mut start = first.saturating_sub(EXCERPT_LEAD);
    // Start at a word boundary when cutting into the text.
    if start > 0 {
        while start < first && !chars[start - 1].is_whitespace() {
            start += 1;
        }
    }
    let end = (start + EXCERPT_CHARS).min(chars.len());
    let lead = if start > 0 { "… " } else { "" };
    let tail = if end < chars.len() { " …" } else { "" };
    let shift = lead.chars().count();
    let text: String = chars[start..end]
        .iter()
        .map(|c| if *c == '\n' { ' ' } else { *c })
        .collect();
    let ranges = all
        .into_iter()
        .filter(|(from, to)| *from >= start && *to <= end)
        .map(|(from, to)| (from - start + shift, to - start + shift))
        .collect();
    (format!("{lead}{text}{tail}"), ranges)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_every_piece_and_adds_a_prefix_while_typing() {
        assert_eq!(
            fts_query("projekt plan"),
            Some("\"projekt\" AND \"plan\"*".into())
        );
        assert_eq!(
            fts_query("projekt plan "),
            Some("\"projekt\" AND \"plan\"".into())
        );
        assert_eq!(
            fts_query("\"verteilte datenbank\""),
            Some("\"verteilte datenbank\"".into())
        );
        assert_eq!(fts_query("Kuehlschrank"), Some("\"Kuhlschrank\"*".into()));
        assert_eq!(fts_query("Straße"), Some("\"Strasse\"*".into()));
        assert_eq!(fts_query("   "), None);
        assert_eq!(fts_query("* - :"), None);
        assert_eq!(fts_query("\"offen"), Some("\"offen\"".into()));
    }

    #[test]
    fn a_day_is_found_in_both_ways_of_writing_it() {
        let either = "(\"2026-12-04\" OR \"04.12.2026\")";
        assert_eq!(fts_query("2026-12-04"), Some(either.into()));
        assert_eq!(fts_query("04.12.2026 "), Some(either.into()));
        assert_eq!(
            fts_query("abgabe 4.12.2026"),
            Some(format!("\"abgabe\" AND {either}"))
        );
        assert_eq!(
            fts_query("titel:\"2026-12-04\" -05.12.2026"),
            Some(format!(
                "({{title}} : {either}) NOT (\"2026-12-05\" OR \"05.12.2026\")"
            ))
        );
        assert_eq!(
            excluded_query("a -2026-12-04"),
            Some(either.into()),
            "a day to leave out is left out in both ways"
        );
        // What is no day stays as typed.
        for text in [
            "2026-02-30",
            "2026-12-4",
            "12.2026",
            "1.2.3.2026",
            "04.12.26",
        ] {
            assert_eq!(
                fts_query(&format!("{text} ")),
                Some(format!("\"{text}\"")),
                "{text}"
            );
        }
    }

    #[test]
    fn a_minus_leaves_out_and_titel_looks_in_the_title() {
        assert_eq!(
            fts_query("tomaten -bohnen"),
            Some("(\"tomaten\") NOT \"bohnen\"".into())
        );
        // A word to leave out never grows while typing; the word before it does not either.
        assert_eq!(
            fts_query("tomaten -bohn"),
            Some("(\"tomaten\") NOT \"bohn\"".into())
        );
        assert_eq!(
            fts_query("-\"alte sorte\" tomaten"),
            Some("(\"tomaten\"*) NOT \"alte sorte\"".into())
        );
        assert_eq!(
            fts_query("TITEL:plan woche"),
            Some("{title} : \"plan\" AND \"woche\"*".into())
        );
        assert_eq!(
            fts_query("title:\"neue plane\" -titel:alt"),
            // "ue" counts as "u" here as everywhere in the search (D-10).
            Some("({title} : \"neu plane\") NOT {title} : \"alt\"".into())
        );
        assert_eq!(
            fts_query("„alte sorte“ “grüne bohne” -„gelb"),
            Some("(\"alte sorte\" AND \"grüne bohne\") NOT \"gelb\"".into())
        );
        assert_eq!(fts_query("-tomaten"), None);
        // Signs with nothing after them, and words with a dash inside, are text.
        assert_eq!(fts_query("- titel: "), Some("\"titel:\"".into()));
        assert_eq!(fts_query("E-Mail "), Some("\"E-Mail\"".into()));
        assert_eq!(
            excluded_query("a -b -titel:c"),
            Some("\"b\" OR {title} : \"c\"".into())
        );
        assert_eq!(excluded_query("a b"), None);
        assert_eq!(trigram_query("notiz -alt"), Some("\"notiz\"".into()));
        assert_eq!(
            trigram_query("titel:notiz"),
            Some("{title} : \"notiz\"".into())
        );
    }

    #[test]
    fn asks_for_parts_of_words_only_with_three_letters_or_more() {
        assert_eq!(trigram_query("notiz"), Some("\"notiz\"".into()));
        // Letter case and accents are left to the index, as in the whole-word search.
        assert_eq!(
            trigram_query("Kühl Schränke"),
            Some("\"Kühl\" \"Schränke\"".into())
        );
        assert_eq!(trigram_query("ab notiz"), None);
        assert_eq!(
            trigram_query("\"neue  Kühlschrank\" plan"),
            // "ue" counts as "u" here as everywhere in the search (D-10).
            Some("\"neu Kühlschrank\" \"plan\"".into())
        );
        assert_eq!(trigram_query("  "), None);
        let notiz = terms("notiz");
        assert_eq!(marks("Besprechungsnotizen", &notiz, true), vec![(12, 17)]);
        assert_eq!(marks("Besprechungsnotizen", &notiz, false), vec![]);
    }

    #[test]
    fn highlights_map_back_to_the_original_text() {
        let kuehl = terms("kuehl");
        assert_eq!(marks("Neuer Kühlschrank", &kuehl, false), vec![(6, 17)]);
        let strasse = terms("strasse");
        assert_eq!(marks("Große Straße", &strasse, false), vec![(6, 12)]);
    }

    #[test]
    fn excerpt_starts_near_the_first_hit() {
        let body = format!("{} Treffer hier {}", "Wort ".repeat(40), "Ende ".repeat(40));
        let (text, ranges) = excerpt(&body, &terms("treffer"));
        assert!(text.starts_with("… "));
        assert!(text.ends_with(" …"));
        let (start, end) = ranges[0];
        assert_eq!(
            text.chars()
                .skip(start)
                .take(end - start)
                .collect::<String>(),
            "Treffer"
        );
    }
}
