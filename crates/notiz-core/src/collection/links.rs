//! Relations between records (DB-15, D-145): which records a row links to, answered from the
//! projection `record_link`, the filters on them, and which records a relation may link to. A link
//! lives only in the document of the owning record; the reverse property of a two-way relation
//! reads the same rows from the other end.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params, params_from_iter};

use super::values::Value;
use super::{LinkedRecord, RecordRow};
use crate::error::CoreError;
use crate::text_order;

/// Type name of a relation property.
pub const RELATION: &str = "relation";

/// A relation property in use, as the schema projection knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Relation {
    pub id: String,
    /// The collection whose records it lists: the linked one, or for a reverse property the
    /// owning one.
    pub target: String,
    /// Only on the reverse side of a two-way relation: the owning property in `target`.
    pub reverse_of: Option<String>,
}

/// Where the records of a relation property come from when a view reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Scope {
    /// The property whose rows in `record_link` count: the relation itself, or for a reverse
    /// property its owning one.
    pub property: String,
    /// The collection of the records shown.
    pub collection: String,
    /// Read from the other end: the records that link to the row.
    pub reverse: bool,
}

/// The relation properties in use of a collection, each with its scope; `None` for one that
/// shows nothing (its collection cannot be seen, or the owning side of a reverse property is gone).
pub(crate) type Scopes = HashMap<String, Option<Scope>>;

fn relation_of(id: String, config_json: &str) -> Option<Relation> {
    let config: serde_json::Value = serde_json::from_str(config_json).ok()?;
    let text = |key: &str| {
        config
            .get(key)
            .and_then(serde_json::Value::as_str)
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
    };
    Some(Relation {
        id,
        target: text("target")?,
        reverse_of: text("reverseOf"),
    })
}

/// The relation properties in use of a collection; one without a target counts as none.
pub(crate) fn relations(
    conn: &Connection,
    collection_id: &str,
) -> Result<Vec<Relation>, CoreError> {
    let rows: Vec<(String, String)> = conn
        .prepare_cached(
            "SELECT property_id, config_json FROM collection_property
             WHERE collection_id = ?1 AND type = ?2 AND deleted_at IS NULL ORDER BY property_id",
        )?
        .query_map(params![collection_id, RELATION], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows
        .into_iter()
        .filter_map(|(id, config)| relation_of(id, &config))
        .collect())
}

fn relation_by_id(
    conn: &Connection,
    collection_id: &str,
    property_id: &str,
) -> Result<Option<Relation>, CoreError> {
    Ok(relations(conn, collection_id)?
        .into_iter()
        .find(|relation| relation.id == property_id))
}

/// The relations of a collection that link its own records, deleted ones too: a copy of the
/// collection points their links to the copies of the records (D-145).
pub(crate) fn own_relations(
    conn: &Connection,
    collection_id: &str,
) -> Result<HashSet<String>, CoreError> {
    let rows: Vec<(String, String)> = conn
        .prepare_cached(
            "SELECT property_id, config_json FROM collection_property
             WHERE collection_id = ?1 AND type = ?2",
        )?
        .query_map(params![collection_id, RELATION], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows
        .into_iter()
        .filter_map(|(id, config)| relation_of(id, &config))
        .filter(|relation| relation.reverse_of.is_none() && relation.target == collection_id)
        .map(|relation| relation.id)
        .collect())
}

/// Whether the records of a collection can be shown: it is in the tree and not in the trash (nor
/// below a page in the trash), as in the search.
fn shown_collection(
    conn: &Connection,
    collection_id: &str,
    hidden: &HashSet<String>,
) -> Result<bool, CoreError> {
    if hidden.contains(collection_id) {
        return Ok(false);
    }
    Ok(conn
        .prepare_cached("SELECT 1 FROM page WHERE id = ?1")?
        .query_row([collection_id], |_| Ok(()))
        .optional()?
        .is_some())
}

