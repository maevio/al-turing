//! Canvas documents in the core (roadmap M8-3, D-79, DS-T32): what is stored comes back after a
//! restart, the archive brings a canvas back byte for byte, and its texts are found and exported.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests)
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashMap;
use std::io::Read;
use std::time::Duration;

use notiz_core::canvas::{self, Piece};
use notiz_core::collection::csv::CsvHeaders;
use notiz_core::export::MarkdownOptions;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{XmlFragment, XmlTextPrelim};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, ReadTxn, Transact, Update, XmlElementPrelim};

mod common;

fn text(id: &str, words: &str, x: f64, y: f64, deleted: bool) -> (String, Any) {
    let fields = HashMap::from([
        ("id".to_owned(), Any::from(id)),
        ("type".to_owned(), Any::from("text")),
        ("originalText".to_owned(), Any::from(words)),
        ("text".to_owned(), Any::from(words)),
        ("x".to_owned(), Any::from(x)),
        ("y".to_owned(), Any::from(y)),
        ("isDeleted".to_owned(), Any::Bool(deleted)),
        ("updated".to_owned(), Any::from(1_762_000_000_000_f64)),
    ]);
    (id.to_owned(), Any::from(fields))
}

/// A canvas as the frontend stores it: texts, a container, a picture, a stroke with its points
/// apart, and a dotted background (D-110).
fn canvas_update() -> Vec<u8> {
    let doc = Doc::new();
    let elements = doc.get_or_insert_map(canvas::ELEMENTS);
    let points = doc.get_or_insert_map("points");
    let background = doc.get_or_insert_map("background");
    let mut txn = doc.transact_mut();
    background.insert(&mut txn, "pattern", "dots");
    background.insert(&mut txn, "spacing", 40.0_f64);
    for (id, value) in [
        text("t2", "unten rechts", 300.5, 200.0, false),
        text("t1", "oben Meisenknödel", 10.0, 5.25, false),
        text("t3", "unten links", 0.0, 200.0, false),
        text("t4", "Gelöschtes Wort", 0.0, 0.0, true),
    ] {
        elements.insert(&mut txn, id, value);
    }
    let stroke = HashMap::from([
        ("id".to_owned(), Any::from("s1")),
        ("type".to_owned(), Any::from("freedraw")),
        ("x".to_owned(), Any::from(1.5_f64)),
    ]);
    elements.insert(&mut txn, "s1", Any::from(stroke));
    let container = HashMap::from([
        ("type".to_owned(), Any::from("embeddable")),
        ("x".to_owned(), Any::from(0.0_f64)),
        ("y".to_owned(), Any::from(1.0_f64)),
    ]);
    elements.insert(&mut txn, "c1", Any::from(container));
    let picture = HashMap::from([
        ("type".to_owned(), Any::from("image")),
        (
            "fileId".to_owned(),
            Any::from(format!("attachment:{}", "a".repeat(64))),
        ),
        ("x".to_owned(), Any::from(0.0_f64)),
        ("y".to_owned(), Any::from(100.0_f64)),
    ]);
    elements.insert(&mut txn, "i1", Any::from(picture));
    let line = HashMap::from([
        (
            "points".to_owned(),
            Any::from(vec![
                Any::from(vec![Any::from(0.0_f64), Any::from(0.5_f64)]),
                Any::from(vec![Any::from(2.25_f64), Any::from(3.0_f64)]),
            ]),
        ),
        (
            "pressures".to_owned(),
            Any::from(vec![Any::from(0.25_f64), Any::from(0.75_f64)]),
        ),
    ]);
    points.insert(&mut txn, "s1", Any::from(line));
    drop(txn);
    let name = format!("{}c1", canvas::CONTAINER_PREFIX);
    let blocks = doc.get_or_insert_xml_fragment(name.as_str());
    let mut txn = doc.transact_mut();
    let group = blocks.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
    let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
    let paragraph = container.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
    paragraph.push_back(&mut txn, XmlTextPrelim::new("Im Container Rotkehlchen"));
    drop(txn);
    doc.transact()
        .encode_state_as_update_v1(&yrs::StateVector::default())
}

fn state_of(workspace: &Workspace, id: &str) -> Doc {
    let doc = Doc::new();
    let update = Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap();
    doc.transact_mut().apply_update(update).unwrap();
    doc
}

fn canvas_page(workspace: &Workspace) -> String {
    let tree = common::Tree::new();
    let id = workspace.create_doc(DocKind::Canvas).unwrap();
    workspace.save_updates(&id, vec![canvas_update()]).unwrap();
    common::save_tree(workspace, tree.set_title(&id, "Skizze"));
    id
}

#[test]
fn reads_what_is_on_it_in_reading_order_without_the_deleted() {
    let doc = Doc::new();
    let update = Update::decode_v1(&canvas_update()).unwrap();
    doc.transact_mut().apply_update(update).unwrap();
    assert_eq!(
        canvas::pieces_of(&doc),
        [
            Piece::Container(format!("{}c1", canvas::CONTAINER_PREFIX)),
            Piece::Text("oben Meisenknödel".into()),
            Piece::Image(format!("attachment:{}", "a".repeat(64))),
            Piece::Text("unten links".into()),
            Piece::Text("unten rechts".into()),
        ]
    );
    let content = canvas::content_of(&doc);
    assert_eq!(
        content.text,
        "Im Container Rotkehlchen\noben Meisenknödel\nunten links\nunten rechts"
    );
    assert!(canvas::pieces_of(&Doc::new()).is_empty());
}

