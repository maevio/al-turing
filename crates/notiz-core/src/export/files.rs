//! The Markdown export as files (IO-11): a ZIP whose folders are the page tree – `Seite.md` with
//! a folder `Seite/` for its sub-pages –, readable file names without ids, links between pages as
//! relative links and images as files in one attachments folder. Pages in the trash stay out.
//! Same data, same bytes (sorted, fixed timestamps), like the lossless export. A collection is
//! `Sammlung.csv` with its records as pages in the folder `Sammlung/`, their values above their text.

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

/// A collection in the export: its CSV, and its records in use.
struct CollectionFiles {
    csv: String,
    records: Vec<RecordFile>,
}

struct RecordFile {
    id: String,
    title: String,
    content: Vec<Node>,
    /// The record's paragraph markers as JSON, like a page's (`blockMarkers`).
    markers: Option<Value>,
    /// "Name: value" of each filled property, in the order of the schema.
    values: Vec<(String, String)>,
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
        let values = fields
            .iter()
            .filter_map(|field| {
                let value = info.values.get(field)?;
                let name = names.get(field)?.clone();
                Some((name, csv::cell_text(value, properties.get(field))))
            })
            .collect();
        records.push(RecordFile {
            id: record,
            title: info.title,
            content,
            markers,
            values,
        });
    }
    Ok(CollectionFiles { csv: text, records })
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
    let split = name.rfind('.').filter(|&at| at > 0);
    let (stem, extension) = split.map_or((name, ""), |at| name.split_at(at));
    let mut candidate = name.to_owned();
    let mut number = 2;
    while !taken.insert(candidate.to_lowercase()) {
        candidate = format!("{stem} ({number}){extension}");
        number += 1;
    }
    candidate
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
struct Layout {
    /// Page id → path components of its file.
    files: BTreeMap<String, Vec<String>>,
    /// Exported pages in tree order (depth first).
    order: Vec<String>,
    titles: BTreeMap<String, String>,
    /// Attachment hash → path components of its file.
    attachments: BTreeMap<String, Vec<String>>,
}

struct PageLinks<'a> {
    layout: &'a Layout,
    /// Folder of the page being written.
    folder: &'a [String],
    /// Tags of the page's marked blocks by block id.
    tags: Option<&'a BTreeMap<String, String>>,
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

fn relative(from_folder: &[String], to: &[String]) -> String {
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

/// Writes the pages as Markdown files into a ZIP archive at `target` (atomically).
pub fn write_markdown(
    database: &Path,
    store: &AttachmentStore,
    workspace_doc_id: &str,
    target: &Path,
    options: &MarkdownOptions,
) -> Result<MarkdownReport, CoreError> {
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
        titles: pages
            .iter()
            .map(|(id, page)| (id.clone(), page.title.clone()))
            .chain(record_titles)
            .collect(),
        attachments: BTreeMap::new(),
    };
    let mut root_names = BTreeSet::from([options.attachments_folder.to_lowercase()]);
    // Depth first, siblings in their order; trashed pages and everything below them stay out.
    let mut stack: Vec<(Vec<String>, Vec<&String>, BTreeSet<String>)> = vec![(
        Vec::new(),
        tops.into_iter().rev().collect(),
        std::mem::take(&mut root_names),
    )];
    while let Some((folder, mut pending, mut taken)) = stack.pop() {
        let Some(id) = pending.pop() else { continue };
        let page = &pages[id];
        if page.trashed {
            stack.push((folder, pending, taken));
            continue;
        }
        let name = unique(&file_name(&page.title, &options.untitled), &mut taken);
        let files_of_collection = collection_of.get(id);
        let extension = if files_of_collection.is_some() {
            "csv"
        } else {
            "md"
        };
        let mut file = folder.clone();
        file.push(format!("{name}.{extension}"));
        layout.files.insert(id.clone(), file);
        layout.order.push(id.clone());
        let mut sub_folder = folder.clone();
        sub_folder.push(name);
        stack.push((folder, pending, taken));
        let below: Vec<&String> = children
            .get(&Some(id.clone()))
            .map(|ids| ids.iter().rev().copied().collect())
            .unwrap_or_default();
        // A collection's records stand in its folder, next to any pages below it.
        let mut taken_below = BTreeSet::new();
        for record in files_of_collection.map_or(&[][..], |files| files.records.as_slice()) {
            let name = unique(
                &file_name(&record.title, &options.untitled),
                &mut taken_below,
            );
            let mut file = sub_folder.clone();
            file.push(format!("{name}.md"));
            layout.files.insert(record.id.clone(), file);
            layout.order.push(record.id.clone());
        }
        stack.push((sub_folder, below, taken_below));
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

    write_zip(target, |add| {
        for id in &layout.order {
            let file = &layout.files[id];
            let links = PageLinks {
                layout: &layout,
                folder: &file[..file.len() - 1],
                tags: tags.get(id),
            };
            if let Some(files) = collection_of.get(id) {
                add(&file.join("/"), true, files.csv.as_bytes())?;
                continue;
            }
            let content = contents.get(id).map_or(&[][..], Vec::as_slice);
            let title = layout.titles.get(id).map_or("", String::as_str);
            let shown = if title.trim().is_empty() {
                options.untitled.as_str()
            } else {
                title
            };
            let text = markdown::page(shown, content, &links);
            let text = with_values(text, record_values.get(id));
            add(&file.join("/"), true, text.as_bytes())?;
        }
        for (hash, file) in &layout.attachments {
            add(&file.join("/"), false, &store.get(hash)?)?;
        }
        Ok(())
    })?;
    Ok(MarkdownReport {
        pages: layout.order.len(),
        attachments: layout.attachments.len(),
        bytes: std::fs::metadata(target)?.len(),
    })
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
