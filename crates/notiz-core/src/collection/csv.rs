//! CSV for collections (IO-06, IO-12; RFC 4180; docs/DATABASES.md §10, D-76). Reading is forgiving: a
//! byte order mark, comma, semicolon or tab, Windows line ends, and files in Windows-1252, as a
//! German spreadsheet program writes them. A cell that does not fit its property is kept as text
//! and shows as an old value: nothing from the file gets lost.

use std::collections::{BTreeMap, HashMap};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use yrs::{Any, Doc, Map, MapPrelim, Transact};

use super::query::for_each_row;
use super::values::{
    self, PropertyInfo, Value, as_text, parse_date, parse_number, plausible_email, plausible_phone,
    plausible_url, shown,
};
use super::{FIELD_CHANGED, FIELD_CREATED, FIELD_TITLE, LinkedRecord, ViewQuery, property_infos};
use crate::error::CoreError;
use crate::sort_key;
use crate::update_log::{self, DocKind};

/// Rows read to guess a column's type; more would not change the guess, only take longer.
const GUESS_ROWS: usize = 1000;
/// A column with more different values than this is no selection.
const MAX_OPTIONS: usize = 200;
const SAMPLES: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedCsv {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

/// Windows-1252 at 0x80…0x9F; all other bytes mean the same in Latin-1 and Unicode.
const CP1252: [char; 32] = [
    '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}',
    '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
];

fn decode(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => bytes
            .iter()
            .map(|&byte| match byte {
                0x80..=0x9f => CP1252[usize::from(byte - 0x80)],
                _ => char::from(byte),
            })
            .collect(),
    }
}

/// The separator that occurs most in the first line, outside of quotes.
fn delimiter(text: &str) -> char {
    let mut quoted = false;
    let mut counts = [0usize; 3];
    for c in text.chars() {
        match c {
            '"' => quoted = !quoted,
            '\n' | '\r' if !quoted => break,
            ',' if !quoted => counts[0] += 1,
            ';' if !quoted => counts[1] += 1,
            '\t' if !quoted => counts[2] += 1,
            _ => {}
        }
    }
    let [comma, semicolon, tab] = counts;
    if semicolon > comma && semicolon >= tab {
        ';'
    } else if tab > comma {
        '\t'
    } else {
        ','
    }
}

/// Rows of cells; quotes as in RFC 4180, also around line breaks. Empty lines are no records.
fn rows_of(text: &str, separator: char) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            if c != '"' {
                cell.push(c);
            } else if chars.peek() == Some(&'"') {
                chars.next();
                cell.push('"');
            } else {
                quoted = false;
            }
        } else if c == '"' && cell.is_empty() {
            quoted = true;
        } else if c == separator {
            row.push(std::mem::take(&mut cell));
        } else if c == '\n' || c == '\r' {
            if c == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            row.push(std::mem::take(&mut cell));
            // Spreadsheets end files with rows of nothing but separators.
            if row.iter().any(|value| !value.is_empty()) {
                rows.push(std::mem::take(&mut row));
            } else {
                row.clear();
            }
        } else {
            cell.push(c);
        }
    }
    row.push(cell);
    if row.iter().any(|value| !value.is_empty()) {
        rows.push(row);
    }
    rows
}

/// Reads a CSV file: the first row names the columns.
pub fn parse(bytes: &[u8]) -> ParsedCsv {
    let text = decode(bytes);
    let mut rows = rows_of(&text, delimiter(&text));
    if rows.is_empty() {
        return ParsedCsv {
            headers: Vec::new(),
            rows: Vec::new(),
        };
    }
    let headers = rows.remove(0);
    ParsedCsv { headers, rows }
}

fn quote(cell: &str) -> String {
    // Semicolons and tabs too: the reader goes by what occurs most outside of quotes.
    if cell.contains([',', ';', '\t', '"', '\n', '\r']) {
        format!("\"{}\"", cell.replace('"', "\"\""))
    } else {
        cell.to_owned()
    }
}

fn write_row(out: &mut String, cells: &[String]) {
    let line: Vec<String> = cells.iter().map(|cell| quote(cell)).collect();
    out.push_str(&line.join(","));
    out.push_str("\r\n");
}

