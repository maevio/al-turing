//! Property values of records (M7-3; docs/DATABASES.md §4, §7; D-71).
//!
//! In a record document, `values` maps a property id to its value: text as `Y.Text` (merges
//! character by character), every other value as a JSON object with its type `t`. A multi-select
//! lives in a second map of its own, `valueItems`, with one key `<propertyId>/<optionId>` per
//! chosen option: a set inside `values` would have to be created first, and of two devices creating
//! it at the same time only one would win – with its own items. So adding always wins here, also
//! for the first item. A value keeps the type it was written in; when a property changes its type,
//! values are converted when read (rules in [`shown`]) and only stored in the new type once someone
//! edits them.
//!
//! A relation (DB-15, D-145) lives in a third map, `valueLinks`: one key `<propertyId>/<recordId>`
//! per linked record, its value the time of linking, and only in the document of the owning record.
//! The projection `record_link` answers both directions from there.

use std::collections::{BTreeMap, HashMap};

use rusqlite::{Connection, params};
use yrs::any::Number;
use yrs::types::Attrs;
use yrs::types::text::{TextPrelim, YChange};
use yrs::{
    Any, Doc, GetString, Map, MapRef, Out, ReadTxn, Text, TextRef, Transact, TransactionMut,
    WriteTxn,
};

use crate::error::CoreError;

/// Map of a record document with its property values.
pub const VALUES: &str = "values";
/// Map of a record document with the chosen options of multi-selects: `<propertyId>/<optionId>`.
pub const VALUE_ITEMS: &str = "valueItems";
/// Map of a record document with the links of relations: `<propertyId>/<recordId>` → time of linking.
pub const VALUE_LINKS: &str = "valueLinks";

/// A value as the frontend sends and receives it.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Value {
    Text {
        v: String,
    },
    /// A text with formatting (DB-04). Sent as `Text`, an edit keeps the formatting that is there;
    /// sent as this, the formatting becomes exactly this.
    RichText {
        v: String,
        marks: Vec<TextMark>,
    },
    Number {
        v: f64,
    },
    Select {
        v: String,
    },
    /// The option of a status property (DB-08): stored like a selection; its phase is a setting of
    /// the option, so moving an option to another phase moves all of its values along.
    Status {
        v: String,
    },
    MultiSelect {
        v: Vec<String>,
    },
    /// Days without a time as "2026-10-28" (no time zone, CONCEPTS G6); times as ISO with offset.
    Date {
        start: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        end: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tz: Option<String>,
    },
    Checkbox {
        v: bool,
    },
    /// A web address (DB-11) as entered; opening adds "https://" where the scheme is missing.
    Url {
        v: String,
    },
    /// An e-mail address (DB-11), without "mailto:".
    Email {
        v: String,
    },
    /// A phone number (DB-11) as written, with its spaces and separators.
    Phone {
        v: String,
    },
    /// Stored in another type than the property has now and not convertible: shown as text and
    /// kept unchanged until someone sets a new value (DB-33).
    Raw {
        text: String,
    },
    /// The linked records of a relation (DB-15) in the order they were linked: sent to set them,
    /// returned as the value before. Stored in `valueLinks`, never in `values` (D-145).
    Relation {
        v: Vec<String>,
    },
}

impl Value {
    pub fn kind(&self) -> &'static str {
        match self {
            Value::Text { .. } | Value::RichText { .. } => "text",
            Value::Number { .. } => "number",
            Value::Select { .. } => "select",
            Value::Status { .. } => "status",
            Value::MultiSelect { .. } => "multiSelect",
            Value::Date { .. } => "date",
            Value::Checkbox { .. } => "checkbox",
            Value::Url { .. } => "url",
            Value::Email { .. } => "email",
            Value::Phone { .. } => "phone",
            Value::Raw { .. } => "raw",
            Value::Relation { .. } => "relation",
        }
    }

    fn is_empty(&self) -> bool {
        match self {
            Value::Text { v }
            | Value::Select { v }
            | Value::Status { v }
            | Value::Url { v }
            | Value::Email { v }
            | Value::Phone { v }
            | Value::RichText { v, .. } => v.is_empty(),
            Value::MultiSelect { v } | Value::Relation { v } => v.is_empty(),
            Value::Date { start, .. } => start.is_empty(),
            _ => false,
        }
    }
}

/// A stretch of formatted text; positions count in UTF-16 units, as the frontend's strings do.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize)]
pub struct TextMark {
    pub style: TextStyle,
    pub start: usize,
    pub end: usize,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "camelCase")]
pub enum TextStyle {
    Bold,
    Italic,
    Strike,
}

impl TextStyle {
    const ALL: [TextStyle; 3] = [TextStyle::Bold, TextStyle::Italic, TextStyle::Strike];

    /// The attribute in the `Y.Text`, the same names the editor uses.
    fn attribute(self) -> &'static str {
        match self {
            TextStyle::Bold => "bold",
            TextStyle::Italic => "italic",
            TextStyle::Strike => "strike",
        }
    }
}

/// The three fixed phases of a status property in their order (DB-08): not begun, under way, done.
pub const PHASES: [&str; 3] = ["todo", "doing", "done"];
/// The phase whose options count as done.
pub const DONE: &str = "done";

/// An option of a select, multi-select or status property.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionInfo {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub deleted_at: Option<i64>,
    /// Of a status option: one of [`PHASES`]; anything else counts as the first.
    #[serde(default)]
    pub phase: Option<String>,
}

impl OptionInfo {
    /// The position of the option's phase in [`PHASES`].
    pub fn phase_rank(&self) -> usize {
        self.phase
            .as_deref()
            .and_then(|phase| PHASES.iter().position(|known| *known == phase))
            .unwrap_or(0)
    }
}

