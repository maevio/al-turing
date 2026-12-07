//! Content of a page document as JSON and back (format: docs/EXPORT_FORMAT.md). The editor stores a
//! page as an XML tree in Yjs: elements with attributes (blocks, block containers, inline nodes like
//! page links) and text runs with formatting. Both directions keep everything, so exporting an
//! imported page gives the same JSON again.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use yrs::types::Attrs;
use yrs::types::text::YChange;
use yrs::types::xml::{Xml, XmlFragment, XmlOut, XmlTextPrelim};
use yrs::{Any, Out, ReadTxn, Text, TransactionMut, XmlElementPrelim};

use crate::error::CoreError;

/// One node of a page's content tree.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Node {
    /// A block, a block container or an inline node such as a page link.
    Element {
        element: String,
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        attributes: BTreeMap<String, Value>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        children: Vec<Node>,
    },
    /// Text, split into runs of the same formatting.
    Text { text: Vec<Run> },
}

/// A piece of text with its formatting (e.g. `{"bold": true}`, `{"link": {"href": "…"}}`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Run {
    pub insert: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub attributes: BTreeMap<String, Value>,
}

fn unsupported(what: &str) -> CoreError {
    CoreError::Export(format!("unsupported content: {what}"))
}

/// A stored value as JSON. Whole numbers are written as integers; `undefined` inside lists and
/// objects becomes `null` (attributes and fields that are `undefined` are left out instead); bytes
/// become `{"$bytes": "<hex>"}` (never used by the editor).
pub fn any_to_json(any: &Any) -> Value {
    match any {
        Any::Null | Any::Undefined => Value::Null,
        Any::Bool(value) => Value::Bool(*value),
        Any::Number(yrs::any::Number::Int(value)) => Value::from(*value),
        Any::Number(yrs::any::Number::Float(value)) => {
            if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_991.0 {
                Value::from(*value as i64)
            } else {
                serde_json::Number::from_f64(*value).map_or(Value::Null, Value::Number)
            }
        }
        Any::String(value) => Value::String(value.to_string()),
        Any::Buffer(bytes) => {
            let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
            let mut object = Map::new();
            object.insert("$bytes".into(), Value::String(hex));
            Value::Object(object)
        }
        Any::Array(items) => Value::Array(items.iter().map(any_to_json).collect()),
        Any::Map(entries) => {
            // Sorted, whatever the map type of serde_json is: the same data gives the same bytes.
            let sorted: BTreeMap<&String, &Any> = entries.iter().collect();
            let mut object = Map::new();
            for (key, value) in sorted {
                object.insert(key.clone(), any_to_json(value));
            }
            Value::Object(object)
        }
    }
}

/// The inverse of [`any_to_json`].
pub fn json_to_any(value: &Value) -> Result<Any, CoreError> {
    Ok(match value {
        Value::Null => Any::Null,
        Value::Bool(value) => Any::Bool(*value),
        // Only small whole numbers as integers: larger ones would reach JavaScript as BigInt, and
        // a time like `createdAt` would then be no number there (D-76).
        Value::Number(number) => match number.as_i64().filter(|int| i32::try_from(*int).is_ok()) {
            Some(int) => Any::Number(yrs::any::Number::Int(int)),
            None => Any::Number(yrs::any::Number::Float(
                number
                    .as_f64()
                    .ok_or_else(|| unsupported("number out of range"))?,
            )),
        },
        Value::String(text) => Any::String(text.as_str().into()),
        Value::Array(items) => Any::Array(
            items
                .iter()
                .map(json_to_any)
                .collect::<Result<Vec<_>, _>>()?
                .into(),
        ),
        Value::Object(object) => {
            if let (1, Some(Value::String(hex))) = (object.len(), object.get("$bytes")) {
                return Ok(Any::Buffer(hex_to_bytes(hex)?.into()));
            }
            let mut entries = HashMap::with_capacity(object.len());
            for (key, value) in object {
                entries.insert(key.clone(), json_to_any(value)?);
            }
            Any::Map(Arc::new(entries))
        }
    })
}

