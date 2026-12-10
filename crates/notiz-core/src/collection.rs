//! Collections and their records (DB-01, DB-02, DB-13; docs/DATABASES.md, D-69).
//!
//! A collection is a page of kind `database` with a document of its own (schema and views; the
//! frontend edits it). A record is a page document with a `record` map (collection, title, icon,
//! dates, trash note) next to its blocks; records stay out of the page tree. Titles, new records
//! and the trash are written here, together with the projection, in one transaction.
//!
//! A record template (TPL-02, D-109) is a record document marked `template`. It is projected into
//! `record_template` instead of `record`: everything that lists records reads `record` and so never
//! shows a template; only [`record_info`] and [`record_templates`] see it.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use yrs::any::Number;
use yrs::types::ToJson;
use yrs::types::text::TextPrelim;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, GetString, Map, MapRef, Out, ReadTxn, Text, TextRef, Transact, XmlFragment};

use crate::crdt_text;
use crate::error::CoreError;
use crate::update_log::{self, DocKind};

pub mod csv;
mod links;
mod query;
mod summary;
mod values;

pub use links::RELATION;
pub use query::{
    Condition, FIELD_CHANGED, FIELD_CREATED, FIELD_TEXT, FIELD_TITLE, Filter, Sort, ViewPage,
    ViewQuery, find_records, query_view, record_info, record_position, record_templates,
    trashed_records,
};
pub use summary::{ColumnSummary, summarize_column};
use values::shown_value;
pub use values::{
    DONE, OptionInfo, PHASES, PropertyInfo, StoredLink, TextMark, TextStyle, VALUE_ITEMS,
    VALUE_LINKS, VALUES, Value, as_text, date_ms, shown,
};

/// Map of a record document with what makes it a record.
pub const RECORD: &str = "record";
/// Map of a collection document with its properties.
pub const PROPERTIES: &str = "properties";
/// Map of a collection document with its views.
pub const VIEWS: &str = "views";
/// Map inside a view: where records moved by hand stand.
pub const MANUAL_ORDER: &str = "manualOrder";

const COLLECTION_ID: &str = "collectionId";
const TITLE: &str = "title";
const ICON: &str = "icon";
const CREATED_AT: &str = "createdAt";
const TRASHED_AT: &str = "trashedAt";
/// The picture at the head of a record (ED-35), and which part of it shows.
const COVER: &str = "cover";
const COVER_Y: &str = "coverY";
/// Marks a record template (D-109); a record has no such field or `false`.
const TEMPLATE: &str = "template";
/// Deleted for good on request: the document stays (like a page's), the record is gone everywhere.
const DELETED_AT: &str = "deletedAt";

/// A record as views show it (projection row).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordRow {
    pub id: String,
    pub collection_id: String,
    pub title: String,
    pub icon: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub trashed_at: Option<i64>,
    /// Property values as the properties show them now (converted where the type changed).
    pub values: BTreeMap<String, Value>,
    /// A record template (D-109), not a record.
    pub template: bool,
    /// The picture of the record in a gallery (DB-22): the hash of its cover's attachment, or else of
    /// the first stored image of its content; only the rows of a view carry it.
    pub preview: Option<String>,
    /// The picture at the head of the record (ED-35).
    pub cover: Option<RecordCover>,
    /// The records linked through each relation property (DB-15, D-145), in the order shown; only
    /// rows of a view and of a record page carry them.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub links: BTreeMap<String, Vec<LinkedRecord>>,
}

/// A record as a relation shows it: enough for a chip that opens it.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkedRecord {
    pub id: String,
    pub title: String,
    pub icon: Option<String>,
}

/// The picture at the head of a record (ED-35): an attachment, and which part of it shows, from 0
/// (its top) to 100 (its bottom).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct RecordCover {
    pub url: String,
    pub y: f64,
}

/// Where a cover shows when nothing else was chosen: its middle.
pub const COVER_MIDDLE: f64 = 50.0;

impl RecordCover {
    /// A cover from its projection columns.
    pub fn from_columns(url: Option<String>, y: Option<f64>) -> Option<Self> {
        url.map(|url| RecordCover {
            url,
            y: y.unwrap_or(COVER_MIDDLE),
        })
    }
}

/// A property of a collection's schema (projection row).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PropertyRow {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub config_json: String,
    pub sort_key: String,
    pub deleted_at: Option<i64>,
}

fn number(value: Option<Out>) -> Option<i64> {
    match value {
        Some(Out::Any(Any::Number(Number::Int(number)))) => Some(number),
        // Timestamps are whole milliseconds; truncating a float is safe here.
        Some(Out::Any(Any::Number(Number::Float(number)))) => Some(number as i64),
        _ => None,
    }
}

/// A time as the frontend writes it: Yjs stores numbers beyond 31 bits as floats, and a large
/// integer would reach JavaScript as a BigInt.
fn timestamp(ms: i64) -> Any {
    Any::Number(Number::Float(ms as f64))
}

fn text(value: Option<Out>, txn: &impl ReadTxn) -> Option<String> {
    match value {
        Some(Out::Any(Any::String(text))) => Some(text.to_string()),
        Some(Out::YText(text)) => Some(text.get_string(txn)),
        _ => None,
    }
}

/// The record part of a page document; `None` if the page is no record.
fn record_map(doc: &Doc) -> Option<MapRef> {
    doc.transact().get_map(RECORD)
}

