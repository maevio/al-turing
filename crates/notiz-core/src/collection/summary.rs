//! Calculations over one column of a view (DB-30): how many records it shows, how many of them have a
//! value, the sum, smallest and largest of its numbers, its earliest and latest dates, and how many
//! checkboxes are checked or statuses done. One query on the projections answers all of it, whatever
//! the size of the collection. The projection holds the values as they are shown (a value stored in
//! another type is converted), so the results match the table; old values that cannot be converted
//! count as filled, but not as numbers.

use rusqlite::{Connection, params_from_iter};

use super::property_infos;
use super::query::{
    FIELD_CHANGED, FIELD_CREATED, FIELD_TITLE, Sql, ViewQuery, base_where, filter_scopes,
};
use super::values::{DONE, PHASES, PropertyInfo};
use crate::error::CoreError;

/// What one column of a view adds up to; the view's filters apply, records in the trash do not count.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnSummary {
    /// Records the view shows.
    pub records: usize,
    /// Of them, those with a value in this column (a title that is not empty).
    pub filled: usize,
    /// Values with a number: numbers, dates and the moments of "created" and "changed" (ms).
    pub numbers: usize,
    pub sum: f64,
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// Of a date property: the earliest and the latest day, as entered.
    pub first: Option<String>,
    pub last: Option<String>,
    /// Of a checkbox: how many are checked.
    pub checked: usize,
    /// Of a status: how many stand in the phase "done".
    pub done: usize,
}

/// Counts the rows for which the condition holds; `0` where it does not apply.
fn count_where(condition: Option<&str>) -> String {
    condition.map_or_else(
        || "0".to_owned(),
        |condition| format!("count(CASE WHEN {condition} THEN 1 END)"),
    )
}

/// The options in use whose phase is "done"; none for a property that is not a status.
fn done_options(property: &PropertyInfo) -> Vec<String> {
    if property.kind != "status" {
        return Vec::new();
    }
    property
        .options
        .iter()
        .filter(|option| {
            option.deleted_at.is_none() && PHASES.get(option.phase_rank()) == Some(&DONE)
        })
        .map(|option| option.id.clone())
        .collect()
}

fn system_columns(field: &str, sql: &mut Sql) -> bool {
    let column = match field {
        FIELD_CREATED => "r.created_at",
        FIELD_CHANGED => "r.updated_at",
        FIELD_TITLE => {
            sql.push(
                "SELECT count(*), count(CASE WHEN r.title <> '' THEN 1 END), 0, 0, NULL, NULL, \
                 NULL, NULL, 0, 0 FROM record r",
            );
            return true;
        }
        _ => return false,
    };
    sql.push(&format!(
        "SELECT count(*), count(*), count({column}), total({column}), min({column}), \
         max({column}), NULL, NULL, 0, 0 FROM record r"
    ));
    true
}

/// The summary of one column of a view; a property the schema does not know has no values.
pub fn summarize_column(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
    field: &str,
) -> Result<ColumnSummary, CoreError> {
    let properties = property_infos(conn, collection_id)?;
    let mut sql = Sql::default();
    if !system_columns(field, &mut sql) {
        let property = properties.get(field);
        let checked = property
            .filter(|property| property.kind == "checkbox")
            .map(|_| "v.num = 1");
        let done = property.map(done_options).unwrap_or_default();
        let marks = vec!["?"; done.len()].join(", ");
        let done_condition = (!done.is_empty()).then(|| format!("v.txt IN ({marks})"));
        sql.push(&format!(
            "SELECT count(*), count(v.record_id), count(v.num), total(v.num), min(v.num), \
             max(v.num), min(CASE WHEN v.num IS NOT NULL THEN v.txt END), \
             max(CASE WHEN v.num IS NOT NULL THEN v.txt END), {}, {} \
             FROM record r LEFT JOIN record_value v INDEXED BY value_sort \
             ON v.property_id = ? AND v.record_id = r.id",
            count_where(checked),
            count_where(done_condition.as_deref()),
        ));
        // The `?` of the options come before the one of the join in the text.
        for id in done {
            sql.bind(id);
        }
        // A property the schema does not know (any more) has no values to count.
        sql.bind(if property.is_some() { field } else { "" }.to_owned());
    }
    let scopes = filter_scopes(conn, collection_id, query)?;
    sql.append(base_where(collection_id, query, &properties, &scopes));
    let summary = conn.query_row(&sql.text, params_from_iter(&sql.params), |row| {
        let count = |at: usize| -> rusqlite::Result<usize> {
            let value: i64 = row.get(at)?;
            Ok(usize::try_from(value).unwrap_or(0))
        };
        Ok(ColumnSummary {
            records: count(0)?,
            filled: count(1)?,
            numbers: count(2)?,
            sum: row.get(3)?,
            min: row.get(4)?,
            max: row.get(5)?,
            first: row.get(6)?,
            last: row.get(7)?,
            checked: count(8)?,
            done: count(9)?,
        })
    })?;
    Ok(summary)
}