/// What [`shown`] needs to know about a property.
#[derive(Debug, Clone, Default)]
pub struct PropertyInfo {
    pub kind: String,
    pub options: Vec<OptionInfo>,
}

impl PropertyInfo {
    fn option_name(&self, id: &str) -> Option<&str> {
        self.options
            .iter()
            .find(|option| option.id == id)
            .map(|option| option.name.as_str())
    }

    pub(super) fn option_named(&self, name: &str) -> Option<&str> {
        let wanted = name.trim().to_lowercase();
        self.options
            .iter()
            .filter(|option| option.deleted_at.is_none())
            .find(|option| option.name.trim().to_lowercase() == wanted)
            .map(|option| option.id.as_str())
    }

    /// The phase of an option in use; a deleted or unknown option belongs to none.
    fn phase_of(&self, id: &str) -> Option<&'static str> {
        self.options
            .iter()
            .find(|option| option.id == id && option.deleted_at.is_none())
            .and_then(|option| PHASES.get(option.phase_rank()).copied())
    }

    /// Whether an option was given a phase (it belongs to a status, or once did).
    fn has_phase(&self, id: &str) -> bool {
        self.options
            .iter()
            .any(|option| option.id == id && option.phase.is_some())
    }

    /// The first option in use of a phase, in the order of the options.
    fn first_in(&self, phase: &str) -> Option<&str> {
        self.options
            .iter()
            .filter(|option| option.deleted_at.is_none())
            .find(|option| PHASES.get(option.phase_rank()) == Some(&phase))
            .map(|option| option.id.as_str())
    }
}

fn single(map: &HashMap<String, Any>) -> Option<Value> {
    let text = |key: &str| match map.get(key) {
        Some(Any::String(value)) => Some(value.to_string()),
        _ => None,
    };
    match text("t")?.as_str() {
        "number" => match map.get("v") {
            Some(Any::Number(Number::Float(number))) => Some(Value::Number { v: *number }),
            Some(Any::Number(Number::Int(number))) => Some(Value::Number { v: *number as f64 }),
            _ => None,
        },
        "select" => Some(Value::Select { v: text("v")? }),
        "status" => Some(Value::Status { v: text("v")? }),
        "date" => Some(Value::Date {
            start: text("start")?,
            end: text("end"),
            tz: text("tz"),
        }),
        "checkbox" => match map.get("v") {
            Some(Any::Bool(value)) => Some(Value::Checkbox { v: *value }),
            _ => None,
        },
        "url" => Some(Value::Url { v: text("v")? }),
        "email" => Some(Value::Email { v: text("v")? }),
        "phone" => Some(Value::Phone { v: text("v")? }),
        _ => None,
    }
}

fn read(value: Out, txn: &impl ReadTxn) -> Option<Value> {
    match value {
        Out::YText(text) => {
            let v = text.get_string(txn);
            let marks = marks_of(&text, txn);
            Some(if marks.is_empty() {
                Value::Text { v }
            } else {
                Value::RichText { v, marks }
            })
        }
        Out::Any(Any::Map(map)) => single(&map),
        _ => None,
    }
}

/// The formatting of a text, in order: for each style, stretches that do not touch.
fn marks_of(text: &TextRef, txn: &impl ReadTxn) -> Vec<TextMark> {
    let mut marks: Vec<TextMark> = Vec::new();
    let mut at = 0;
    for chunk in text.diff(txn, YChange::identity) {
        let Out::Any(Any::String(part)) = &chunk.insert else {
            continue;
        };
        let end = at + part.encode_utf16().count();
        for style in TextStyle::ALL {
            let set = chunk.attributes.as_ref().is_some_and(|attributes| {
                matches!(attributes.get(style.attribute()), Some(value) if *value != Any::Null && *value != Any::Bool(false))
            });
            if set {
                add_mark(&mut marks, style, at, end);
            }
        }
        at = end;
    }
    marks.sort();
    marks
}

fn add_mark(marks: &mut Vec<TextMark>, style: TextStyle, start: usize, end: usize) {
    match marks
        .iter_mut()
        .find(|mark| mark.style == style && mark.end == start)
    {
        Some(mark) => mark.end = end,
        None => marks.push(TextMark { style, start, end }),
    }
}

/// A position in UTF-16 units as a byte offset in the text (what the `Y.Text` counts in).
fn byte_offset(text: &str, position: usize) -> u32 {
    let mut units = 0;
    for (byte, c) in text.char_indices() {
        if units >= position {
            return byte as u32;
        }
        units += c.len_utf16();
    }
    text.len() as u32
}

/// Makes the formatting of a text what is wanted; what stays the same is not touched, so that
/// formatting from another device on other stretches is kept.
fn apply_marks(text: &TextRef, txn: &mut TransactionMut, v: &str, wanted: &[TextMark]) {
    let current = marks_of(text, txn);
    let mut set = |mark: &TextMark, value: Any| {
        let start = byte_offset(v, mark.start);
        let end = byte_offset(v, mark.end);
        if end > start {
            let attributes: Attrs = HashMap::from([(mark.style.attribute().into(), value)]);
            text.format(txn, start, end - start, attributes);
        }
    };
    for gone in current.iter().filter(|mark| !wanted.contains(mark)) {
        set(gone, Any::Null);
    }
    for added in wanted.iter().filter(|mark| !current.contains(mark)) {
        set(added, Any::Bool(true));
    }
}

/// The chosen options of one multi-select, sorted.
fn items_of(txn: &impl ReadTxn, property_id: &str) -> Vec<String> {
    let Some(items) = txn.get_map(VALUE_ITEMS) else {
        return Vec::new();
    };
    let prefix = format!("{property_id}/");
    let mut found: Vec<String> = items
        .keys(txn)
        .filter_map(|key| key.strip_prefix(&prefix).map(str::to_owned))
        .collect();
    found.sort();
    found
}