/// What a record document says about the record (the projection row without "last changed").
#[derive(Debug, Clone, PartialEq)]
pub struct RecordFields {
    pub collection_id: String,
    pub title: String,
    pub icon: Option<String>,
    pub created_at: i64,
    pub trashed_at: Option<i64>,
    /// Values as stored, each in the type it was written in.
    pub values: BTreeMap<String, Value>,
    /// A record template (D-109), not a record.
    pub template: bool,
    /// The picture at its head (ED-35).
    pub cover: Option<RecordCover>,
    /// The links of its relations (D-145).
    pub links: Vec<StoredLink>,
}

/// A cover as stored in the record map; anything but an attachment's address counts as none.
fn cover_of(record: &MapRef, txn: &impl ReadTxn) -> Option<RecordCover> {
    let url = text(record.get(txn, COVER), txn).filter(|url| is_attachment(url))?;
    let y = match record.get(txn, COVER_Y) {
        Some(Out::Any(Any::Number(Number::Float(y)))) => y,
        Some(Out::Any(Any::Number(Number::Int(y)))) => y as f64,
        _ => COVER_MIDDLE,
    };
    Some(RecordCover {
        url,
        y: clamp_cover_y(y),
    })
}

/// `attachment:` and a SHA-256 in hex: the only pictures the app shows (never one from the web).
fn is_attachment(url: &str) -> bool {
    crdt_text::attachment_hash(url).is_some()
}

fn clamp_cover_y(y: f64) -> f64 {
    if y.is_finite() {
        y.clamp(0.0, 100.0)
    } else {
        COVER_MIDDLE
    }
}

/// The record part of a loaded page document; `None` if the page is no record.
pub fn record_of(doc: &Doc) -> Option<RecordFields> {
    let record = record_map(doc)?;
    let txn = doc.transact();
    if number(record.get(&txn, DELETED_AT)).is_some() {
        return None;
    }
    Some(RecordFields {
        collection_id: text(record.get(&txn, COLLECTION_ID), &txn)?,
        title: text(record.get(&txn, TITLE), &txn).unwrap_or_default(),
        icon: text(record.get(&txn, ICON), &txn),
        created_at: number(record.get(&txn, CREATED_AT)).unwrap_or(0),
        trashed_at: number(record.get(&txn, TRASHED_AT)),
        values: values::stored_values(doc),
        template: matches!(record.get(&txn, TEMPLATE), Some(Out::Any(Any::Bool(true)))),
        cover: cover_of(&record, &txn),
        links: values::stored_links(doc),
    })
}

/// The picture of a record in a gallery (DB-22): its cover (ED-35), or else the first stored image
/// of its content, which the indexer finds with the rest of the record. Runs after
/// [`store_record`], which wrote the cover. A record template keeps none: it never shows in a
/// gallery.
pub fn store_preview(
    conn: &Connection,
    doc_id: &str,
    first_image: Option<&str>,
) -> Result<(), CoreError> {
    conn.execute(
        "UPDATE record SET preview = CASE WHEN cover LIKE 'attachment:%' THEN substr(cover, 12)
           ELSE ?2 END
         WHERE id = ?1",
        params![doc_id, first_image],
    )?;
    Ok(())
}

/// Writes (or removes, for `None`) the projection row of a record document: into `record`, or
/// into `record_template` for a template (D-109), never into both.
pub fn store_record(
    conn: &Connection,
    doc_id: &str,
    record: Option<&RecordFields>,
) -> Result<(), CoreError> {
    let Some(record) = record else {
        conn.execute("DELETE FROM record WHERE id = ?1", [doc_id])?;
        conn.execute("DELETE FROM record_template WHERE id = ?1", [doc_id])?;
        values::store(conn, doc_id, &BTreeMap::new(), &HashMap::new())?;
        values::store_links(conn, doc_id, &[])?;
        return Ok(());
    };
    let properties = property_infos(conn, &record.collection_id)?;
    values::store(conn, doc_id, &record.values, &properties)?;
    values::store_links(conn, doc_id, &record.links)?;
    let updated_at = last_change(conn, doc_id)?.unwrap_or(record.created_at);
    let (table, other) = if record.template {
        ("record_template", "record")
    } else {
        ("record", "record_template")
    };
    conn.execute(&format!("DELETE FROM {other} WHERE id = ?1"), [doc_id])?;
    conn.execute(
        &format!(
            "INSERT INTO {table} (id, collection_id, title, icon, created_at, updated_at, trashed_at,
               cover, cover_y)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT (id) DO UPDATE SET collection_id = ?2, title = ?3, icon = ?4,
               created_at = ?5, updated_at = ?6, trashed_at = ?7, cover = ?8, cover_y = ?9"
        ),
        params![
            doc_id,
            record.collection_id,
            record.title,
            record.icon,
            record.created_at,
            updated_at,
            record.trashed_at,
            record.cover.as_ref().map(|cover| cover.url.as_str()),
            record.cover.as_ref().map(|cover| cover.y)
        ],
    )?;
    Ok(())
}