/// Several options in one cell: separated by a comma, a comma in a name is written `\,`.
fn split_list(cell: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut part = String::new();
    let mut chars = cell.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' && chars.peek() == Some(&',') {
            chars.next();
            part.push(',');
        } else if c == ',' {
            parts.push(part.trim().to_owned());
            part.clear();
        } else {
            part.push(c);
        }
    }
    parts.push(part.trim().to_owned());
    parts.retain(|item| !item.is_empty());
    parts
}

/// What a column is, as far as its first rows can tell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvColumn {
    pub name: String,
    /// `text`, `number`, `date`, `checkbox`, `select` or `multiSelect`.
    pub guessed: String,
    pub samples: Vec<String>,
    /// The different cells: what would become the options of a selection, first come first.
    pub distinct: Vec<String>,
    /// The different parts of the cells: what would become the options of a multi-select.
    pub parts: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvPreview {
    pub rows: usize,
    pub columns: Vec<CsvColumn>,
}

fn is_checkbox_word(cell: &str) -> bool {
    matches!(
        cell.trim().to_lowercase().as_str(),
        "true" | "false" | "ja" | "nein" | "yes" | "no" | "x" | "✓" | "✗"
    )
}

/// A cell that is clearly a web address: it starts with "http://", "https://" or "www.".
fn is_web_address(cell: &str) -> bool {
    let lower = cell.trim().to_lowercase();
    ["http://", "https://", "www."]
        .iter()
        .any(|start| lower.starts_with(start))
        && plausible_url(cell).is_some()
}

/// A cell that is clearly a phone number, not an amount or a date: it starts with "+" or with a
/// "0" before more digits (with the country or the area code, also in brackets) and has at least
/// six digits. Read as a number, "030 1234567" would lose its zero.
fn is_phone_number(cell: &str) -> bool {
    let Some(number) = plausible_phone(cell) else {
        return false;
    };
    let mut start = number.trim_start_matches('(').chars();
    let prefixed = match start.next() {
        Some('+') => true,
        Some('0') => start.next().is_some_and(|c| c.is_ascii_digit()),
        _ => false,
    };
    prefixed
        && number.chars().filter(char::is_ascii_digit).count() >= 6
        && date_in_cell(cell).is_none()
}

fn distinct_in(cells: &[&str], multiple: bool) -> Vec<String> {
    let mut found = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for cell in cells {
        let parts = if multiple {
            split_list(cell)
        } else {
            vec![cell.trim().to_owned()]
        };
        for part in parts {
            if seen.insert(part.to_lowercase()) {
                found.push(part);
            }
        }
    }
    found
}

fn guess(cells: &[&str]) -> String {
    let filled: Vec<&str> = cells
        .iter()
        .copied()
        .filter(|cell| !cell.trim().is_empty())
        .collect();
    if filled.is_empty() {
        return "text".into();
    }
    if filled.iter().all(|cell| is_web_address(cell)) {
        return "url".into();
    }
    if filled.iter().all(|cell| plausible_email(cell).is_some()) {
        return "email".into();
    }
    // Before numbers: "+49 30 123456" would be one, without its plus and its spaces.
    if filled.iter().all(|cell| is_phone_number(cell)) {
        return "phone".into();
    }
    if filled.iter().all(|cell| parse_number(cell).is_some()) {
        // Digits with a leading zero ("01067", "00123") are codes like postcodes: as numbers the
        // zero would be gone.
        let code = |cell: &&str| {
            let cell = cell.trim();
            cell.len() > 1 && cell.starts_with('0') && cell.bytes().all(|b| b.is_ascii_digit())
        };
        return if filled.iter().any(code) {
            "text"
        } else {
            "number"
        }
        .into();
    }
    if filled.iter().all(|cell| date_in_cell(cell).is_some()) {
        return "date".into();
    }
    if filled.iter().all(|cell| is_checkbox_word(cell)) {
        return "checkbox".into();
    }
    // Options repeat; text that hardly ever repeats stays text.
    let few = |count: usize| count <= MAX_OPTIONS && count * 2 <= filled.len();
    let long = filled.iter().any(|cell| cell.chars().count() > 60);
    if !long && filled.iter().any(|cell| cell.contains(',')) {
        let parts = distinct_in(&filled, true);
        if few(parts.len()) {
            return "multiSelect".into();
        }
    }
    if !long && few(distinct_in(&filled, false).len()) {
        return "select".into();
    }
    "text".into()
}

