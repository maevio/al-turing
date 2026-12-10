//! The frame every import runs in (roadmap M9-1, IO-10, BH-BIG-10, D-83): a source reads what it
//! understands and notes what it could not take over; nothing is visible until everything has been
//! read. Then all of it lands in one transaction, below one new page of its own, whose content is the
//! report. Undoing an import is putting that page into the trash, with everything below it.

pub mod front_matter;
pub mod markdown;
pub mod markdown_archive;

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use yrs::{Map, Out, ReadTxn, Transact};

use crate::collection::{self, csv};
use crate::error::CoreError;
use crate::export::{self, Node, PageEntry, Run};
use crate::sort_key;
use crate::tags;
use crate::update_log::{self, DocKind};

/// Field in the page tree that marks the page an import landed below.
pub const IMPORT_ROOT: &str = "importRoot";

/// Something a source could not take over, or only with losses (IO-10).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// What happened; the report names it in the user's language (`ImportLabels::findings`).
    pub code: String,
    /// Where: a path in the imported material, a column, a line.
    pub location: String,
    pub detail: Option<String>,
}

/// The report's texts, in the user's language. The core has none of its own (see `error.rs`).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportLabels {
    /// Title of the page everything lands below; `{name}` is the name of the source.
    pub title: String,
    /// `{pages}`, `{attachments}`.
    pub summary: String,
    /// Stands in the report when nothing was lost.
    pub complete: String,
    /// Heading above what was not or only partly taken over.
    pub problems: String,
    pub findings: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ImportPhase {
    Reading,
    Storing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgress {
    pub phase: ImportPhase,
    pub done: usize,
    pub total: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    /// The page everything landed below.
    pub root_id: String,
    pub pages: usize,
    pub attachments: usize,
    pub findings: Vec<Finding>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "status")]
pub enum ImportOutcome {
    Done(ImportResult),
    Cancelled,
}

/// How a running import is asked to stop and tells how far it is.
pub struct ImportControl<'a> {
    pub cancel: &'a AtomicBool,
    pub progress: &'a (dyn Fn(ImportProgress) + Send + Sync),
}

struct ImportedPage {
    id: String,
    parent: Option<String>,
    title: String,
    nodes: Vec<Node>,
    /// A table instead of blocks.
    table: Option<ImportedTable>,
    /// Names of the page's tags (D-144).
    tags: Vec<String>,
}

struct ImportedTable {
    rows: csv::ParsedCsv,
    plan: csv::RowsPlan,
    record_ids: Vec<String>,
    /// The blocks of a row's page, by row.
    bodies: BTreeMap<usize, Vec<Node>>,
}

/// Stores a file (bytes, type, name) and returns the address blocks refer to it by.
pub(crate) type StoreAttachment<'a> =
    &'a dyn Fn(&[u8], &str, Option<&str>) -> Result<String, CoreError>;

/// What a source hands in while reading.
pub struct Importer<'a> {
    control: &'a ImportControl<'a>,
    store_attachment: StoreAttachment<'a>,
    pages: Vec<ImportedPage>,
    /// Where each page is in `pages`: an archive can hold many thousand.
    positions: HashMap<String, usize>,
    attachments: usize,
    findings: Vec<Finding>,
}

impl<'a> Importer<'a> {
    pub(crate) fn new(
        control: &'a ImportControl<'a>,
        store_attachment: StoreAttachment<'a>,
    ) -> Self {
        Importer {
            control,
            store_attachment,
            pages: Vec::new(),
            positions: HashMap::new(),
            attachments: 0,
            findings: Vec::new(),
        }
    }

    /// Adds a page; `parent` is a page added before, `None` the top of the import. Returns its id, for
    /// links to it and pages below it.
    pub fn add_page(&mut self, parent: Option<&str>, title: &str, nodes: Vec<Node>) -> String {
        let id = update_log::new_id();
        self.positions.insert(id.clone(), self.pages.len());
        self.pages.push(ImportedPage {
            id: id.clone(),
            parent: parent.map(str::to_owned),
            title: title.to_owned(),
            nodes,
            table: None,
            tags: Vec::new(),
        });
        id
    }

    fn page_mut(&mut self, id: &str) -> Option<&mut ImportedPage> {
        let at = *self.positions.get(id)?;
        self.pages.get_mut(at)
    }