/// Writes the schema projection of a collection from its properties. If a property changed its
/// type or options, the sort columns of its values follow.
pub fn store_properties(
    conn: &Connection,
    collection_id: &str,
    properties: &[PropertyRow],
) -> Result<(), CoreError> {
    let before: HashMap<String, (String, String)> = conn
        .prepare(
            "SELECT property_id, type, config_json FROM collection_property
             WHERE collection_id = ?1",
        )?
        .query_map([collection_id], |row| {
            Ok((row.get(0)?, (row.get(1)?, row.get(2)?)))
        })?
        .collect::<Result<_, _>>()?;
    conn.execute(
        "DELETE FROM collection_property WHERE collection_id = ?1",
        [collection_id],
    )?;
    for property in properties {
        conn.execute(
            "INSERT INTO collection_property
               (collection_id, property_id, name, type, config_json, sort_key, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                collection_id,
                property.id,
                property.name,
                property.kind,
                property.config_json,
                property.sort_key,
                property.deleted_at
            ],
        )?;
    }
    let infos = property_infos(conn, collection_id)?;
    for property in properties {
        let previous = before.get(&property.id);
        let type_changed = previous.is_some_and(|(kind, _)| *kind != property.kind);
        let config_changed = previous.is_some_and(|(_, config)| *config != property.config_json);
        // New here: records may have been projected before their schema (after a rescue, the
        // indexer goes by document id), without knowing what their values convert to.
        if let Some(info) = infos
            .get(&property.id)
            .filter(|_| type_changed || config_changed || previous.is_none())
        {
            values::reproject(conn, collection_id, &property.id, info, type_changed)?;
        }
    }
    Ok(())
}

/// Where a record moved by hand stands in a view.
#[derive(Debug, Clone, PartialEq)]
pub struct ViewPosition {
    pub view_id: String,
    pub record_id: String,
    pub position: f64,
}

/// The positions a collection document holds, for all of its views.
pub fn positions_of(doc: &Doc) -> Vec<ViewPosition> {
    let txn = doc.transact();
    let Some(views) = txn.get_map(VIEWS) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for (view_id, view) in views.iter(&txn) {
        let Out::YMap(view) = view else { continue };
        let Some(Out::YMap(order)) = view.get(&txn, MANUAL_ORDER) else {
            continue;
        };
        for (record_id, position) in order.iter(&txn) {
            let position = match position {
                Out::Any(Any::Number(Number::Float(value))) => value,
                Out::Any(Any::Number(Number::Int(value))) => value as f64,
                _ => continue,
            };
            found.push(ViewPosition {
                view_id: view_id.to_owned(),
                record_id: record_id.to_owned(),
                position,
            });
        }
    }
    found
}

/// Writes the positions of a collection's views.
pub fn store_positions(
    conn: &Connection,
    collection_id: &str,
    positions: &[ViewPosition],
) -> Result<(), CoreError> {
    conn.execute(
        "DELETE FROM view_position WHERE collection_id = ?1",
        [collection_id],
    )?;
    for position in positions {
        conn.execute(
            "INSERT INTO view_position (collection_id, view_id, record_id, position)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                collection_id,
                position.view_id,
                position.record_id,
                position.position
            ],
        )?;
    }
    Ok(())
}

/// The properties a collection document defines, deleted ones included.
pub fn properties_of(doc: &Doc) -> Vec<PropertyRow> {
    let txn = doc.transact();
    let Some(properties) = txn.get_map(PROPERTIES) else {
        return Vec::new();
    };
    let mut rows: Vec<PropertyRow> = properties
        .iter(&txn)
        .filter_map(|(id, value)| {
            let Out::YMap(entry) = value else {
                return None;
            };
            let mut config = match entry.get(&txn, "config") {
                Some(Out::YMap(config)) => serde_json::to_value(config.to_json(&txn)).ok(),
                Some(Out::Any(any)) => serde_json::to_value(any).ok(),
                _ => None,
            }
            .filter(serde_json::Value::is_object)
            .unwrap_or_else(|| serde_json::json!({}));
            // Options travel with the configuration: views need their names and order.
            if let Some(Out::YMap(options)) = entry.get(&txn, "options") {
                let mut list: Vec<(String, serde_json::Value)> = options
                    .iter(&txn)
                    .filter_map(|(id, option)| {
                        let Out::YMap(option) = option else {
                            return None;
                        };
                        let sort_key =
                            text(option.get(&txn, "sortKey"), &txn).unwrap_or_else(|| "a0".into());
                        Some((
                            sort_key.clone(),
                            serde_json::json!({
                                "id": id,
                                "name": text(option.get(&txn, "name"), &txn).unwrap_or_default(),
                                "color": text(option.get(&txn, "color"), &txn),
                                "sortKey": sort_key,
                                "deletedAt": number(option.get(&txn, "deletedAt")),
                                "phase": text(option.get(&txn, "phase"), &txn),
                            }),
                        ))
                    })
                    .collect();
                list.sort_by(|a, b| a.0.cmp(&b.0));
                config["options"] =
                    serde_json::Value::Array(list.into_iter().map(|(_, o)| o).collect());
            }
            let config = serde_json::to_string(&config).ok();
            Some(PropertyRow {
                id: id.to_owned(),
                name: text(entry.get(&txn, "name"), &txn).unwrap_or_default(),
                kind: text(entry.get(&txn, "type"), &txn).unwrap_or_else(|| "text".into()),
                config_json: config.unwrap_or_else(|| "{}".into()),
                sort_key: text(entry.get(&txn, "sortKey"), &txn).unwrap_or_else(|| "a0".into()),
                deleted_at: number(entry.get(&txn, "deletedAt")),
            })
        })
        .collect();
    rows.sort_by(|a, b| a.sort_key.cmp(&b.sort_key).then(a.id.cmp(&b.id)));
    rows
}

/// Newest stored change of a document (ms), for "last changed" (DB-13).
fn last_change(conn: &Connection, doc_id: &str) -> Result<Option<i64>, CoreError> {
    Ok(conn
        .query_row(
            "SELECT MAX(created_at) FROM doc_update WHERE doc_id = ?1",
            [doc_id],
            |row| row.get::<_, Option<i64>>(0),
        )
        .optional()?
        .flatten())
}