/// What the import dialog shows: the columns with their guessed types, samples and values.
pub fn preview(csv: &ParsedCsv) -> CsvPreview {
    let columns = csv
        .headers
        .iter()
        .enumerate()
        .map(|(at, name)| {
            let all: Vec<&str> = csv
                .rows
                .iter()
                .filter_map(|row| row.get(at).map(String::as_str))
                .collect();
            let cells = &all[..all.len().min(GUESS_ROWS)];
            let guessed = guess(cells);
            let filled: Vec<&str> = all
                .iter()
                .copied()
                .filter(|cell| !cell.trim().is_empty())
                .collect();
            let mut distinct = distinct_in(&filled, false);
            distinct.truncate(MAX_OPTIONS);
            let mut parts = distinct_in(&filled, true);
            parts.truncate(MAX_OPTIONS);
            CsvColumn {
                name: name.clone(),
                guessed,
                samples: filled
                    .iter()
                    .take(SAMPLES)
                    .map(|cell| (*cell).to_owned())
                    .collect(),
                distinct,
                parts,
            }
        })
        .collect();
    CsvPreview {
        rows: csv.rows.len(),
        columns,
    }
}

/// The column that names a row: one called so, or else the first (as the dialog's `initialPlan`).
pub fn title_column(preview: &CsvPreview) -> usize {
    preview
        .columns
        .iter()
        .position(|column| {
            matches!(
                column.name.trim().to_lowercase().as_str(),
                "titel" | "title" | "name"
            )
        })
        .unwrap_or(0)
}

/// A new collection for a file nobody confirmed the columns of: what `preview` guessed.
#[derive(Debug, Default, Clone)]
pub struct RowsPlan {
    pub schema_update: Vec<u8>,
    pub mappings: Vec<CsvMapping>,
}

const OPTION_COLORS: [&str; 8] = [
    "gray", "brown", "orange", "yellow", "green", "blue", "purple", "red",
];

pub fn plan_from_preview(preview: &CsvPreview, title_at: usize) -> RowsPlan {
    let doc = Doc::new();
    let meta = doc.get_or_insert_map("meta");
    let properties = doc.get_or_insert_map(super::PROPERTIES);
    doc.get_or_insert_map(super::VIEWS);
    let mut txn = doc.transact_mut();
    meta.insert(&mut txn, "schemaVersion", Any::from(1_f64));
    let mut mappings = Vec::with_capacity(preview.columns.len());
    let mut last_key = None;
    for (at, column) in preview.columns.iter().enumerate() {
        if at == title_at {
            mappings.push(CsvMapping {
                column: at,
                field: FIELD_TITLE.to_owned(),
            });
            continue;
        }
        let id = update_log::new_id();
        let key = sort_key::after(last_key.as_deref());
        let entry = properties.insert(&mut txn, id.as_str(), MapPrelim::default());
        let name = if column.name.trim().is_empty() {
            format!("#{}", at + 1)
        } else {
            column.name.clone()
        };
        entry.insert(&mut txn, "name", name);
        entry.insert(&mut txn, "type", column.guessed.as_str());
        entry.insert(&mut txn, "sortKey", key.as_str());
        entry.insert(&mut txn, "deletedAt", Any::Null);
        entry.insert(&mut txn, "config", MapPrelim::default());
        let options = entry.insert(&mut txn, "options", MapPrelim::default());
        let values: &[String] = match column.guessed.as_str() {
            "select" => &column.distinct,
            "multiSelect" => &column.parts,
            _ => &[],
        };
        let mut option_key = None;
        for (position, value) in values.iter().enumerate() {
            let key = sort_key::after(option_key.as_deref());
            let option = options.insert(
                &mut txn,
                update_log::new_id().as_str(),
                MapPrelim::default(),
            );
            option.insert(&mut txn, "name", value.as_str());
            option.insert(
                &mut txn,
                "color",
                OPTION_COLORS[position % OPTION_COLORS.len()],
            );
            option.insert(&mut txn, "sortKey", key.as_str());
            option.insert(&mut txn, "deletedAt", Any::Null);
            option_key = Some(key);
        }
        mappings.push(CsvMapping {
            column: at,
            field: id,
        });
        last_key = Some(key);
    }
    RowsPlan {
        schema_update: txn.encode_update_v1(),
        mappings,
    }
}

/// Which column of the file goes where: `@title` or a property id.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvMapping {
    pub column: usize,
    pub field: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvImportReport {
    /// The new records, to undo the import.
    pub created: Vec<String>,
    /// Cells kept as text because they did not fit their property.
    pub kept_as_text: usize,
}

