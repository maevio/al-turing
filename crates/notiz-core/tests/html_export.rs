//! HTML export (IO-13, D-147): the layout of the Markdown export as a site – an overview at the
//! top, the way up and down on every page, collections as tables, attachments as files – with every
//! text escaped and no script.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io::Read;
use std::path::Path;

use notiz_core::collection::{PROPERTIES, Value as Cell};
use notiz_core::export::{self, HtmlOptions, MarkdownOptions, Node, Run};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use serde_json::{Value, json};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, Update};

mod common;

use common::{Tree, open, save_tree};

const PAGE_FIXTURE: &[u8] = include_bytes!("fixtures/page-v1.bin");
const IMAGE: &[u8] = &[0, 1, 2, 3, 250, 251];

fn options(root: Option<String>) -> HtmlOptions {
    HtmlOptions {
        files: MarkdownOptions {
            root,
            untitled: "Ohne Titel".into(),
            attachments_folder: "Anhänge".into(),
            collection_headers: notiz_core::collection::csv::CsvHeaders {
                title: "Titel".into(),
                created: "Erstellt".into(),
                changed: "Geändert".into(),
            },
            done_tag: "erledigt".into(),
        },
        language: "de".into(),
        title: "Mein Arbeitsbereich".into(),
        overview: "Übersicht".into(),
        subpages: "Unterseiten".into(),
    }
}

fn element(name: &str, attributes: Value, children: Vec<Node>) -> Node {
    Node::Element {
        element: name.into(),
        attributes: attributes
            .as_object()
            .map(|object| object.clone().into_iter().collect())
            .unwrap_or_default(),
        children,
    }
}

fn text(runs: &[(&str, Value)]) -> Node {
    Node::Text {
        text: runs
            .iter()
            .map(|(insert, marks)| Run {
                insert: (*insert).into(),
                attributes: marks
                    .as_object()
                    .map(|object| object.clone().into_iter().collect())
                    .unwrap_or_default(),
            })
            .collect(),
    }
}

fn block(id: &str, kind: &str, attributes: Value, inline: Vec<Node>, nested: Vec<Node>) -> Node {
    let mut children = vec![element(kind, attributes, inline)];
    if !nested.is_empty() {
        children.push(element("blockGroup", json!({}), nested));
    }
    element("blockContainer", json!({ "id": id }), children)
}

fn plain(value: &str) -> Vec<Node> {
    vec![text(&[(value, json!({}))])]
}

/// A link that must stay text, a list, a toggle, a page link, an image and a file.
fn list_page(image: &str, file: &str) -> Vec<Node> {
    let none = json!({});
    vec![element(
        "blockGroup",
        none.clone(),
        vec![
            block(
                "l-1",
                "paragraph",
                none.clone(),
                vec![text(&[
                    (
                        "Klick",
                        json!({ "link": { "href": "javascript:alert(1)" } }),
                    ),
                    (" oder ", none.clone()),
                    (
                        "Seite",
                        json!({ "link": { "href": "https://example.org/?a=1&b=2" } }),
                    ),
                ])],
                vec![],
            ),
            block(
                "l-2",
                "numberedListItem",
                none.clone(),
                plain("Erstens"),
                vec![],
            ),
            block(
                "l-3",
                "numberedListItem",
                none.clone(),
                plain("Zweitens"),
                vec![],
            ),
            block(
                "l-4",
                "toggleListItem",
                none.clone(),
                plain("Aufklappen"),
                vec![block(
                    "l-5",
                    "paragraph",
                    none.clone(),
                    plain("versteckt"),
                    vec![],
                )],
            ),
            block(
                "l-6",
                "paragraph",
                none.clone(),
                vec![
                    text(&[("Zum ", none.clone())]),
                    element("pageRef", json!({ "pageId": "p-garten" }), vec![]),
                ],
                vec![],
            ),
            block(
                "l-7",
                "image",
                json!({ "url": format!("attachment:{image}"), "name": "Foto.png", "caption": "Unser Garten" }),
                vec![],
                vec![],
            ),
            block(
                "l-8",
                "file",
                json!({ "url": format!("attachment:{file}"), "name": "Rechnung März.pdf" }),
                vec![],
                vec![],
            ),
        ],
    )]
}

