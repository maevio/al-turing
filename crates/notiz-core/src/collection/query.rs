//! What a view asks for (DB-18, DB-25, DB-26, DB-28, BH-BIG-07; docs/DATABASES.md §5–6): the records
//! that match its filters, in its order, one range at a time. Everything is answered from the
//! projections, so a collection with 100,000 records is never loaded as a whole. Values never go
//! into the SQL text, only as parameters.

use std::collections::{BTreeMap, HashMap};

use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, OptionalExtension, params_from_iter};

use super::links::{self, Scopes, fill_links, fill_links_in};
use super::values::{PropertyInfo, Value};
use super::{RecordCover, RecordRow, property_infos, shown_value};
use crate::error::CoreError;
use crate::text_order;

/// System fields next to the property ids (property ids never start with "@").
pub const FIELD_TITLE: &str = "@title";
pub const FIELD_CREATED: &str = "@created";
pub const FIELD_CHANGED: &str = "@changed";
/// The field of a quick search (DB-35): the title and the text properties its condition names.
pub const FIELD_TEXT: &str = "@text";

/// Most words of a quick search that count; a pasted page must not become a giant query.
const MAX_SEARCH_WORDS: usize = 20;
/// Kinds of properties whose values a quick search reads: texts, addresses and phone numbers.
const SEARCHED_KINDS: [&str; 4] = ["text", "url", "email", "phone"];

/// Most rows of one answer; the view asks for the range it shows.
const MAX_LIMIT: usize = 500;

#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sort {
    pub field: String,
    #[serde(default)]
    pub descending: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Condition {
    /// The whole text, without regard to case and accents.
    TextIs {
        text: String,
    },
    TextIsNot {
        text: String,
    },
    /// Calendar days of a date property: from `from`, up to but not including `until`. A moment
    /// counts on the day it was entered in its own time zone (CONCEPTS G6).
    DateRange {
        from: Option<String>,
        until: Option<String>,
    },
    Contains {
        text: String,
    },
    NotContains {
        text: String,
    },
    Equals {
        number: f64,
    },
    NotEquals {
        number: f64,
    },
    Less {
        number: f64,
    },
    LessOrEqual {
        number: f64,
    },
    Greater {
        number: f64,
    },
    GreaterOrEqual {
        number: f64,
    },
    /// Has one of these options (select, multi-select and status).
    AnyOption {
        ids: Vec<String>,
    },
    NoOption {
        ids: Vec<String>,
    },
    Checked,
    Unchecked,
    Empty,
    NotEmpty,
    /// The quick search of a view (DB-35), on the field [`FIELD_TEXT`]: every word in the title or
    /// in one of these properties, without regard to case and accents. Properties that hold no
    /// text are left out.
    Search {
        text: String,
        fields: Vec<String>,
    },
}

#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    pub field: String,
    #[serde(flatten)]
    pub condition: Condition,
}

/// Which records, in which order. Sorts and filters on a property that no longer exists are left
/// out: deleted properties can come back, and a view must keep working until they do (DB-33).
#[derive(Debug, Clone, Default, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewQuery {
    #[serde(default)]
    pub sorts: Vec<Sort>,
    #[serde(default)]
    pub filters: Vec<Filter>,
    /// The collection's trash instead of the records in use.
    #[serde(default)]
    pub trashed: bool,
    /// Without sorts, the order of this view: where records were moved by hand, the others at
    /// their creation time (BH-DND-12).
    #[serde(default)]
    pub manual_view: Option<String>,
}

/// One range of a view, and how many records it has in all.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewPage {
    pub total: usize,
    pub rows: Vec<RecordRow>,
}

/// A piece of SQL and the parameters of its `?`, in the order they appear.
#[derive(Default)]
pub(super) struct Sql {
    pub(super) text: String,
    pub(super) params: Vec<SqlValue>,
}

impl Sql {
    pub(super) fn push(&mut self, text: &str) -> &mut Self {
        self.text.push_str(text);
        self
    }

    pub(super) fn bind(&mut self, value: impl Into<SqlValue>) -> &mut Self {
        self.params.push(value.into());
        self
    }

    pub(super) fn append(&mut self, other: Sql) {
        self.text.push_str(&other.text);
        self.params.extend(other.params);
    }
}