/// One date as a cell holds it: a day in either spelling, or a moment as the export writes it.
fn date_part(part: &str) -> Option<String> {
    let part = part.trim();
    if part.as_bytes().get(10) == Some(&b'T') && values::date_ms(part).is_some() {
        return Some(part.to_owned());
    }
    parse_date(part)
}

/// A date in a cell: one, or a range written `start/end`.
fn date_in_cell(cell: &str) -> Option<Value> {
    let (start, end) = match cell.split_once('/') {
        Some((start, end)) => (date_part(start)?, Some(date_part(end)?)),
        None => (date_part(cell)?, None),
    };
    Some(Value::Date {
        start,
        end,
        tz: None,
    })
}

/// A cell as the value of its property; what does not fit stays as text and counts as such.
fn cell_value(cell: &str, property: &PropertyInfo) -> (Value, bool) {
    let text = Value::Text { v: cell.to_owned() };
    if property.kind == "text" {
        return (text, false);
    }
    if property.kind == "multiSelect" {
        let ids: Option<Vec<String>> = split_list(cell)
            .iter()
            .map(|name| property.option_named(name).map(str::to_owned))
            .collect();
        return match ids {
            Some(v) if !v.is_empty() => (Value::MultiSelect { v }, false),
            _ => (text, true),
        };
    }
    if property.kind == "date" {
        return match date_in_cell(cell) {
            Some(value) => (value, false),
            None => (text, true),
        };
    }
    let from = PropertyInfo {
        kind: "text".into(),
        options: Vec::new(),
    };
    match shown(&text, property, &from) {
        Value::Raw { .. } => (text, true),
        value => (value, false),
    }
}

/// Creates one record per row, inside the caller's transaction: all of the file or nothing.
pub fn import(
    tx: &Connection,
    collection_id: &str,
    csv: &ParsedCsv,
    mappings: &[CsvMapping],
    device_id: &str,
    now: i64,
) -> Result<CsvImportReport, CoreError> {
    let ids: Vec<String> = csv.rows.iter().map(|_| update_log::new_id()).collect();
    import_with_ids(tx, collection_id, csv, mappings, device_id, now, &ids)
}

/// The same with the rows' ids given: links elsewhere may point to them already.
pub fn import_with_ids(
    tx: &Connection,
    collection_id: &str,
    csv: &ParsedCsv,
    mappings: &[CsvMapping],
    device_id: &str,
    now: i64,
    ids: &[String],
) -> Result<CsvImportReport, CoreError> {
    let properties = property_infos(tx, collection_id)?;
    let mut created = Vec::with_capacity(csv.rows.len());
    let mut kept_as_text = 0;
    for ((row, created_at), id) in csv.rows.iter().zip(now..).zip(ids) {
        let mut title = String::new();
        let mut cells: Vec<(&str, Value)> = Vec::with_capacity(mappings.len());
        for mapping in mappings {
            let Some(cell) = row
                .get(mapping.column)
                .filter(|cell| !cell.trim().is_empty())
            else {
                continue;
            };
            if mapping.field == FIELD_TITLE {
                title.clone_from(cell);
                continue;
            }
            let property = properties.get(&mapping.field).ok_or_else(|| {
                CoreError::Export(format!("property {} does not exist", mapping.field))
            })?;
            let (value, as_text) = cell_value(cell, property);
            kept_as_text += usize::from(as_text);
            cells.push((mapping.field.as_str(), value));
        }
        update_log::create_doc(tx, id, DocKind::Page)?;
        let new = super::NewRecord {
            title: &title,
            created_at,
            ..super::NewRecord::default()
        };
        let update = super::record_update(collection_id, &new, &cells)?;
        update_log::append_in(tx, id, &[update], device_id)?;
        super::project_record(tx, id)?;
        created.push(id.clone());
    }
    Ok(CsvImportReport {
        created,
        kept_as_text,
    })
}

/// A moment in milliseconds as ISO 8601 in UTC.
fn iso_time(ms: i64) -> String {
    let days = ms.div_euclid(86_400_000);
    let rest = ms.rem_euclid(86_400_000) / 1000;
    // Civil date from days since 1970 (the inverse of `date_ms`).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rest / 3600,
        rest / 60 % 60,
        rest % 60
    )
}