/// A collection "Einkauf" with one text property "Laden".
fn shopping(workspace: &Workspace, tree: &Tree) -> String {
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let meta = doc.get_or_insert_map("meta");
    let update = {
        let mut txn = doc.transact_mut();
        meta.insert(&mut txn, "schemaVersion", Any::from(1_f64));
        let entry = properties.insert(&mut txn, "shop", MapPrelim::default());
        entry.insert(&mut txn, "name", "Laden");
        entry.insert(&mut txn, "type", "text");
        entry.insert(&mut txn, "sortKey", "a0");
        entry.insert(&mut txn, "deletedAt", Any::Null);
        entry.insert(&mut txn, "config", MapPrelim::default());
        entry.insert(&mut txn, "options", MapPrelim::default());
        txn.encode_update_v1()
    };
    let id = workspace.create_doc(DocKind::Database).unwrap();
    workspace.save_updates(&id, vec![update]).unwrap();
    workspace.refresh_collection(&id).unwrap();
    save_tree(workspace, tree.set_title(&id, "Einkauf"));
    save_tree(workspace, tree.set_sort_key(&id, "a6"));
    let rows = workspace
        .create_records(&id, vec!["Äpfel".into(), "Brot".into()])
        .unwrap();
    workspace
        .set_record_value(
            &rows[0].id,
            "shop",
            Some(Cell::Text {
                v: "Markt <1>".into(),
            }),
        )
        .unwrap();
    id
}

/// Gives a page the tag "Wohnung" (NAV-22): a definition and an assignment in the workspace document.
fn tag(workspace: &Workspace, page: &str) {
    let tree_doc = Doc::new();
    let state = workspace.load_state(workspace.workspace_doc_id()).unwrap();
    tree_doc
        .transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let before = tree_doc.transact().state_vector();
    {
        let defs = tree_doc.get_or_insert_map("tagDefs");
        let assigned = tree_doc.get_or_insert_map("pageTags");
        let mut txn = tree_doc.transact_mut();
        let entry = defs.insert(&mut txn, "tag-1", MapPrelim::default());
        entry.insert(&mut txn, "name", "Wohnung");
        assigned.insert(&mut txn, format!("{page}:tag-1"), 1_794_000_000_000.0);
    }
    save_tree(workspace, tree_doc.transact().encode_diff_v1(&before));
}

/// The sample workspace; returns the id of "Haushalt".
fn sample(workspace: &Workspace) -> String {
    let tree = Tree::new();
    let add = |id: Option<&str>, title: &str, key: &str| -> String {
        let id = match id {
            Some(id) => id.to_owned(),
            None => workspace.create_doc(DocKind::Page).unwrap(),
        };
        save_tree(workspace, tree.set_title(&id, title));
        save_tree(workspace, tree.set_sort_key(&id, key));
        id
    };
    let household = add(None, "Haushalt", "a1");
    let fridge = add(None, "Kühlschrank", "a1");
    save_tree(workspace, tree.set_parent(&fridge, &household));
    // The fixture links to "p-garten" and "p-projekte".
    workspace
        .save_updates(&fridge, vec![PAGE_FIXTURE.to_vec()])
        .unwrap();
    add(Some("p-garten"), "Garten", "a2");
    let projects = add(Some("p-projekte"), "Projekte", "a2");
    save_tree(workspace, tree.set_parent(&projects, &household));
    let old = add(None, "Alt", "a3");
    save_tree(workspace, tree.trash(&old));
    add(None, "index", "a4");
    let lists = add(None, "Listen <&>", "a5");
    let image = workspace
        .put_attachment(IMAGE, "image/png", Some("Foto.png"))
        .unwrap();
    let file = workspace
        .put_attachment(b"%PDF-1.4", "application/pdf", Some("Rechnung März.pdf"))
        .unwrap();
    workspace
        .save_updates(
            &lists,
            vec![export::content_update(&list_page(&image.hash, &file.hash)).unwrap()],
        )
        .unwrap();
    shopping(workspace, &tree);
    tag(workspace, &household);
    household
}