/// One link of a relation as stored in a record document.
#[derive(Debug, Clone, PartialEq)]
pub struct StoredLink {
    pub property_id: String,
    pub record_id: String,
    /// When it was linked (ms): the order shown.
    pub linked_at: i64,
}

fn linked_at(value: &Out) -> i64 {
    match value {
        Out::Any(Any::Number(Number::Float(ms))) if ms.is_finite() => *ms as i64,
        Out::Any(Any::Number(Number::Int(ms))) => *ms,
        _ => 0,
    }
}

/// The links of a record document, by property and then in the order they were linked (ties by
/// the linked record's id, so every device shows the same order).
fn links_in(txn: &impl ReadTxn, property_id: Option<&str>) -> Vec<StoredLink> {
    let Some(links) = txn.get_map(VALUE_LINKS) else {
        return Vec::new();
    };
    let mut found: Vec<StoredLink> = links
        .iter(txn)
        .filter_map(|(key, value)| {
            let (property, record) = key.split_once('/')?;
            if property_id.is_some_and(|wanted| wanted != property) || record.is_empty() {
                return None;
            }
            Some(StoredLink {
                property_id: property.to_owned(),
                record_id: record.to_owned(),
                linked_at: linked_at(&value),
            })
        })
        .collect();
    found.sort_by(|a, b| {
        (&a.property_id, a.linked_at, &a.record_id).cmp(&(
            &b.property_id,
            b.linked_at,
            &b.record_id,
        ))
    });
    found
}

/// Links one record through a property at the given time, unless it is linked already (then it
/// keeps its time). The reverse side of a two-way relation writes so into the owning records.
pub fn link_one(txn: &mut TransactionMut, property_id: &str, record_id: &str, at: i64) {
    let links: MapRef = txn.get_or_insert_map(VALUE_LINKS);
    let key = format!("{property_id}/{record_id}");
    if links.get(txn, &key).is_none() {
        links.insert(txn, key, Any::Number(Number::Float(at as f64)));
    }
}

/// The time for the next link after the latest one `last`: now, or later if that is not after it.
pub(crate) fn next_link_time(last: Option<i64>) -> i64 {
    let now = crate::db::now_ms();
    last.map_or(now, |last| now.max(last.saturating_add(1)))
}

/// Takes back the link to one record through a property.
pub fn unlink_one(txn: &mut TransactionMut, property_id: &str, record_id: &str) {
    if let Some(links) = txn.get_map(VALUE_LINKS) {
        links.remove(txn, &format!("{property_id}/{record_id}"));
    }
}

/// The links of a record document (D-145).
pub fn stored_links(doc: &Doc) -> Vec<StoredLink> {
    links_in(&doc.transact(), None)
}

/// One value as stored; a single value wins over items the property may still have from another
/// device (either is fine as long as all devices decide alike; nothing is removed by reading).
fn read_one(txn: &impl ReadTxn, property_id: &str) -> Option<Value> {
    txn.get_map(VALUES)
        .and_then(|values| values.get(txn, property_id))
        .and_then(|value| read(value, txn))
        .or_else(|| {
            let v = items_of(txn, property_id);
            (!v.is_empty()).then_some(Value::MultiSelect { v })
        })
        .or_else(|| {
            let v: Vec<String> = links_in(txn, Some(property_id))
                .into_iter()
                .map(|link| link.record_id)
                .collect();
            (!v.is_empty()).then_some(Value::Relation { v })
        })
}

/// The values of a record document as stored (each in the type it was written in).
pub fn stored_values(doc: &Doc) -> BTreeMap<String, Value> {
    let txn = doc.transact();
    let mut found = BTreeMap::new();
    if let Some(items) = txn.get_map(VALUE_ITEMS) {
        for key in items.keys(&txn) {
            if let Some((property, item)) = key.split_once('/') {
                let set = found
                    .entry(property.to_owned())
                    .or_insert_with(|| Value::MultiSelect { v: Vec::new() });
                if let Value::MultiSelect { v } = set {
                    v.push(item.to_owned());
                }
            }
        }
    }
    for set in found.values_mut() {
        if let Value::MultiSelect { v } = set {
            v.sort();
        }
    }
    if let Some(values) = txn.get_map(VALUES) {
        found.extend(
            values
                .iter(&txn)
                .filter_map(|(id, value)| read(value, &txn).map(|value| (id.to_owned(), value))),
        );
    }
    found
}

fn single_any(value: &Value) -> Result<Any, CoreError> {
    let mut map: HashMap<String, Any> = HashMap::new();
    map.insert("t".into(), Any::from(value.kind()));
    match value {
        Value::Number { v } => {
            if !v.is_finite() {
                return Err(CoreError::InvalidUpdate("not a finite number".into()));
            }
            map.insert("v".into(), Any::Number(Number::Float(*v)));
        }
        Value::Select { v }
        | Value::Status { v }
        | Value::Url { v }
        | Value::Email { v }
        | Value::Phone { v } => {
            map.insert("v".into(), Any::from(v.as_str()));
        }
        Value::Date { start, end, tz } => {
            map.insert("start".into(), Any::from(start.as_str()));
            if let Some(end) = end {
                map.insert("end".into(), Any::from(end.as_str()));
            }
            if let Some(tz) = tz {
                map.insert("tz".into(), Any::from(tz.as_str()));
            }
        }
        Value::Checkbox { v } => {
            map.insert("v".into(), Any::Bool(*v));
        }
        Value::Text { .. }
        | Value::RichText { .. }
        | Value::MultiSelect { .. }
        | Value::Relation { .. }
        | Value::Raw { .. } => {
            return Err(CoreError::InvalidUpdate(format!(
                "{} is not a single value",
                value.kind()
            )));
        }
    }
    Ok(Any::from(map))
}