/// Brings the projection row of one document up to date: written if it is a record, removed if not.
pub fn project_record(conn: &Connection, doc_id: &str) -> Result<(), CoreError> {
    let doc = update_log::load_doc(conn, doc_id)?;
    let record = record_of(&doc);
    store_record(conn, doc_id, record.as_ref())?;
    // The picture too: a rebuilt projection must not lose it until the record is edited again.
    if record.is_some() {
        store_preview(conn, doc_id, crdt_text::first_image(&doc).as_deref())?;
    }
    Ok(())
}

/// Brings the schema projection of a collection document up to date.
pub fn project_collection(conn: &Connection, collection_id: &str) -> Result<(), CoreError> {
    let doc = update_log::load_doc(conn, collection_id)?;
    store_properties(conn, collection_id, &properties_of(&doc))?;
    store_positions(conn, collection_id, &positions_of(&doc))
}

/// Rebuilds both projections from the documents (D-08: projections can always be rebuilt).
pub fn rebuild(conn: &Connection) -> Result<(), CoreError> {
    conn.execute_batch(
        "DELETE FROM record; DELETE FROM record_template; DELETE FROM collection_property;
         DELETE FROM record_value; DELETE FROM record_item; DELETE FROM record_link;
         DELETE FROM view_position;",
    )?;
    let docs: Vec<(String, String)> = conn
        // Collections first: records are projected by their schema.
        .prepare("SELECT id, kind FROM doc WHERE kind IN ('page', 'database') ORDER BY kind")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    for (id, kind) in docs {
        if kind == "database" {
            project_collection(conn, &id)?;
        } else {
            project_record(conn, &id)?;
        }
    }
    Ok(())
}

/// Applies a change to a stored document and appends it, all within `tx`.
fn change(
    tx: &Connection,
    doc_id: &str,
    device_id: &str,
    edit: impl FnOnce(&Doc) -> Result<(), CoreError>,
) -> Result<(), CoreError> {
    let doc = update_log::load_doc(tx, doc_id)?;
    let before = doc.transact().state_vector();
    edit(&doc)?;
    let update = doc.transact().encode_state_as_update_v1(&before);
    update_log::append_in(tx, doc_id, &[update], device_id)?;
    Ok(())
}

/// What a new record document starts with besides its collection.
#[derive(Debug, Clone, Default)]
pub struct NewRecord<'a> {
    pub title: &'a str,
    pub icon: Option<&'a str>,
    pub created_at: i64,
    /// A record template (D-109) instead of a record.
    pub template: bool,
    /// The picture at its head (ED-35), from the record or template it copies.
    pub cover: Option<&'a RecordCover>,
    /// Links of its relations (D-145), from the record or template it copies, with their times.
    pub links: &'a [StoredLink],
}

/// The first state of a record document: what makes it a record, and its values.
pub fn record_update(
    collection_id: &str,
    new: &NewRecord,
    initial_values: &[(&str, Value)],
) -> Result<Vec<u8>, CoreError> {
    let doc = Doc::new();
    let record = doc.get_or_insert_map(RECORD);
    let mut txn = doc.transact_mut();
    record.insert(&mut txn, COLLECTION_ID, collection_id);
    record.insert(&mut txn, TITLE, TextPrelim::new(new.title));
    record.insert(&mut txn, ICON, new.icon.map_or(Any::Null, Any::from));
    record.insert(&mut txn, CREATED_AT, timestamp(new.created_at));
    record.insert(&mut txn, TRASHED_AT, Any::Null);
    if new.template {
        record.insert(&mut txn, TEMPLATE, true);
    }
    if let Some(cover) = new.cover {
        write_cover(&record, &mut txn, Some(cover));
    }
    for (property_id, value) in initial_values {
        values::write(&mut txn, property_id, Some(value))?;
    }
    for link in new.links {
        values::link_one(&mut txn, &link.property_id, &link.record_id, link.linked_at);
    }
    Ok(txn.encode_update_v1())
}

/// Creates records with the given titles in a collection; returns their projection rows.
pub fn create_records(
    tx: &Connection,
    collection_id: &str,
    titles: &[String],
    device_id: &str,
    now: i64,
) -> Result<Vec<RecordRow>, CoreError> {
    let mut rows = Vec::with_capacity(titles.len());
    // One millisecond apart: records created together have an order of their own, in every view.
    for (title, now) in titles.iter().zip(now..) {
        let id = update_log::new_id();
        update_log::create_doc(tx, &id, DocKind::Page)?;
        let new = NewRecord {
            title,
            created_at: now,
            ..NewRecord::default()
        };
        let update = record_update(collection_id, &new, &[])?;
        update_log::append_in(tx, &id, &[update], device_id)?;
        project_record(tx, &id)?;
        rows.push(RecordRow {
            id,
            collection_id: collection_id.to_owned(),
            title: title.clone(),
            icon: None,
            created_at: now,
            updated_at: now,
            trashed_at: None,
            values: BTreeMap::new(),
            template: false,
            preview: None,
            cover: None,
            links: BTreeMap::new(),
        });
    }
    Ok(rows)
}

/// A new, empty record template in a collection (D-109); returns its projection row.
pub fn create_template(
    tx: &Connection,
    collection_id: &str,
    title: &str,
    device_id: &str,
    now: i64,
) -> Result<RecordRow, CoreError> {
    let id = update_log::new_id();
    update_log::create_doc(tx, &id, DocKind::Page)?;
    let new = NewRecord {
        title,
        created_at: now,
        template: true,
        ..NewRecord::default()
    };
    update_log::append_in(
        tx,
        &id,
        &[record_update(collection_id, &new, &[])?],
        device_id,
    )?;
    project_record(tx, &id)?;
    record_info(tx, &id)?.ok_or_else(|| not_a_record(&id))
}