    /// Gives a page added before its tags, by name (D-144): a tag of the same name is used, otherwise
    /// one is made.
    pub fn set_tags(&mut self, id: &str, names: Vec<String>) {
        if let Some(page) = self.page_mut(id) {
            page.tags = names;
        }
    }

    /// Replaces the content of a page added before: links can only be written once their targets exist.
    pub fn set_content(&mut self, id: &str, nodes: Vec<Node>) {
        if let Some(page) = self.page_mut(id) {
            page.nodes = nodes;
        }
    }

    /// Adds blocks at the end of a page added before.
    pub fn append_blocks(&mut self, id: &str, blocks: Vec<Node>) {
        let Some(page) = self.page_mut(id) else {
            return;
        };
        match page.nodes.last_mut() {
            Some(Node::Element { children, .. }) => children.extend(blocks),
            _ => page.nodes = markdown::group_of(blocks),
        }
    }

    /// Adds a table (IO-01, IO-06) with this many rows; returns its id and the ids of its rows, for links.
    pub fn add_collection(
        &mut self,
        parent: Option<&str>,
        title: &str,
        rows: usize,
    ) -> (String, Vec<String>) {
        let id = self.add_page(parent, title, Vec::new());
        let record_ids: Vec<String> = (0..rows).map(|_| update_log::new_id()).collect();
        if let Some(page) = self.page_mut(&id) {
            page.table = Some(ImportedTable {
                rows: csv::ParsedCsv {
                    headers: Vec::new(),
                    rows: Vec::new(),
                },
                plan: csv::RowsPlan::default(),
                record_ids: record_ids.clone(),
                bodies: BTreeMap::new(),
            });
        }
        (id, record_ids)
    }

    /// Gives a table its content, with the blocks of the rows' pages.
    pub fn fill_collection(
        &mut self,
        id: &str,
        rows: csv::ParsedCsv,
        plan: csv::RowsPlan,
        bodies: BTreeMap<usize, Vec<Node>>,
    ) {
        if let Some(table) = self.page_mut(id).and_then(|page| page.table.as_mut()) {
            table.rows = rows;
            table.plan = plan;
            table.bodies = bodies;
        }
    }

    /// Stores a file; returns the address blocks refer to it by. It goes straight into the attachment
    /// store: if the import does not finish, it is an unused attachment like any other (D-67).
    pub fn add_attachment(
        &mut self,
        bytes: &[u8],
        mime: &str,
        name: Option<&str>,
    ) -> Result<String, CoreError> {
        let address = (self.store_attachment)(bytes, mime, name)?;
        self.attachments += 1;
        Ok(address)
    }

    pub fn finding(&mut self, code: &str, location: &str, detail: Option<String>) {
        self.findings.push(Finding {
            code: code.to_owned(),
            location: location.to_owned(),
            detail,
        });
    }

    /// Tells how far reading is, and stops the source when the user cancelled.
    pub fn step(&self, done: usize, total: usize) -> Result<(), CoreError> {
        if self.control.cancel.load(Ordering::Relaxed) {
            return Err(CoreError::ImportCancelled);
        }
        (self.control.progress)(ImportProgress {
            phase: ImportPhase::Reading,
            done,
            total,
        });
        Ok(())
    }
}