/// A value as it stands in a cell (written so that importing reads it back).
pub(crate) fn cell_text(value: &Value, property: Option<&PropertyInfo>) -> String {
    let empty = PropertyInfo::default();
    let info = property.unwrap_or(&empty);
    match value {
        Value::MultiSelect { v } => {
            // In the order of the schema, like on screen.
            let mut known: Vec<&str> = info
                .options
                .iter()
                .filter(|option| v.contains(&option.id))
                .map(|option| option.name.as_str())
                .collect();
            known.extend(
                v.iter()
                    .filter(|id| !info.options.iter().any(|option| option.id == **id))
                    .map(String::as_str),
            );
            known
                .iter()
                .map(|name| name.replace(',', "\\,"))
                .collect::<Vec<_>>()
                .join(", ")
        }
        Value::Date { start, end, .. } => match end {
            Some(end) => format!("{start}/{end}"),
            None => start.clone(),
        },
        Value::Checkbox { v } => v.to_string(),
        other => as_text(other, info),
    }
}

/// The titles of linked records as they stand in a cell (D-145): like the options of a
/// multi-select, separated by commas, with a comma inside a title marked.
pub(crate) fn links_text(links: &[LinkedRecord]) -> String {
    links
        .iter()
        .map(|link| link.title.replace(',', "\\,"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Column names of the three system fields, in the user's language.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvHeaders {
    pub title: String,
    pub created: String,
    pub changed: String,
}

/// A collection as CSV: the records of a view in its order, with its columns.
pub fn export(
    conn: &Connection,
    collection_id: &str,
    query: &ViewQuery,
    fields: &[String],
    headers: &CsvHeaders,
) -> Result<(String, usize), CoreError> {
    let names: HashMap<String, String> = conn
        .prepare("SELECT property_id, name FROM collection_property WHERE collection_id = ?1")?
        .query_map([collection_id], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut out = String::from("\u{feff}");
    let mut line = vec![headers.title.clone()];
    line.extend(fields.iter().map(|field| match field.as_str() {
        FIELD_CREATED => headers.created.clone(),
        FIELD_CHANGED => headers.changed.clone(),
        _ => names.get(field).cloned().unwrap_or_default(),
    }));
    write_row(&mut out, &line);
    let mut written = 0;
    for_each_row(conn, collection_id, query, |row, properties| {
        let mut cells = vec![row.title.clone()];
        cells.extend(fields.iter().map(|field| {
            match field.as_str() {
                FIELD_CREATED => iso_time(row.created_at),
                FIELD_CHANGED => iso_time(row.updated_at),
                _ => match row.links.get(field) {
                    Some(links) => links_text(links),
                    None => row
                        .values
                        .get(field)
                        .map(|value| cell_text(value, properties.get(field)))
                        .unwrap_or_default(),
                },
            }
        }));
        write_row(&mut out, &cells);
        written += 1;
        Ok(())
    })?;
    Ok((out, written))
}

/// All columns of a collection in the order of its schema.
pub fn schema_fields(conn: &Connection, collection_id: &str) -> Result<Vec<String>, CoreError> {
    let mut ordered: BTreeMap<(String, String), String> = BTreeMap::new();
    let rows = conn
        .prepare(
            "SELECT property_id, sort_key FROM collection_property
             WHERE collection_id = ?1 AND deleted_at IS NULL",
        )?
        .query_map([collection_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (id, key) in rows {
        ordered.insert((key, id.clone()), id);
    }
    Ok(ordered.into_values().collect())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use proptest::prelude::*;

    use super::*;

    fn parsed(text: &str) -> ParsedCsv {
        parse(text.as_bytes())
    }

    #[test]
    fn reads_what_spreadsheets_write() {
        let csv = parsed("Name;Preis\r\nMilch;\"1,5\"\r\n\r\n\"Käse; alt\";2\r\n");
        assert_eq!(csv.headers, ["Name", "Preis"]);
        assert_eq!(csv.rows, [["Milch", "1,5"], ["Käse; alt", "2"]]);

        let quoted = parsed("a,b\n\"zwei\nZeilen\",\"mit \"\"Quote\"\"\"\n");
        assert_eq!(quoted.rows, [["zwei\nZeilen", "mit \"Quote\""]]);

        // A byte order mark, and a tab as the separator.
        let tabbed = parse("\u{feff}a\tb\n1\t2\n".as_bytes());
        assert_eq!(tabbed.headers, ["a", "b"]);
        assert_eq!(tabbed.rows, [["1", "2"]]);

        // Windows-1252 from a German Excel: ä and the euro sign.
        let old = parse(b"Name\nK\xe4se \x80\n");
        assert_eq!(old.rows, [["Käse €"]]);

        assert_eq!(parsed("").headers.len(), 0);
    }

    #[test]
    fn guesses_the_type_of_a_column() {
        assert_eq!(guess(&["12,5", "-3", ""]), "number");
        assert_eq!(guess(&["2026-10-28", "28.10.2026"]), "date");
        assert_eq!(guess(&["ja", "nein", "Ja"]), "checkbox");
        assert_eq!(guess(&["Markt", "Kiosk", "Markt", "Markt"]), "select");
        assert_eq!(guess(&["a, b", "b", "a", "a, b", "b, a"]), "multiSelect");
        assert_eq!(guess(&["Eins", "Zwei", "Drei"]), "text");
        assert_eq!(guess(&["", " "]), "text");
    }

    #[test]
    fn guesses_addresses_and_phone_numbers() {
        assert_eq!(
            guess(&["https://example.com", "www.beispiel.de/a", ""]),
            "url"
        );
        // A domain alone could also be a file name: it stays text.
        assert_eq!(guess(&["https://example.com", "beispiel.de"]), "text");
        assert_eq!(guess(&["a@b.de", "mailto:max@example.com"]), "email");
        assert_eq!(
            guess(&[
                "+49 30 1234567",
                "030 1234567",
                "(0171) 123-4567",
                "0301234567"
            ]),
            "phone"
        );
        // Amounts and dates stay what they are.
        assert_eq!(guess(&["1 250 000", "+12"]), "number");
        // Postcodes and other codes with a leading zero keep it as text; a zero alone is a number.
        assert_eq!(guess(&["01067", "10115"]), "text");
        assert_eq!(guess(&["0", "12", "0,5"]), "number");
        assert_eq!(guess(&["01.02.2026", "03.04.2026"]), "date");
    }

    #[test]
    fn separators_inside_names_do_not_mislead_the_reader() {
        let mut text = String::new();
        write_row(&mut text, &["Titel".into(), "Preis;netto;brutto\tx".into()]);
        write_row(&mut text, &["a".into(), "b".into()]);
        let csv = parsed(&text);
        assert_eq!(csv.headers, ["Titel", "Preis;netto;brutto\tx"]);
        assert_eq!(csv.rows, [["a", "b"]]);
    }

    #[test]
    fn dates_are_read_the_way_they_are_written() {
        assert_eq!(
            guess(&["2026-10-28T14:30:00+01:00", "2026-10-28/2026-10-30"]),
            "date"
        );
        assert_eq!(
            date_in_cell("2026-10-28T14:30:00+01:00/28.10.2026"),
            Some(Value::Date {
                start: "2026-10-28T14:30:00+01:00".into(),
                end: Some("2026-10-28".into()),
                tz: None
            })
        );
        assert_eq!(date_in_cell("irgendwann"), None);
        assert_eq!(date_in_cell("2026-10-28Tabend"), None);
        assert_eq!(date_in_cell("1/2"), None);
    }

    #[test]
    fn lists_keep_commas_inside_names() {
        assert_eq!(split_list("a, b\\, c ,d"), ["a", "b, c", "d"]);
        assert!(split_list(" , ").is_empty());
    }

    #[test]
    fn moments_are_written_in_utc() {
        assert_eq!(iso_time(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso_time(1_793_194_200_000), "2026-10-28T13:30:00Z");
        assert_eq!(iso_time(951_782_400_000), "2000-02-29T00:00:00Z");
    }

    proptest! {
        /// Whatever is written reads back cell by cell.
        #[test]
        fn writing_and_reading_agree(
            rows in prop::collection::vec(
                prop::collection::vec("[a-zäöü€ ,;\"\\n\\r\\t]{0,12}", 3),
                1..12,
            ),
        ) {
            // The header decides the separator; rows of nothing but empty cells are no records.
            let mut text = String::new();
            write_row(&mut text, &["a".into(), "b".into(), "c".into()]);
            for row in &rows {
                write_row(&mut text, row);
            }
            let csv = parse(text.as_bytes());
            let filled: Vec<Vec<String>> = rows
                .into_iter()
                .filter(|row| row.iter().any(|cell| !cell.is_empty()))
                .collect();
            prop_assert_eq!(csv.rows, filled);
        }
    }
}
