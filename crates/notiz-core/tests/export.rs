//! Lossless export and re-import (roadmap M5-2, IO-15, DS-T18): an exported workspace imported into
//! an empty one gives the same pages, content, tree and attachments – and exporting it again gives
//! the same archive, byte for byte.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::Write;
use std::path::Path;
use std::time::Instant;

use notiz_core::crdt_text::{self, CONTENT_FRAGMENT};
use notiz_core::error::CoreError;
use notiz_core::export::{ArchiveReader, FORMAT_VERSION};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::text::YChange;
use yrs::types::xml::{Xml, XmlFragment, XmlOut};
use yrs::updates::decoder::Decode;
use yrs::{Doc, Map, ReadTxn, Text, Transact, Update};

mod common;

use common::{Tree, add_page, open, page_text, save_tree};

const PAGE_FIXTURE: &[u8] = include_bytes!("fixtures/page-v1.bin");

/// The page content in a canonical form: elements with sorted attributes, text runs with sorted
/// formatting, every value as stored (so `undefined` and `null` differ).
fn canonical(workspace: &Workspace, page: &str) -> String {
    canonical_state(&workspace.load_state(page).unwrap())
}

fn canonical_state(state: &[u8]) -> String {
    fn walk<T: yrs::ReadTxn>(txn: &T, parent: &impl XmlFragment, out: &mut String) {
        for child in parent.children(txn) {
            match child {
                XmlOut::Element(element) => {
                    let mut attributes: Vec<String> = element
                        .attributes(txn)
                        .map(|(name, value)| format!("{name}={value:?}"))
                        .collect();
                    attributes.sort();
                    out.push_str(&format!("<{} {}>", element.tag(), attributes.join(" ")));
                    walk(txn, &element, out);
                    out.push_str("</>");
                }
                XmlOut::Text(text) => {
                    for run in text.diff(txn, YChange::identity) {
                        let mut formats: Vec<String> = run
                            .attributes
                            .map(|attributes| {
                                attributes
                                    .iter()
                                    .map(|(name, value)| format!("{name}={value:?}"))
                                    .collect()
                            })
                            .unwrap_or_default();
                        formats.sort();
                        out.push_str(&format!("[{:?} {}]", run.insert, formats.join(" ")));
                    }
                }
                XmlOut::Fragment(_) => out.push_str("<fragment>"),
            }
        }
    }
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(state).unwrap())
        .unwrap();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    let txn = doc.transact();
    let mut out = String::new();
    walk(&txn, &fragment, &mut out);
    out
}

/// Attributes that are `undefined` are left out in the archive; for the editor that is the same.
fn without_undefined(canonical: &str) -> String {
    canonical
        .split(' ')
        .filter(|part| !part.ends_with("=Any(Undefined)") && !part.ends_with("=Any(Undefined)>"))
        .collect::<Vec<_>>()
        .join(" ")
}

/// A workspace with what matters: a nested tree, a page in the trash, a page written by the real
/// editor (formatting, link, page link, table, image), text outside the basic plane, an attachment.
fn sample(workspace: &Workspace) -> Vec<String> {
    let tree = Tree::new();
    let report = add_page(workspace, &tree, "Haushalt", "Übersicht");
    let fridge = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(workspace, tree.set_title(&fridge, "Kühlschrank 🧊"));
    save_tree(workspace, tree.set_parent(&fridge, &report));
    workspace
        .save_updates(&fridge, vec![PAGE_FIXTURE.to_vec()])
        .unwrap();
    let old = add_page(workspace, &tree, "Alt", "Längst erledigt");
    save_tree(workspace, tree.trash(&old));
    // Favorites are a field of the page (NAV-06), also on a page in the trash.
    save_tree(workspace, tree.set_favorite(&report, "a0"));
    save_tree(workspace, tree.set_favorite(&old, "a1"));
    // A page in the tree whose content document was never written, in the archive (NAV-27).
    let empty = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(workspace, tree.set_title(&empty, "Leer"));
    save_tree(workspace, tree.archive(&empty, 8_000));
    workspace
        .put_attachment(&[0, 1, 2, 3, 250, 251], "image/png", Some("Foto.png"))
        .unwrap();
    vec![report, fridge, old, empty]
}