/// A copy of a record or template in its collection, with its symbol, values and links, as a
/// record or as a template (D-109): a new record from a template, or a template from a record. The
/// blocks come as `content`, an update the frontend made by copying them with new block ids; it may
/// only hold blocks, nothing that makes the document a record. Returns the projection row of the
/// copy.
pub fn copy_record(
    tx: &Connection,
    source_id: &str,
    copy: &RecordCopy,
    device_id: &str,
    now: i64,
) -> Result<RecordRow, CoreError> {
    let source = update_log::load_doc(tx, source_id)?;
    let fields = record_of(&source).ok_or_else(|| not_a_record(source_id))?;
    only_blocks(&copy.content)?;
    let id = update_log::new_id();
    update_log::create_doc(tx, &id, DocKind::Page)?;
    let new = NewRecord {
        title: &copy.title,
        icon: fields.icon.as_deref(),
        created_at: now,
        template: copy.template,
        cover: fields.cover.as_ref(),
        links: &fields.links,
    };
    let initial: Vec<(&str, Value)> = fields
        .values
        .iter()
        .map(|(property, value)| (property.as_str(), value.clone()))
        .collect();
    let updates = [
        record_update(&fields.collection_id, &new, &initial)?,
        copy.content.clone(),
    ];
    update_log::append_in(tx, &id, &updates, device_id)?;
    project_record(tx, &id)?;
    record_info(tx, &id)?.ok_or_else(|| not_a_record(&id))
}

/// What [`copy_record`] makes.
#[derive(Debug, Clone, Default)]
pub struct RecordCopy {
    pub title: String,
    pub template: bool,
    /// The copied blocks as one Yjs update.
    pub content: Vec<u8>,
}

/// Refuses a content update that writes anything but the blocks of a page document and their
/// markers (the record part, title and values come from the source in the core).
fn only_blocks(content: &[u8]) -> Result<(), CoreError> {
    let doc = Doc::new();
    let update = yrs::Update::decode_v1(content)
        .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    let mut txn = doc.transact_mut();
    txn.apply_update(update)
        .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    let roots: Vec<String> = txn.root_refs().map(|(root, _)| root.to_owned()).collect();
    let allowed = [
        crate::crdt_text::CONTENT_FRAGMENT,
        crate::crdt_text::BLOCK_MARKERS,
    ];
    match roots.iter().find(|root| !allowed.contains(&root.as_str())) {
        Some(root) => Err(CoreError::InvalidUpdate(format!(
            "copied blocks may not change {root:?}"
        ))),
        None => Ok(()),
    }
}

/// Which record of a collection became which record of its duplicate (NAV-14, D-133).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedRecord {
    pub source_id: String,
    pub id: String,
    /// Whether the original has blocks for the frontend to copy; most records of a large
    /// collection (from a CSV file, say) have none, and need not be opened for that.
    pub has_blocks: bool,
}

/// Copies the records and record templates of a collection that are not in the trash into its
/// duplicate (NAV-14, D-133): an empty collection whose schema is a copy of the first, so property
/// ids stay. Titles, symbols, values and links come along, records as records and templates as
/// templates; links between the records point to their copies (D-145).
/// The copies count as made now, one millisecond apart in the order of the originals, so every view
/// keeps that order. Their blocks follow from the frontend, which copies them like those of a page.
/// Returns which record became which, the oldest first.
pub fn copy_records_into(
    tx: &Connection,
    source_collection_id: &str,
    target_collection_id: &str,
    device_id: &str,
    now: i64,
) -> Result<Vec<CopiedRecord>, CoreError> {
    for id in [source_collection_id, target_collection_id] {
        let kind: Option<String> = tx
            .query_row("SELECT kind FROM doc WHERE id = ?1", [id], |row| row.get(0))
            .optional()?;
        if kind.as_deref() != Some(DocKind::Database.as_str()) {
            return Err(not_a_collection(id));
        }
    }
    // A duplicate starts empty; copying into a collection in use would mix two of them.
    let in_use: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM record WHERE collection_id = ?1)
             OR EXISTS (SELECT 1 FROM record_template WHERE collection_id = ?1)",
        [target_collection_id],
        |row| row.get(0),
    )?;
    if in_use {
        return Err(CoreError::InvalidUpdate(format!(
            "records are only copied into an empty collection, not into {target_collection_id}"
        )));
    }
    let sources: Vec<String> = tx
        .prepare(
            "SELECT id FROM (
               SELECT id, created_at FROM record WHERE collection_id = ?1 AND trashed_at IS NULL
               UNION ALL
               SELECT id, created_at FROM record_template
                 WHERE collection_id = ?1 AND trashed_at IS NULL
             ) ORDER BY created_at, id",
        )?
        .query_map([source_collection_id], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    // First which records are copied and what their copies are called, so that links between
    // them can point to the copies.
    let mut planned = Vec::with_capacity(sources.len());
    for source_id in sources {
        let source = update_log::load_doc(tx, &source_id)?;
        // The document decides, should its projection lag behind.
        let Some(fields) = record_of(&source).filter(|fields| {
            fields.collection_id == source_collection_id && fields.trashed_at.is_none()
        }) else {
            continue;
        };
        let blocks = has_blocks(&source);
        planned.push((source_id, update_log::new_id(), fields, blocks));
    }
    let copied: HashMap<&str, &str> = planned
        .iter()
        .map(|(source_id, id, ..)| (source_id.as_str(), id.as_str()))
        .collect();
    let own = links::own_relations(tx, source_collection_id)?;
    let mut copies = Vec::with_capacity(planned.len());
    for ((source_id, id, fields, blocks), created_at) in planned.iter().zip(now..) {
        update_log::create_doc(tx, id, DocKind::Page)?;
        let links = copied_links(&fields.links, &own, &copied);
        let new = NewRecord {
            title: &fields.title,
            icon: fields.icon.as_deref(),
            created_at,
            template: fields.template,
            cover: fields.cover.as_ref(),
            links: &links,
        };
        let values: Vec<(&str, Value)> = fields
            .values
            .iter()
            .map(|(property, value)| (property.as_str(), value.clone()))
            .collect();
        let update = record_update(target_collection_id, &new, &values)?;
        update_log::append_in(tx, id, &[update], device_id)?;
        project_record(tx, id)?;
        copies.push(CopiedRecord {
            source_id: source_id.clone(),
            id: id.clone(),
            has_blocks: *blocks,
        });
    }
    Ok(copies)
}