/// Writes one value into a record document's `values` (inside the caller's transaction): texts
/// and sets change only what differs, so edits from other devices merge; `None` or an empty
/// value removes the entry. Returns the value before.
pub(crate) fn write(
    txn: &mut TransactionMut,
    property_id: &str,
    value: Option<&Value>,
) -> Result<Option<Value>, CoreError> {
    let values: MapRef = txn.get_or_insert_map(VALUES);
    let items: MapRef = txn.get_or_insert_map(VALUE_ITEMS);
    let previous = read_one(txn, property_id);
    let current = items_of(txn, property_id);
    let key = |item: &str| format!("{property_id}/{item}");
    let value = value.filter(|value| !value.is_empty());
    let wanted: &[String] = match value {
        Some(Value::MultiSelect { v }) => v,
        _ => &[],
    };
    for gone in current.iter().filter(|item| !wanted.contains(item)) {
        items.remove(txn, &key(gone));
    }
    for added in wanted.iter().filter(|item| !current.contains(item)) {
        items.insert(txn, key(added), true);
    }
    write_links(txn, property_id, value)?;
    match value {
        None | Some(Value::MultiSelect { .. }) | Some(Value::Relation { .. }) => {
            values.remove(txn, property_id);
        }
        Some(Value::Raw { .. }) => {
            return Err(CoreError::InvalidUpdate(
                "an unconverted old value cannot be written".into(),
            ));
        }
        Some(Value::Text { v }) => {
            write_text(txn, &values, property_id, v);
        }
        Some(Value::RichText { v, marks }) => {
            let text = write_text(txn, &values, property_id, v);
            apply_marks(&text, txn, v, marks);
        }
        Some(single) => {
            values.insert(txn, property_id, single_any(single)?);
        }
    }
    Ok(previous)
}

/// Sets the links of a relation to exactly the records of `value` (none for anything but a
/// relation): links that stay keep their time, new ones are linked now in the order given.
fn write_links(
    txn: &mut TransactionMut,
    property_id: &str,
    value: Option<&Value>,
) -> Result<(), CoreError> {
    let links: MapRef = txn.get_or_insert_map(VALUE_LINKS);
    let stored = links_in(txn, Some(property_id));
    let last = stored.iter().map(|link| link.linked_at).max();
    let current: Vec<String> = stored.into_iter().map(|link| link.record_id).collect();
    let mut wanted: Vec<&str> = Vec::new();
    if let Some(Value::Relation { v }) = value {
        for id in v {
            if id.is_empty() || id.contains('/') {
                return Err(CoreError::InvalidUpdate(format!("not a record id: {id}")));
            }
            if !wanted.contains(&id.as_str()) {
                wanted.push(id);
            }
        }
    }
    let key = |record: &str| format!("{property_id}/{record}");
    for gone in current.iter().filter(|id| !wanted.contains(&id.as_str())) {
        links.remove(txn, &key(gone));
    }
    let added = wanted
        .iter()
        .filter(|id| !current.iter().any(|known| known == *id));
    // One millisecond apart, so records linked together keep the order they were sent in, and
    // after every link there is: a clock behind or links just made never put new ones first.
    for (at, id) in (next_link_time(last)..).zip(added) {
        links.insert(txn, key(id), Any::Number(Number::Float(at as f64)));
    }
    Ok(())
}

/// Writes a text, changing only what differs; returns it.
fn write_text(txn: &mut TransactionMut, values: &MapRef, property_id: &str, v: &str) -> TextRef {
    if let Some(Out::YText(text)) = values.get(txn, property_id) {
        let old = text.get_string(txn);
        super::replace_difference(&text, txn, &old, v);
        return text;
    }
    values.insert(txn, property_id, TextPrelim::new(v))
}