/// `CASE <column> WHEN <first option> THEN 0 WHEN … END`: the position of an option in the schema;
/// for a status, by phase first (DB-08).
fn option_position(column: &str, property: &PropertyInfo, out: &mut Sql) {
    let mut options: Vec<_> = property
        .options
        .iter()
        .filter(|option| option.deleted_at.is_none())
        .collect();
    if property.kind == "status" {
        // Stable: within a phase the options keep their order.
        options.sort_by_key(|option| option.phase_rank());
    }
    if options.is_empty() {
        out.push("NULL");
        return;
    }
    out.push("CASE ").push(column);
    for (position, option) in options.iter().enumerate() {
        out.push(" WHEN ? THEN ").bind(option.id.clone());
        out.push(&position.to_string());
    }
    out.push(" END");
}

/// Adds what orders by one sort. Empty values come last in both directions.
///
/// The join goes through `value_sort` on purpose: SQLite would prefer the primary key, and looking up
/// one value per record there touches nearly the whole value table – hundreds of MB in a large
/// collection, slow as long as they are not in the system's cache.
fn add_sort(
    sort: &Sort,
    at: usize,
    properties: &HashMap<String, PropertyInfo>,
    joins: &mut Sql,
    order: &mut Sql,
) {
    let direction = if sort.descending { " DESC" } else { "" };
    let collate = format!(" COLLATE {}{direction}, ", text_order::COLLATION);
    match sort.field.as_str() {
        FIELD_TITLE => {
            order.push("(r.title = ''), r.title").push(&collate);
            return;
        }
        FIELD_CREATED => {
            order.push("r.created_at").push(direction).push(", ");
            return;
        }
        FIELD_CHANGED => {
            order.push("r.updated_at").push(direction).push(", ");
            return;
        }
        _ => {}
    }
    let Some(property) = properties.get(&sort.field) else {
        return;
    };
    let alias = format!("s{at}");
    let join = |joins: &mut Sql| {
        joins
            .push(&format!(
                " LEFT JOIN record_value {alias} INDEXED BY value_sort \
                 ON {alias}.property_id = ? AND {alias}.record_id = r.id"
            ))
            .bind(sort.field.clone());
    };
    // A position past every option when ascending, before all of them when descending.
    let missing = if sort.descending { "-1" } else { "1000000000" };
    match property.kind.as_str() {
        "number" | "date" => {
            join(joins);
            let value = format!("{alias}.num");
            order.push(&format!("({value} IS NULL), {value}{direction}, "));
        }
        "checkbox" => {
            // An untouched checkbox counts as "no".
            join(joins);
            order.push(&format!("coalesce({alias}.num, 0){direction}, "));
        }
        "select" | "status" => {
            join(joins);
            order.push("coalesce(");
            option_position(&format!("{alias}.txt"), property, order);
            order.push(&format!(", {missing}){direction}, "));
        }
        "multiSelect" => {
            order.push("coalesce((SELECT min(");
            option_position("i.item", property, order);
            order
                .push(") FROM record_item i WHERE i.record_id = r.id AND i.property_id = ?)")
                .bind(sort.field.clone());
            order.push(&format!(", {missing}){direction}, "));
        }
        _ => {
            join(joins);
            let value = format!("{alias}.txt");
            order
                .push(&format!("({value} IS NULL), {value}"))
                .push(&collate);
        }
    }
}

