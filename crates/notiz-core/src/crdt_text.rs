//! Text and page links of a page document (D-10, ARCHITECTURE §2): what the editor wrote, read with
//! yrs, so the search index can be built in the core without the frontend. The structure is checked
//! against a fixture written by the real editor (tests/indexer.rs).

use std::collections::{BTreeSet, HashMap};

use yrs::types::text::YChange;
use yrs::types::xml::{Xml, XmlElementRef, XmlFragment, XmlOut};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, Number, Out, ReadTxn, Text, Transact, Update};

use crate::error::CoreError;

/// XML fragment with a page's content (frontend: `CONTENT_FRAGMENT` in features/editor/schema.ts).
pub const CONTENT_FRAGMENT: &str = "document-store";
/// Inline element of a page link and its attribute (frontend: features/editor/PageRef.tsx).
const PAGE_LINK: &str = "pageRef";
const PAGE_LINK_TARGET: &str = "pageId";
/// File block (MED-02, frontend: features/editor/AttachmentBlock.tsx): no text of its own, but its
/// name and caption make it findable.
const FILE_BLOCK: &str = "file";
/// Formula block and formula within text (ED-16, frontend: features/editor/MathBlock.tsx): their
/// LaTeX source makes them findable.
const FORMULA_BLOCK: &str = "math";
const FORMULA_INLINE: &str = "inlineMath";
const FORMULA_SOURCE: &str = "source";
/// Date within text (ED-25, frontend: features/editor/DateChip.tsx). It stores the day as
/// "2026-12-24"; the search finds it as the interface writes it by default ("24.12.2026").
pub(crate) const DATE_INLINE: &str = "date";
pub(crate) const DATE_DAY: &str = "day";
/// Image block (MED-01, frontend: features/editor/ImageBlock.tsx); its picture is the preview of a
/// record in the gallery (DB-22). Only stored images count, never addresses from the web.
const IMAGE_BLOCK: &str = "image";
const IMAGE_URL: &str = "url";
/// How a stored file is addressed in a document: `attachment:<sha256>`.
pub(crate) const ATTACHMENT_PREFIX: &str = "attachment:";
/// A block with its id (frontend: BlockNote's `blockContainer`).
const BLOCK: &str = "blockContainer";
const BLOCK_ID: &str = "id";
/// Stands around the target id of a page link in [`LinkPlace::context`] (the object replacement
/// character never comes from typed text).
pub const LINK_MARK: char = '\u{FFFC}';
/// Root map with a page's paragraph markers: block id → marker id → done time or null (M14-6,
/// D-99; frontend: features/markers/markers.ts).
pub const BLOCK_MARKERS: &str = "blockMarkers";
/// Stands for a check list item (ED-06) in [`MarkerPlace::marker`]: the overview lists open tasks
/// with the markers (NAV-21). Never a marker's own id (fixed words or UUIDs).
pub const CHECKLIST: &str = ":checklist";
const CHECKLIST_BLOCK: &str = "checkListItem";

#[derive(Debug, Default, PartialEq, Eq)]
pub struct PageContent {
    /// Plain text without formatting, one line per block (and per table cell).
    pub text: String,
    /// Pages this page links to.
    pub links: BTreeSet<String>,
    /// Where each link stands, for backlinks (NAV-16).
    pub places: Vec<LinkPlace>,
    /// Paragraph markers and check list items of blocks that exist, in document order (NAV-21).
    pub markers: Vec<MarkerPlace>,
    /// The hash of the first stored image in reading order (DB-22).
    pub first_image: Option<String>,
}

/// A marker on a block, or a check list item, with the block's text line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkerPlace {
    pub block: String,
    /// The marker's id, or [`CHECKLIST`].
    pub marker: String,
    /// When it was ticked off (ms since 1970); `None` while open; `Some(0)` for a check list item
    /// that is done (the document does not say when).
    pub done_at: Option<i64>,
    /// The block's text line, page links marked as in [`LinkPlace::context`].
    pub context: String,
    /// Position of the block in the page.
    pub order: i64,
}

/// A page link with the block it stands in and that block's text line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkPlace {
    pub target: String,
    /// Id of the innermost block around the link; empty if it stands outside any block.
    pub block: String,
    /// The line with the link. Page links in it stand as [`LINK_MARK`], target id, [`LINK_MARK`],
    /// so whoever shows it can put in the current titles.
    pub context: String,
}

/// What [`collect`] gathers from a fragment.
#[derive(Debug, Default)]
pub(crate) struct Collected {
    pub lines: Vec<String>,
    pub links: BTreeSet<String>,
    pub places: Vec<LinkPlace>,
    /// Every block in document order, with its first text line and, for a check list item,
    /// whether it is ticked.
    pub blocks: Vec<BlockLine>,
    pub first_image: Option<String>,
}

