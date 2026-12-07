//! Shared maps and texts of a document as JSON (format version 2, docs/EXPORT_FORMAT.md): what makes
//! up a collection and a record besides blocks. A nested map is `{"$map": {…}}`, a text with its
//! formatting `{"$text": [{"insert": "…", "attributes": {…}}, …]}`; everything else is its plain value.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use serde_json::{Map as JsonMap, Value};
use yrs::types::Attrs;
use yrs::types::text::YChange;
use yrs::{Map, MapPrelim, MapRef, Out, ReadTxn, Text, TextPrelim, TransactionMut};

use super::content::{any_to_json, json_to_any};
use crate::error::CoreError;

const MAP: &str = "$map";
const TEXT: &str = "$text";

fn unsupported(what: &str) -> CoreError {
    CoreError::Export(format!("unsupported content: {what}"))
}

/// The entries of a map, sorted: the same data gives the same bytes.
pub fn map_to_json<T: ReadTxn>(txn: &T, map: &MapRef) -> Result<Value, CoreError> {
    let sorted: BTreeMap<String, Out> = map
        .iter(txn)
        .map(|(key, value)| (key.to_owned(), value))
        .collect();
    let mut object = JsonMap::new();
    for (key, value) in sorted {
        object.insert(key, out_to_json(txn, &value)?);
    }
    Ok(Value::Object(object))
}

fn out_to_json<T: ReadTxn>(txn: &T, out: &Out) -> Result<Value, CoreError> {
    match out {
        Out::Any(any) => Ok(any_to_json(any)),
        Out::YMap(map) => {
            let mut object = JsonMap::new();
            object.insert(MAP.into(), map_to_json(txn, map)?);
            Ok(Value::Object(object))
        }
        Out::YText(text) => {
            let mut parts = Vec::new();
            for chunk in text.diff(txn, YChange::identity) {
                let Out::Any(any) = &chunk.insert else {
                    return Err(unsupported("embedded type in a text"));
                };
                let mut part = JsonMap::new();
                part.insert("insert".into(), any_to_json(any));
                if let Some(attributes) = &chunk.attributes
                    && !attributes.is_empty()
                {
                    let sorted: BTreeMap<String, Value> = attributes
                        .iter()
                        .map(|(key, value)| (key.to_string(), any_to_json(value)))
                        .collect();
                    part.insert(
                        "attributes".into(),
                        Value::Object(sorted.into_iter().collect()),
                    );
                }
                parts.push(Value::Object(part));
            }
            let mut object = JsonMap::new();
            object.insert(TEXT.into(), Value::Array(parts));
            Ok(Value::Object(object))
        }
        _ => Err(unsupported("shared type in a map")),
    }
}

/// The inverse of [`map_to_json`]: writes the entries into `map`.
pub fn json_to_map(txn: &mut TransactionMut, map: &MapRef, value: &Value) -> Result<(), CoreError> {
    let Value::Object(entries) = value else {
        return Err(unsupported("a map must be an object"));
    };
    for (key, entry) in entries {
        write_entry(txn, map, key, entry)?;
    }
    Ok(())
}

fn write_entry(
    txn: &mut TransactionMut,
    map: &MapRef,
    key: &str,
    value: &Value,
) -> Result<(), CoreError> {
    if let Value::Object(object) = value
        && object.len() == 1
    {
        if let Some(inner) = object.get(MAP) {
            let nested: MapRef = map.insert(txn, key, MapPrelim::default());
            return json_to_map(txn, &nested, inner);
        }
        if let Some(Value::Array(parts)) = object.get(TEXT) {
            // The whole text first, then its formatting: text inserted right after a formatted
            // stretch would otherwise take on its formatting.
            let whole: String = parts
                .iter()
                .filter_map(|part| part.get("insert").and_then(Value::as_str))
                .collect();
            let text = map.insert(txn, key, TextPrelim::new(whole.as_str()));
            let mut at = 0;
            for part in parts {
                let insert = part
                    .get("insert")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let length = insert.len() as u32;
                if let Some(Value::Object(entries)) = part.get("attributes") {
                    let mut attributes: Attrs = HashMap::with_capacity(entries.len());
                    for (name, entry) in entries {
                        attributes.insert(Arc::from(name.as_str()), json_to_any(entry)?);
                    }
                    text.format(txn, at, length, attributes);
                }
                at += length;
            }
            return Ok(());
        }
    }
    map.insert(txn, key, json_to_any(value)?);
    Ok(())
}