/// The scopes of the relation properties of a collection.
pub(crate) fn scopes(conn: &Connection, collection_id: &str) -> Result<Scopes, CoreError> {
    let relations = relations(conn, collection_id)?;
    if relations.is_empty() {
        return Ok(Scopes::new());
    }
    let hidden = crate::search::hidden_pages(conn)?;
    let mut found = Scopes::new();
    for relation in relations {
        let scope = match &relation.reverse_of {
            None => Some(Scope {
                property: relation.id.clone(),
                collection: relation.target.clone(),
                reverse: false,
            }),
            // The owning property must be in use and point back to this collection.
            Some(owner) => relation_by_id(conn, &relation.target, owner)?
                .filter(|owning| owning.reverse_of.is_none() && owning.target == collection_id)
                .map(|_| Scope {
                    property: owner.clone(),
                    collection: relation.target.clone(),
                    reverse: true,
                }),
        };
        let scope = match scope {
            Some(scope) if shown_collection(conn, &scope.collection, &hidden)? => Some(scope),
            _ => None,
        };
        found.insert(relation.id, scope);
    }
    Ok(found)
}

/// A query for the records of the viewed collection that have links in a scope: `?` for the
/// property and the collection, and with `titled` one more for a pattern the linked record's
/// title must match. Records in the trash do not count.
pub(crate) fn linked_records_sql(scope: &Scope, titled: bool) -> String {
    let (row, other) = if scope.reverse {
        ("to_record", "from_record")
    } else {
        ("from_record", "to_record")
    };
    let title = if titled {
        format!(
            " AND {}(o.title) LIKE ? ESCAPE '\\'",
            text_order::FOLD_FUNCTION
        )
    } else {
        String::new()
    };
    format!(
        "SELECT l.{row} FROM record_link l JOIN record o ON o.id = l.{other}
         WHERE l.property_id = ? AND o.collection_id = ? AND o.trashed_at IS NULL{title}"
    )
}

