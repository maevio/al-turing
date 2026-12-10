//! The Markdown export as files (IO-11): a ZIP whose folders are the page tree – `Seite.md` with
//! a folder `Seite/` for its sub-pages –, readable file names without ids, links between pages as
//! relative links and images as files in one attachments folder. Pages in the trash stay out.
//! Same data, same bytes (sorted, fixed timestamps), like the lossless export. A collection is
//! `Sammlung.csv` with its records as pages in the folder `Sammlung/`, their values above their text.
//! A page's tags stand in YAML front matter above its title (D-144); a CSV file has no place for them.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use yrs::{ReadTxn, Transact};

use super::content::{self, Node, Run};
use super::maps;
use super::markdown::{self, Links};
use super::{Collected, collect, write_zip};
use crate::attachments::AttachmentStore;
use crate::canvas;
use crate::collection::csv::{self, CsvHeaders};
use crate::collection::{self, FIELD_CHANGED, FIELD_CREATED, ViewQuery};
use crate::crdt_text::{BLOCK_MARKERS, CONTENT_FRAGMENT};
use crate::db;
use crate::error::CoreError;
use crate::tags;
use crate::update_log;

/// Longest file name taken from a title (room left for " (2)" and ".md").
const MAX_NAME_CHARS: usize = 80;

pub struct MarkdownOptions {
    /// Only this page and its sub-pages; `None` for the whole workspace.
    pub root: Option<String>,
    /// File name for pages without a title (in the user's language).
    pub untitled: String,
    /// Name of the folder with the attachments (in the user's language).
    pub attachments_folder: String,
    /// Column names of title, created and changed in a collection's CSV (in the user's language).
    pub collection_headers: CsvHeaders,
    /// Added to the tag of a ticked-off marker, e.g. "erledigt" for `#aufgabe/erledigt` (in the
    /// user's language, M14-7).
    pub done_tag: String,
}

/// A collection in the export: its CSV, the names of its properties, and its records in use.
pub(super) struct CollectionFiles {
    csv: String,
    /// Names of the properties in the order of the schema (the columns of the HTML table).
    pub(super) columns: Vec<String>,
    pub(super) records: Vec<RecordFile>,
}

pub(super) struct RecordFile {
    pub(super) id: String,
    pub(super) title: String,
    content: Vec<Node>,
    /// The record's paragraph markers as JSON, like a page's (`blockMarkers`).
    markers: Option<Value>,
    /// "Name: value" of each filled property, in the order of the schema.
    values: Vec<(String, String)>,
    /// The value of each property as text, one per column (empty where none is set).
    pub(super) cells: Vec<String>,
}

