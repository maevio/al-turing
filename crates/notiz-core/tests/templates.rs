//! Templates (M16-2, D-108): a template is a page with `template: true`. It stays out of the page
//! projection and with it out of search, backlinks, recent edits and the Markdown export, but goes
//! along with the lossless export and comes back as a template, with its schedule (TPL-04, D-112).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{Tree, add_page, open, save_tree};
use notiz_core::collection::csv::CsvHeaders;
use notiz_core::crdt_text::CONTENT_FRAGMENT;
use notiz_core::export::MarkdownOptions;
use notiz_core::projection;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::types::xml::{Xml, XmlFragment, XmlTextPrelim};
use yrs::updates::decoder::Decode;
use yrs::{
    Any, Doc, GetString, Map, Out, ReadTxn, StateVector, Transact, Update, XmlElementPrelim,
};

/// A page with one paragraph that links to `target`, as the editor stores it.
fn page_linking_to(workspace: &Workspace, tree: &Tree, title: &str, target: &str) -> String {
    let doc = Doc::new();
    let fragment = doc.get_or_insert_xml_fragment(CONTENT_FRAGMENT);
    {
        let mut txn = doc.transact_mut();
        let group = fragment.push_back(&mut txn, XmlElementPrelim::empty("blockGroup"));
        let container = group.push_back(&mut txn, XmlElementPrelim::empty("blockContainer"));
        container.insert_attribute(&mut txn, "id", "b1");
        let paragraph = container.push_back(&mut txn, XmlElementPrelim::empty("paragraph"));
        paragraph.push_back(&mut txn, XmlTextPrelim::new("Siehe "));
        let link = paragraph.push_back(&mut txn, XmlElementPrelim::empty("pageRef"));
        link.insert_attribute(&mut txn, "pageId", target);
    }
    let id = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(workspace, tree.set_title(&id, title));
    let state = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    workspace.save_updates(&id, vec![state]).unwrap();
    id
}

fn options() -> MarkdownOptions {
    MarkdownOptions {
        root: None,
        untitled: "Ohne Titel".into(),
        attachments_folder: "Anhänge".into(),
        collection_headers: CsvHeaders {
            title: "Titel".into(),
            created: "Erstellt".into(),
            changed: "Geändert".into(),
        },
        done_tag: "erledigt".into(),
    }
}

#[test]
fn a_template_stays_out_of_search_backlinks_and_recent_edits() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let page = add_page(&workspace, &tree, "Gartenplan", "Tomaten und Bohnen");
    let template = add_page(&workspace, &tree, "Gartenvorlage", "Tomaten säen");
    let linking = page_linking_to(&workspace, &tree, "Wochenplan", &page);
    workspace.flush_search_index();
    // Indexed as a page first: becoming a template takes it out again.
    assert_eq!(workspace.search("tomaten", 10).unwrap().len(), 2);
    save_tree(&workspace, tree.make_template(&template));
    save_tree(&workspace, tree.make_template(&linking));
    workspace.flush_search_index();

    let hits = workspace.search("tomaten", 10).unwrap();
    let found: Vec<&str> = hits.iter().map(|hit| hit.page_id.as_str()).collect();
    assert_eq!(found, vec![page.as_str()]);
    assert!(workspace.search("gartenvorlage", 10).unwrap().is_empty());
    assert!(workspace.backlinks(&page).unwrap().links.is_empty());
    let recent = workspace.recently_edited(10).unwrap();
    assert!(
        recent
            .iter()
            .all(|edit| edit.page_id != template && edit.page_id != linking)
    );
    assert!(recent.iter().any(|edit| edit.page_id == page));
    workspace.close().unwrap();
}

#[test]
fn templates_go_along_with_the_lossless_export_but_not_into_markdown() {
    let (dir, original) = open();
    let tree = Tree::new();
    let page = add_page(&original, &tree, "Einkauf", "Milch");
    let template = add_page(&original, &tree, "Besprechung", "Tagesordnung");
    save_tree(&original, tree.make_template(&template));

    let markdown = dir.path().join("markdown.zip");
    let report = original.export_markdown(&markdown, &options()).unwrap();
    assert_eq!(report.pages, 1);
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&markdown).unwrap()).unwrap();
    let names: Vec<String> = (0..zip.len())
        .map(|index| zip.by_index(index).unwrap().name().unwrap().to_string())
        .collect();
    assert_eq!(names, vec!["Einkauf.md"]);

    let archive = dir.path().join("export.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();
    imported.flush_search_index();
    let reader = common::reader(&imported);
    let pages = projection::pages_of_workspace(&reader, imported.workspace_doc_id()).unwrap();
    let flags: Vec<(&str, bool)> = pages
        .iter()
        .map(|row| (row.id.as_str(), row.template))
        .collect();
    let mut expected = vec![(page.as_str(), false), (template.as_str(), true)];
    expected.sort();
    assert_eq!(flags, expected);
    // The content came along, and the template is still kept out of the search.
    assert!(imported.search("tagesordnung", 10).unwrap().is_empty());
    assert_eq!(imported.search("milch", 10).unwrap().len(), 1);
    let content = notiz_core::update_log::load_doc(&reader, &template).unwrap();
    let txn = content.transact();
    let text = txn
        .get_xml_fragment(CONTENT_FRAGMENT)
        .map(|fragment| fragment.get_string(&txn))
        .unwrap_or_default();
    assert!(text.contains("Tagesordnung"), "{text}");
    drop(txn);
    original.close().unwrap();
    imported.close().unwrap();
}

#[test]
fn schedules_of_templates_survive_export_and_import() {
    let (dir, original) = open();
    let tree = Tree::new();
    let template = add_page(&original, &tree, "Wochenplan", "Ziele");
    save_tree(&original, tree.make_template(&template));
    // Numbers as JavaScript writes them.
    let weekdays = Any::from(vec![Any::from(1.0_f64), Any::from(4.0_f64)]);
    save_tree(
        &original,
        tree.set_schedule(
            &template,
            vec![
                ("repeat", Any::from("week")),
                ("weekdays", weekdays.clone()),
                ("monthDay", Any::from(16.0_f64)),
                ("target", Any::from("page")),
                ("parentId", Any::Null),
                ("from", Any::from("2026-11-16")),
                ("lastDone", Any::from("2026-11-19")),
            ],
        ),
    );

    let archive = dir.path().join("export.zip");
    original.export_archive(&archive).unwrap();
    let (_other, imported) = open();
    imported.import_archive(&archive).unwrap();

    let tree_doc = Doc::new();
    let state = imported.load_state(imported.workspace_doc_id()).unwrap();
    tree_doc
        .transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let txn = tree_doc.transact();
    let Some(Out::YMap(entry)) = txn
        .get_map("schedules")
        .and_then(|schedules| schedules.get(&txn, &template))
    else {
        panic!("the schedule did not come along");
    };
    let field = |key: &str| match entry.get(&txn, key) {
        Some(Out::Any(value)) => value,
        other => panic!("{key}: {other:?}"),
    };
    assert_eq!(field("repeat"), Any::from("week"));
    assert_eq!(field("weekdays"), weekdays);
    assert_eq!(field("monthDay"), Any::from(16.0_f64));
    assert_eq!(field("target"), Any::from("page"));
    assert_eq!(field("parentId"), Any::Null);
    assert_eq!(field("from"), Any::from("2026-11-16"));
    assert_eq!(field("lastDone"), Any::from("2026-11-19"));
    drop(txn);
    original.close().unwrap();
    imported.close().unwrap();
}