fn entries(archive: &Path) -> BTreeMap<String, String> {
    let mut zip = zip::ZipArchive::new(std::fs::File::open(archive).unwrap()).unwrap();
    (0..zip.len())
        .map(|index| {
            let mut entry = zip.by_index(index).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            let name = entry.name().unwrap().to_string();
            (name, String::from_utf8_lossy(&bytes).into_owned())
        })
        .collect()
}

#[test]
fn html_export_is_a_site_with_an_overview() {
    let (dir, workspace) = open();
    sample(&workspace);
    let archive = dir.path().join("site.zip");
    let report = workspace.export_html(&archive, &options(None)).unwrap();
    assert_eq!((report.pages, report.attachments), (9, 2));
    let files = entries(&archive);
    assert_eq!(
        files.keys().map(String::as_str).collect::<Vec<_>>(),
        vec![
            "Anhänge/Foto.png",
            "Anhänge/Rechnung März.pdf",
            "Einkauf.html",
            "Einkauf/Brot.html",
            "Einkauf/Äpfel.html",
            "Garten.html",
            "Haushalt.html",
            "Haushalt/Kühlschrank.html",
            "Haushalt/Projekte.html",
            "Listen -&-.html",
            "index (2).html",
            "index.html",
        ]
    );

    for (name, page) in files.iter().filter(|(name, _)| name.ends_with(".html")) {
        assert!(
            page.starts_with("<!DOCTYPE html>\n<html lang=\"de\">"),
            "{name}"
        );
        assert!(page.contains("script-src 'none'"), "{name}");
        assert!(!page.contains("<script"), "{name}");
        assert!(!page.contains("javascript:"), "{name}");
    }

    // The overview: the page tree without records, nested as in the sidebar.
    let index = &files["index.html"];
    assert!(
        index.contains("<title>Mein Arbeitsbereich</title>"),
        "{index}"
    );
    assert!(
        index.contains(
            "<li><a href=\"Haushalt.html\">Haushalt</a>\n<ul class=\"tree\">\n\
             <li><a href=\"Haushalt/Kühlschrank.html\">Kühlschrank</a></li>\n\
             <li><a href=\"Haushalt/Projekte.html\">Projekte</a></li>\n</ul>\n</li>\n"
        ),
        "{index}"
    );
    assert!(
        index.contains("<a href=\"index%20(2).html\">index</a>"),
        "{index}"
    );
    assert!(!index.contains("Äpfel"), "{index}");
    assert!(!index.contains("Alt"), "{index}");

    // A page: the way back up, its tags, its content with relative links, the pages below.
    let household = &files["Haushalt.html"];
    assert!(
        household.contains("<ul class=\"tags\"><li>Wohnung</li></ul>"),
        "{household}"
    );
    assert!(
        household.contains(
            "<nav class=\"subpages\" aria-labelledby=\"subpages\">\n<h2 id=\"subpages\">Unterseiten</h2>\n<ul>\n\
             <li><a href=\"Haushalt/Kühlschrank.html\">Kühlschrank</a></li>\n"
        ),
        "{household}"
    );
    let fridge = &files["Haushalt/Kühlschrank.html"];
    assert!(
        fridge.contains(
            "<nav class=\"path\" aria-label=\"Übersicht\"><a href=\"../index.html\">Übersicht</a> › \
             <a href=\"../Haushalt.html\">Haushalt</a></nav>"
        ),
        "{fridge}"
    );
    assert!(
        fridge.contains("<a class=\"page\" href=\"Projekte.html\">Projekte</a>"),
        "{fridge}"
    );
    assert!(
        fridge.contains("<a class=\"page\" href=\"../Garten.html\">Garten</a>"),
        "{fridge}"
    );

    let lists = &files["Listen -&-.html"];
    assert!(
        lists.contains("<title>Listen &lt;&amp;&gt;</title>"),
        "{lists}"
    );
    assert!(lists.contains("<h1>Listen &lt;&amp;&gt;</h1>"), "{lists}");
    assert!(
        lists.contains("<p>Klick oder <a href=\"https://example.org/?a=1&amp;b=2\">Seite</a></p>"),
        "{lists}"
    );
    assert!(
        lists.contains("<ol>\n<li>Erstens</li>\n<li>Zweitens</li>\n</ol>"),
        "{lists}"
    );
    assert!(
        lists.contains("<details class=\"toggle\"><summary>Aufklappen</summary>"),
        "{lists}"
    );
    assert!(
        lists.contains("<img src=\"Anhänge/Foto.png\" alt=\"Unser Garten\" loading=\"lazy\">"),
        "{lists}"
    );
    assert!(
        lists.contains("<a href=\"Anhänge/Rechnung%20März.pdf\">Rechnung März.pdf</a>"),
        "{lists}"
    );

    // A collection as a table of its records; a record with its values.
    let shopping = &files["Einkauf.html"];
    assert!(
        shopping.contains(
            "<thead><tr><th>Titel</th><th>Laden</th></tr></thead>\n<tbody>\n\
             <tr><td><a href=\"Einkauf/Äpfel.html\">Äpfel</a></td><td>Markt &lt;1&gt;</td></tr>\n\
             <tr><td><a href=\"Einkauf/Brot.html\">Brot</a></td><td></td></tr>\n"
        ),
        "{shopping}"
    );
    assert!(!shopping.contains("class=\"subpages\""), "{shopping}");
    let apples = &files["Einkauf/Äpfel.html"];
    assert!(
        apples.contains("<dl class=\"values\">\n<dt>Laden</dt><dd>Markt &lt;1&gt;</dd>"),
        "{apples}"
    );
    assert!(
        apples.contains("› <a href=\"../Einkauf.html\">Einkauf</a></nav>"),
        "{apples}"
    );

    // Same data, same bytes.
    let again = dir.path().join("again.zip");
    workspace.export_html(&again, &options(None)).unwrap();
    assert_eq!(
        std::fs::read(&archive).unwrap(),
        std::fs::read(&again).unwrap()
    );
    workspace.close().unwrap();
}