/// The links of a copied record (D-145): those of a relation within the collection point to the
/// copies, or go if the record linked was not copied (it is in the trash); links into other
/// collections stay as they are, with their times.
fn copied_links(
    links: &[StoredLink],
    own: &HashSet<String>,
    copied: &HashMap<&str, &str>,
) -> Vec<StoredLink> {
    links
        .iter()
        .filter_map(|link| {
            if !own.contains(&link.property_id) {
                return Some(link.clone());
            }
            copied.get(link.record_id.as_str()).map(|copy| StoredLink {
                record_id: (*copy).to_owned(),
                ..link.clone()
            })
        })
        .collect()
}

/// Whether a page document has any blocks (markers only come with blocks).
fn has_blocks(doc: &Doc) -> bool {
    let txn = doc.transact();
    txn.get_xml_fragment(crate::crdt_text::CONTENT_FRAGMENT)
        .is_some_and(|fragment| fragment.len(&txn) > 0)
}

/// Sets a record's title, changing only what differs (so edits from elsewhere merge character by
/// character, BH-OFF-04). Returns the title before.
pub fn set_title(
    tx: &Connection,
    record_id: &str,
    title: &str,
    device_id: &str,
) -> Result<String, CoreError> {
    let mut previous = String::new();
    change(tx, record_id, device_id, |doc| {
        let record = record_map(doc).ok_or_else(|| not_a_record(record_id))?;
        let mut txn = doc.transact_mut();
        let current = match record.get(&txn, TITLE) {
            Some(Out::YText(text)) => text,
            // A title written as plain text (not by this app) becomes editable text.
            _ => record.insert(&mut txn, TITLE, TextPrelim::new("")),
        };
        previous = current.get_string(&txn);
        replace_difference(&current, &mut txn, &previous, title);
        Ok(())
    })?;
    project_record(tx, record_id)?;
    Ok(previous)
}

/// Gives a record a cover (ED-35), moves the part of it that shows, or (`None`) takes it away.
/// Returns the cover before, for undo. Only an attachment's address is taken: the app never shows a
/// picture from the web.
pub fn set_cover(
    tx: &Connection,
    record_id: &str,
    cover: Option<&RecordCover>,
    device_id: &str,
) -> Result<Option<RecordCover>, CoreError> {
    if let Some(cover) = cover
        && !is_attachment(&cover.url)
    {
        return Err(CoreError::InvalidUpdate(format!(
            "a cover is a stored picture, not {:?}",
            cover.url
        )));
    }
    let mut previous = None;
    change(tx, record_id, device_id, |doc| {
        let record = record_map(doc).ok_or_else(|| not_a_record(record_id))?;
        let mut txn = doc.transact_mut();
        previous = cover_of(&record, &txn);
        write_cover(&record, &mut txn, cover);
        Ok(())
    })?;
    project_record(tx, record_id)?;
    Ok(previous)
}

/// Writes a cover into a record map, or clears it.
fn write_cover(record: &MapRef, txn: &mut yrs::TransactionMut, cover: Option<&RecordCover>) {
    match cover {
        Some(cover) => {
            record.insert(txn, COVER, cover.url.as_str());
            record.insert(
                txn,
                COVER_Y,
                Any::Number(Number::Float(clamp_cover_y(cover.y))),
            );
        }
        None => {
            record.insert(txn, COVER, Any::Null);
            record.insert(txn, COVER_Y, Any::Null);
        }
    }
}

/// Puts records into the trash (`Some(time)`) or takes them out (`None`). Returns what each
/// record had before, for undo.
pub fn set_trashed(
    tx: &Connection,
    record_ids: &[String],
    trashed_at: Option<i64>,
    device_id: &str,
) -> Result<Vec<(String, Option<i64>)>, CoreError> {
    let mut before = Vec::with_capacity(record_ids.len());
    for id in record_ids {
        let mut previous = None;
        change(tx, id, device_id, |doc| {
            let record = record_map(doc).ok_or_else(|| not_a_record(id))?;
            let mut txn = doc.transact_mut();
            previous = number(record.get(&txn, TRASHED_AT));
            let value = trashed_at.map_or(Any::Null, timestamp);
            record.insert(&mut txn, TRASHED_AT, value);
            Ok(())
        })?;
        project_record(tx, id)?;
        before.push((id.clone(), previous));
    }
    Ok(before)
}