#[derive(Debug, Default)]
pub(crate) struct BlockLine {
    pub id: String,
    pub context: String,
    pub checked: Option<bool>,
}

impl Collected {
    /// The block entry for `id` that is being collected (the newest one with that id).
    fn block_mut(&mut self, id: &str) -> Option<&mut BlockLine> {
        if id.is_empty() {
            return None;
        }
        self.blocks.iter_mut().rev().find(|line| line.id == id)
    }
}

/// Reads a page document's state (one Yjs update, as stored).
pub fn page_content(state: &[u8]) -> Result<PageContent, CoreError> {
    let doc = Doc::new();
    {
        let update = Update::decode_v1(state)
            .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
        let mut txn = doc.transact_mut();
        txn.apply_update(update)
            .map_err(|error| CoreError::InvalidUpdate(error.to_string()))?;
    }
    Ok(content_of(&doc))
}

/// Text and links of a page document already loaded.
pub fn content_of(doc: &Doc) -> PageContent {
    let txn = doc.transact();
    let mut found = Collected::default();
    if let Some(fragment) = txn.get_xml_fragment(CONTENT_FRAGMENT) {
        collect(&txn, &fragment, &mut found, "");
    }
    let markers = markers_of(&txn, &found.blocks);
    PageContent {
        text: found.lines.join("\n"),
        links: found.links,
        places: found.places,
        markers,
        first_image: found.first_image,
    }
}

/// The markers of the blocks that exist (a deleted block keeps its entry for undo, D-99) and the
/// check list items, in document order.
fn markers_of<T: ReadTxn>(txn: &T, blocks: &[BlockLine]) -> Vec<MarkerPlace> {
    let at: HashMap<&str, (usize, &BlockLine)> = blocks
        .iter()
        .enumerate()
        .map(|(order, line)| (line.id.as_str(), (order, line)))
        .collect();
    let mut found = Vec::new();
    for (order, line) in blocks.iter().enumerate() {
        if let Some(checked) = line.checked {
            found.push(MarkerPlace {
                block: line.id.clone(),
                marker: CHECKLIST.to_owned(),
                done_at: checked.then_some(0),
                context: line.context.clone(),
                order: order as i64,
            });
        }
    }
    if let Some(assigned) = txn.get_map(BLOCK_MARKERS) {
        for (block, value) in assigned.iter(txn) {
            let (Some((order, line)), Out::YMap(markers)) = (at.get(block), value) else {
                continue;
            };
            for (marker, done) in markers.iter(txn) {
                // Small numbers arrive as integers, times (milliseconds) as floats.
                let done_at = match done {
                    Out::Any(Any::Number(Number::Int(time))) => Some(time),
                    Out::Any(Any::Number(Number::Float(time))) => Some(time as i64),
                    _ => None,
                };
                found.push(MarkerPlace {
                    block: line.id.clone(),
                    marker: marker.to_owned(),
                    done_at,
                    context: line.context.clone(),
                    order: *order as i64,
                });
            }
        }
    }
    found.sort_by(|a, b| (a.order, &a.marker).cmp(&(b.order, &b.marker)));
    found
}