/// A ZIP cannot hold a file and a folder of the same name: the folder of "Plan.html" would be the
/// file of "Plan".
#[test]
fn files_and_folders_never_share_a_name() {
    let (dir, workspace) = open();
    let tree = Tree::new();
    let add = |title: &str, key: &str| {
        let id = workspace.create_doc(DocKind::Page).unwrap();
        save_tree(&workspace, tree.set_title(&id, title));
        save_tree(&workspace, tree.set_sort_key(&id, key));
        id
    };
    add("Plan", "a1");
    let other = add("Plan.html", "a2");
    let child = add("Kind", "a3");
    save_tree(&workspace, tree.set_parent(&child, &other));
    let archive = dir.path().join("site.zip");
    workspace.export_html(&archive, &options(None)).unwrap();
    let files = entries(&archive);
    assert_eq!(
        files.keys().map(String::as_str).collect::<Vec<_>>(),
        vec![
            "Plan (2).html.html",
            "Plan (2).html/Kind.html",
            "Plan.html",
            "index.html",
        ]
    );
    assert!(files["index.html"].contains("<a href=\"Plan%20(2).html/Kind.html\">Kind</a>"));
    workspace.close().unwrap();
}

#[test]
fn one_page_with_its_sub_pages_as_a_site() {
    let (dir, workspace) = open();
    let household = sample(&workspace);
    let archive = dir.path().join("haushalt.zip");
    let mut only = options(Some(household));
    only.title = "Haushalt".into();
    let report = workspace.export_html(&archive, &only).unwrap();
    assert_eq!((report.pages, report.attachments), (3, 0));
    let files = entries(&archive);
    assert_eq!(
        files.keys().map(String::as_str).collect::<Vec<_>>(),
        vec![
            "Haushalt.html",
            "Haushalt/Kühlschrank.html",
            "Haushalt/Projekte.html",
            "index.html",
        ]
    );
    // Outside the export a page is only its title.
    let fridge = &files["Haushalt/Kühlschrank.html"];
    assert!(
        fridge.contains("<span class=\"page\">Garten</span>"),
        "{fridge}"
    );
    assert!(files["index.html"].contains("<h1>Haushalt</h1>"));
    workspace.close().unwrap();
}