/// The rows of one scope for some records: (record, linked record) in the order shown.
fn linked(
    conn: &Connection,
    scope: &Scope,
    ids: &[&str],
) -> Result<Vec<(String, LinkedRecord)>, CoreError> {
    let (row, other) = if scope.reverse {
        ("to_record", "from_record")
    } else {
        ("from_record", "to_record")
    };
    let marks = vec!["?"; ids.len()].join(", ");
    let sql = format!(
        "SELECT l.{row}, o.id, o.title, o.icon FROM record_link l
         JOIN record o ON o.id = l.{other}
         WHERE l.property_id = ? AND o.collection_id = ? AND o.trashed_at IS NULL
           AND l.{row} IN ({marks})
         ORDER BY l.linked_at, l.{other}"
    );
    let mut binds: Vec<&str> = vec![&scope.property, &scope.collection];
    binds.extend(ids);
    let rows = conn
        .prepare(&sql)?
        .query_map(params_from_iter(binds), |row| {
            Ok((
                row.get(0)?,
                LinkedRecord {
                    id: row.get(1)?,
                    title: row.get(2)?,
                    icon: row.get(3)?,
                },
            ))
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

/// Fills in the linked records of rows. Records in the trash, and records of a collection that
/// cannot be seen, are left out; their links stay and show again once they are back.
pub(crate) fn fill_links(conn: &Connection, rows: &mut [RecordRow]) -> Result<(), CoreError> {
    let mut by_collection: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for row in rows.iter() {
        by_collection
            .entry(row.collection_id.clone())
            .or_default()
            .push(row.id.clone());
    }
    let mut found = Found::new();
    for (collection_id, ids) in &by_collection {
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        find_links(conn, &ids, &scopes(conn, collection_id)?, &mut found)?;
    }
    for row in rows {
        row.links = found.remove(&row.id).unwrap_or_default();
    }
    Ok(())
}

/// Like [`fill_links`] for rows of one collection whose scopes are known already.
pub(crate) fn fill_links_in(
    conn: &Connection,
    rows: &mut [RecordRow],
    scopes: &Scopes,
) -> Result<(), CoreError> {
    let ids: Vec<&str> = rows.iter().map(|row| row.id.as_str()).collect();
    let mut found = Found::new();
    find_links(conn, &ids, scopes, &mut found)?;
    for row in rows {
        row.links = found.remove(&row.id).unwrap_or_default();
    }
    Ok(())
}

/// Linked records by record and then by property.
type Found = HashMap<String, BTreeMap<String, Vec<LinkedRecord>>>;

fn find_links(
    conn: &Connection,
    ids: &[&str],
    scopes: &Scopes,
    found: &mut Found,
) -> Result<(), CoreError> {
    if ids.is_empty() {
        return Ok(());
    }
    for (property, scope) in scopes {
        let Some(scope) = scope else {
            continue;
        };
        for (record, linked) in linked(conn, scope, ids)? {
            found
                .entry(record)
                .or_default()
                .entry(property.clone())
                .or_default()
                .push(linked);
        }
    }
    Ok(())
}

/// The collection of a record or record template.
fn collection_of(conn: &Connection, record_id: &str) -> Result<Option<String>, CoreError> {
    Ok(conn
        .prepare_cached(
            "SELECT collection_id FROM record WHERE id = ?1
             UNION ALL SELECT collection_id FROM record_template WHERE id = ?1",
        )?
        .query_row([record_id], |row| row.get(0))
        .optional()?)
}

/// Checks a value before it is written to a property and returns what to write. A relation takes
/// only relation values, and only records of its target that it does not link yet need to be
/// records there (a link that stays may point to a record deleted since). Links to records the
/// interface cannot show (in the trash, in a collection that cannot be seen, or gone) stay even
/// when the value leaves them out: the interface sends the records it shows, and a record restored
/// from the trash comes back with its links. Other properties take no relation values.
pub(crate) fn checked_value(
    conn: &Connection,
    record_id: &str,
    property_id: &str,
    value: Option<&Value>,
) -> Result<Option<Value>, CoreError> {
    let Some(collection_id) = collection_of(conn, record_id)? else {
        // Not projected (yet): writing fails later with "not a record" where it is none.
        return match value {
            Some(Value::Relation { .. }) => Err(not_a_relation(property_id)),
            _ => Ok(value.cloned()),
        };
    };
    let kind: Option<String> = conn
        .prepare_cached(
            "SELECT type FROM collection_property WHERE collection_id = ?1 AND property_id = ?2",
        )?
        .query_row(params![collection_id, property_id], |row| row.get(0))
        .optional()?;
    let is_relation = kind.as_deref() == Some(RELATION);
    let wanted: &[String] = match value {
        Some(Value::Relation { v }) => v,
        None if is_relation => &[],
        Some(_) if is_relation => {
            return Err(CoreError::InvalidUpdate(format!(
                "property {property_id} takes only linked records"
            )));
        }
        _ => return Ok(value.cloned()),
    };
    let relation = relation_by_id(conn, &collection_id, property_id)?
        .filter(|_| is_relation)
        .ok_or_else(|| not_a_relation(property_id))?;
    if relation.reverse_of.is_some() {
        return Err(CoreError::InvalidUpdate(format!(
            "property {property_id} is written from its owning side"
        )));
    }
    let current: Vec<String> = conn
        .prepare_cached(
            "SELECT to_record FROM record_link WHERE from_record = ?1 AND property_id = ?2
             ORDER BY linked_at, to_record",
        )?
        .query_map(params![record_id, property_id], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let in_target = |id: &str, untrashed: bool| -> Result<bool, CoreError> {
        let sql = if untrashed {
            "SELECT 1 FROM record WHERE id = ?1 AND collection_id = ?2 AND trashed_at IS NULL"
        } else {
            "SELECT 1 FROM record WHERE id = ?1 AND collection_id = ?2"
        };
        Ok(conn
            .prepare_cached(sql)?
            .query_row(params![id, relation.target], |_| Ok(()))
            .optional()?
            .is_some())
    };
    for id in wanted.iter().filter(|id| !current.contains(id)) {
        if !in_target(id, false)? {
            return Err(CoreError::InvalidUpdate(format!(
                "{id} is no record of the linked collection"
            )));
        }
    }
    let mut kept: Vec<String> = Vec::new();
    let mut target_shown = None;
    for id in current.iter().filter(|id| !wanted.contains(id)) {
        let shown = match target_shown {
            Some(shown) => shown,
            None => {
                let hidden = crate::search::hidden_pages(conn)?;
                *target_shown.insert(shown_collection(conn, &relation.target, &hidden)?)
            }
        };
        if !(shown && in_target(id, true)?) {
            kept.push(id.clone());
        }
    }
    let v: Vec<String> = wanted.iter().cloned().chain(kept).collect();
    Ok((!v.is_empty()).then_some(Value::Relation { v }))
}

/// What writing the reverse property of a two-way relation changes: links in the documents of
/// owning records, which are the only place a link lives.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ReversePlan {
    /// The owning property, in whose links the record is added or taken out.
    pub owner_property: String,
    /// Owning records that link the record from now on, in the order sent.
    pub add: Vec<String>,
    /// Owning records whose link to the record goes.
    pub remove: Vec<String>,
    /// The owning records that linked the record before, in the order they did (for undo).
    pub previous: Option<Value>,
}

/// The plan for writing a value to a reverse property; `None` for any other property. As on the
/// owning side, a newly linked record must be a record of the owning collection, and links of owning
/// records the interface cannot show stay.
pub(crate) fn reverse_plan(
    conn: &Connection,
    record_id: &str,
    property_id: &str,
    value: Option<&Value>,
) -> Result<Option<ReversePlan>, CoreError> {
    let Some(collection_id) = collection_of(conn, record_id)? else {
        return Ok(None);
    };
    let Some(relation) = relation_by_id(conn, &collection_id, property_id)? else {
        return Ok(None);
    };
    let Some(owner) = relation.reverse_of else {
        return Ok(None);
    };
    // No record links to a template: a link written from there would never show on either side.
    let template = conn
        .prepare_cached("SELECT 1 FROM record_template WHERE id = ?1")?
        .query_row([record_id], |_| Ok(()))
        .optional()?
        .is_some();
    if template {
        return Err(CoreError::InvalidUpdate(format!(
            "property {property_id} shows no links on a template"
        )));
    }
    let wanted: &[String] = match value {
        Some(Value::Relation { v }) => v,
        None => &[],
        Some(_) => {
            return Err(CoreError::InvalidUpdate(format!(
                "property {property_id} takes only linked records"
            )));
        }
    };
    let owning = &relation.target;
    relation_by_id(conn, owning, &owner)?
        .filter(|owning| owning.reverse_of.is_none() && owning.target == collection_id)
        .ok_or_else(|| {
            CoreError::InvalidUpdate(format!("the owning side of property {property_id} is gone"))
        })?;
    if let Some(id) = wanted.iter().find(|id| id.is_empty() || id.contains('/')) {
        return Err(CoreError::InvalidUpdate(format!("not a record id: {id}")));
    }
    // Records of the owning collection only: a duplicate of it keeps the property's id, and its
    // records' links are none of this side's business.
    let current: Vec<String> = conn
        .prepare_cached(
            "SELECT l.from_record FROM record_link l JOIN record r ON r.id = l.from_record
             WHERE l.to_record = ?1 AND l.property_id = ?2 AND r.collection_id = ?3
             ORDER BY l.linked_at, l.from_record",
        )?
        .query_map(params![record_id, owner, relation.target], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let in_owning = |id: &str, untrashed: bool| -> Result<bool, CoreError> {
        let sql = if untrashed {
            "SELECT 1 FROM record WHERE id = ?1 AND collection_id = ?2 AND trashed_at IS NULL"
        } else {
            "SELECT 1 FROM record WHERE id = ?1 AND collection_id = ?2"
        };
        Ok(conn
            .prepare_cached(sql)?
            .query_row(params![id, owning], |_| Ok(()))
            .optional()?
            .is_some())
    };
    let mut add: Vec<String> = Vec::new();
    for id in wanted {
        if current.contains(id) || add.contains(id) {
            continue;
        }
        if !in_owning(id, false)? {
            return Err(CoreError::InvalidUpdate(format!(
                "{id} is no record of the owning collection"
            )));
        }
        add.push(id.clone());
    }
    let mut remove: Vec<String> = Vec::new();
    let mut owning_shown = None;
    for id in current.iter().filter(|id| !wanted.contains(id)) {
        let shown = match owning_shown {
            Some(shown) => shown,
            None => {
                let hidden = crate::search::hidden_pages(conn)?;
                *owning_shown.insert(shown_collection(conn, owning, &hidden)?)
            }
        };
        if shown && in_owning(id, true)? {
            remove.push(id.clone());
        }
    }
    Ok(Some(ReversePlan {
        owner_property: owner,
        add,
        remove,
        previous: (!current.is_empty()).then_some(Value::Relation { v: current }),
    }))
}

fn not_a_relation(property_id: &str) -> CoreError {
    CoreError::InvalidUpdate(format!("property {property_id} is no relation"))
}
