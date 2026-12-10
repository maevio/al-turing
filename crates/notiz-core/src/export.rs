//! Lossless export of a whole workspace and its re-import (IO-15, DS-T18). The format is documented
//! in docs/EXPORT_FORMAT.md: a ZIP archive with `manifest.json` (workspace, page tree, attachments),
//! one JSON file per page with its content and the attachments unchanged.
//!
//! The archive is deterministic: the same workspace always gives the same bytes (fixed order, no
//! export time inside), so exporting an imported archive gives the archive again.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use yrs::types::xml::XmlFragment;
use yrs::{Doc, Map, MapPrelim, Out, ReadTxn, StateVector, Transact};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::attachments::{self, AttachmentStore};
use crate::canvas;
use crate::collection;
use crate::crdt_text::CONTENT_FRAGMENT;
use crate::db;
use crate::error::CoreError;
use crate::update_log::{self, DocKind};

mod content;
mod files;
mod html;
mod maps;
mod markdown;
mod site;

pub use files::{MarkdownOptions, MarkdownReport, file_name, write_markdown};
pub use site::{HtmlOptions, write_html};

pub use content::{Node, Run};

/// Name of the format; kept even if the app is renamed.
pub const FORMAT: &str = "notiz-export";
/// Raised whenever the format changes in a way older apps cannot read.
pub const FORMAT_VERSION: u32 = 4;

const MANIFEST: &str = "manifest.json";
const README: &str = "README.txt";
/// Limits against damaged or hostile archives (a few bytes can unpack to gigabytes).
const MAX_JSON_BYTES: u64 = 512 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES: u64 = 4 * 1024 * 1024 * 1024;

const README_TEXT: &str = "\
Verlustfreier Export eines Arbeitsbereichs (Format notiz-export, Version 3)
Lossless export of a workspace (format notiz-export, version 3)

manifest.json          Arbeitsbereich, Seitenbaum, Anhänge / workspace, page tree, attachments
pages/<id>.json        Inhalt jeder Seite / content of each page
collections/<id>.json  Schema und Ansichten jeder Sammlung / schema and views of each collection
canvases/<id>.json     Elemente jeder Leinwand / elements of each canvas
records/<id>.json      Werte und Inhalt jedes Datensatzes / values and content of each record
attachments/<sha256>   Anhänge, unverändert / attachments, unchanged

Beschreibung / description: docs/EXPORT_FORMAT.md im Quellcode der App / in the app's source code.
";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: String,
    pub format_version: u32,
    /// Program and version that wrote the archive.
    pub generator: String,
    /// Fields of the workspace (`meta` of the workspace document): name, creation time, …
    pub workspace: BTreeMap<String, Value>,
    /// Every page in the tree, trashed ones included, ordered by id.
    pub pages: Vec<PageEntry>,
    /// Every stored attachment, ordered by hash.
    pub attachments: Vec<AttachmentEntry>,
    /// Every record of a collection, trashed ones included, ordered by id (from version 2).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub records: Vec<RecordEntry>,
    /// The other maps of the workspace document by name, e.g. the paragraph markers
    /// (`markerDefs`, from version 4).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub workspace_maps: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordEntry {
    pub id: String,
    /// Archive path of the record (`records/<id>.json`).
    pub content: String,
}

/// Content file of one collection: its schema, views and format mark.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CollectionContent {
    pub id: String,
    pub maps: BTreeMap<String, Value>,
}

/// Content file of one canvas: its elements, each as it is stored, and the blocks of its text
/// containers by element id (from version 3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CanvasContent {
    pub id: String,
    pub maps: BTreeMap<String, Value>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub containers: BTreeMap<String, Vec<Node>>,
}

