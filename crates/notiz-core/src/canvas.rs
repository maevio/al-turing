//! What the core reads from a canvas document (D-79, D-81; the frontend's `canvasDoc.ts` and
//! `containerContent.ts` write it): what stands on it, in reading order, for the search and the
//! Markdown export. Drawing is the frontend's business.

use std::cmp::Ordering;
use std::collections::HashMap;

use yrs::{Any, Doc, Map, Out, ReadTxn, Transact};

use crate::crdt_text::{self, PageContent};

/// Root map with one value per element, also the deleted ones.
pub const ELEMENTS: &str = "elements";
/// Root map with the points of each stroke.
pub const POINTS: &str = "points";
/// The blocks of the text container of element `<id>` are in the fragment `container:<id>`.
pub const CONTAINER_PREFIX: &str = "container:";

/// One thing on a canvas that means something outside of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Piece {
    Text(String),
    /// Name of the fragment holding the blocks of a text container.
    Container(String),
    /// Address of a picture (`attachment:<hash>`).
    Image(String),
}

fn number(fields: &HashMap<String, Any>, name: &str) -> f64 {
    match fields.get(name) {
        Some(Any::Number(value)) => value.as_f64().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn text_field<'a>(fields: &'a HashMap<String, Any>, name: &str) -> Option<&'a str> {
    match fields.get(name) {
        Some(Any::String(text)) => Some(text),
        _ => None,
    }
}

fn piece_of(id: &str, fields: &HashMap<String, Any>) -> Option<Piece> {
    match text_field(fields, "type")? {
        // `text` holds the line breaks of the layout, `originalText` what was typed.
        "text" => {
            let text = text_field(fields, "originalText").or(text_field(fields, "text"))?;
            (!text.trim().is_empty()).then(|| Piece::Text(text.to_owned()))
        }
        "embeddable" => Some(Piece::Container(format!("{CONTAINER_PREFIX}{id}"))),
        "image" => Some(Piece::Image(text_field(fields, "fileId")?.to_owned())),
        _ => None,
    }
}

/// What stands on a canvas as one reads it: from top to bottom, then from left to right.
pub fn pieces_of(doc: &Doc) -> Vec<Piece> {
    let txn = doc.transact();
    let Some(elements) = txn.get_map(ELEMENTS) else {
        return Vec::new();
    };
    let mut placed: Vec<(f64, f64, String, Piece)> = elements
        .iter(&txn)
        .filter_map(|(id, value)| {
            let Out::Any(Any::Map(fields)) = value else {
                return None;
            };
            if matches!(fields.get("isDeleted"), Some(Any::Bool(true))) {
                return None;
            }
            let piece = piece_of(id, &fields)?;
            Some((
                number(&fields, "y"),
                number(&fields, "x"),
                id.to_owned(),
                piece,
            ))
        })
        .collect();
    placed.sort_by(|a, b| {
        let by = |first: f64, second: f64| first.partial_cmp(&second).unwrap_or(Ordering::Equal);
        by(a.0, b.0)
            .then_with(|| by(a.1, b.1))
            .then_with(|| a.2.cmp(&b.2))
    });
    placed.into_iter().map(|(_, _, _, piece)| piece).collect()
}

/// The text of a canvas and the pages it links to, for the search.
pub fn content_of(doc: &Doc) -> PageContent {
    let mut found = crdt_text::Collected::default();
    for piece in pieces_of(doc) {
        match piece {
            Piece::Text(text) => found.lines.push(text),
            Piece::Container(name) => {
                let txn = doc.transact();
                if let Some(fragment) = txn.get_xml_fragment(name.as_str()) {
                    crdt_text::collect(&txn, &fragment, &mut found, "");
                }
            }
            Piece::Image(_) => {}
        }
    }
    PageContent {
        text: found.lines.join("\n"),
        links: found.links,
        places: found.places,
        // Text containers on a canvas show no markers (D-99); their check list items are not
        // listed in the overview either (yet).
        markers: Vec::new(),
        // A canvas is never a record: it has no card in a gallery.
        first_image: None,
    }
}