/// Imported material of one kind.
pub trait ImportSource {
    /// How the user knows it, for the title of the import: usually the file name.
    fn name(&self) -> String;
    fn read(&mut self, importer: &mut Importer<'_>) -> Result<(), CoreError>;
}

fn element(name: &str, attributes: BTreeMap<String, Value>, children: Vec<Node>) -> Node {
    Node::Element {
        element: name.into(),
        attributes,
        children,
    }
}

fn text(line: &str) -> Vec<Node> {
    vec![Node::Text {
        text: vec![Run {
            insert: line.to_owned(),
            attributes: BTreeMap::new(),
        }],
    }]
}

fn block(kind: &str, attributes: BTreeMap<String, Value>, line: &str) -> Node {
    element(
        "blockContainer",
        BTreeMap::from([("id".to_owned(), Value::String(update_log::new_id()))]),
        vec![element(kind, attributes, text(line))],
    )
}

fn filled(template: &str, values: &[(&str, String)]) -> String {
    values
        .iter()
        .fold(template.to_owned(), |text, (key, value)| {
            text.replace(&format!("{{{key}}}"), value)
        })
}

/// The report: what came over, and everything that did not with where it was (IO-10).
fn report_blocks(
    labels: &ImportLabels,
    pages: usize,
    attachments: usize,
    findings: &[Finding],
) -> Vec<Node> {
    let summary = filled(
        &labels.summary,
        &[
            ("pages", pages.to_string()),
            ("attachments", attachments.to_string()),
        ],
    );
    let mut blocks = vec![block("paragraph", BTreeMap::new(), &summary)];
    if findings.is_empty() {
        blocks.push(block("paragraph", BTreeMap::new(), &labels.complete));
    } else {
        let level = BTreeMap::from([("level".to_owned(), Value::from(2))]);
        blocks.push(block("heading", level, &labels.problems));
        for finding in findings {
            let what = labels
                .findings
                .get(&finding.code)
                .map_or(finding.code.as_str(), String::as_str);
            let line = match &finding.detail {
                Some(detail) => format!("{}: {what} ({detail})", finding.location),
                None => format!("{}: {what}", finding.location),
            };
            blocks.push(block("bulletListItem", BTreeMap::new(), &line));
        }
    }
    vec![element("blockGroup", BTreeMap::new(), blocks)]
}

/// The highest key among the top-level pages of the tree: a new one goes after it.
fn last_top_key(tree: &yrs::Doc) -> Option<String> {
    let txn = tree.transact();
    let pages = txn.get_map("pages")?;
    let keys = pages.iter(&txn).filter_map(|(_, entry)| {
        let Out::YMap(entry) = entry else { return None };
        let parent = entry.get(&txn, "parentId");
        let top = matches!(parent, None | Some(Out::Any(yrs::Any::Null)));
        match (top, entry.get(&txn, "sortKey")) {
            (true, Some(Out::Any(yrs::Any::String(key)))) => Some(key.to_string()),
            _ => None,
        }
    });
    keys.max()
}

fn page_fields(
    parent: Option<&str>,
    sort_key: &str,
    title: &str,
    kind: &str,
    now: i64,
) -> BTreeMap<String, Value> {
    BTreeMap::from([
        (
            "parentId".to_owned(),
            parent.map_or(Value::Null, Value::from),
        ),
        ("sortKey".to_owned(), Value::from(sort_key)),
        ("title".to_owned(), Value::from(title)),
        ("icon".to_owned(), Value::Null),
        ("kind".to_owned(), Value::from(kind)),
        ("createdAt".to_owned(), Value::from(now)),
        ("updatedAt".to_owned(), Value::from(now)),
        ("trashedAt".to_owned(), Value::Null),
    ])
}

/// What a page comes to in the database.
enum PreparedContent {
    Blocks(Vec<u8>),
    Table {
        rows: csv::ParsedCsv,
        plan: csv::RowsPlan,
        record_ids: Vec<String>,
        /// The change that gives a row's page its blocks, by row.
        bodies: BTreeMap<usize, Vec<u8>>,
    },
}

struct PreparedPage {
    id: String,
    parent: Option<String>,
    title: String,
    content: PreparedContent,
    tags: Vec<String>,
}

/// What a finished reading leaves to store, ready to be written: the work is done before the writer
/// thread is asked, so that saving from the editor never waits for more than the writing itself.
pub(crate) struct Imported {
    pages: Vec<PreparedPage>,
    attachments: usize,
    findings: Vec<Finding>,
}

impl Importer<'_> {
    pub(crate) fn finish(self) -> Result<Imported, CoreError> {
        let mut pages = Vec::with_capacity(self.pages.len());
        for page in self.pages {
            let content = match page.table {
                Some(table) => {
                    let mut bodies = BTreeMap::new();
                    for (row, nodes) in &table.bodies {
                        bodies.insert(*row, export::content_update(nodes)?);
                    }
                    PreparedContent::Table {
                        rows: table.rows,
                        plan: table.plan,
                        record_ids: table.record_ids,
                        bodies,
                    }
                }
                None => PreparedContent::Blocks(export::content_update(&page.nodes)?),
            };
            pages.push(PreparedPage {
                id: page.id,
                parent: page.parent,
                title: page.title,
                content,
                tags: page.tags,
            });
        }
        Ok(Imported {
            pages,
            attachments: self.attachments,
            findings: self.findings,
        })
    }
}