/// Content file of one record: its maps (what makes it a record, its values) and its blocks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecordContent {
    pub id: String,
    pub maps: BTreeMap<String, Value>,
    pub content: Vec<Node>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageEntry {
    pub id: String,
    /// All fields of the page in the tree: title, parentId, sortKey, icon, kind, createdAt, …
    pub fields: BTreeMap<String, Value>,
    /// Kind of the content document (`page`, `database`, `canvas`), or `None` if it has none.
    pub doc_kind: Option<String>,
    /// Archive path of the content (`pages/<id>.json`, `collections/<id>.json`, `canvases/<id>.json`),
    /// if there is one.
    pub content: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentEntry {
    pub hash: String,
    pub size: u64,
    pub mime: String,
    pub name: Option<String>,
    pub created_at: i64,
    /// Archive path of the bytes (`attachments/<hash>`).
    pub file: String,
}

/// Content file of one page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageContent {
    pub id: String,
    pub content: Vec<Node>,
    /// The page's maps besides its blocks, e.g. its paragraph markers (`blockMarkers`, from
    /// version 4).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub maps: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub pages: usize,
    pub attachments: usize,
    pub bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub pages: usize,
    pub attachments: usize,
}

fn invalid(message: impl Into<String>) -> CoreError {
    CoreError::Export(message.into())
}

fn zip_error(error: zip::result::ZipError) -> CoreError {
    CoreError::Export(error.to_string())
}

fn page_path(id: &str) -> String {
    format!("pages/{id}.json")
}

fn collection_path(id: &str) -> String {
    format!("collections/{id}.json")
}

fn canvas_path(id: &str) -> String {
    format!("canvases/{id}.json")
}

fn record_path(id: &str) -> String {
    format!("records/{id}.json")
}

fn attachment_path(hash: &str) -> String {
    format!("attachments/{hash}")
}

/// Ids become archive paths and database keys: only plain characters.
fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Fields of a shared map as JSON, ordered by name.
fn map_fields<T: ReadTxn>(
    txn: &T,
    map: &yrs::MapRef,
) -> Result<BTreeMap<String, Value>, CoreError> {
    let mut fields = BTreeMap::new();
    for (key, value) in map.iter(txn) {
        if !matches!(value, Out::Any(yrs::Any::Undefined)) {
            fields.insert(key.to_owned(), content::out_to_json(&value)?);
        }
    }
    Ok(fields)
}

/// The maps of a document that are not its blocks, as JSON. `containers`: whether the document may
/// hold the text containers of a canvas (those are written on their own).
fn doc_maps(doc: &Doc, containers: bool) -> Result<BTreeMap<String, Value>, CoreError> {
    let txn = doc.transact();
    let mut maps = BTreeMap::new();
    let roots: Vec<String> = txn.root_refs().map(|(root, _)| root.to_owned()).collect();
    for root in roots {
        if root == CONTENT_FRAGMENT || (containers && root.starts_with(canvas::CONTAINER_PREFIX)) {
            continue;
        }
        let Some(map) = txn.get_map(root.as_str()) else {
            return Err(invalid(format!("unknown content {root:?}")));
        };
        // Read as a map, a list or a text would lose its content: such a document is refused
        // rather than exported with a gap.
        let sequence = txn
            .get_xml_fragment(root.as_str())
            .map_or(0, |fragment| fragment.len(&txn));
        if sequence > 0 {
            return Err(invalid(format!("unknown content {root:?}")));
        }
        maps.insert(root, maps::map_to_json(&txn, &map)?);
    }
    Ok(maps)
}

/// A canvas as its archive file holds it.
fn canvas_content(id: &str, doc: &Doc) -> Result<CanvasContent, CoreError> {
    let maps = doc_maps(doc, true)?;
    let txn = doc.transact();
    let mut containers = BTreeMap::new();
    let names: Vec<String> = txn.root_refs().map(|(root, _)| root.to_owned()).collect();
    for name in names {
        let Some(element) = name.strip_prefix(canvas::CONTAINER_PREFIX) else {
            continue;
        };
        let Some(fragment) = txn.get_xml_fragment(name.as_str()) else {
            return Err(invalid(format!("unknown content {name:?}")));
        };
        containers.insert(element.to_owned(), content::read_children(&txn, &fragment)?);
    }
    Ok(CanvasContent {
        id: id.to_owned(),
        maps,
        containers,
    })
}