fn like_pattern(text: &str) -> String {
    let folded = text_order::fold(text);
    let escaped = folded
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

/// Adds a condition on a system field; `false` if the field is a property. Conditions that make no
/// sense for the field are left out.
fn system_condition(field: &str, condition: &Condition, out: &mut Sql) -> bool {
    let column = match field {
        FIELD_TITLE => "r.title",
        FIELD_CREATED => "r.created_at",
        FIELD_CHANGED => "r.updated_at",
        _ => return false,
    };
    let fold = text_order::FOLD_FUNCTION;
    let compare = |out: &mut Sql, operator: &str, number: f64| {
        out.push(&format!(" AND {column} {operator} ?"))
            .bind(number);
    };
    match condition {
        Condition::Contains { text } if field == FIELD_TITLE => {
            out.push(&format!(" AND {fold}({column}) LIKE ? ESCAPE '\\'"))
                .bind(like_pattern(text));
        }
        Condition::NotContains { text } if field == FIELD_TITLE => {
            out.push(&format!(" AND {fold}({column}) NOT LIKE ? ESCAPE '\\'"))
                .bind(like_pattern(text));
        }
        Condition::TextIs { text } if field == FIELD_TITLE => {
            out.push(&format!(" AND {fold}({column}) = ?"))
                .bind(text_order::fold(text));
        }
        Condition::TextIsNot { text } if field == FIELD_TITLE => {
            out.push(&format!(" AND {fold}({column}) <> ?"))
                .bind(text_order::fold(text));
        }
        Condition::Empty if field == FIELD_TITLE => {
            out.push(" AND r.title = ''");
        }
        Condition::NotEmpty if field == FIELD_TITLE => {
            out.push(" AND r.title <> ''");
        }
        Condition::Equals { number } => compare(out, "=", *number),
        Condition::NotEquals { number } => compare(out, "<>", *number),
        Condition::Less { number } => compare(out, "<", *number),
        Condition::LessOrEqual { number } => compare(out, "<=", *number),
        Condition::Greater { number } => compare(out, ">", *number),
        Condition::GreaterOrEqual { number } => compare(out, ">=", *number),
        _ => {}
    }
    true
}

/// Adds one filter to the `WHERE` part. Subqueries instead of joins: the index of the projection
/// answers them by itself, and a record without a value simply is not in them.
fn add_filter(
    filter: &Filter,
    properties: &HashMap<String, PropertyInfo>,
    scopes: &Scopes,
    out: &mut Sql,
) {
    if let Condition::Search { text, fields } = &filter.condition {
        add_search(text, fields, properties, out);
        return;
    }
    if system_condition(&filter.field, &filter.condition, out) {
        return;
    }
    if let Some(scope) = scopes.get(&filter.field) {
        add_link_filter(&filter.condition, scope.as_ref(), out);
        return;
    }
    if !properties.contains_key(&filter.field) {
        return;
    }
    let fold = text_order::FOLD_FUNCTION;
    let has = |out: &mut Sql, negated: bool, condition: &str| {
        out.push(if negated {
            " AND r.id NOT IN "
        } else {
            " AND r.id IN "
        })
        .push("(SELECT record_id FROM record_value WHERE property_id = ?")
        .bind(filter.field.clone())
        .push(condition)
        .push(")");
    };
    match &filter.condition {
        Condition::Contains { text } => {
            has(out, false, &format!(" AND {fold}(txt) LIKE ? ESCAPE '\\'"));
            out.bind(like_pattern(text));
        }
        Condition::NotContains { text } => {
            has(out, true, &format!(" AND {fold}(txt) LIKE ? ESCAPE '\\'"));
            out.bind(like_pattern(text));
        }
        Condition::TextIs { text } => {
            has(out, false, &format!(" AND {fold}(txt) = ?"));
            out.bind(text_order::fold(text));
        }
        Condition::TextIsNot { text } => {
            has(out, true, &format!(" AND {fold}(txt) = ?"));
            out.bind(text_order::fold(text));
        }
        Condition::DateRange { from, until } => {
            // "num" is only there if the value is a date: an old text is not on any day.
            let mut condition = " AND num IS NOT NULL".to_owned();
            if from.is_some() {
                condition.push_str(" AND txt >= ?");
            }
            if until.is_some() {
                condition.push_str(" AND txt < ?");
            }
            has(out, false, &condition);
            for day in [from, until].into_iter().flatten() {
                out.bind(day.clone());
            }
        }
        Condition::Equals { number } => {
            has(out, false, " AND num = ?");
            out.bind(*number);
        }
        Condition::NotEquals { number } => {
            has(out, true, " AND num = ?");
            out.bind(*number);
        }
        Condition::Less { number } => {
            has(out, false, " AND num < ?");
            out.bind(*number);
        }
        Condition::LessOrEqual { number } => {
            has(out, false, " AND num <= ?");
            out.bind(*number);
        }
        Condition::Greater { number } => {
            has(out, false, " AND num > ?");
            out.bind(*number);
        }
        Condition::GreaterOrEqual { number } => {
            has(out, false, " AND num >= ?");
            out.bind(*number);
        }
        Condition::AnyOption { ids } | Condition::NoOption { ids } => {
            let negated = matches!(filter.condition, Condition::NoOption { .. });
            let marks = vec!["?"; ids.len()].join(", ");
            out.push(if negated {
                " AND r.id NOT IN "
            } else {
                " AND r.id IN "
            })
            .push("(SELECT record_id FROM record_item WHERE property_id = ?")
            .bind(filter.field.clone())
            .push(&format!(" AND item IN ({marks})"));
            for id in ids {
                out.bind(id.clone());
            }
            out.push(" UNION SELECT record_id FROM record_value WHERE property_id = ?")
                .bind(filter.field.clone())
                .push(&format!(" AND txt IN ({marks})"));
            for id in ids {
                out.bind(id.clone());
            }
            out.push(")");
        }
        Condition::Checked => has(out, false, " AND num = 1"),
        Condition::Unchecked => has(out, true, " AND num = 1"),
        Condition::Empty => has(out, true, ""),
        Condition::NotEmpty => has(out, false, ""),
        Condition::Search { .. } => {}
    }
}

/// Adds the quick search (DB-35): for each word, the title or one of the searched properties
/// contains it. The values come from the projection, as the property shows them.
fn add_search(
    text: &str,
    fields: &[String],
    properties: &HashMap<String, PropertyInfo>,
    out: &mut Sql,
) {
    let mut searched: Vec<&String> = fields
        .iter()
        .filter(|field| {
            properties
                .get(*field)
                .is_some_and(|property| SEARCHED_KINDS.contains(&property.kind.as_str()))
        })
        .collect();
    searched.sort();
    searched.dedup();
    let fold = text_order::FOLD_FUNCTION;
    for word in text.split_whitespace().take(MAX_SEARCH_WORDS) {
        out.push(&format!(" AND ({fold}(r.title) LIKE ? ESCAPE '\\'"))
            .bind(like_pattern(word));
        if !searched.is_empty() {
            let marks = vec!["?"; searched.len()].join(", ");
            out.push(&format!(
                " OR r.id IN (SELECT record_id FROM record_value \
                 WHERE property_id IN ({marks}) AND {fold}(txt) LIKE ? ESCAPE '\\')"
            ));
            for field in &searched {
                out.bind((*field).clone());
            }
            out.bind(like_pattern(word));
        }
        out.push(")");
    }
}

/// The scopes of the relations a query's filters may ask about; none without filters.
pub(super) fn filter_scopes(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
) -> Result<Scopes, CoreError> {
    if query.filters.is_empty() {
        return Ok(Scopes::new());
    }
    links::scopes(conn, collection_id)
}

/// `WHERE` with the records of the collection that the query's filters let through; `scopes` are
/// those of the collection's relations (from [`filter_scopes`] or [`links::scopes`]).
pub(super) fn base_where(
    collection_id: &str,
    query: &ViewQuery,
    properties: &HashMap<String, PropertyInfo>,
    scopes: &Scopes,
) -> Sql {
    let mut filters = Sql::default();
    filters
        .push(" WHERE r.collection_id = ?")
        .bind(collection_id.to_owned());
    filters.push(if query.trashed {
        " AND r.trashed_at IS NOT NULL"
    } else {
        " AND r.trashed_at IS NULL"
    });
    for filter in &query.filters {
        add_filter(filter, properties, scopes, &mut filters);
    }
    filters
}

/// A filter on a relation (DB-15): whether a record has linked records, or one whose title
/// contains a text. A relation that shows nothing counts as empty everywhere.
fn add_link_filter(condition: &Condition, scope: Option<&links::Scope>, out: &mut Sql) {
    let (negated, pattern) = match condition {
        Condition::Empty => (true, None),
        Condition::NotEmpty => (false, None),
        Condition::Contains { text } => (false, Some(like_pattern(text))),
        Condition::NotContains { text } => (true, Some(like_pattern(text))),
        // Nothing else can be asked of links.
        _ => return,
    };
    let Some(scope) = scope else {
        if !negated {
            out.push(" AND 0");
        }
        return;
    };
    out.push(if negated {
        " AND r.id NOT IN ("
    } else {
        " AND r.id IN ("
    })
    .push(&links::linked_records_sql(scope, pattern.is_some()))
    .bind(scope.property.clone())
    .bind(scope.collection.clone());
    if let Some(pattern) = pattern {
        out.bind(pattern);
    }
    out.push(")");
}

/// The stored values of these records, by record.
fn values_of(
    conn: &Connection,
    ids: &[String],
) -> Result<HashMap<String, BTreeMap<String, Value>>, CoreError> {
    let mut found: HashMap<String, BTreeMap<String, Value>> = HashMap::new();
    if ids.is_empty() {
        return Ok(found);
    }
    let marks = vec!["?"; ids.len()].join(", ");
    let mut statement = conn.prepare(&format!(
        "SELECT record_id, property_id, json FROM record_value WHERE record_id IN ({marks})"
    ))?;
    let mut rows = statement.query(params_from_iter(ids))?;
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

/// The rows of a view in its order, without their values.
fn rows_in_order(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
    properties: &HashMap<String, PropertyInfo>,
    scopes: &Scopes,
    offset: usize,
    limit: i64,
) -> Result<Vec<RecordRow>, CoreError> {
    let mut joins = Sql::default();
    let mut order = Sql::default();
    for (at, sort) in query.sorts.iter().enumerate() {
        add_sort(sort, at, properties, &mut joins, &mut order);
    }
    if let Some(view) = &query.manual_view {
        joins
            .push(
                " LEFT JOIN view_position p ON p.collection_id = ? AND p.view_id = ?
                  AND p.record_id = r.id",
            )
            .bind(collection_id.to_owned())
            .bind(view.clone());
        order.push("coalesce(p.position, r.created_at), ");
    }
    let mut select = Sql::default();
    select.push(&format!("SELECT {RECORD_COLUMNS}, r.preview FROM record r"));
    select.append(joins);
    select.append(base_where(collection_id, query, properties, scopes));
    select.push(" ORDER BY ");
    select.append(order);
    select.push("r.created_at, r.id LIMIT ? OFFSET ?");
    select.bind(limit).bind(offset as i64);
    let rows = conn
        .prepare(&select.text)?
        .query_map(params_from_iter(&select.params), view_row_of)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Fills in the values of rows, as their properties show them now.
fn fill_values(
    conn: &Connection,
    rows: &mut [RecordRow],
    properties: &HashMap<String, PropertyInfo>,
) -> Result<(), CoreError> {
    let ids: Vec<String> = rows.iter().map(|row| row.id.clone()).collect();
    let mut stored = values_of(conn, &ids)?;
    for row in rows {
        row.values = stored
            .remove(&row.id)
            .unwrap_or_default()
            .into_iter()
            .map(|(property, value)| {
                let value = shown_value(&value, properties.get(&property));
                (property, value)
            })
            .collect();
    }
    Ok(())
}

/// One range of a view: `limit` records from position `offset`, plus the total.
pub fn query_view(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
    offset: usize,
    limit: usize,
) -> Result<ViewPage, CoreError> {
    let properties = property_infos(conn, collection_id)?;
    // Once for the filters and the links of the rows.
    let scopes = links::scopes(conn, collection_id)?;

    let mut count = Sql::default();
    count.push("SELECT count(*) FROM record r");
    count.append(base_where(collection_id, query, &properties, &scopes));
    let total: i64 = conn.query_row(&count.text, params_from_iter(&count.params), |row| {
        row.get(0)
    })?;

    let mut rows = rows_in_order(
        conn,
        collection_id,
        query,
        &properties,
        &scopes,
        offset,
        limit.min(MAX_LIMIT) as i64,
    )?;
    fill_values(conn, &mut rows, &properties)?;
    fill_links_in(conn, &mut rows, &scopes)?;
    Ok(ViewPage {
        total: usize::try_from(total).unwrap_or(0),
        rows,
    })
}

/// Where a record stands in a view; `None` if the view does not show it.
pub fn record_position(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
    record_id: &str,
) -> Result<Option<usize>, CoreError> {
    let properties = property_infos(conn, collection_id)?;
    let scopes = filter_scopes(conn, collection_id, query)?;
    let rows = rows_in_order(
        conn,
        collection_id,
        query,
        &properties,
        &scopes,
        0,
        i64::MAX,
    )?;
    Ok(rows.iter().position(|row| row.id == record_id))
}

/// A whole view in one go, handed over in pieces: sorting once for all rows costs far less than
/// asking for range after range, and the values of only one piece are in memory at a time.
pub(super) fn for_each_row(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
    mut each: impl FnMut(&RecordRow, &HashMap<String, PropertyInfo>) -> Result<(), CoreError>,
) -> Result<(), CoreError> {
    let properties = property_infos(conn, collection_id)?;
    let scopes = links::scopes(conn, collection_id)?;
    let mut rows = rows_in_order(
        conn,
        collection_id,
        query,
        &properties,
        &scopes,
        0,
        i64::MAX,
    )?;
    for piece in rows.chunks_mut(MAX_LIMIT) {
        fill_values(conn, piece, &properties)?;
        fill_links_in(conn, piece, &scopes)?;
        for row in piece.iter() {
            each(row, &properties)?;
        }
        for row in piece.iter_mut() {
            row.values.clear();
            row.links.clear();
        }
    }
    Ok(())
}

const RECORD_COLUMNS: &str = "r.id, r.collection_id, r.title, r.icon, r.created_at, r.updated_at, \
     r.trashed_at, r.cover, r.cover_y";
/// How many columns [`RECORD_COLUMNS`] has: a query's own column comes after them.
const RECORD_COLUMN_COUNT: usize = 9;

fn row_of(row: &rusqlite::Row) -> rusqlite::Result<RecordRow> {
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
}

/// A row of a view, with the picture of the record for a gallery (DB-22).
fn view_row_of(row: &rusqlite::Row) -> rusqlite::Result<RecordRow> {
    Ok(RecordRow {
        preview: row.get(RECORD_COLUMN_COUNT)?,
        ..row_of(row)?
    })
}

fn template_of(row: &rusqlite::Row) -> rusqlite::Result<RecordRow> {
    Ok(RecordRow {
        template: true,
        ..row_of(row)?
    })
}

/// One record or record template (D-109) by its id, with values as its properties show them;
/// `None` if there is no such record.
pub fn record_info(conn: &Connection, id: &str) -> Result<Option<RecordRow>, CoreError> {
    let record = conn
        .query_row(
            &format!("SELECT {RECORD_COLUMNS} FROM record r WHERE r.id = ?1"),
            [id],
            row_of,
        )
        .optional()?;
    let found = match record {
        Some(row) => Some(row),
        None => conn
            .query_row(
                &format!("SELECT {RECORD_COLUMNS} FROM record_template r WHERE r.id = ?1"),
                [id],
                template_of,
            )
            .optional()?,
    };
    let Some(mut row) = found else {
        return Ok(None);
    };
    let properties = property_infos(conn, &row.collection_id)?;
    row.values = values_of(conn, std::slice::from_ref(&row.id))?
        .remove(&row.id)
        .unwrap_or_default()
        .into_iter()
        .map(|(property, value)| {
            let value = shown_value(&value, properties.get(&property));
            (property, value)
        })
        .collect();
    fill_links(conn, std::slice::from_mut(&mut row))?;
    Ok(Some(row))
}

/// Records in use whose title contains the text, for links (without their values). Only those of
/// a collection in the tree that can be seen, as in the search: not of one in the trash or below
/// it, nor of one no longer in the tree (a duplicate undone, NAV-14).
pub fn find_records(
    conn: &Connection,
    text: &str,
    limit: usize,
) -> Result<Vec<RecordRow>, CoreError> {
    let fold = text_order::FOLD_FUNCTION;
    let hidden = crate::search::hidden_pages(conn)?;
    let mut statement = conn.prepare(&format!(
        "SELECT {RECORD_COLUMNS} FROM record r JOIN page p ON p.id = r.collection_id
         WHERE r.trashed_at IS NULL AND {fold}(r.title) LIKE ?1 ESCAPE '\\'
         ORDER BY r.title COLLATE {}, r.id",
        text_order::COLLATION
    ))?;
    let mut found = Vec::new();
    for row in statement.query_map([like_pattern(text)], row_of)? {
        let row = row?;
        if hidden.contains(&row.collection_id) {
            continue;
        }
        if found.len() >= limit {
            break;
        }
        found.push(row);
    }
    Ok(found)
}

/// The records and record templates in the trash of any collection, the most recently trashed
/// first: a template comes back from there like a record.
pub fn trashed_records(conn: &Connection, limit: usize) -> Result<Vec<RecordRow>, CoreError> {
    let rows = conn
        .prepare(&format!(
            "SELECT * FROM (
               SELECT {RECORD_COLUMNS}, 0 FROM record r WHERE r.trashed_at IS NOT NULL
               UNION ALL
               SELECT {RECORD_COLUMNS}, 1 FROM record_template r WHERE r.trashed_at IS NOT NULL)
             ORDER BY 7 DESC, 1 LIMIT ?1"
        ))?
        .query_map([limit as i64], |row| {
            let mut found = row_of(row)?;
            found.template = row.get(RECORD_COLUMN_COUNT)?;
            Ok(found)
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// The record templates of a collection in use (not trashed), the oldest first, without values.
pub fn record_templates(
    conn: &Connection,
    collection_id: &str,
) -> Result<Vec<RecordRow>, CoreError> {
    let rows = conn
        .prepare(&format!(
            "SELECT {RECORD_COLUMNS} FROM record_template r
             WHERE r.collection_id = ?1 AND r.trashed_at IS NULL ORDER BY r.created_at, r.id"
        ))?
        .query_map([collection_id], template_of)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}