#[test]
fn what_is_stored_comes_back_after_a_restart() {
    let (dir, workspace) = common::open();
    let id = canvas_page(&workspace);
    drop(workspace);
    let workspace = Workspace::open(&dir.path().join("ws"), &dir.path().join("journal")).unwrap();
    let doc = state_of(&workspace, &id);
    let elements = doc.get_or_insert_map(canvas::ELEMENTS);
    assert_eq!(elements.len(&doc.transact()), 7);
    assert!(canvas::content_of(&doc).text.contains("Rotkehlchen"));
}

#[test]
fn the_archive_brings_a_canvas_back_byte_for_byte() {
    let (dir, workspace) = common::open();
    let id = canvas_page(&workspace);
    let first = dir.path().join("eins.zip");
    workspace.export_archive(&first).unwrap();

    let (second_dir, imported) = common::open();
    imported.import_archive(&first).unwrap();
    let doc = state_of(&imported, &id);
    assert_eq!(canvas::pieces_of(&doc).len(), 5);
    assert!(canvas::content_of(&doc).text.contains("Rotkehlchen"));
    let background = doc.get_or_insert_map("background");
    let txn = doc.transact();
    assert_eq!(
        background
            .get(&txn, "pattern")
            .map(|value| value.to_string(&txn)),
        Some("dots".to_owned()),
        "the background comes along"
    );
    drop(txn);
    let second = second_dir.path().join("zwei.zip");
    imported.export_archive(&second).unwrap();

    let read = |path: &std::path::Path, name: &str| {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
        let mut text = String::new();
        zip.by_name(name)
            .unwrap()
            .read_to_string(&mut text)
            .unwrap();
        text
    };
    let name = format!("canvases/{id}.json");
    let exported = read(&first, &name);
    assert_eq!(exported, read(&second, &name));
    assert!(exported.contains("2.25"), "the points are part of it");
    assert!(exported.contains("Rotkehlchen"), "and the containers");
    assert!(exported.contains("\"background\""), "and the background");
    assert!(
        exported.contains("1762000000000"),
        "large numbers stay whole"
    );
    assert_eq!(
        read(&first, "manifest.json"),
        read(&second, "manifest.json")
    );
}

#[test]
fn its_texts_are_found_and_exported_as_markdown() {
    let (dir, workspace) = common::open();
    let id = canvas_page(&workspace);

    let started = std::time::Instant::now();
    let hits = loop {
        let hits = workspace.search("meisenknödel", 10).unwrap();
        if !hits.is_empty() || started.elapsed() > Duration::from_secs(10) {
            break hits;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    assert_eq!(
        hits.first().map(|hit| hit.page_id.as_str()),
        Some(id.as_str())
    );
    assert!(workspace.search("Gelöschtes", 10).unwrap().is_empty());

    let target = dir.path().join("md.zip");
    workspace
        .export_markdown(
            &target,
            &MarkdownOptions {
                root: None,
                untitled: "Ohne Titel".into(),
                attachments_folder: "Anhänge".into(),
                collection_headers: CsvHeaders {
                    title: "Titel".into(),
                    created: "Erstellt".into(),
                    changed: "Geändert".into(),
                },
                done_tag: "erledigt".into(),
            },
        )
        .unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&target).unwrap()).unwrap();
    let mut page = String::new();
    zip.by_name("Skizze.md")
        .unwrap()
        .read_to_string(&mut page)
        .unwrap();
    let (first, second, third) = (
        page.find("oben Meisenknödel").unwrap(),
        page.find("unten links").unwrap(),
        page.find("unten rechts").unwrap(),
    );
    assert!(first < second && second < third, "{page}");
    assert!(!page.contains("Gelöschtes"));
    assert!(page.find("Rotkehlchen").unwrap() < first, "{page}");
}

#[test]
fn a_rebuilt_index_finds_a_canvas_again() {
    let (_dir, workspace) = common::open();
    let id = canvas_page(&workspace);
    workspace.rebuild_search_index();
    let started = std::time::Instant::now();
    let hits = loop {
        let hits = workspace.search("Rotkehlchen", 10).unwrap();
        if !hits.is_empty() || started.elapsed() > Duration::from_secs(10) {
            break hits;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    assert_eq!(
        hits.first().map(|hit| hit.page_id.as_str()),
        Some(id.as_str())
    );
}

#[test]
fn a_picture_on_a_canvas_keeps_its_attachment_from_being_unused() {
    let (dir, workspace) = common::open();
    let _ = dir;
    let tree = common::Tree::new();
    let bytes = b"ein Bild".to_vec();
    let stored = workspace
        .put_attachment(&bytes, "image/png", Some("bild.png"))
        .unwrap();
    let id = workspace.create_doc(DocKind::Canvas).unwrap();
    let doc = Doc::new();
    let elements = doc.get_or_insert_map(canvas::ELEMENTS);
    let fields = HashMap::from([
        ("type".to_owned(), Any::from("image")),
        (
            "fileId".to_owned(),
            Any::from(format!("attachment:{}", stored.hash)),
        ),
    ]);
    let update = {
        let mut txn = doc.transact_mut();
        elements.insert(&mut txn, "i1", Any::from(fields));
        txn.encode_update_v1()
    };
    workspace.save_updates(&id, vec![update]).unwrap();
    common::save_tree(&workspace, tree.set_title(&id, "Bild"));
    let found = workspace.scan_attachments(None, 1_000).unwrap();
    assert_eq!(found.waiting + found.due, 0, "the picture counts as used");
}