/// Milliseconds since 1970 for a date string, to sort and filter by; days count from midnight UTC.
pub fn date_ms(text: &str) -> Option<f64> {
    let date = text.get(..10)?;
    let mut parts = date.split('-');
    let (year, month, day): (i64, i64, i64) = (
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    );
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Days since 1970-01-01 (civil calendar, proleptic Gregorian).
    let (y, m) = if month <= 2 {
        (year - 1, month + 9)
    } else {
        (year, month - 3)
    };
    let era = y.div_euclid(400);
    let year_of_era = y - era * 400;
    let day_of_year = (153 * m + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    let mut ms = days * 86_400_000;
    // A time of day, if given: "THH:MM[:SS]" with an optional offset ("Z", "+01:00").
    if let Some(time) = text.get(11..16) {
        let (hours, minutes): (i64, i64) =
            (time.get(..2)?.parse().ok()?, time.get(3..5)?.parse().ok()?);
        ms += (hours * 60 + minutes) * 60_000;
        let mut rest = text.get(16..).unwrap_or("");
        if let Some(seconds) = rest.strip_prefix(':') {
            ms += seconds.get(..2)?.parse::<i64>().ok()? * 1000;
            rest = seconds.get(2..).unwrap_or("");
        }
        if let Some(sign) = rest.chars().next().filter(|c| matches!(c, '+' | '-')) {
            let (hours, minutes): (i64, i64) =
                (rest.get(1..3)?.parse().ok()?, rest.get(4..6)?.parse().ok()?);
            let offset = (hours * 60 + minutes) * 60_000;
            ms += if sign == '+' { -offset } else { offset };
        }
    }
    Some(ms as f64)
}

/// The stored value as a property shows it. A property the projection does not know yet (added a
/// moment ago, its schema still on the way) has no other type to convert to.
pub(super) fn shown_value(value: &Value, property: Option<&PropertyInfo>) -> Value {
    let Some(target) = property else {
        return value.clone();
    };
    let from = PropertyInfo {
        kind: value.kind().to_owned(),
        options: target.options.clone(),
    };
    shown(value, target, &from)
}

/// The columns views sort and filter by: they follow the value as its property shows it, so that
/// sorting by a number also works for texts that became numbers. The JSON stays the stored value.
fn sort_columns(value: &Value) -> (Option<f64>, Option<&str>, &[String]) {
    match value {
        Value::Text { v }
        | Value::Select { v }
        | Value::Status { v }
        | Value::Url { v }
        | Value::Email { v }
        | Value::Phone { v }
        | Value::RichText { v, .. } => (None, Some(v), &[]),
        Value::Number { v } => (Some(*v), None, &[]),
        Value::MultiSelect { v } => (None, None, v),
        Value::Date { start, .. } => (date_ms(start), Some(start), &[]),
        Value::Checkbox { v } => (Some(if *v { 1.0 } else { 0.0 }), None, &[]),
        Value::Raw { text } => (None, Some(text), &[]),
        Value::Relation { .. } => (None, None, &[]),
    }
}

fn store_items(
    conn: &Connection,
    record_id: &str,
    property_id: &str,
    items: &[String],
) -> Result<(), CoreError> {
    for item in items {
        conn.prepare_cached(
            "INSERT INTO record_item (record_id, property_id, item) VALUES (?1, ?2, ?3)",
        )?
        .execute(params![record_id, property_id, item])?;
    }
    Ok(())
}

/// Writes the projection rows of one record's links (D-145).
pub(crate) fn store_links(
    conn: &Connection,
    record_id: &str,
    links: &[StoredLink],
) -> Result<(), CoreError> {
    conn.prepare_cached("DELETE FROM record_link WHERE from_record = ?1")?
        .execute([record_id])?;
    for link in links {
        conn.prepare_cached(
            "INSERT OR REPLACE INTO record_link (from_record, property_id, to_record, linked_at)
             VALUES (?1, ?2, ?3, ?4)",
        )?
        .execute(params![
            record_id,
            link.property_id,
            link.record_id,
            link.linked_at
        ])?;
    }
    Ok(())
}

/// Writes the projection rows of one record's values.
pub(crate) fn store(
    conn: &Connection,
    record_id: &str,
    values: &BTreeMap<String, Value>,
    properties: &HashMap<String, PropertyInfo>,
) -> Result<(), CoreError> {
    conn.prepare_cached("DELETE FROM record_value WHERE record_id = ?1")?
        .execute([record_id])?;
    conn.prepare_cached("DELETE FROM record_item WHERE record_id = ?1")?
        .execute([record_id])?;
    for (property_id, value) in values {
        let shown = shown_value(value, properties.get(property_id));
        let (num, txt, items) = sort_columns(&shown);
        store_items(conn, record_id, property_id, items)?;
        let json = serde_json::to_string(value)
            .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
        conn.prepare_cached(
            "INSERT INTO record_value (record_id, property_id, kind, num, txt, json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )?
        .execute(params![
            record_id,
            property_id,
            value.kind(),
            num,
            txt,
            json
        ])?;
    }
    Ok(())
}

/// After a property changed its type or options: the sort columns of its values follow, the
/// documents stay as they are. With `all` every value, otherwise only those stored in another type
/// (the others do not depend on the options).
pub(super) fn reproject(
    conn: &Connection,
    collection_id: &str,
    property_id: &str,
    property: &PropertyInfo,
    all: bool,
) -> Result<(), CoreError> {
    let stored: Vec<(String, String)> = conn
        .prepare(
            "SELECT v.record_id, v.json FROM record_value v
             JOIN record r ON r.id = v.record_id
             WHERE v.property_id = ?1 AND r.collection_id = ?2 AND (?3 OR v.kind <> ?4)",
        )?
        .query_map(
            params![property_id, collection_id, all, property.kind],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?
        .collect::<Result<_, _>>()?;
    for (record_id, json) in stored {
        let Ok(value) = serde_json::from_str::<Value>(&json) else {
            continue;
        };
        let shown = shown_value(&value, Some(property));
        let (num, txt, items) = sort_columns(&shown);
        conn.prepare_cached(
            "UPDATE record_value SET num = ?1, txt = ?2 WHERE record_id = ?3 AND property_id = ?4",
        )?
        .execute(params![num, txt, record_id, property_id])?;
        conn.prepare_cached("DELETE FROM record_item WHERE record_id = ?1 AND property_id = ?2")?
            .execute([&record_id, property_id])?;
        store_items(conn, &record_id, property_id, items)?;
    }
    Ok(())
}

/// A number written as text: "12,5", "-3", "1.5" (spaces allowed); `None` for anything else.
pub(super) fn parse_number(text: &str) -> Option<f64> {
    let cleaned: String = text
        .trim()
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| if c == ',' { '.' } else { c })
        .collect();
    let valid = !cleaned.is_empty()
        && cleaned
            .chars()
            .enumerate()
            .all(|(at, c)| c.is_ascii_digit() || c == '.' || (at == 0 && (c == '-' || c == '+')))
        && cleaned.matches('.').count() <= 1;
    if !valid {
        return None;
    }
    cleaned
        .parse::<f64>()
        .ok()
        .filter(|number| number.is_finite())
}

/// A date written as text: "2026-10-28" or "28.10.2026"; `None` for anything else.
pub(super) fn parse_date(text: &str) -> Option<String> {
    let text = text.trim();
    if text.len() == 10 && date_ms(text).is_some() && text.as_bytes().get(4) == Some(&b'-') {
        return Some(text.to_owned());
    }
    let mut parts = text.split('.');
    let (day, month, year): (u32, u32, u32) = (
        parts.next()?.trim().parse().ok()?,
        parts.next()?.trim().parse().ok()?,
        parts.next()?.trim().parse().ok()?,
    );
    if parts.next().is_some() || year < 1000 {
        return None;
    }
    let iso = format!("{year:04}-{month:02}-{day:02}");
    date_ms(&iso).map(|_| iso)
}

fn format_number(number: f64) -> String {
    if number.fract() == 0.0 && number.abs() < 1e15 {
        format!("{}", number as i64)
    } else {
        format!("{number}")
    }
}

/// The value as plain text (for a text column and for unconverted old values).
pub fn as_text(value: &Value, property: &PropertyInfo) -> String {
    match value {
        Value::Text { v }
        | Value::RichText { v, .. }
        | Value::Url { v }
        | Value::Email { v }
        | Value::Phone { v } => v.clone(),
        Value::Number { v } => format_number(*v),
        Value::Select { v } | Value::Status { v } => {
            property.option_name(v).unwrap_or(v).to_owned()
        }
        Value::MultiSelect { v } => v
            .iter()
            .map(|id| property.option_name(id).unwrap_or(id))
            .collect::<Vec<_>>()
            .join(", "),
        Value::Date { start, end, .. } => match end {
            Some(end) => format!("{start} – {end}"),
            None => start.clone(),
        },
        Value::Checkbox { v } => if *v { "✓" } else { "✗" }.to_owned(),
        Value::Raw { text } => text.clone(),
        Value::Relation { v } => v.join(", "),
    }
}

/// The stored value as the property shows it now (DB-33, docs/DATABASES.md §7). Values of another
/// type are converted where the meaning is clear; otherwise they come back as [`Value::Raw`].
/// `from` describes the property the value was written for (for option names).
pub fn shown(value: &Value, target: &PropertyInfo, from: &PropertyInfo) -> Value {
    if value.kind() == target.kind {
        return value.clone();
    }
    // Formatting is of no use to another type; it stays in the document.
    if let Value::RichText { v, .. } = value {
        let plain = Value::Text { v: v.clone() };
        return shown(&plain, target, from);
    }
    let raw = || Value::Raw {
        text: as_text(value, from),
    };
    let converted = match (target.kind.as_str(), value) {
        ("text", Value::Checkbox { .. }) => None,
        ("text", other) => Some(Value::Text {
            v: as_text(other, from),
        }),
        ("number", Value::Text { v }) => parse_number(v).map(|v| Value::Number { v }),
        ("number", Value::Checkbox { v }) => Some(Value::Number {
            v: if *v { 1.0 } else { 0.0 },
        }),
        ("select", Value::Text { v }) => target
            .option_named(v)
            .map(|id| Value::Select { v: id.to_owned() }),
        ("select", Value::MultiSelect { v }) => v.first().map(|id| Value::Select { v: id.clone() }),
        ("select", Value::Status { v }) => Some(Value::Select { v: v.clone() }),
        ("multiSelect", Value::Select { v } | Value::Status { v }) => {
            Some(Value::MultiSelect { v: vec![v.clone()] })
        }
        // Options stay what they are: a property keeps its options when its type changes.
        ("status", Value::Text { v }) => target
            .option_named(v)
            .map(|id| Value::Status { v: id.to_owned() }),
        ("status", Value::Select { v }) => Some(Value::Status { v: v.clone() }),
        ("status", Value::MultiSelect { v }) => v.first().map(|id| Value::Status { v: id.clone() }),
        // A checked box is done, an empty one not begun.
        ("status", Value::Checkbox { v }) => target
            .first_in(if *v { DONE } else { PHASES[0] })
            .map(|id| Value::Status { v: id.to_owned() }),
        ("checkbox", Value::Status { v }) => Some(Value::Checkbox {
            v: from.phase_of(v) == Some(DONE),
        }),
        // Still stored as a selection, but its option got a phase while the property was a status.
        ("checkbox", Value::Select { v }) if from.has_phase(v) => Some(Value::Checkbox {
            v: from.phase_of(v) == Some(DONE),
        }),
        ("multiSelect", Value::Text { v }) => v
            .split(',')
            .map(str::trim)
            .filter(|part| !part.is_empty())
            .map(|part| target.option_named(part).map(str::to_owned))
            .collect::<Option<Vec<_>>>()
            .map(|v| Value::MultiSelect { v }),
        ("date", Value::Text { v }) => parse_date(v).map(|start| Value::Date {
            start,
            end: None,
            tz: None,
        }),
        ("checkbox", Value::Number { v }) => Some(Value::Checkbox { v: *v != 0.0 }),
        ("checkbox", Value::Text { v }) => match v.trim().to_lowercase().as_str() {
            "true" | "1" | "ja" | "yes" | "x" | "✓" => Some(Value::Checkbox { v: true }),
            "false" | "0" | "nein" | "no" | "" | "✗" => Some(Value::Checkbox { v: false }),
            _ => None,
        },
        // Addresses and phone numbers come from texts that look like them, also from each other.
        ("url", source) => link_text(source)
            .and_then(plausible_url)
            .map(|v| Value::Url { v }),
        ("email", source) => link_text(source)
            .and_then(plausible_email)
            .map(|v| Value::Email { v }),
        ("phone", source) => link_text(source)
            .and_then(plausible_phone)
            .map(|v| Value::Phone { v }),
        _ => None,
    };
    converted.unwrap_or_else(raw)
}

/// The text of a value that can become an address or a phone number: a text or another kind of
/// link. Numbers are no phone numbers (a leading zero would be gone), options and dates no addresses.
fn link_text(value: &Value) -> Option<&str> {
    match value {
        Value::Text { v } | Value::Url { v } | Value::Email { v } | Value::Phone { v } => Some(v),
        _ => None,
    }
}

/// `text` without `prefix` in front, whatever the case of its letters.
fn without_prefix<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let head = text.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix)
        .then(|| &text[prefix.len()..])
}