/// The SHA-256 in a stored file's address `attachment:<sha256>`; `None` for any other address, so
/// that nothing else is ever taken for a stored file (a picture from the web, or a broken value).
pub(crate) fn attachment_hash(url: &str) -> Option<&str> {
    url.strip_prefix(ATTACHMENT_PREFIX)
        .filter(|hash| hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

/// Year, month and day of a stored day ("2026-12-24"), if it is one: "2026-02-30" is none.
pub(crate) fn stored_day(key: &str) -> Option<(u32, u32, u32)> {
    let mut parts = key.split('-');
    let (year, month, day) = (parts.next()?, parts.next()?, parts.next()?);
    let digits = |part: &str, length: usize| {
        part.len() == length && part.bytes().all(|byte| byte.is_ascii_digit())
    };
    if parts.next().is_some() || !digits(year, 4) || !digits(month, 2) || !digits(day, 2) {
        return None;
    }
    let (year, month, day): (u32, u32, u32) =
        (year.parse().ok()?, month.parse().ok()?, day.parse().ok()?);
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    (year >= 1000 && (1..=days).contains(&day)).then_some((year, month, day))
}

/// The hash of the picture of an image block; `None` for an address from the web.
fn stored_image<T: ReadTxn>(txn: &T, image: &XmlElementRef) -> Option<String> {
    match image.get_attribute(txn, IMAGE_URL) {
        Some(Out::Any(Any::String(url))) => attachment_hash(&url).map(str::to_owned),
        _ => None,
    }
}

/// The first stored image of a page document in reading order (DB-22), without reading its text.
pub fn first_image(doc: &Doc) -> Option<String> {
    let txn = doc.transact();
    let fragment = txn.get_xml_fragment(CONTENT_FRAGMENT)?;
    find_image(&txn, &fragment)
}

fn find_image<T: ReadTxn>(txn: &T, element: &impl XmlFragment) -> Option<String> {
    element.children(txn).find_map(|child| match child {
        XmlOut::Element(inner) if inner.tag().as_ref() == IMAGE_BLOCK => {
            stored_image(txn, &inner).or_else(|| find_image(txn, &inner))
        }
        XmlOut::Element(inner) => find_image(txn, &inner),
        XmlOut::Fragment(inner) => find_image(txn, &inner),
        XmlOut::Text(_) => None,
    })
}

/// An element with text or page links directly inside is one line; other elements (block
/// containers, lists, tables) only hold further elements. `block` is the id of the block around.
pub(crate) fn collect<T: ReadTxn>(
    txn: &T,
    element: &impl XmlFragment,
    found: &mut Collected,
    block: &str,
) {
    let mut line = String::new();
    // The line again, with the page links in it marked (for backlinks).
    let mut context = String::new();
    let mut targets = Vec::new();
    for child in element.children(txn) {
        match child {
            XmlOut::Text(text) => {
                // The diff carries the plain characters; get_string would add formatting tags.
                for part in text.diff(txn, YChange::identity) {
                    if let Out::Any(Any::String(characters)) = part.insert {
                        line.push_str(&characters);
                        context.push_str(&characters);
                    }
                }
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == PAGE_LINK => {
                if let Some(Out::Any(Any::String(target))) =
                    inner.get_attribute(txn, PAGE_LINK_TARGET)
                {
                    found.links.insert(target.to_string());
                    context.push(LINK_MARK);
                    context.push_str(&target);
                    context.push(LINK_MARK);
                    targets.push(target.to_string());
                }
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == BLOCK => {
                let id = match inner.get_attribute(txn, BLOCK_ID) {
                    Some(Out::Any(Any::String(id))) => id.to_string(),
                    _ => block.to_owned(),
                };
                if !id.is_empty() {
                    found.blocks.push(BlockLine {
                        id: id.clone(),
                        ..BlockLine::default()
                    });
                }
                collect(txn, &inner, found, &id);
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == CHECKLIST_BLOCK => {
                // The editor keeps the attribute as a boolean; older states may hold it as text.
                let checked = matches!(
                    inner.get_attribute(txn, "checked"),
                    Some(Out::Any(Any::Bool(true)))
                ) || matches!(
                    inner.get_attribute(txn, "checked"),
                    Some(Out::Any(Any::String(value))) if value.as_ref() == "true"
                );
                if let Some(line) = found.block_mut(block) {
                    line.checked = Some(checked);
                }
                collect(txn, &inner, found, block);
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == DATE_INLINE => {
                if let Some(Out::Any(Any::String(key))) = inner.get_attribute(txn, DATE_DAY)
                    && let Some((year, month, day)) = stored_day(&key)
                {
                    let shown = format!("{day:02}.{month:02}.{year}");
                    line.push_str(&shown);
                    context.push_str(&shown);
                }
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == FORMULA_INLINE => {
                if let Some(Out::Any(Any::String(source))) =
                    inner.get_attribute(txn, FORMULA_SOURCE)
                {
                    line.push_str(&source);
                    context.push_str(&source);
                }
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == FORMULA_BLOCK => {
                if let Some(Out::Any(Any::String(source))) =
                    inner.get_attribute(txn, FORMULA_SOURCE)
                    && !source.trim().is_empty()
                {
                    found.lines.push(source.trim().to_owned());
                }
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == IMAGE_BLOCK => {
                if found.first_image.is_none() {
                    found.first_image = stored_image(txn, &inner);
                }
                // Anything inside is read as for any other element.
                collect(txn, &inner, found, block);
            }
            XmlOut::Element(inner) if inner.tag().as_ref() == FILE_BLOCK => {
                for key in ["name", "caption"] {
                    if let Some(Out::Any(Any::String(value))) = inner.get_attribute(txn, key)
                        && !value.trim().is_empty()
                    {
                        found.lines.push(value.trim().to_owned());
                    }
                }
            }
            XmlOut::Element(inner) => collect(txn, &inner, found, block),
            XmlOut::Fragment(inner) => collect(txn, &inner, found, block),
        }
    }
    let line = line.trim();
    if !line.is_empty() {
        found.lines.push(line.to_owned());
    }
    let context = context.trim();
    if !context.is_empty()
        && let Some(entry) = found.block_mut(block)
        && entry.context.is_empty()
    {
        entry.context = context.to_owned();
    }
    for target in targets {
        // A block linking twice to the same page counts once.
        let place = LinkPlace {
            target,
            block: block.to_owned(),
            context: context.to_owned(),
        };
        if !found.places.contains(&place) {
            found.places.push(place);
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use yrs::XmlElementPrelim;

    use super::*;

    #[test]
    fn a_file_block_is_found_by_its_name_and_caption() {
        let doc = Doc::new();
        let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        {
            let mut txn = doc.transact_mut();
            let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
            let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            let file = container.push_back(&mut txn, XmlElementPrelim::empty(FILE_BLOCK));
            file.insert_attribute(&mut txn, "name", "Rechnung März.pdf");
            file.insert_attribute(&mut txn, "url", "attachment:abc");
            file.insert_attribute(&mut txn, "caption", "Bezahlt");
        }
        let state = doc
            .transact()
            .encode_state_as_update_v1(&Default::default());
        let content = page_content(&state).unwrap();
        assert_eq!(content.text, "Rechnung März.pdf\nBezahlt");
    }

    #[test]
    fn the_first_stored_image_is_the_picture_of_a_page() {
        let doc = Doc::new();
        let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        assert_eq!(first_image(&doc), None);
        {
            let mut txn = doc.transact_mut();
            let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
            // An address from the web is never loaded: no picture, nor a broken address. Nested
            // blocks count in order.
            let first = format!("attachment:{}", "1".repeat(64));
            for url in [
                "https://example.com/a.png",
                "attachment:",
                "attachment:abc",
                first.as_str(),
            ] {
                let container =
                    group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
                let image = container.push_back(&mut txn, XmlElementPrelim::empty(IMAGE_BLOCK));
                image.insert_attribute(&mut txn, IMAGE_URL, url);
            }
            let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            let image = container.push_back(&mut txn, XmlElementPrelim::empty(IMAGE_BLOCK));
            let second = format!("attachment:{}", "2".repeat(64));
            image.insert_attribute(&mut txn, IMAGE_URL, second.as_str());
        }
        let first = "1".repeat(64);
        assert_eq!(first_image(&doc), Some(first.clone()));
        assert_eq!(content_of(&doc).first_image, Some(first));
    }

    #[test]
    fn formulas_are_found_by_their_source() {
        use yrs::{XmlTextPrelim, types::xml::XmlElementRef};
        let doc = Doc::new();
        let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        {
            let mut txn = doc.transact_mut();
            let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
            let first = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            let block = first.push_back(&mut txn, XmlElementPrelim::empty(FORMULA_BLOCK));
            block.insert_attribute(&mut txn, FORMULA_SOURCE, " E = mc^2 ");
            let second = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            let paragraph: XmlElementRef =
                second.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
            paragraph.push_back(&mut txn, XmlTextPrelim::new("Fläche "));
            let inline = paragraph.push_back(&mut txn, XmlElementPrelim::empty(FORMULA_INLINE));
            inline.insert_attribute(&mut txn, FORMULA_SOURCE, "\\pi r^2");
            paragraph.push_back(&mut txn, XmlTextPrelim::new(" eines Kreises"));
        }
        let state = doc
            .transact()
            .encode_state_as_update_v1(&Default::default());
        let content = page_content(&state).unwrap();
        assert_eq!(content.text, "E = mc^2\nFläche \\pi r^2 eines Kreises");
    }

    #[test]
    fn dates_are_found_as_the_interface_writes_them() {
        use yrs::{XmlTextPrelim, types::xml::XmlElementRef};
        let doc = Doc::new();
        let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
        {
            let mut txn = doc.transact_mut();
            let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
            let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            let paragraph: XmlElementRef =
                container.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
            paragraph.push_back(&mut txn, XmlTextPrelim::new("Abgabe am "));
            let date = paragraph.push_back(&mut txn, XmlElementPrelim::empty(DATE_INLINE));
            date.insert_attribute(&mut txn, DATE_DAY, "2026-12-04");
            paragraph.push_back(&mut txn, XmlTextPrelim::new(" oder "));
            let broken = paragraph.push_back(&mut txn, XmlElementPrelim::empty(DATE_INLINE));
            broken.insert_attribute(&mut txn, DATE_DAY, "2026-02-30");
            paragraph.push_back(&mut txn, XmlTextPrelim::new("später"));
        }
        let state = doc
            .transact()
            .encode_state_as_update_v1(&Default::default());
        let content = page_content(&state).unwrap();
        assert_eq!(content.text, "Abgabe am 04.12.2026 oder später");
    }

    #[test]
    fn only_days_that_exist_are_stored_days() {
        assert_eq!(stored_day("2026-12-24"), Some((2026, 12, 24)));
        assert_eq!(stored_day("2028-02-29"), Some((2028, 2, 29)));
        for key in [
            "2026-02-29",
            "2100-02-29",
            "2026-13-01",
            "2026-00-10",
            "2026-1-5",
            "0999-01-01",
            "24.12.2026",
            "2026-12-24T10:00",
            "",
        ] {
            assert_eq!(stored_day(key), None, "{key}");
        }
    }
}