/// A record as its archive file holds it.
fn record_content(conn: &Connection, id: &str) -> Result<RecordContent, CoreError> {
    let doc = update_log::load_doc(conn, id)?;
    let maps = doc_maps(&doc, false)?;
    let txn = doc.transact();
    let content = match txn.get_xml_fragment(CONTENT_FRAGMENT) {
        Some(fragment) => content::read_children(&txn, &fragment)?,
        None => Vec::new(),
    };
    Ok(RecordContent {
        id: id.to_owned(),
        maps,
        content,
    })
}

/// Everything the archive holds except the records' contents (there can be 100,000: they are
/// read one by one while writing).
struct Collected {
    manifest: Manifest,
    contents: Vec<PageContent>,
    collections: Vec<CollectionContent>,
    canvases: Vec<CanvasContent>,
}

/// Records are the page documents outside the tree that say they are records. The documents are the
/// truth here, not the projection, which may not have seen the newest yet.
fn record_ids(conn: &Connection, in_tree: &BTreeSet<&str>) -> Result<Vec<String>, CoreError> {
    let ids: Vec<String> = conn
        .prepare("SELECT id FROM doc WHERE kind = 'page' ORDER BY id")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut found = Vec::new();
    for id in ids {
        if in_tree.contains(id.as_str()) {
            continue;
        }
        let doc = update_log::load_doc(conn, &id)?;
        if collection::record_of(&doc).is_some() {
            if !is_valid_id(&id) {
                return Err(invalid(format!("record id {id:?} cannot be exported")));
            }
            found.push(id);
        }
    }
    Ok(found)
}