/// A domain like "example.com": names of letters, digits and "-" between dots, ending in a name of
/// at least two letters (so "12.5" and "z.B." are none).
fn plausible_domain(domain: &str) -> bool {
    let names: Vec<&str> = domain.split('.').collect();
    names.len() >= 2
        && names
            .iter()
            .all(|name| !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || c == '-'))
        && names
            .last()
            .is_some_and(|last| last.chars().count() >= 2 && last.chars().all(char::is_alphabetic))
}

/// A web address as entered: with a scheme ("https://…", also "mailto:" and "tel:") or a domain
/// with an optional port and path ("example.com/page"). `None` for anything else, also for an
/// e-mail address without "mailto:".
pub(super) fn plausible_url(text: &str) -> Option<String> {
    let text = text.trim();
    if text.is_empty() || text.chars().any(char::is_whitespace) {
        return None;
    }
    let scheme_end = text.find(':').unwrap_or(0);
    let scheme = &text[..scheme_end];
    let rest = &text[scheme_end..];
    let named = scheme
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic())
        && scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'));
    let with_scheme = named
        && (rest
            .strip_prefix("://")
            .is_some_and(|after| !after.is_empty())
            || ((scheme.eq_ignore_ascii_case("mailto") || scheme.eq_ignore_ascii_case("tel"))
                && rest.len() > 1));
    if with_scheme {
        return Some(text.to_owned());
    }
    let host = text.split(['/', '?', '#']).next().unwrap_or(text);
    let host = match host.rsplit_once(':') {
        Some((name, port)) if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) => name,
        _ => host,
    };
    plausible_domain(host).then(|| text.to_owned())
}