pub(crate) struct Stored {
    pub result: ImportResult,
    /// Rows of tables, for the search index.
    pub records: Vec<String>,
}

/// Stores everything read, in one transaction: all of it is there afterwards, or nothing.
pub(crate) fn store(
    conn: &mut Connection,
    tree_id: &str,
    device: &str,
    now: i64,
    name: &str,
    labels: &ImportLabels,
    imported: &Imported,
) -> Result<Stored, CoreError> {
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let tree = update_log::load_doc(&tx, tree_id)?;
    let root_id = update_log::new_id();
    let title = filled(&labels.title, &[("name", name.to_owned())]);
    let mut root_fields = page_fields(
        None,
        &sort_key::after(last_top_key(&tree).as_deref()),
        &title,
        "flow",
        now,
    );
    root_fields.insert(IMPORT_ROOT.to_owned(), Value::Bool(true));
    let mut entries = vec![PageEntry {
        id: root_id.clone(),
        fields: root_fields,
        doc_kind: None,
        content: None,
    }];
    let mut last_keys: BTreeMap<&str, String> = BTreeMap::new();
    let mut kept_as_text = Vec::new();
    let mut records = Vec::new();
    for page in &imported.pages {
        let parent = page.parent.as_deref().unwrap_or(&root_id);
        let key = sort_key::after(last_keys.get(parent).map(String::as_str));
        last_keys.insert(parent, key.clone());
        let kind = match &page.content {
            PreparedContent::Table {
                rows,
                plan,
                record_ids,
                bodies,
            } => {
                update_log::create_doc(&tx, &page.id, DocKind::Database)?;
                update_log::append_in(
                    &tx,
                    &page.id,
                    std::slice::from_ref(&plan.schema_update),
                    device,
                )?;
                collection::project_collection(&tx, &page.id)?;
                let report = csv::import_with_ids(
                    &tx,
                    &page.id,
                    rows,
                    &plan.mappings,
                    device,
                    now,
                    record_ids,
                )?;
                kept_as_text.push((page.title.clone(), report.kept_as_text));
                for (row, update) in bodies {
                    if let Some(record) = record_ids.get(*row) {
                        update_log::append_in(&tx, record, std::slice::from_ref(update), device)?;
                    }
                }
                records.extend(record_ids.iter().cloned());
                "database"
            }
            PreparedContent::Blocks(update) => {
                update_log::create_doc(&tx, &page.id, DocKind::Page)?;
                update_log::append_in(&tx, &page.id, std::slice::from_ref(update), device)?;
                "flow"
            }
        };
        entries.push(PageEntry {
            id: page.id.clone(),
            fields: page_fields(Some(parent), &key, &page.title, kind, now),
            doc_kind: None,
            content: None,
        });
    }
    // Only now is known what did not fit its column.
    let mut findings = imported.findings.clone();
    for (title, cells) in kept_as_text {
        if cells > 0 {
            findings.push(Finding {
                code: "keptAsText".to_owned(),
                location: title,
                detail: Some(cells.to_string()),
            });
        }
    }
    let report = report_blocks(
        labels,
        imported.pages.len(),
        imported.attachments,
        &findings,
    );
    update_log::create_doc(&tx, &root_id, DocKind::Page)?;
    update_log::append_in(&tx, &root_id, &[export::content_update(&report)?], device)?;
    let mut updates = vec![export::pages_update(&tree, &entries)?];
    let tagged: Vec<(&str, &[String])> = imported
        .pages
        .iter()
        .filter(|page| !page.tags.is_empty())
        .map(|page| (page.id.as_str(), page.tags.as_slice()))
        .collect();
    if !tagged.is_empty() {
        updates.push(tags::tag_pages_update(&tree, &tagged, now)?);
    }
    update_log::append_in(&tx, tree_id, &updates, device)?;
    tx.commit()?;
    Ok(Stored {
        result: ImportResult {
            root_id,
            pages: imported.pages.len(),
            attachments: imported.attachments,
            findings,
        },
        records,
    })
}

/// The documents an import touched, for the search index.
pub(crate) fn documents_of(imported: &Imported, stored: &Stored) -> Vec<String> {
    imported
        .pages
        .iter()
        .map(|page| page.id.clone())
        .chain([stored.result.root_id.clone()])
        .chain(stored.records.iter().cloned())
        .collect()
}