fn export_bytes(workspace: &Workspace, path: &Path) -> Vec<u8> {
    workspace.export_archive(path).unwrap();
    std::fs::read(path).unwrap()
}

#[test]
fn ds_t18_export_import_export_is_byte_identical() {
    let (dir, original) = open();
    let pages = sample(&original);
    let first = dir.path().join("first.zip");
    let report = original.export_archive(&first).unwrap();
    assert_eq!((report.pages, report.attachments), (4, 1));
    // Deterministic: the same workspace gives the same bytes.
    assert_eq!(
        std::fs::read(&first).unwrap(),
        export_bytes(&original, &dir.path().join("again.zip"))
    );

    let (_other, imported) = open();
    let result = imported.import_archive(&first).unwrap();
    assert_eq!((result.pages, result.attachments), (4, 1));
    let second = export_bytes(&imported, &dir.path().join("second.zip"));
    assert_eq!(
        std::fs::read(&first).unwrap(),
        second,
        "round trip changed the archive"
    );

    // The same content, exactly as the editor wrote it, and the same attachment.
    for page in &pages[..3] {
        assert_eq!(
            canonical(&imported, page),
            without_undefined(&canonical(&original, page))
        );
    }
    let fridge = canonical(&imported, &pages[1]);
    // Marks are stored with their (empty) attributes: bold is `{}`.
    assert!(fridge.contains(r#"[Any(String("Dienstag")) bold=Map({})]"#));
    assert_eq!(
        crdt_text::page_content(&imported.load_state(&pages[1]).unwrap())
            .unwrap()
            .links
            .len(),
        2
    );
    // Page fields the core does not know itself, like the favorites' place, come along.
    let tree = yrs::Doc::new();
    {
        let state = imported.load_state(imported.workspace_doc_id()).unwrap();
        let mut txn = tree.transact_mut();
        txn.apply_update(yrs::Update::decode_v1(&state).unwrap())
            .unwrap();
    }
    let field = |id: &str, key: &str| {
        let txn = tree.transact();
        let pages = txn.get_map("pages").unwrap();
        match pages.get(&txn, id) {
            Some(yrs::Out::YMap(entry)) => entry.get(&txn, key).map(|v| v.to_string(&txn)),
            _ => None,
        }
    };
    assert_eq!(field(&pages[0], "favoriteKey").as_deref(), Some("a0"));
    assert_eq!(field(&pages[2], "favoriteKey").as_deref(), Some("a1"));
    assert_eq!(field(&pages[1], "favoriteKey"), None);
    // So does the archive's mark (NAV-27).
    assert_eq!(field(&pages[3], "archivedAt").as_deref(), Some("8000"));
    assert_eq!(field(&pages[0], "archivedAt"), None);
    let hash = notiz_core::attachments::sha256_hex(&[0, 1, 2, 3, 250, 251]);
    assert_eq!(
        imported.attachment(&hash).unwrap(),
        ("image/png".to_owned(), vec![0, 1, 2, 3, 250, 251])
    );
    original.close().unwrap();
    imported.close().unwrap();
}

#[test]
fn import_only_into_an_empty_workspace_and_leaves_it_unchanged() {
    let (dir, original) = open();
    sample(&original);
    let archive = dir.path().join("export.zip");
    original.export_archive(&archive).unwrap();

    let (_other, busy) = open();
    let mine = add_page(&busy, &Tree::new(), "Meins", "Bleibt");
    let before = busy.load_state(busy.workspace_doc_id()).unwrap();
    let error = busy.import_archive(&archive).unwrap_err();
    assert!(matches!(error, CoreError::Export(_)), "{error}");
    assert_eq!(busy.load_state(busy.workspace_doc_id()).unwrap(), before);
    assert!(canonical(&busy, &mine).contains("Bleibt"));
    original.close().unwrap();
    busy.close().unwrap();
}

/// Writes a copy of `source` with one entry replaced.
fn with_entry(source: &Path, target: &Path, name: &str, bytes: &[u8]) {
    let mut input = zip::ZipArchive::new(std::fs::File::open(source).unwrap()).unwrap();
    let mut output = zip::ZipWriter::new(std::fs::File::create(target).unwrap());
    for index in 0..input.len() {
        let entry = input.by_index(index).unwrap();
        let entry_name = entry.name().unwrap().to_string();
        let options = zip::write::SimpleFileOptions::default();
        output.start_file(&entry_name, options).unwrap();
        if entry_name == name {
            output.write_all(bytes).unwrap();
        } else {
            let mut entry = entry;
            std::io::copy(&mut entry, &mut output).unwrap();
        }
    }
    output.finish().unwrap();
}

#[test]
fn damaged_or_newer_archives_are_refused_before_anything_changes() {
    let (dir, original) = open();
    let pages = sample(&original);
    let archive = dir.path().join("export.zip");
    original.export_archive(&archive).unwrap();
    let manifest = String::from_utf8(
        ArchiveReader::open(&archive)
            .map(|reader| serde_json::to_vec(&reader.manifest).unwrap())
            .unwrap(),
    )
    .unwrap();

    let hash = notiz_core::attachments::sha256_hex(&[0, 1, 2, 3, 250, 251]);
    let cases = [
        (
            "bad-attachment.zip",
            format!("attachments/{hash}"),
            b"tampered".to_vec(),
        ),
        (
            "newer.zip",
            "manifest.json".into(),
            manifest
                .replace(
                    &format!("\"formatVersion\":{FORMAT_VERSION}"),
                    "\"formatVersion\":99",
                )
                .into_bytes(),
        ),
        (
            "bad-page.zip",
            format!("pages/{}.json", pages[0]),
            b"{\"id\": \"falsch\", \"content\": []}".to_vec(),
        ),
    ];
    let (_other, target) = open();
    let before = target.load_state(target.workspace_doc_id()).unwrap();
    for (file, entry, bytes) in cases {
        let broken = dir.path().join(file);
        with_entry(&archive, &broken, &entry, &bytes);
        let error = target.import_archive(&broken).unwrap_err();
        assert!(matches!(error, CoreError::Export(_)), "{file}: {error}");
    }
    assert_eq!(
        target.load_state(target.workspace_doc_id()).unwrap(),
        before
    );
    assert!(
        target
            .import_archive(&dir.path().join("missing.zip"))
            .is_err()
    );
    original.close().unwrap();
    target.close().unwrap();
}

#[test]
fn imported_pages_are_found_by_the_search() {
    let (dir, original) = open();
    add_page(&original, &Tree::new(), "Rezepte", "Kürbissuppe mit Ingwer");
    let archive = dir.path().join("export.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();
    imported.flush_search_index();
    let hits = imported.search("kurbis", 10).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].title, "Rezepte");
    original.close().unwrap();
    imported.close().unwrap();
}

/// Not a regular test: prints how long a large page takes (`cargo test -- --ignored`).
#[test]
#[ignore = "benchmark"]
fn benchmark_large_page() {
    let (dir, original) = open();
    let tree = Tree::new();
    let page = add_page(&original, &tree, "Groß", "Anfang");
    let lines: Vec<Vec<u8>> = (0..3000)
        .map(|index| page_text(&format!("Absatz {index} mit etwas Text")))
        .collect();
    original.save_updates(&page, lines).unwrap();
    let archive = dir.path().join("large.zip");
    let started = Instant::now();
    let report = original.export_archive(&archive).unwrap();
    let export_ms = started.elapsed().as_millis();
    let (_other, imported) = open();
    let started = Instant::now();
    imported.import_archive(&archive).unwrap();
    println!(
        "3,001 blocks: export {export_ms} ms ({} KB), import {} ms",
        report.bytes / 1024,
        started.elapsed().as_millis()
    );
    original.close().unwrap();
    imported.close().unwrap();
}

/// Contract with the editor: the editor's page fixture after export and import, committed so that
/// src/features/editor/pageFixture.test.ts can check that the editor shows the same blocks. If the
/// import changes, regenerate with UPDATE_FIXTURES=1 cargo test -p notiz-core --test export.
#[test]
fn imported_editor_page_matches_the_committed_fixture() {
    let (dir, original) = open();
    let page = original.create_doc(DocKind::Page).unwrap();
    save_tree(&original, Tree::new().set_title(&page, "Fixture"));
    original
        .save_updates(&page, vec![PAGE_FIXTURE.to_vec()])
        .unwrap();
    let archive = dir.path().join("fixture.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();
    let state = imported.load_state(&page).unwrap();

    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/page-v1-imported.bin");
    if std::env::var("UPDATE_FIXTURES").is_ok() || !fixture.exists() {
        std::fs::write(&fixture, &state).unwrap();
    }
    assert_eq!(
        canonical_state(&std::fs::read(&fixture).unwrap()),
        canonical_state(&state)
    );
    original.close().unwrap();
    imported.close().unwrap();
}

/// The paragraph markers (M14-6, D-99) of a page and their definitions in the workspace document.
fn markers_state(doc: &Doc, root: &str, entries: &[(&str, &str, Option<f64>)]) -> Vec<u8> {
    let map = doc.get_or_insert_map(root);
    let before = doc.transact().state_vector();
    {
        let mut txn = doc.transact_mut();
        for (key, field, value) in entries {
            let entry = match map.get(&txn, key) {
                Some(yrs::Out::YMap(entry)) => entry,
                _ => map.insert(&mut txn, *key, yrs::MapPrelim::default()),
            };
            entry.insert(
                &mut txn,
                *field,
                value.map_or(yrs::Any::Null, yrs::Any::from),
            );
        }
    }
    doc.transact().encode_diff_v1(&before)
}

#[test]
fn ds_t43_paragraph_markers_and_their_definitions_survive_export_and_import() {
    let (dir, original) = open();
    let tree = Tree::new();
    let page = add_page(&original, &tree, "Plan", "Rechnung bezahlen");
    let page_doc = Doc::new();
    original
        .save_updates(
            &page,
            vec![markers_state(
                &page_doc,
                crdt_text::BLOCK_MARKERS,
                &[
                    ("b1", "todo", Some(1_794_000_000_000.0)),
                    ("b1", "m1", None),
                ],
            )],
        )
        .unwrap();
    // A definition in the workspace document, next to its pages.
    let tree_doc = Doc::new();
    {
        let state = original.load_state(original.workspace_doc_id()).unwrap();
        tree_doc
            .transact_mut()
            .apply_update(Update::decode_v1(&state).unwrap())
            .unwrap();
    }
    save_tree(
        &original,
        markers_state(&tree_doc, "markerDefs", &[("m1", "sortKey", Some(1.0))]),
    );

    let archive = dir.path().join("markers.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();

    let state = |workspace: &Workspace, id: &str| {
        let doc = Doc::new();
        let update = Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap();
        doc.transact_mut().apply_update(update).unwrap();
        doc
    };
    let read = |doc: &Doc, root: &str, key: &str, field: &str| {
        let txn = doc.transact();
        match txn.get_map(root).and_then(|map| map.get(&txn, key)) {
            Some(yrs::Out::YMap(entry)) => entry.get(&txn, field).map(|v| v.to_string(&txn)),
            _ => None,
        }
    };
    let page_copy = state(&imported, &page);
    assert_eq!(
        read(&page_copy, crdt_text::BLOCK_MARKERS, "b1", "todo").as_deref(),
        Some("1794000000000")
    );
    assert_eq!(
        read(&page_copy, crdt_text::BLOCK_MARKERS, "b1", "m1").as_deref(),
        Some("null")
    );
    let tree_copy = state(&imported, imported.workspace_doc_id());
    assert_eq!(
        read(&tree_copy, "markerDefs", "m1", "sortKey").as_deref(),
        Some("1")
    );
    // And exporting again gives the same archive.
    assert_eq!(
        std::fs::read(&archive).unwrap(),
        export_bytes(&imported, &dir.path().join("again.zip"))
    );
    original.close().unwrap();
    imported.close().unwrap();
}

/// Page tags (NAV-22, D-144): definitions in `tagDefs` (a deleted one too) and one entry per
/// assignment in `pageTags`, both maps of the workspace document.
#[test]
fn ds_t66_page_tags_survive_export_and_import() {
    let (dir, original) = open();
    let tree = Tree::new();
    let page = add_page(&original, &tree, "Reise", "Koffer packen");
    let tree_doc = Doc::new();
    {
        let state = original.load_state(original.workspace_doc_id()).unwrap();
        tree_doc
            .transact_mut()
            .apply_update(Update::decode_v1(&state).unwrap())
            .unwrap();
    }
    let before = tree_doc.transact().state_vector();
    {
        let defs = tree_doc.get_or_insert_map("tagDefs");
        let assigned = tree_doc.get_or_insert_map("pageTags");
        let mut txn = tree_doc.transact_mut();
        let entry = defs.insert(&mut txn, "tag-1", yrs::MapPrelim::default());
        entry.insert(&mut txn, "name", "Urlaub");
        entry.insert(&mut txn, "color", "blue");
        entry.insert(&mut txn, "createdAt", 1_794_000_000_000.0);
        let gone = defs.insert(&mut txn, "tag-2", yrs::MapPrelim::default());
        gone.insert(&mut txn, "name", "Alt");
        gone.insert(&mut txn, "deletedAt", 1_794_000_000_001.0);
        assigned.insert(&mut txn, format!("{page}:tag-1"), 1_794_000_000_002.0);
        assigned.insert(&mut txn, format!("{page}:tag-2"), 1_794_000_000_003.0);
    }
    save_tree(&original, tree_doc.transact().encode_diff_v1(&before));

    let archive = dir.path().join("tags.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();

    let copy = Doc::new();
    let state = imported.load_state(imported.workspace_doc_id()).unwrap();
    copy.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    {
        let txn = copy.transact();
        let text =
            |entry: &yrs::MapRef, field: &str| entry.get(&txn, field).map(|v| v.to_string(&txn));
        let defs = txn.get_map("tagDefs").unwrap();
        let Some(yrs::Out::YMap(entry)) = defs.get(&txn, "tag-1") else {
            panic!("the tag is missing after the import");
        };
        assert_eq!(text(&entry, "name").as_deref(), Some("Urlaub"));
        assert_eq!(text(&entry, "color").as_deref(), Some("blue"));
        let Some(yrs::Out::YMap(gone)) = defs.get(&txn, "tag-2") else {
            panic!("the deleted tag is missing after the import");
        };
        assert_eq!(text(&gone, "deletedAt").as_deref(), Some("1794000000001"));
        let assigned = txn.get_map("pageTags").unwrap();
        assert_eq!(assigned.len(&txn), 2);
        assert_eq!(
            assigned
                .get(&txn, &format!("{page}:tag-1"))
                .map(|v| v.to_string(&txn))
                .as_deref(),
            Some("1794000000002")
        );
    }
    // And exporting again gives the same archive.
    assert_eq!(
        std::fs::read(&archive).unwrap(),
        export_bytes(&imported, &dir.path().join("again.zip"))
    );
    original.close().unwrap();
    imported.close().unwrap();
}

/// Saved searches (SR-12, D-148): entries of the workspace map `savedSearches` (a deleted one too)
/// keep their name, input and filters through export and import.
#[test]
fn ds_t72_saved_searches_survive_export_and_import() {
    let (dir, original) = open();
    let tree = Tree::new();
    let page = add_page(&original, &tree, "Haushalt", "Kühlschrank reparieren");
    let tree_doc = Doc::new();
    {
        let state = original.load_state(original.workspace_doc_id()).unwrap();
        tree_doc
            .transact_mut()
            .apply_update(Update::decode_v1(&state).unwrap())
            .unwrap();
    }
    let before = tree_doc.transact().state_vector();
    {
        let searches = tree_doc.get_or_insert_map("savedSearches");
        let mut txn = tree_doc.transact_mut();
        let entry = searches.insert(&mut txn, "search-1", yrs::MapPrelim::default());
        entry.insert(&mut txn, "name", "Kühlschrank");
        entry.insert(&mut txn, "query", "kuehlschrank -keller tag:Haus");
        entry.insert(&mut txn, "place", page.as_str());
        entry.insert(&mut txn, "kind", "flow");
        entry.insert(&mut txn, "period", "changed:7");
        entry.insert(&mut txn, "tag", "all");
        entry.insert(&mut txn, "archived", true);
        entry.insert(&mut txn, "createdAt", 1_794_000_000_000.0);
        let gone = searches.insert(&mut txn, "search-2", yrs::MapPrelim::default());
        gone.insert(&mut txn, "name", "Alt");
        gone.insert(&mut txn, "deletedAt", 1_794_000_000_001.0);
    }
    save_tree(&original, tree_doc.transact().encode_diff_v1(&before));

    let archive = dir.path().join("searches.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();

    let copy = Doc::new();
    let state = imported.load_state(imported.workspace_doc_id()).unwrap();
    copy.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    {
        let txn = copy.transact();
        let text =
            |entry: &yrs::MapRef, field: &str| entry.get(&txn, field).map(|v| v.to_string(&txn));
        let searches = txn.get_map("savedSearches").unwrap();
        let Some(yrs::Out::YMap(entry)) = searches.get(&txn, "search-1") else {
            panic!("the saved search is missing after the import");
        };
        assert_eq!(text(&entry, "name").as_deref(), Some("Kühlschrank"));
        assert_eq!(
            text(&entry, "query").as_deref(),
            Some("kuehlschrank -keller tag:Haus")
        );
        assert_eq!(text(&entry, "place").as_deref(), Some(page.as_str()));
        assert_eq!(text(&entry, "kind").as_deref(), Some("flow"));
        assert_eq!(text(&entry, "period").as_deref(), Some("changed:7"));
        assert!(matches!(
            entry.get(&txn, "archived"),
            Some(yrs::Out::Any(yrs::Any::Bool(true)))
        ));
        let Some(yrs::Out::YMap(gone)) = searches.get(&txn, "search-2") else {
            panic!("the deleted saved search is missing after the import");
        };
        assert_eq!(text(&gone, "deletedAt").as_deref(), Some("1794000000001"));
    }
    // And exporting again gives the same archive.
    assert_eq!(
        std::fs::read(&archive).unwrap(),
        export_bytes(&imported, &dir.path().join("again.zip"))
    );
    original.close().unwrap();
    imported.close().unwrap();
}

#[test]
fn a_page_with_content_the_export_does_not_know_is_refused_not_cut_short() {
    let (dir, workspace) = open();
    let tree = Tree::new();
    let page = add_page(&workspace, &tree, "Fremd", "Text");
    // A second fragment next to the blocks: read as a map, its content would be lost.
    let doc = Doc::new();
    let other = doc.get_or_insert_xml_fragment("unbekannt");
    {
        let mut txn = doc.transact_mut();
        other.push_back(&mut txn, yrs::XmlElementPrelim::empty("paragraph"));
    }
    let update = doc
        .transact()
        .encode_state_as_update_v1(&yrs::StateVector::default());
    workspace.save_updates(&page, vec![update]).unwrap();
    let error = workspace
        .export_archive(&dir.path().join("fremd.zip"))
        .unwrap_err();
    assert!(error.to_string().contains("unknown content"), "{error}");
    assert!(!dir.path().join("fremd.zip").exists());
    workspace.close().unwrap();
}