fn hex_to_bytes(hex: &str) -> Result<Vec<u8>, CoreError> {
    if !hex.len().is_multiple_of(2) {
        return Err(unsupported("odd number of hex digits"));
    }
    (0..hex.len())
        .step_by(2)
        .map(|index| {
            hex.get(index..index + 2)
                .and_then(|pair| u8::from_str_radix(pair, 16).ok())
                .ok_or_else(|| unsupported("invalid hex digits"))
        })
        .collect()
}

/// A value from a shared type, as JSON; nested shared types are not part of the format.
pub fn out_to_json(out: &Out) -> Result<Value, CoreError> {
    match out {
        Out::Any(any) => Ok(any_to_json(any)),
        _ => Err(unsupported("nested shared type")),
    }
}

/// The content tree below `parent` (the page's XML fragment or an element).
pub fn read_children<T: ReadTxn>(
    txn: &T,
    parent: &impl XmlFragment,
) -> Result<Vec<Node>, CoreError> {
    let mut nodes = Vec::new();
    for child in parent.children(txn) {
        nodes.push(match child {
            XmlOut::Element(element) => {
                let mut attributes = BTreeMap::new();
                for (name, value) in element.attributes(txn) {
                    // JSON has no `undefined`; a missing attribute means the same to the editor.
                    if !matches!(value, Out::Any(Any::Undefined)) {
                        attributes.insert(name.to_owned(), out_to_json(&value)?);
                    }
                }
                Node::Element {
                    element: element.tag().to_string(),
                    attributes,
                    children: read_children(txn, &element)?,
                }
            }
            XmlOut::Text(text) => {
                let mut runs = Vec::new();
                for part in text.diff(txn, YChange::identity) {
                    let Out::Any(Any::String(insert)) = part.insert else {
                        return Err(unsupported("embedded object in text"));
                    };
                    let attributes = part
                        .attributes
                        .map(|attributes| {
                            attributes
                                .iter()
                                .filter(|(_, value)| !matches!(value, Any::Undefined))
                                .map(|(name, value)| (name.to_string(), any_to_json(value)))
                                .collect()
                        })
                        .unwrap_or_default();
                    runs.push(Run {
                        insert: insert.to_string(),
                        attributes,
                    });
                }
                Node::Text { text: runs }
            }
            XmlOut::Fragment(_) => return Err(unsupported("nested fragment")),
        });
    }
    Ok(nodes)
}

/// Builds the content tree at the end of `parent`.
pub fn write_children(
    txn: &mut TransactionMut,
    parent: &impl XmlFragment,
    nodes: &[Node],
) -> Result<(), CoreError> {
    for node in nodes {
        match node {
            Node::Element {
                element,
                attributes,
                children,
            } => {
                let created = parent.push_back(txn, XmlElementPrelim::empty(element.as_str()));
                for (name, value) in attributes {
                    created.insert_attribute(txn, name.as_str(), json_to_any(value)?);
                }
                write_children(txn, &created, children)?;
            }
            Node::Text { text } => {
                let whole: String = text.iter().map(|run| run.insert.as_str()).collect();
                let created = parent.push_back(txn, XmlTextPrelim::new(whole.as_str()));
                // Formatting goes on afterwards, run by run, so unformatted runs stay unformatted.
                // Positions count UTF-8 bytes, the documents' offset unit in the core.
                let mut start = 0u32;
                for run in text {
                    let length = u32::try_from(run.insert.len())
                        .map_err(|_| unsupported("text run too long"))?;
                    if !run.attributes.is_empty() {
                        let mut attributes = Attrs::new();
                        for (name, value) in &run.attributes {
                            attributes.insert(name.as_str().into(), json_to_any(value)?);
                        }
                        created.format(txn, start, length, attributes);
                    }
                    start += length;
                }
            }
        }
    }
    Ok(())
}