fn collection_files(
    conn: &Connection,
    id: &str,
    headers: &CsvHeaders,
) -> Result<CollectionFiles, CoreError> {
    let properties = collection::property_infos(conn, id)?;
    let fields = csv::schema_fields(conn, id)?;
    let mut columns = fields.clone();
    columns.push(FIELD_CREATED.to_owned());
    columns.push(FIELD_CHANGED.to_owned());
    let (text, _) = csv::export(conn, id, &ViewQuery::default(), &columns, headers)?;
    let names: BTreeMap<String, String> = conn
        .prepare("SELECT property_id, name FROM collection_property WHERE collection_id = ?1")?
        .query_map([id], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let ids: Vec<String> = conn
        .prepare(
            "SELECT id FROM record WHERE collection_id = ?1 AND trashed_at IS NULL
             ORDER BY created_at, id",
        )?
        .query_map([id], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut records = Vec::with_capacity(ids.len());
    for record in ids {
        let Some(info) = collection::record_info(conn, &record)? else {
            continue;
        };
        let doc = update_log::load_doc(conn, &record)?;
        let txn = doc.transact();
        let content = match txn.get_xml_fragment(CONTENT_FRAGMENT) {
            Some(fragment) => content::read_children(&txn, &fragment)?,
            None => Vec::new(),
        };
        let markers = match txn.get_map(BLOCK_MARKERS) {
            Some(map) => Some(maps::map_to_json(&txn, &map)?),
            None => None,
        };
        let mut values = Vec::new();
        let mut cells = Vec::new();
        for field in fields.iter().filter(|field| names.contains_key(*field)) {
            let text = match info.links.get(field) {
                Some(links) => Some(csv::links_text(links)),
                None => info
                    .values
                    .get(field)
                    .map(|value| csv::cell_text(value, properties.get(field))),
            };
            if let (Some(name), Some(text)) = (names.get(field), &text) {
                values.push((name.clone(), text.clone()));
            }
            cells.push(text.unwrap_or_default());
        }
        records.push(RecordFile {
            id: record,
            title: info.title,
            content,
            markers,
            values,
            cells,
        });
    }
    let columns = fields
        .iter()
        .filter_map(|field| names.get(field).cloned())
        .collect();
    Ok(CollectionFiles {
        csv: text,
        columns,
        records,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownReport {
    pub pages: usize,
    pub attachments: usize,
    pub bytes: u64,
}

struct PageInfo {
    title: String,
    parent: Option<String>,
    sort_key: String,
    trashed: bool,
}

fn text_field(fields: &BTreeMap<String, Value>, key: &str) -> Option<String> {
    fields.get(key).and_then(Value::as_str).map(str::to_owned)
}

/// A title as a file name that works on macOS, Windows and Linux.
pub fn file_name(title: &str, untitled: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let mut name: String = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(MAX_NAME_CHARS)
        .collect();
    // Windows drops trailing dots and spaces; a leading dot hides the file elsewhere.
    name = name
        .trim_end_matches(['.', ' '])
        .trim_start_matches(['.', ' '])
        .to_owned();
    if name.is_empty() {
        name = untitled.to_owned();
    }
    let base = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (base.len() == 4
            && (base.starts_with("COM") || base.starts_with("LPT"))
            && base.ends_with(|c: char| c.is_ascii_digit() && c != '0'));
    if reserved {
        name.push('_');
    }
    name
}

/// `name`, or `name (2)`, `name (3)`, … if a sibling has it already (case-insensitive file systems).
fn unique(name: &str, taken: &mut BTreeSet<String>) -> String {
    unique_with(name, None, taken)
}

/// Like `unique`; with `file`, the name of the page's file (`name.file`) must be free as well and
/// is taken with it. A ZIP cannot hold a file and a folder of the same name, and the file of a
/// page "X" is `X.html`, the folder of a page "X.html" beside it as well.
fn unique_with(name: &str, file: Option<&str>, taken: &mut BTreeSet<String>) -> String {
    let split = name.rfind('.').filter(|&at| at > 0);
    let (stem, extension) = split.map_or((name, ""), |at| name.split_at(at));
    let mut candidate = name.to_owned();
    let mut number = 2;
    loop {
        let folder = candidate.to_lowercase();
        let file = file.map(|suffix| format!("{folder}.{}", suffix.to_lowercase()));
        if !taken.contains(&folder) && file.as_ref().is_none_or(|file| !taken.contains(file)) {
            taken.insert(folder);
            taken.extend(file);
            return candidate;
        }
        candidate = format!("{stem} ({number}){extension}");
        number += 1;
    }
}

/// Parents with cycles from concurrent moves broken up like the app does: the page with the
/// smallest id in a cycle moves to the top level.
fn effective_parents(pages: &BTreeMap<String, PageInfo>) -> BTreeMap<String, Option<String>> {
    let mut parents: BTreeMap<String, Option<String>> = pages
        .iter()
        .map(|(id, page)| {
            let parent = page
                .parent
                .clone()
                .filter(|parent| pages.contains_key(parent));
            (id.clone(), parent)
        })
        .collect();
    for start in pages.keys() {
        let mut path: Vec<String> = Vec::new();
        let mut current = Some(start.clone());
        while let Some(id) = current {
            if let Some(at) = path.iter().position(|seen| *seen == id) {
                let lowest = path[at..].iter().min().cloned().unwrap_or(id);
                parents.insert(lowest, None);
                break;
            }
            path.push(id.clone());
            current = parents.get(&id).cloned().flatten();
        }
    }
    parents
}

/// Where each exported page and attachment goes, and how they link to each other.
pub(super) struct Layout {
    /// Page id → path components of its file.
    pub(super) files: BTreeMap<String, Vec<String>>,
    /// Exported pages in tree order (depth first).
    pub(super) order: Vec<String>,
    /// Page id → the exported page it stands below (a record: its collection); `None` at the top.
    pub(super) parents: BTreeMap<String, Option<String>>,
    pub(super) titles: BTreeMap<String, String>,
    /// Attachment hash → path components of its file.
    pub(super) attachments: BTreeMap<String, Vec<String>>,
}

pub(super) struct PageLinks<'a> {
    layout: &'a Layout,
    /// Folder of the page being written.
    folder: &'a [String],
    /// Tags of the page's marked blocks by block id.
    tags: Option<&'a BTreeMap<String, String>>,
}

impl<'a> PageLinks<'a> {
    pub(super) fn new(
        layout: &'a Layout,
        folder: &'a [String],
        tags: Option<&'a BTreeMap<String, String>>,
    ) -> Self {
        Self {
            layout,
            folder,
            tags,
        }
    }
}

/// A marker's name as a tag: lower case, spaces and signs as "-" (docs/MARKERS.md §6).
fn tag_of(name: &str) -> String {
    let mut tag = String::new();
    for c in name.trim().to_lowercase().chars() {
        if c.is_alphanumeric() || c == '_' {
            tag.push(c);
        } else if !tag.ends_with('-') {
            tag.push('-');
        }
    }
    tag.trim_matches('-').to_owned()
}

/// A marker as the export writes it: its tag, whether it can be ticked off, its place in the list.
struct MarkerName {
    tag: String,
    checkable: bool,
    sort_key: String,
}

/// Every marker that is not deleted, from the workspace's `markerDefs`.
fn marker_names(manifest_maps: &BTreeMap<String, Value>) -> BTreeMap<String, MarkerName> {
    let Some(Value::Object(defs)) = manifest_maps.get("markerDefs") else {
        return BTreeMap::new();
    };
    defs.iter()
        .filter_map(|(id, entry)| {
            let fields = entry.get("$map")?;
            if fields.get("deletedAt").is_some_and(Value::is_number) {
                return None;
            }
            let name = fields.get("name")?.as_str()?;
            let marker = MarkerName {
                tag: tag_of(name),
                checkable: fields.get("checkable").and_then(Value::as_bool) == Some(true),
                sort_key: fields
                    .get("sortKey")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
            };
            Some((id.clone(), marker))
        })
        .collect()
}

/// The tags of each marked block (` #wichtig #aufgabe/erledigt`), from a page's `blockMarkers`.
fn block_tags(
    markers: Option<&Value>,
    names: &BTreeMap<String, MarkerName>,
    done_tag: &str,
) -> BTreeMap<String, String> {
    let Some(Value::Object(blocks)) = markers else {
        return BTreeMap::new();
    };
    let mut found = BTreeMap::new();
    for (block, entry) in blocks {
        let Some(Value::Object(assigned)) = entry.get("$map") else {
            continue;
        };
        // In the order of the marker list, like the symbols in the app.
        let mut shown: Vec<(&String, &MarkerName)> = assigned
            .keys()
            .filter_map(|id| Some((id, names.get(id)?)))
            .filter(|(_, marker)| !marker.tag.is_empty())
            .collect();
        shown.sort_by(|(a_id, a), (b_id, b)| (&a.sort_key, a_id).cmp(&(&b.sort_key, b_id)));
        let mut tags = String::new();
        for (id, marker) in shown {
            tags.push_str(" #");
            tags.push_str(&marker.tag);
            if marker.checkable && assigned.get(id).is_some_and(Value::is_number) {
                tags.push('/');
                tags.push_str(&tag_of(done_tag));
            }
        }
        if !tags.is_empty() {
            found.insert(block.clone(), tags);
        }
    }
    found
}

pub(super) fn relative(from_folder: &[String], to: &[String]) -> String {
    let common = from_folder
        .iter()
        .zip(to)
        .take_while(|(a, b)| a == b)
        .count();
    let mut parts: Vec<&str> = vec![".."; from_folder.len() - common];
    parts.extend(to[common..].iter().map(String::as_str));
    parts.join("/")
}

impl Links for PageLinks<'_> {
    fn page(&self, page_id: &str) -> Option<String> {
        let file = self.layout.files.get(page_id)?;
        Some(relative(self.folder, file))
    }

    fn title(&self, page_id: &str) -> Option<String> {
        self.layout.titles.get(page_id).cloned()
    }

    fn attachment(&self, hash: &str) -> Option<String> {
        let file = self.layout.attachments.get(hash)?;
        Some(relative(self.folder, file))
    }

    fn markers(&self, block_id: &str) -> String {
        self.tags
            .and_then(|tags| tags.get(block_id))
            .cloned()
            .unwrap_or_default()
    }
}

/// Attachment hashes the content shows (images and files), in order of appearance.
fn attachment_hashes(nodes: &[Node], out: &mut Vec<String>) {
    for node in nodes {
        if let Node::Element {
            element,
            attributes,
            children,
        } = node
        {
            // Images and file blocks (MED-02) point to attachments.
            if matches!(element.as_str(), "image" | "file")
                && let Some(hash) = attributes
                    .get("url")
                    .and_then(Value::as_str)
                    .and_then(|url| url.strip_prefix("attachment:"))
            {
                out.push(hash.to_owned());
            }
            attachment_hashes(children, out);
        }
    }
}

/// A record's values as a list right below its title.
fn with_values(page: String, values: Option<&Vec<(String, String)>>) -> String {
    let Some(values) = values.filter(|values| !values.is_empty()) else {
        return page;
    };
    let list: String = values
        .iter()
        .map(|(name, value)| {
            format!(
                "- {}: {}\n",
                markdown::escape(name),
                markdown::escape(value)
            )
        })
        .collect();
    match page.split_once("\n\n") {
        Some((title, rest)) => format!("{title}\n\n{list}\n{rest}"),
        None => format!("{}\n\n{list}", page.trim_end()),
    }
}

/// The tags of a page as YAML front matter above it (D-144), the way many Markdown tools read them.
/// Every name in double quotes: then no name is ever read as a number, a list or a comment.
fn with_tags(page: String, tags: Option<&Vec<String>>) -> String {
    let Some(tags) = tags.filter(|tags| !tags.is_empty()) else {
        return page;
    };
    let mut text = String::from("---\ntags:\n");
    for tag in tags {
        text.push_str("  - \"");
        for c in tag.chars() {
            match c {
                '\\' => text.push_str("\\\\"),
                '"' => text.push_str("\\\""),
                c if c.is_control() => text.push(' '),
                c => text.push(c),
            }
        }
        text.push_str("\"\n");
    }
    text.push_str("---\n\n");
    text.push_str(&page);
    text
}

fn block(element: &str, attributes: BTreeMap<String, Value>, children: Vec<Node>) -> Node {
    Node::Element {
        element: "blockContainer".into(),
        attributes: BTreeMap::new(),
        children: vec![Node::Element {
            element: element.into(),
            attributes,
            children,
        }],
    }
}

/// Markdown has no surface to place things on: a canvas comes out as the blocks of a page, in reading
/// order, with one paragraph per line of a text and its pictures. Strokes and shapes stay out.
fn canvas_blocks(doc: &yrs::Doc) -> Result<Vec<Node>, CoreError> {
    let mut nodes = Vec::new();
    let mut loose = Vec::new();
    for piece in canvas::pieces_of(doc) {
        match piece {
            canvas::Piece::Text(text) => {
                loose.extend(
                    text.lines()
                        .filter(|line| !line.trim().is_empty())
                        .map(|line| {
                            let text = vec![Run {
                                insert: line.to_owned(),
                                attributes: BTreeMap::new(),
                            }];
                            block("paragraph", BTreeMap::new(), vec![Node::Text { text }])
                        }),
                );
            }
            canvas::Piece::Image(address) => loose.push(block(
                "image",
                BTreeMap::from([("url".to_owned(), Value::String(address))]),
                Vec::new(),
            )),
            canvas::Piece::Container(name) => {
                if !loose.is_empty() {
                    nodes.push(group(std::mem::take(&mut loose)));
                }
                let txn = doc.transact();
                if let Some(fragment) = txn.get_xml_fragment(name.as_str()) {
                    nodes.extend(content::read_children(&txn, &fragment)?);
                }
            }
        }
    }
    if !loose.is_empty() {
        nodes.push(group(loose));
    }
    Ok(nodes)
}

fn group(children: Vec<Node>) -> Node {
    Node::Element {
        element: "blockGroup".into(),
        attributes: BTreeMap::new(),
        children,
    }
}

/// How an export as files names its files.
pub(super) struct Naming {
    /// Extension of a page's file.
    page: &'static str,
    /// Extension of a collection's file.
    collection: &'static str,
    /// Names at the top of the archive that no page may take (lower case), besides the attachments.
    reserved: &'static [&'static str],
}

pub(super) const MARKDOWN: Naming = Naming {
    page: "md",
    collection: "csv",
    reserved: &[],
};

/// `index.html` is the overview; a page called "index" or "index.html" would collide with it (its
/// file, or the folder of its sub-pages).
pub(super) const HTML: Naming = Naming {
    page: "html",
    collection: "html",
    reserved: &["index", "index.html"],
};

/// A folder being laid out: its path, the pages still to place in it, the names taken there and
/// the page it belongs to.
struct Level<'a> {
    folder: Vec<String>,
    pending: Vec<&'a String>,
    taken: BTreeSet<String>,
    parent: Option<String>,
}

/// What an export as files writes: where each page and attachment goes and what each page shows.
pub(super) struct Plan {
    pub(super) layout: Layout,
    /// Content of each exported page and record (a canvas as blocks).
    pub(super) contents: BTreeMap<String, Vec<Node>>,
    pub(super) collections: BTreeMap<String, CollectionFiles>,
    /// What a record shows above its text: "Name: value" of each filled property.
    pub(super) record_values: BTreeMap<String, Vec<(String, String)>>,
    /// Tags of each page (D-144).
    pub(super) page_tags: BTreeMap<String, Vec<String>>,
    /// Markers of each page's blocks as tags, by block id (M14-7).
    pub(super) block_tags: BTreeMap<String, BTreeMap<String, String>>,
}

/// Reads what the export needs and lays out its files: folders follow the page tree, trashed pages
/// and templates stay out.
pub(super) fn plan(
    database: &Path,
    workspace_doc_id: &str,
    options: &MarkdownOptions,
    naming: &Naming,
) -> Result<Plan, CoreError> {
    let conn = db::open_reader(database)?;
    let tx = conn.unchecked_transaction()?;
    let Collected {
        manifest,
        contents,
        collections,
        canvases,
    } = collect(&tx, workspace_doc_id)?;
    let mut collection_of: BTreeMap<String, CollectionFiles> = BTreeMap::new();
    for found in &collections {
        collection_of.insert(
            found.id.clone(),
            collection_files(&tx, &found.id, &options.collection_headers)?,
        );
    }
    let mut canvas_pages = Vec::with_capacity(canvases.len());
    for found in &canvases {
        let doc = update_log::load_doc(&tx, &found.id)?;
        canvas_pages.push((found.id.clone(), canvas_blocks(&doc)?));
    }
    tx.finish()?;
    let names = marker_names(&manifest.workspace_maps);
    let page_tags = tags::names_by_page(&manifest.workspace_maps);
    let mut tags: BTreeMap<String, BTreeMap<String, String>> = BTreeMap::new();
    for page in &contents {
        let found = block_tags(page.maps.get(BLOCK_MARKERS), &names, &options.done_tag);
        if !found.is_empty() {
            tags.insert(page.id.clone(), found);
        }
    }
    for files in collection_of.values() {
        for record in &files.records {
            let found = block_tags(record.markers.as_ref(), &names, &options.done_tag);
            if !found.is_empty() {
                tags.insert(record.id.clone(), found);
            }
        }
    }
    let mut contents: BTreeMap<String, Vec<Node>> = contents
        .into_iter()
        .map(|page| (page.id, page.content))
        .collect();
    contents.extend(canvas_pages);
    // What a record shows above its text; it is written with the other pages.
    let mut record_values: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    let mut record_titles: Vec<(String, String)> = Vec::new();
    for files in collection_of.values_mut() {
        for record in &mut files.records {
            contents.insert(record.id.clone(), std::mem::take(&mut record.content));
            record_values.insert(record.id.clone(), std::mem::take(&mut record.values));
            record_titles.push((record.id.clone(), record.title.clone()));
        }
    }
    // Templates (D-108) are not pages to read: they stay out, like in the search.
    let pages: BTreeMap<String, PageInfo> = manifest
        .pages
        .iter()
        .filter(|page| page.fields.get("template") != Some(&Value::Bool(true)))
        .map(|page| {
            let info = PageInfo {
                title: text_field(&page.fields, "title").unwrap_or_default(),
                parent: text_field(&page.fields, "parentId"),
                sort_key: text_field(&page.fields, "sortKey").unwrap_or_default(),
                trashed: !matches!(page.fields.get("trashedAt"), None | Some(Value::Null)),
            };
            (page.id.clone(), info)
        })
        .collect();

    let parents = effective_parents(&pages);
    let mut children: BTreeMap<Option<String>, Vec<&String>> = BTreeMap::new();
    for (id, parent) in &parents {
        children.entry(parent.clone()).or_default().push(id);
    }
    for siblings in children.values_mut() {
        siblings.sort_by(|a, b| (&pages[*a].sort_key, *a).cmp(&(&pages[*b].sort_key, *b)));
    }
    let tops: Vec<&String> = match &options.root {
        Some(root) => {
            let in_trash = |start: &str| {
                let mut current = Some(start.to_owned());
                while let Some(id) = current {
                    if pages.get(&id).is_some_and(|page| page.trashed) {
                        return true;
                    }
                    current = parents.get(&id).cloned().flatten();
                }
                false
            };
            let root = pages
                .get_key_value(root)
                .map(|(id, _)| id)
                .filter(|id| !in_trash(id))
                .ok_or_else(|| CoreError::Export(format!("page {root} cannot be exported")))?;
            vec![root]
        }
        None => children.get(&None).cloned().unwrap_or_default(),
    };

    let mut layout = Layout {
        files: BTreeMap::new(),
        order: Vec::new(),
        parents: BTreeMap::new(),
        titles: pages
            .iter()
            .map(|(id, page)| (id.clone(), page.title.clone()))
            .chain(record_titles)
            .collect(),
        attachments: BTreeMap::new(),
    };
    let mut root_names = BTreeSet::from([options.attachments_folder.to_lowercase()]);
    root_names.extend(naming.reserved.iter().map(|name| (*name).to_owned()));
    // Depth first, siblings in their order; trashed pages and everything below them stay out.
    let mut stack = vec![Level {
        folder: Vec::new(),
        pending: tops.into_iter().rev().collect(),
        taken: root_names,
        parent: None,
    }];
    while let Some(mut level) = stack.pop() {
        let Some(id) = level.pending.pop() else {
            continue;
        };
        let page = &pages[id];
        if page.trashed {
            stack.push(level);
            continue;
        }
        let files_of_collection = collection_of.get(id);
        let extension = if files_of_collection.is_some() {
            naming.collection
        } else {
            naming.page
        };
        let name = unique_with(
            &file_name(&page.title, &options.untitled),
            Some(extension),
            &mut level.taken,
        );
        let mut file = level.folder.clone();
        file.push(format!("{name}.{extension}"));
        layout.files.insert(id.clone(), file);
        layout.order.push(id.clone());
        layout.parents.insert(id.clone(), level.parent.clone());
        let mut sub_folder = level.folder.clone();
        sub_folder.push(name);
        stack.push(level);
        let below: Vec<&String> = children
            .get(&Some(id.clone()))
            .map(|ids| ids.iter().rev().copied().collect())
            .unwrap_or_default();
        // A collection's records stand in its folder, next to any pages below it.
        let mut taken_below = BTreeSet::new();
        for record in files_of_collection.map_or(&[][..], |files| files.records.as_slice()) {
            let name = unique_with(
                &file_name(&record.title, &options.untitled),
                Some(naming.page),
                &mut taken_below,
            );
            let mut file = sub_folder.clone();
            file.push(format!("{name}.{}", naming.page));
            layout.files.insert(record.id.clone(), file);
            layout.order.push(record.id.clone());
            layout.parents.insert(record.id.clone(), Some(id.clone()));
        }
        stack.push(Level {
            folder: sub_folder,
            pending: below,
            taken: taken_below,
            parent: Some(id.clone()),
        });
    }

    // Images of the exported pages, named after their original file, in order of appearance.
    let known: BTreeMap<&str, Option<&str>> = manifest
        .attachments
        .iter()
        .map(|entry| (entry.hash.as_str(), entry.name.as_deref()))
        .collect();
    let mut attachment_names = BTreeSet::new();
    for id in &layout.order {
        let mut hashes = Vec::new();
        attachment_hashes(contents.get(id).map_or(&[][..], Vec::as_slice), &mut hashes);
        for hash in hashes {
            if layout.attachments.contains_key(&hash) {
                continue;
            }
            let Some(name) = known.get(hash.as_str()) else {
                continue;
            };
            let name = file_name(name.unwrap_or(""), "attachment");
            let name = unique(&name, &mut attachment_names);
            layout
                .attachments
                .insert(hash, vec![options.attachments_folder.clone(), name]);
        }
    }
    Ok(Plan {
        layout,
        contents,
        collections: collection_of,
        record_values,
        page_tags,
        block_tags: tags,
    })
}

/// What an export as files reports once its archive is written.
pub(super) fn report(layout: &Layout, target: &Path) -> Result<MarkdownReport, CoreError> {
    Ok(MarkdownReport {
        pages: layout.order.len(),
        attachments: layout.attachments.len(),
        bytes: std::fs::metadata(target)?.len(),
    })
}

/// Writes the pages as Markdown files into a ZIP archive at `target` (atomically).
pub fn write_markdown(
    database: &Path,
    store: &AttachmentStore,
    workspace_doc_id: &str,
    target: &Path,
    options: &MarkdownOptions,
) -> Result<MarkdownReport, CoreError> {
    let plan = plan(database, workspace_doc_id, options, &MARKDOWN)?;
    let layout = &plan.layout;
    write_zip(target, |add| {
        for id in &layout.order {
            let file = &layout.files[id];
            let links = PageLinks::new(layout, &file[..file.len() - 1], plan.block_tags.get(id));
            if let Some(files) = plan.collections.get(id) {
                add(&file.join("/"), true, files.csv.as_bytes())?;
                continue;
            }
            let content = plan.contents.get(id).map_or(&[][..], Vec::as_slice);
            let title = layout.titles.get(id).map_or("", String::as_str);
            let shown = if title.trim().is_empty() {
                options.untitled.as_str()
            } else {
                title
            };
            let text = markdown::page(shown, content, &links);
            let text = with_values(text, plan.record_values.get(id));
            let text = with_tags(text, plan.page_tags.get(id));
            add(&file.join("/"), true, text.as_bytes())?;
        }
        for (hash, file) in &layout.attachments {
            add(&file.join("/"), false, &store.get(hash)?)?;
        }
        Ok(())
    })?;
    report(layout, target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_become_portable_file_names() {
        assert_eq!(file_name("Plan: A/B?", "Ohne Titel"), "Plan- A-B-");
        assert_eq!(file_name("  ...  ", "Ohne Titel"), "Ohne Titel");
        assert_eq!(file_name(".versteckt.", "x"), "versteckt");
        assert_eq!(file_name("con", "x"), "con_");
        assert_eq!(file_name("COM3.txt", "x"), "COM3.txt_");
        assert_eq!(file_name("Kühlschrank 🧊", "x"), "Kühlschrank 🧊");
        assert_eq!(
            file_name(&"a".repeat(200), "x").chars().count(),
            MAX_NAME_CHARS
        );
    }

    #[test]
    fn equal_names_get_a_number_regardless_of_case() {
        let mut taken = BTreeSet::new();
        assert_eq!(unique("Notiz", &mut taken), "Notiz");
        assert_eq!(unique("notiz", &mut taken), "notiz (2)");
        assert_eq!(unique("Foto.png", &mut taken), "Foto.png");
        assert_eq!(unique("foto.PNG", &mut taken), "foto (2).PNG");
        // The file of "Plan" is "Plan.html", the folder of a page "Plan.html" as well.
        let mut taken = BTreeSet::new();
        assert_eq!(unique_with("Plan", Some("html"), &mut taken), "Plan");
        assert_eq!(
            unique_with("Plan.HTML", Some("html"), &mut taken),
            "Plan (2).HTML"
        );
        let mut taken = BTreeSet::new();
        assert_eq!(
            unique_with("Plan.html", Some("html"), &mut taken),
            "Plan.html"
        );
        assert_eq!(unique_with("plan", Some("html"), &mut taken), "plan (2)");
    }

    #[test]
    fn links_are_relative_between_folders() {
        let parts = |path: &str| path.split('/').map(str::to_owned).collect::<Vec<_>>();
        assert_eq!(relative(&[], &parts("A/B.md")), "A/B.md");
        assert_eq!(relative(&parts("A"), &parts("C.md")), "../C.md");
        assert_eq!(relative(&parts("A/B"), &parts("A/D/E.md")), "../D/E.md");
    }

    #[test]
    fn a_cycle_puts_its_lowest_page_on_top() {
        let page = |parent: Option<&str>| PageInfo {
            title: String::new(),
            parent: parent.map(str::to_owned),
            sort_key: "a0".into(),
            trashed: false,
        };
        let pages = BTreeMap::from([
            ("a".to_owned(), page(Some("b"))),
            ("b".to_owned(), page(Some("a"))),
            ("c".to_owned(), page(Some("fehlt"))),
        ]);
        let parents = effective_parents(&pages);
        assert_eq!(parents["a"], None);
        assert_eq!(parents["b"], Some("a".to_owned()));
        assert_eq!(parents["c"], None);
    }
}