/// Everything the archive holds, read in one consistent state of the database.
fn collect(conn: &Connection, workspace_doc_id: &str) -> Result<Collected, CoreError> {
    let tree = update_log::load_doc(conn, workspace_doc_id)?;
    let txn = tree.transact();
    let workspace = match txn.get_map("meta") {
        Some(meta) => map_fields(&txn, &meta)?,
        None => BTreeMap::new(),
    };
    let mut workspace_maps = BTreeMap::new();
    let roots: Vec<String> = txn.root_refs().map(|(root, _)| root.to_owned()).collect();
    for root in roots {
        if root == "meta" || root == "pages" {
            continue;
        }
        let Some(map) = txn.get_map(root.as_str()) else {
            return Err(invalid(format!("unknown workspace content {root:?}")));
        };
        workspace_maps.insert(root, maps::map_to_json(&txn, &map)?);
    }
    let mut pages = Vec::new();
    let mut contents = Vec::new();
    let mut collections = Vec::new();
    let mut canvases = Vec::new();
    if let Some(entries) = txn.get_map("pages") {
        let mut ids: Vec<(String, Out)> = entries
            .iter(&txn)
            .map(|(id, entry)| (id.to_owned(), entry))
            .collect();
        ids.sort_by(|a, b| a.0.cmp(&b.0));
        for (id, entry) in ids {
            let Out::YMap(entry) = entry else {
                return Err(invalid(format!("page {id} is not a map")));
            };
            if !is_valid_id(&id) {
                return Err(invalid(format!("page id {id:?} cannot be exported")));
            }
            let doc_kind: Option<String> = conn
                .query_row("SELECT kind FROM doc WHERE id = ?1", [&id], |row| {
                    row.get(0)
                })
                .ok();
            let mut content_path = None;
            match doc_kind.as_deref() {
                Some("database") => {
                    let doc = update_log::load_doc(conn, &id)?;
                    collections.push(CollectionContent {
                        id: id.clone(),
                        maps: doc_maps(&doc, false)?,
                    });
                    content_path = Some(collection_path(&id));
                }
                Some("canvas") => {
                    let doc = update_log::load_doc(conn, &id)?;
                    canvases.push(canvas_content(&id, &doc)?);
                    content_path = Some(canvas_path(&id));
                }
                Some("page") => {
                    let doc = update_log::load_doc(conn, &id)?;
                    // Maps besides the blocks (paragraph markers, M14-6) go along; anything else
                    // unknown stops the export instead of being left out.
                    let page_maps = doc_maps(&doc, false)?;
                    let page_txn = doc.transact();
                    let content = match page_txn.get_xml_fragment(CONTENT_FRAGMENT) {
                        Some(fragment) => content::read_children(&page_txn, &fragment)?,
                        None => Vec::new(),
                    };
                    contents.push(PageContent {
                        id: id.clone(),
                        content,
                        maps: page_maps,
                    });
                    content_path = Some(page_path(&id));
                }
                Some(kind) => {
                    return Err(invalid(format!(
                        "pages of kind {kind} are not part of format {FORMAT_VERSION}"
                    )));
                }
                None => {}
            }
            pages.push(PageEntry {
                fields: map_fields(&txn, &entry)?,
                content: content_path,
                doc_kind,
                id,
            });
        }
    }
    let mut statement = conn.prepare(
        "SELECT hash, size, mime, original_name, created_at FROM attachment ORDER BY hash",
    )?;
    let attachments = statement
        .query_map([], |row| {
            let hash: String = row.get(0)?;
            Ok(AttachmentEntry {
                file: attachment_path(&hash),
                hash,
                size: u64::try_from(row.get::<_, i64>(1)?).unwrap_or(0),
                mime: row.get(2)?,
                name: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let in_tree: BTreeSet<&str> = pages.iter().map(|page| page.id.as_str()).collect();
    let records = record_ids(conn, &in_tree)?
        .into_iter()
        .map(|id| RecordEntry {
            content: record_path(&id),
            id,
        })
        .collect();
    let manifest = Manifest {
        format: FORMAT.into(),
        format_version: FORMAT_VERSION,
        generator: format!("notiz-core {}", env!("CARGO_PKG_VERSION")),
        workspace,
        pages,
        attachments,
        records,
        workspace_maps,
    };
    Ok(Collected {
        manifest,
        contents,
        collections,
        canvases,
    })
}

/// Writes the archive of the workspace to `target` (atomically: a crash leaves no half archive).
/// Reads over its own connection, so saving goes on meanwhile.
pub fn write_archive(
    database: &Path,
    store: &AttachmentStore,
    workspace_doc_id: &str,
    target: &Path,
) -> Result<ExportReport, CoreError> {
    let conn = db::open_reader(database)?;
    // One read transaction: every page, record and the tree from the same moment.
    let tx = conn.unchecked_transaction()?;
    let Collected {
        manifest,
        contents,
        collections,
        canvases,
    } = collect(&tx, workspace_doc_id)?;
    write_zip(target, |add| {
        add(README, true, README_TEXT.as_bytes())?;
        add(MANIFEST, true, &to_json(&manifest)?)?;
        for page in &contents {
            add(&page_path(&page.id), true, &to_json(page)?)?;
        }
        for collection in &collections {
            add(
                &collection_path(&collection.id),
                true,
                &to_json(collection)?,
            )?;
        }
        for canvas in &canvases {
            add(&canvas_path(&canvas.id), true, &to_json(canvas)?)?;
        }
        for record in &manifest.records {
            add(
                &record.content,
                true,
                &to_json(&record_content(&tx, &record.id)?)?,
            )?;
        }
        for attachment in &manifest.attachments {
            // `get` checks the bytes against their hash: a damaged file is never exported.
            add(&attachment.file, false, &store.get(&attachment.hash)?)?;
        }
        Ok(())
    })?;
    tx.finish()?;
    Ok(ExportReport {
        pages: manifest.pages.len(),
        attachments: manifest.attachments.len(),
        bytes: std::fs::metadata(target)?.len(),
    })
}

/// Adds one file to an archive: name, whether to compress it, bytes.
type AddEntry<'a> = dyn FnMut(&str, bool, &[u8]) -> Result<(), CoreError> + 'a;

/// Writes a ZIP archive atomically. Deterministic: entries in the order added, every timestamp
/// 1980-01-01, fixed permissions. Uncompressed entries are for data that is compressed already.
pub(crate) fn write_zip(
    target: &Path,
    fill: impl FnOnce(&mut AddEntry<'_>) -> Result<(), CoreError>,
) -> Result<(), CoreError> {
    let packed = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .last_modified_time(zip::DateTime::default())
        .unix_permissions(0o644);
    let stored = packed.compression_method(CompressionMethod::Stored);
    crate::atomic::write_with(target, |file| {
        let mut zip = ZipWriter::new(file);
        let mut add = |name: &str, compress: bool, bytes: &[u8]| {
            zip.start_file(name, if compress { packed } else { stored })
                .map_err(zip_error)?;
            zip.write_all(bytes)?;
            Ok(())
        };
        fill(&mut add)?;
        zip.finish().map_err(zip_error)?;
        Ok(())
    })
}

fn to_json(value: &impl Serialize) -> Result<Vec<u8>, CoreError> {
    let mut bytes = serde_json::to_vec_pretty(value).map_err(|error| invalid(error.to_string()))?;
    bytes.push(b'\n');
    Ok(bytes)
}

/// An archive opened for import: manifest and page contents checked, attachments read on demand.
pub struct ArchiveReader {
    zip: ZipArchive<File>,
    pub manifest: Manifest,
    pub contents: BTreeMap<String, Vec<Node>>,
    /// Maps of pages besides their blocks (from version 4); pages without any are not listed.
    pub page_maps: BTreeMap<String, BTreeMap<String, Value>>,
    pub collections: BTreeMap<String, CollectionContent>,
    pub canvases: BTreeMap<String, CanvasContent>,
}

impl ArchiveReader {
    /// Opens and checks the archive without changing anything.
    pub fn open(path: &Path) -> Result<ArchiveReader, CoreError> {
        let mut zip = ZipArchive::new(File::open(path)?).map_err(zip_error)?;
        let manifest: Manifest = read_json(&mut zip, MANIFEST)?;
        if manifest.format != FORMAT {
            return Err(invalid("this is not an export of this app"));
        }
        if manifest.format_version > FORMAT_VERSION {
            return Err(invalid(format!(
                "the archive needs a newer app version (format {}, this app reads up to {FORMAT_VERSION})",
                manifest.format_version
            )));
        }
        let mut seen = BTreeSet::new();
        let mut contents = BTreeMap::new();
        let mut page_maps = BTreeMap::new();
        let mut collections = BTreeMap::new();
        let mut canvases = BTreeMap::new();
        for page in &manifest.pages {
            if !is_valid_id(&page.id) || !seen.insert(page.id.as_str()) {
                return Err(invalid(format!(
                    "invalid or repeated page id {:?}",
                    page.id
                )));
            }
            match (&page.doc_kind, &page.content) {
                (Some(kind), Some(file)) if kind == "database" => {
                    if *file != collection_path(&page.id) {
                        return Err(invalid(format!("unexpected content path {file:?}")));
                    }
                    let content: CollectionContent = read_json(&mut zip, file)?;
                    if content.id != page.id {
                        return Err(invalid(format!(
                            "content of {} belongs to {}",
                            page.id, content.id
                        )));
                    }
                    collections.insert(page.id.clone(), content);
                }
                (Some(kind), Some(file)) if kind == "canvas" => {
                    if *file != canvas_path(&page.id) {
                        return Err(invalid(format!("unexpected content path {file:?}")));
                    }
                    let content: CanvasContent = read_json(&mut zip, file)?;
                    if content.id != page.id {
                        return Err(invalid(format!(
                            "content of {} belongs to {}",
                            page.id, content.id
                        )));
                    }
                    canvases.insert(page.id.clone(), content);
                }
                (Some(kind), Some(file)) => {
                    if DocKind::parse(kind) != Some(DocKind::Page) {
                        return Err(invalid(format!("unsupported page kind {kind:?}")));
                    }
                    if *file != page_path(&page.id) {
                        return Err(invalid(format!("unexpected content path {file:?}")));
                    }
                    let content: PageContent = read_json(&mut zip, file)?;
                    if content.id != page.id {
                        return Err(invalid(format!(
                            "content of {} belongs to {}",
                            page.id, content.id
                        )));
                    }
                    if !content.maps.is_empty() {
                        page_maps.insert(page.id.clone(), content.maps);
                    }
                    contents.insert(page.id.clone(), content.content);
                }
                (None, None) => {}
                _ => return Err(invalid(format!("page {} is incomplete", page.id))),
            }
        }
        for record in &manifest.records {
            if !is_valid_id(&record.id)
                || !seen.insert(record.id.as_str())
                || record.content != record_path(&record.id)
            {
                return Err(invalid(format!("invalid record {:?}", record.id)));
            }
            zip.by_name(&record.content).map_err(zip_error)?;
        }
        let mut hashes = BTreeSet::new();
        for attachment in &manifest.attachments {
            if !attachments::is_valid_hash(&attachment.hash)
                || !hashes.insert(attachment.hash.as_str())
                || attachment.file != attachment_path(&attachment.hash)
            {
                return Err(invalid(format!("invalid attachment {:?}", attachment.hash)));
            }
            zip.by_name(&attachment.file).map_err(zip_error)?;
        }
        Ok(ArchiveReader {
            zip,
            manifest,
            contents,
            page_maps,
            collections,
            canvases,
        })
    }

    /// One record's file; there can be many, so they are read one by one while importing.
    pub fn record(&mut self, entry: &RecordEntry) -> Result<RecordContent, CoreError> {
        let record: RecordContent = read_json(&mut self.zip, &entry.content)?;
        if record.id != entry.id {
            return Err(invalid(format!(
                "content of {} belongs to {}",
                entry.id, record.id
            )));
        }
        Ok(record)
    }

    /// The bytes of an attachment, checked against its hash and size.
    pub fn attachment(&mut self, entry: &AttachmentEntry) -> Result<Vec<u8>, CoreError> {
        let bytes = read_entry(&mut self.zip, &entry.file, MAX_ATTACHMENT_BYTES)?;
        if bytes.len() as u64 != entry.size || attachments::sha256_hex(&bytes) != entry.hash {
            return Err(invalid(format!("attachment {} is damaged", entry.hash)));
        }
        Ok(bytes)
    }
}

fn read_entry(zip: &mut ZipArchive<File>, name: &str, limit: u64) -> Result<Vec<u8>, CoreError> {
    let entry = zip.by_name(name).map_err(zip_error)?;
    let mut bytes = Vec::new();
    entry.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(invalid(format!("{name} is too large")));
    }
    Ok(bytes)
}

fn read_json<T: DeserializeOwned>(zip: &mut ZipArchive<File>, name: &str) -> Result<T, CoreError> {
    let bytes = read_entry(zip, name, MAX_JSON_BYTES)?;
    serde_json::from_slice(&bytes).map_err(|error| invalid(format!("{name}: {error}")))
}

/// A page's content as one update of a new document.
pub fn content_update(nodes: &[Node]) -> Result<Vec<u8>, CoreError> {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    {
        let mut txn = doc.transact_mut();
        content::write_children(&mut txn, &fragment, nodes)?;
    }
    let txn = doc.transact();
    Ok(txn.encode_state_as_update_v1(&StateVector::default()))
}

/// The whole state of a collection or record document from its archive file.
pub fn maps_update(maps: &BTreeMap<String, Value>, nodes: &[Node]) -> Result<Vec<u8>, CoreError> {
    let doc = Doc::new();
    if !nodes.is_empty() {
        let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        let mut txn = doc.transact_mut();
        content::write_children(&mut txn, &fragment, nodes)?;
    }
    for (root, value) in maps {
        let map = doc.get_or_insert_map(root.as_str());
        let mut txn = doc.transact_mut();
        maps::json_to_map(&mut txn, &map, value)?;
    }
    let txn = doc.transact();
    Ok(txn.encode_state_as_update_v1(&StateVector::default()))
}

/// A whole canvas document from its archive file.
pub fn canvas_update(canvas: &CanvasContent) -> Result<Vec<u8>, CoreError> {
    let doc = Doc::new();
    for (element, nodes) in &canvas.containers {
        let name = format!("{}{element}", canvas::CONTAINER_PREFIX);
        let fragment = doc.get_or_insert_xml_fragment(name.as_str());
        let mut txn = doc.transact_mut();
        content::write_children(&mut txn, &fragment, nodes)?;
    }
    for (root, value) in &canvas.maps {
        let map = doc.get_or_insert_map(root.as_str());
        let mut txn = doc.transact_mut();
        maps::json_to_map(&mut txn, &map, value)?;
    }
    let txn = doc.transact();
    Ok(txn.encode_state_as_update_v1(&StateVector::default()))
}

fn insert_pages(
    pages: &yrs::MapRef,
    txn: &mut yrs::TransactionMut,
    entries: &[PageEntry],
) -> Result<(), CoreError> {
    for page in entries {
        let mut fields = Vec::with_capacity(page.fields.len());
        for (key, value) in &page.fields {
            fields.push((key.clone(), content::json_to_any(value)?));
        }
        pages.insert(
            txn,
            page.id.as_str(),
            fields.into_iter().collect::<MapPrelim>(),
        );
    }
    Ok(())
}

/// The change of the workspace document that adds the archive's pages and workspace fields.
pub fn tree_update(tree: &Doc, manifest: &Manifest) -> Result<Vec<u8>, CoreError> {
    let before = tree.transact().state_vector();
    let meta = tree.get_or_insert_map("meta");
    let pages = tree.get_or_insert_map("pages");
    {
        let mut txn = tree.transact_mut();
        for (key, value) in &manifest.workspace {
            meta.insert(&mut txn, key.as_str(), content::json_to_any(value)?);
        }
        insert_pages(&pages, &mut txn, &manifest.pages)?;
    }
    for (root, value) in &manifest.workspace_maps {
        let map = tree.get_or_insert_map(root.as_str());
        let mut txn = tree.transact_mut();
        maps::json_to_map(&mut txn, &map, value)?;
    }
    let txn = tree.transact();
    Ok(txn.encode_state_as_update_v1(&before))
}

/// The change of the workspace document that adds these pages to what is there.
pub fn pages_update(tree: &Doc, entries: &[PageEntry]) -> Result<Vec<u8>, CoreError> {
    let before = tree.transact().state_vector();
    let pages = tree.get_or_insert_map("pages");
    {
        let mut txn = tree.transact_mut();
        insert_pages(&pages, &mut txn, entries)?;
    }
    let txn = tree.transact();
    Ok(txn.encode_state_as_update_v1(&before))
}

/// Whether the workspace has no pages yet (an import must never mix with existing pages).
pub fn tree_is_empty(tree: &Doc) -> bool {
    let txn = tree.transact();
    txn.get_map("pages")
        .is_none_or(|pages| pages.len(&txn) == 0)
}
