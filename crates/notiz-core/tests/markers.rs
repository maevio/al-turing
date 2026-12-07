//! Paragraph markers and check list items in the overview (M14-7, NAV-21, SR-10, DS-T44): only
//! blocks that exist, open before done, pages in the trash left out, the list follows changes and a
//! rebuild of the index brings it back; the search by marker keeps to the search filters (SR-07).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::crdt_text::{BLOCK_MARKERS, CHECKLIST, CONTENT_FRAGMENT};
use notiz_core::search_filter::{PageKind, SearchFilter};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment, XmlTextPrelim};
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, XmlElementPrelim};

mod common;

use common::{Tree, open, save_tree};

/// A block as the editor stores it: kind, text, and for a check list item whether it is ticked.
struct Block<'a> {
    id: &'a str,
    kind: &'a str,
    text: &'a str,
    checked: Option<bool>,
}

const fn paragraph<'a>(id: &'a str, text: &'a str) -> Block<'a> {
    Block {
        id,
        kind: "paragraph",
        text,
        checked: None,
    }
}

/// The blocks, and markers as the frontend writes them (block id → marker id → done time or null).
fn page_state(doc: &Doc, blocks: &[Block], markers: &[(&str, &str, Option<f64>)]) -> Vec<u8> {
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let assigned = doc.get_or_insert_map(BLOCK_MARKERS);
    let before = doc.transact().state_vector();
    {
        let mut txn = doc.transact_mut();
        let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
        for block in blocks {
            let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
            container.insert_attribute(&mut txn, "id", block.id);
            let content = container.push_back(&mut txn, XmlElementPrelim::empty(block.kind));
            if let Some(checked) = block.checked {
                content.insert_attribute(&mut txn, "checked", Any::Bool(checked));
            }
            content.push_back(&mut txn, XmlTextPrelim::new(block.text));
        }
        for (block, marker, done) in markers {
            let entry = match assigned.get(&txn, block) {
                Some(yrs::Out::YMap(entry)) => entry,
                _ => assigned.insert(&mut txn, *block, MapPrelim::default()),
            };
            let value = done.map_or(Any::Null, Any::from);
            entry.insert(&mut txn, *marker, value);
        }
    }
    doc.transact().encode_diff_v1(&before)
}

fn new_page(workspace: &Workspace, tree: &Tree, title: &str) -> String {
    let id = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(workspace, tree.set_title(&id, title));
    id
}

/// (title, block, marker, done) of every listed place, in list order.
fn listed(workspace: &Workspace) -> Vec<(String, String, String, Option<i64>)> {
    workspace
        .marker_places(1000)
        .unwrap()
        .places
        .into_iter()
        .map(|place| (place.title, place.block_id, place.marker_id, place.done_at))
        .collect()
}

#[test]
fn lists_markers_and_check_list_items_of_existing_blocks() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let plan = new_page(&workspace, &tree, "Plan");
    let doc = Doc::new();
    let state = page_state(
        &doc,
        &[
            paragraph("b1", "Rechnung bezahlen"),
            paragraph("b2", "Ohne Markierung"),
            Block {
                id: "b3",
                kind: "checkListItem",
                text: "Milch kaufen",
                checked: Some(false),
            },
            Block {
                id: "b4",
                kind: "checkListItem",
                text: "Brot",
                checked: Some(true),
            },
        ],
        &[
            ("b1", "todo", Some(1_794_000_000_000.0)),
            ("b1", "important", None),
            // A deleted block keeps its entry (for undo) but is not listed.
            ("gone", "important", None),
        ],
    );
    workspace.save_updates(&plan, vec![state]).unwrap();
    let trashed = new_page(&workspace, &tree, "Alt");
    let old = Doc::new();
    let old_state = page_state(&old, &[paragraph("t1", "Weg")], &[("t1", "idea", None)]);
    workspace.save_updates(&trashed, vec![old_state]).unwrap();
    save_tree(&workspace, tree.trash(&trashed));

    let places = workspace.marker_places(1000).unwrap().places;
    let found: Vec<(&str, &str, Option<i64>, &str)> = places
        .iter()
        .map(|place| {
            (
                place.block_id.as_str(),
                place.marker_id.as_str(),
                place.done_at,
                place.context.as_str(),
            )
        })
        .collect();
    // Open ones first, then in the order of the page.
    assert_eq!(
        found,
        vec![
            ("b1", "important", None, "Rechnung bezahlen"),
            ("b3", CHECKLIST, None, "Milch kaufen"),
            ("b1", "todo", Some(1_794_000_000_000), "Rechnung bezahlen"),
            ("b4", CHECKLIST, Some(0), "Brot"),
        ]
    );
    assert!(places.iter().all(|place| place.title == "Plan"));
    assert!(places[0].edited_at.is_some());
    workspace.close().unwrap();
}

#[test]
fn follows_changes_and_comes_back_after_a_rebuild() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let page = new_page(&workspace, &tree, "Notizen");
    let doc = Doc::new();
    let state = page_state(&doc, &[paragraph("b1", "Frage an Anna")], &[]);
    workspace.save_updates(&page, vec![state]).unwrap();
    assert!(listed(&workspace).is_empty());

    // Marked later: the list knows it at once (pending changes are indexed first).
    let change = page_state(&doc, &[], &[("b1", "question", None)]);
    workspace.save_updates(&page, vec![change]).unwrap();
    let expected = vec![(
        "Notizen".to_owned(),
        "b1".to_owned(),
        "question".to_owned(),
        None,
    )];
    assert_eq!(listed(&workspace), expected);

    // The projection can always be rebuilt from the documents (DS-09).
    workspace.rebuild_search_index();
    assert_eq!(listed(&workspace), expected);

    // Limited: the overview says that more exist.
    let overview = workspace.marker_places(0).unwrap();
    assert!(overview.places.is_empty() && overview.truncated);

    // Into the trash: gone from the list.
    save_tree(&workspace, tree.trash(&page));
    assert!(listed(&workspace).is_empty());
    workspace.close().unwrap();
}

#[test]
fn the_search_by_marker_keeps_to_a_filter() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let project = new_page(&workspace, &tree, "Projekt");
    let tasks = new_page(&workspace, &tree, "Aufgaben");
    save_tree(&workspace, tree.set_parent(&tasks, &project));
    let private = new_page(&workspace, &tree, "Privat");
    for (page, block) in [(&tasks, "b1"), (&private, "b2")] {
        let doc = Doc::new();
        let state = page_state(
            &doc,
            &[paragraph(block, "Anrufen")],
            &[(block, "important", None)],
        );
        workspace.save_updates(page, vec![state]).unwrap();
    }

    let titles = |filter: &SearchFilter| -> Vec<String> {
        workspace
            .marker_places_in(1000, filter)
            .unwrap()
            .places
            .into_iter()
            .map(|place| place.title)
            .collect()
    };
    let under = SearchFilter {
        under: Some(project),
        ..SearchFilter::default()
    };
    assert_eq!(titles(&under), vec!["Aufgaben"]);
    let canvases = SearchFilter {
        kind: Some(PageKind::Canvas),
        ..SearchFilter::default()
    };
    assert!(titles(&canvases).is_empty());
    // Ordered by the place in the tree: the page at the top first.
    assert_eq!(titles(&SearchFilter::default()), vec!["Privat", "Aufgaben"]);
    workspace.close().unwrap();
}