/// An e-mail address like "name@example.com", also written "mailto:name@example.com"; it comes
/// back without "mailto:". Only the usual characters before the "@", so that the address stays one
/// address when it becomes a "mailto:" link.
pub(super) fn plausible_email(text: &str) -> Option<String> {
    let text = text.trim();
    let address = without_prefix(text, "mailto:").unwrap_or(text);
    let (local, domain) = address.split_once('@')?;
    let valid = !local.is_empty()
        && local
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '.' | '_' | '%' | '+' | '-' | '\''))
        && plausible_domain(domain);
    valid.then(|| address.to_owned())
}

/// A phone number as written: digits with spaces and the usual separators "-", "/", ".", "(" and
/// ")", "+" only in front (also inside a bracket), at least three digits; "tel:" in front is left
/// out. `None` for anything else.
pub(super) fn plausible_phone(text: &str) -> Option<String> {
    let text = text.trim();
    let number = without_prefix(text, "tel:").unwrap_or(text).trim();
    let mut before = None;
    let mut digits = 0;
    for c in number.chars() {
        match c {
            '0'..='9' => digits += 1,
            ' ' | '-' | '/' | '.' | '(' | ')' => {}
            '+' if before.is_none() || before == Some('(') => {}
            _ => return None,
        }
        before = Some(c);
    }
    (digits >= 3).then(|| number.to_owned())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    fn property(kind: &str, options: &[(&str, &str)]) -> PropertyInfo {
        PropertyInfo {
            kind: kind.into(),
            options: options
                .iter()
                .map(|(id, name)| OptionInfo {
                    id: (*id).into(),
                    name: (*name).into(),
                    deleted_at: None,
                    phase: None,
                })
                .collect(),
        }
    }

    fn text(v: &str) -> Value {
        Value::Text { v: v.into() }
    }

    #[test]
    fn dates_sort_by_days_since_1970() {
        assert_eq!(date_ms("1970-01-01"), Some(0.0));
        assert_eq!(date_ms("1970-01-02"), Some(86_400_000.0));
        assert_eq!(date_ms("2026-10-28"), Some(1_793_145_600_000.0));
        // The same moment, written in two time zones.
        assert_eq!(
            date_ms("2026-10-28T14:30:00+01:00"),
            Some(1_793_194_200_000.0)
        );
        assert_eq!(date_ms("2026-10-28T13:30:00Z"), Some(1_793_194_200_000.0));
        assert_eq!(date_ms("2026-13-01"), None);
        assert_eq!(date_ms("kein Datum"), None);
    }

    #[test]
    fn values_of_another_type_are_converted_where_the_meaning_is_clear() {
        let shop = property("select", &[("o1", "Markt"), ("o2", "Bäcker")]);
        let none = property("text", &[]);
        let number = property("number", &[]);
        assert_eq!(
            shown(&text("12,5"), &number, &none),
            Value::Number { v: 12.5 }
        );
        assert_eq!(
            shown(&text(" -3 "), &number, &none),
            Value::Number { v: -3.0 }
        );
        assert_eq!(
            shown(&text("zwölf"), &number, &none),
            Value::Raw {
                text: "zwölf".into()
            }
        );
        assert_eq!(shown(&Value::Number { v: 2.0 }, &none, &number), text("2"));
        assert_eq!(
            shown(&text("bäcker"), &shop, &none),
            Value::Select { v: "o2".into() }
        );
        assert_eq!(
            shown(&Value::Select { v: "o1".into() }, &none, &shop),
            text("Markt")
        );
        let tags = property("multiSelect", &[("o1", "Markt"), ("o2", "Bäcker")]);
        assert_eq!(
            shown(&text("Markt, Bäcker"), &tags, &none),
            Value::MultiSelect {
                v: vec!["o1".into(), "o2".into()]
            }
        );
        let date = property("date", &[]);
        assert_eq!(
            shown(&text("28.10.2026"), &date, &none),
            Value::Date {
                start: "2026-10-28".into(),
                end: None,
                tz: None
            }
        );
        let check = property("checkbox", &[]);
        assert_eq!(
            shown(&text("ja"), &check, &none),
            Value::Checkbox { v: true }
        );
        assert_eq!(
            shown(&Value::Checkbox { v: true }, &none, &check),
            Value::Raw { text: "✓".into() }
        );
    }

    #[test]
    fn texts_become_addresses_and_phone_numbers_where_they_look_like_them() {
        let none = property("text", &[]);
        let url = property("url", &[]);
        let email = property("email", &[]);
        let phone = property("phone", &[]);
        let raw = |text: &str| Value::Raw { text: text.into() };
        let web = |v: &str| Value::Url { v: v.into() };
        assert_eq!(
            shown(&text(" https://example.com/a?b=1 "), &url, &none),
            web("https://example.com/a?b=1")
        );
        assert_eq!(shown(&text("example.com"), &url, &none), web("example.com"));
        assert_eq!(
            shown(&text("www.müller.de:8080/seite"), &url, &none),
            web("www.müller.de:8080/seite")
        );
        assert_eq!(
            shown(&text("mailto:a@b.de"), &url, &none),
            web("mailto:a@b.de")
        );
        for no in [
            "12.5",
            "z.B.",
            "a b.de",
            "name@example.com",
            "javascript:alert(1)",
            "localhost",
        ] {
            assert_eq!(shown(&text(no), &url, &none), raw(no), "{no}");
        }
        let mail = |v: &str| Value::Email { v: v.into() };
        assert_eq!(
            shown(&text("Max.Muster+info@example.co.uk"), &email, &none),
            mail("Max.Muster+info@example.co.uk")
        );
        assert_eq!(shown(&text("MAILTO:a@b.de"), &email, &none), mail("a@b.de"));
        for no in [
            "a@b",
            "@b.de",
            "a@@b.de",
            "a b@c.de",
            "a@b.de?subject=x",
            "a,b@c.de",
        ] {
            assert_eq!(shown(&text(no), &email, &none), raw(no), "{no}");
        }
        let call = |v: &str| Value::Phone { v: v.into() };
        assert_eq!(
            shown(&text("+49 (0)30 123-45/67"), &phone, &none),
            call("+49 (0)30 123-45/67")
        );
        assert_eq!(shown(&text("tel:110"), &phone, &none), call("110"));
        assert_eq!(
            shown(&text("(+41) 44 123"), &phone, &none),
            call("(+41) 44 123")
        );
        for no in ["12", "030 123 Büro", "49+30", "1,5"] {
            assert_eq!(shown(&text(no), &phone, &none), raw(no), "{no}");
        }
        // Between the kinds of links by the same rules; numbers stay old values (leading zeros).
        assert_eq!(shown(&web("mailto:a@b.de"), &email, &url), mail("a@b.de"));
        assert_eq!(shown(&mail("a@b.de"), &url, &email), raw("a@b.de"));
        assert_eq!(
            shown(
                &Value::Number { v: 301_234.0 },
                &phone,
                &property("number", &[])
            ),
            raw("301234")
        );
        assert_eq!(shown(&call("030 1234"), &none, &phone), text("030 1234"));
    }

    fn status(options: &[(&str, &str, Option<&str>, bool)]) -> PropertyInfo {
        PropertyInfo {
            kind: "status".into(),
            options: options
                .iter()
                .map(|(id, name, phase, deleted)| OptionInfo {
                    id: (*id).into(),
                    name: (*name).into(),
                    deleted_at: deleted.then_some(1),
                    phase: phase.map(str::to_owned),
                })
                .collect(),
        }
    }

    #[test]
    fn status_values_keep_their_option_and_follow_its_phase() {
        let state = status(&[
            ("o1", "Offen", Some("todo"), false),
            ("o2", "Alt", Some("done"), true),
            ("o3", "Fertig", Some("done"), false),
            ("o4", "Geplant", Some("unbekannt"), false),
        ]);
        assert_eq!(state.options[3].phase_rank(), 0);
        let none = property("text", &[]);
        let fresh = |v: &str| Value::Status { v: v.into() };
        assert_eq!(shown(&text("fertig"), &state, &none), fresh("o3"));
        assert_eq!(
            shown(&text("weg"), &state, &none),
            Value::Raw { text: "weg".into() }
        );
        assert_eq!(shown(&fresh("o3"), &none, &state), text("Fertig"));
        // Between selection and status the option stays the same.
        let select = PropertyInfo {
            kind: "select".into(),
            options: state.options.clone(),
        };
        assert_eq!(
            shown(&Value::Select { v: "o1".into() }, &state, &select),
            fresh("o1")
        );
        assert_eq!(
            shown(&fresh("o4"), &select, &state),
            Value::Select { v: "o4".into() }
        );
        let tags = PropertyInfo {
            kind: "multiSelect".into(),
            options: state.options.clone(),
        };
        assert_eq!(
            shown(&fresh("o1"), &tags, &state),
            Value::MultiSelect {
                v: vec!["o1".into()]
            }
        );
        // Done is checked; a deleted option belongs to no phase.
        let check = property("checkbox", &[]);
        assert_eq!(
            shown(&fresh("o3"), &check, &state),
            Value::Checkbox { v: true }
        );
        assert_eq!(
            shown(&fresh("o2"), &check, &state),
            Value::Checkbox { v: false }
        );
        assert_eq!(
            shown(&Value::Checkbox { v: true }, &state, &check),
            fresh("o3")
        );
        assert_eq!(
            shown(&Value::Checkbox { v: false }, &state, &check),
            fresh("o1")
        );
        // A selection converts by phase only where its options have one.
        assert_eq!(
            shown(&Value::Select { v: "o3".into() }, &check, &select),
            Value::Checkbox { v: true }
        );
        let shop = property("select", &[("o3", "Markt")]);
        assert_eq!(
            shown(&Value::Select { v: "o3".into() }, &check, &shop),
            Value::Raw {
                text: "Markt".into()
            }
        );
        let empty = status(&[]);
        assert_eq!(
            shown(&Value::Checkbox { v: true }, &empty, &check),
            Value::Raw { text: "✓".into() }
        );
    }
}