/// Deletes records from the trash for good, after the confirmation in the app. A record in use is
/// refused: the app only offers this in the trash, and nothing else may ever get here by mistake.
pub fn delete_forever(
    tx: &Connection,
    record_ids: &[String],
    now: i64,
    device_id: &str,
) -> Result<(), CoreError> {
    for id in record_ids {
        change(tx, id, device_id, |doc| {
            let record = record_map(doc).ok_or_else(|| not_a_record(id))?;
            let mut txn = doc.transact_mut();
            if number(record.get(&txn, TRASHED_AT)).is_none() {
                return Err(CoreError::InvalidUpdate(format!(
                    "record {id} is not in the trash"
                )));
            }
            record.insert(&mut txn, DELETED_AT, timestamp(now));
            Ok(())
        })?;
        project_record(tx, id)?;
    }
    Ok(())
}

/// The schema of a collection as [`shown`] needs it: each property's type and options.
pub fn property_infos(
    conn: &Connection,
    collection_id: &str,
) -> Result<HashMap<String, PropertyInfo>, CoreError> {
    let rows: Vec<(String, String, String)> = conn
        .prepare(
            "SELECT property_id, type, config_json FROM collection_property
             WHERE collection_id = ?1",
        )?
        .query_map([collection_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows
        .into_iter()
        .map(|(id, kind, config)| {
            let options = serde_json::from_str::<serde_json::Value>(&config)
                .ok()
                .and_then(|config| config.get("options").cloned())
                .and_then(|options| serde_json::from_value(options).ok())
                .unwrap_or_default();
            (id, PropertyInfo { kind, options })
        })
        .collect())
}

/// Stored values of the records of a collection (from the projection), by record.
fn stored_values_of(
    conn: &Connection,
    collection_id: &str,
) -> Result<HashMap<String, BTreeMap<String, Value>>, CoreError> {
    let mut statement = conn.prepare(
        "SELECT v.record_id, v.property_id, v.json FROM record_value v
         JOIN record r ON r.id = v.record_id WHERE r.collection_id = ?1",
    )?;
    let mut rows = statement.query([collection_id])?;
    let mut found: HashMap<String, BTreeMap<String, Value>> = HashMap::new();
    while let Some(row) = rows.next()? {
        let json: String = row.get(2)?;
        // A value this version cannot read stays in the document; the view leaves it out.
        if let Ok(value) = serde_json::from_str::<Value>(&json) {
            found
                .entry(row.get(0)?)
                .or_default()
                .insert(row.get(1)?, value);
        }
    }
    Ok(found)
}

/// The records of a collection, oldest first; the trashed ones or the others. Values come as
/// their properties show them now (converted after a type change, DB-33).
pub fn records(
    conn: &Connection,
    collection_id: &str,
    trashed: bool,
) -> Result<Vec<RecordRow>, CoreError> {
    let sql = if trashed {
        "SELECT id, collection_id, title, icon, created_at, updated_at, trashed_at, cover, cover_y
         FROM record WHERE collection_id = ?1 AND trashed_at IS NOT NULL ORDER BY created_at, id"
    } else {
        "SELECT id, collection_id, title, icon, created_at, updated_at, trashed_at, cover, cover_y
         FROM record WHERE collection_id = ?1 AND trashed_at IS NULL ORDER BY created_at, id"
    };
    let properties = property_infos(conn, collection_id)?;
    let mut stored = stored_values_of(conn, collection_id)?;
    let rows = conn
        .prepare(sql)?
        .query_map([collection_id], |row| {
            Ok(RecordRow {
                id: row.get(0)?,
                collection_id: row.get(1)?,
                title: row.get(2)?,
                icon: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                trashed_at: row.get(6)?,
                values: BTreeMap::new(),
                template: false,
                preview: None,
                cover: RecordCover::from_columns(row.get(7)?, row.get(8)?),
                links: BTreeMap::new(),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows
        .into_iter()
        .map(|mut row| {
            row.values = stored
                .remove(&row.id)
                .unwrap_or_default()
                .into_iter()
                .map(|(property, value)| {
                    let value = shown_value(&value, properties.get(&property));
                    (property, value)
                })
                .collect();
            row
        })
        .collect())
}

/// What writing a value did.
#[derive(Debug, Clone, PartialEq)]
pub struct ValueWritten {
    /// The value before, as stored (for undo).
    pub previous: Option<Value>,
    /// The documents that changed: the record, or for the reverse side of a two-way relation the
    /// owning records (D-145).
    pub changed: Vec<String>,
}

/// Sets (or with `None` clears) one value of a record; texts and sets change only what differs.
pub fn set_value(
    tx: &Connection,
    record_id: &str,
    property_id: &str,
    value: Option<&Value>,
    device_id: &str,
) -> Result<ValueWritten, CoreError> {
    if let Some(plan) = links::reverse_plan(tx, record_id, property_id, value)? {
        return write_reverse(tx, record_id, plan, device_id);
    }
    let value = links::checked_value(tx, record_id, property_id, value)?;
    let mut previous = None;
    change(tx, record_id, device_id, |doc| {
        record_map(doc).ok_or_else(|| not_a_record(record_id))?;
        let mut txn = doc.transact_mut();
        previous = values::write(&mut txn, property_id, value.as_ref())?;
        Ok(())
    })?;
    project_record(tx, record_id)?;
    Ok(ValueWritten {
        previous,
        changed: vec![record_id.to_owned()],
    })
}

/// Writes the reverse property of a two-way relation (D-145): the links change in the documents of
/// the owning records, all in the caller's transaction; the record itself keeps nothing.
fn write_reverse(
    tx: &Connection,
    record_id: &str,
    plan: links::ReversePlan,
    device_id: &str,
) -> Result<ValueWritten, CoreError> {
    for owner in &plan.remove {
        change(tx, owner, device_id, |doc| {
            values::unlink_one(&mut doc.transact_mut(), &plan.owner_property, record_id);
            Ok(())
        })?;
        project_record(tx, owner)?;
    }
    // One millisecond apart and after the links there are, so records linked together keep the
    // order they were sent in, behind those linked before.
    let last: Option<i64> = tx
        .prepare_cached(
            "SELECT max(linked_at) FROM record_link WHERE to_record = ?1 AND property_id = ?2",
        )?
        .query_row(params![record_id, plan.owner_property], |row| row.get(0))?;
    for (at, owner) in (values::next_link_time(last)..).zip(&plan.add) {
        change(tx, owner, device_id, |doc| {
            record_map(doc).ok_or_else(|| not_a_record(owner))?;
            values::link_one(&mut doc.transact_mut(), &plan.owner_property, record_id, at);
            Ok(())
        })?;
        project_record(tx, owner)?;
    }
    Ok(ValueWritten {
        previous: plan.previous,
        changed: plan.remove.into_iter().chain(plan.add).collect(),
    })
}

/// What a change of a property's type would do to its values (DB-33): how many there are, how
/// many could not be converted (they stay unchanged as old values), a few examples, and – for
/// select types and status – the options that would be created from the texts.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeChangePreview {
    pub values: usize,
    pub not_convertible: usize,
    pub examples: Vec<String>,
    pub new_options: Vec<String>,
}

/// Most new options proposed from texts at once (more distinct texts are no sensible options).
const MAX_NEW_OPTIONS: usize = 100;
const EXAMPLES: usize = 5;

pub fn type_change_preview(
    conn: &Connection,
    collection_id: &str,
    property_id: &str,
    new_type: &str,
) -> Result<TypeChangePreview, CoreError> {
    let current = property_infos(conn, collection_id)?
        .remove(property_id)
        .unwrap_or_default();
    // Oldest records first, so that the preview names the same examples and options every time.
    let stored: Vec<Value> = conn
        .prepare(
            "SELECT v.json FROM record_value v JOIN record r ON r.id = v.record_id
             WHERE r.collection_id = ?1 AND v.property_id = ?2 ORDER BY r.created_at, r.id",
        )?
        .query_map([collection_id, property_id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?
        .iter()
        .filter_map(|json| serde_json::from_str(json).ok())
        .collect();
    let mut target = PropertyInfo {
        kind: new_type.to_owned(),
        options: current.options.clone(),
    };
    let mut preview = TypeChangePreview {
        values: stored.len(),
        ..TypeChangePreview::default()
    };
    // Texts becoming options: each distinct text (or part, for multi-select) not yet an option.
    if matches!(new_type, "select" | "multiSelect" | "status") {
        for value in &stored {
            let (Value::Text { v } | Value::RichText { v, .. }) = value else {
                continue;
            };
            let parts: Vec<&str> = if new_type == "multiSelect" {
                v.split(',').map(str::trim).collect()
            } else {
                vec![v.trim()]
            };
            for part in parts.into_iter().filter(|part| !part.is_empty()) {
                let known = target.option_named(part).is_some();
                if !known && preview.new_options.len() < MAX_NEW_OPTIONS {
                    preview.new_options.push(part.to_owned());
                    target.options.push(OptionInfo {
                        id: format!("new:{part}"),
                        name: part.to_owned(),
                        deleted_at: None,
                        phase: None,
                    });
                }
            }
        }
    }
    // A status without options gets one per phase (src/features/collections/status.ts); their
    // names are the frontend's, only their phases matter here.
    if new_type == "status"
        && target
            .options
            .iter()
            .all(|option| option.deleted_at.is_some())
    {
        for phase in PHASES {
            target.options.push(OptionInfo {
                id: format!("new:{phase}"),
                name: String::new(),
                deleted_at: None,
                phase: Some(phase.to_owned()),
            });
        }
    }
    for value in &stored {
        let from = PropertyInfo {
            kind: value.kind().to_owned(),
            options: current.options.clone(),
        };
        if let Value::Raw { text } = shown(value, &target, &from) {
            preview.not_convertible += 1;
            if preview.examples.len() < EXAMPLES {
                preview.examples.push(text);
            }
        }
    }
    Ok(preview)
}

fn not_a_record(id: &str) -> CoreError {
    CoreError::UnknownDocument(format!("{id} is not a record"))
}

fn not_a_collection(id: &str) -> CoreError {
    CoreError::UnknownDocument(format!("{id} is not a collection"))
}

/// Replaces `old` by `new` in `text` by removing and inserting only the part in between their
/// common start and end. Offsets are bytes (the default of yrs documents), cut at characters.
fn replace_difference(text: &TextRef, txn: &mut yrs::TransactionMut, old: &str, new: &str) {
    let start = old
        .char_indices()
        .zip(new.chars())
        .find(|((_, a), b)| a != b)
        // No difference found: one is the start of the other.
        .map_or_else(|| old.len().min(new.len()), |((at, _), _)| at);
    let old_rest = &old[start..];
    let new_rest = &new[start..];
    let end = old_rest
        .chars()
        .rev()
        .zip(new_rest.chars().rev())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum::<usize>();
    let removed = old_rest.len() - end;
    let inserted = &new_rest[..new_rest.len() - end];
    if removed > 0 {
        text.remove_range(txn, start as u32, removed as u32);
    }
    if !inserted.is_empty() {
        text.insert(txn, start as u32, inserted);
    }
}
