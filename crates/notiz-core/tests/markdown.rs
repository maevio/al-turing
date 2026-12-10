//! Markdown export (roadmap M5-3, IO-11) against golden files: folders follow the page tree, file
//! names are readable, page links are relative, images are files, the trash stays out.
//! Regenerate the expected files with UPDATE_FIXTURES=1 cargo test -p notiz-core --test markdown
//! and review the diff.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use notiz_core::export::{self, MarkdownOptions, Node, Run};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use serde_json::{Value, json};

mod common;

use common::{Tree, open, save_tree};

const PAGE_FIXTURE: &[u8] = include_bytes!("fixtures/page-v1.bin");
const IMAGE: &[u8] = &[0, 1, 2, 3, 250, 251];

fn golden_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdown")
}

fn options(root: Option<String>) -> MarkdownOptions {
    MarkdownOptions {
        root,
        untitled: "Ohne Titel".into(),
        attachments_folder: "Anhänge".into(),
        collection_headers: notiz_core::collection::csv::CsvHeaders {
            title: "Titel".into(),
            created: "Erstellt".into(),
            changed: "Geändert".into(),
        },
        done_tag: "erledigt".into(),
    }
}

fn element(name: &str, attributes: Value, children: Vec<Node>) -> Node {
    let attributes = attributes
        .as_object()
        .map(|object| object.clone().into_iter().collect())
        .unwrap_or_default();
    Node::Element {
        element: name.into(),
        attributes,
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

/// A block as the editor stores it: container with id, content, optional sub-blocks.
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

/// Lists, toggles, line breaks, characters Markdown would misread, formatting, an image and a file.
fn list_page(hash: &str, file_hash: &str) -> Vec<Node> {
    let none = json!({});
    vec![element(
        "blockGroup",
        none.clone(),
        vec![
            block(
                "l-1",
                "numberedListItem",
                none.clone(),
                plain("Erstens"),
                vec![block(
                    "l-2",
                    "bulletListItem",
                    none.clone(),
                    plain("darunter"),
                    vec![],
                )],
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
                plain("Zeile eins\nZeile zwei"),
                vec![],
            ),
            block(
                "l-7",
                "paragraph",
                none.clone(),
                plain("# keine Überschrift, *kein* Stern"),
                vec![],
            ),
            block("l-8", "paragraph", none.clone(), vec![], vec![]),
            block(
                "l-9",
                "paragraph",
                none.clone(),
                vec![text(&[
                    ("fett und kursiv", json!({ "bold": {}, "italic": {} })),
                    (" ", none.clone()),
                    ("durch", json!({ "strike": {} })),
                    (", ", none.clone()),
                    ("x `y`", json!({ "code": {} })),
                    (", ", none.clone()),
                    ("unter", json!({ "underline": {} })),
                    (", x", none.clone()),
                    ("2", json!({ "superscript": {} })),
                    (", H", none.clone()),
                    ("2", json!({ "subscript": {} })),
                    ("O und ", none.clone()),
                    (
                        "Link",
                        json!({ "link": { "href": "https://example.org/a b" } }),
                    ),
                ])],
                vec![],
            ),
            block("l-10", "divider", none.clone(), vec![], vec![]),
            block(
                "l-11",
                "image",
                json!({ "url": format!("attachment:{hash}"), "name": "Foto.png", "caption": "Unser Garten" }),
                vec![],
                vec![],
            ),
            block(
                "l-12",
                "file",
                json!({ "url": format!("attachment:{file_hash}"), "name": "Rechnung März.pdf", "caption": "" }),
                vec![],
                vec![],
            ),
        ],
    )]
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
    let fridge = add(None, "Kühlschrank 🧊", "a1");
    save_tree(workspace, tree.set_parent(&fridge, &household));
    workspace
        .save_updates(&fridge, vec![PAGE_FIXTURE.to_vec()])
        .unwrap();
    // The fixture links to these two ids.
    add(Some("p-garten"), "Garten", "a2");
    let projects = add(Some("p-projekte"), "Projekte", "a2");
    save_tree(workspace, tree.set_parent(&projects, &household));
    let old = add(None, "Alt", "a3");
    save_tree(workspace, tree.trash(&old));
    add(None, "Notiz", "a4");
    add(None, "notiz", "a5");
    add(None, "C# Plan: A/B", "a6");
    add(None, "", "a7");
    let lists = add(None, "Listen und Formate", "a8");
    let stored = workspace
        .put_attachment(IMAGE, "image/png", Some("Foto.png"))
        .unwrap();
    let invoice = workspace
        .put_attachment(
            b"%PDF-1.4 Rechnung",
            "application/pdf",
            Some("Rechnung März.pdf"),
        )
        .unwrap();
    workspace
        .save_updates(
            &lists,
            vec![export::content_update(&list_page(&stored.hash, &invoice.hash)).unwrap()],
        )
        .unwrap();
    household
}

fn entries(archive: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(std::fs::File::open(archive).unwrap()).unwrap();
    (0..zip.len())
        .map(|index| {
            let mut entry = zip.by_index(index).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            (entry.name().unwrap().to_string(), bytes)
        })
        .collect()
}

fn golden() -> BTreeMap<String, Vec<u8>> {
    fn walk(dir: &Path, base: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, base, out);
            } else {
                let name = path
                    .strip_prefix(base)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                out.insert(name, std::fs::read(&path).unwrap());
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(&golden_dir(), &golden_dir(), &mut out);
    out
}

#[test]
fn markdown_export_matches_the_golden_files() {
    let (dir, workspace) = open();
    sample(&workspace);
    let archive = dir.path().join("markdown.zip");
    let report = workspace.export_markdown(&archive, &options(None)).unwrap();
    assert_eq!((report.pages, report.attachments), (9, 2));
    let actual = entries(&archive);

    if std::env::var("UPDATE_FIXTURES").is_ok() {
        let _ = std::fs::remove_dir_all(golden_dir());
        for (name, bytes) in &actual {
            let path = golden_dir().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, bytes).unwrap();
        }
    }
    let expected = golden();
    assert_eq!(
        actual.keys().collect::<Vec<_>>(),
        expected.keys().collect::<Vec<_>>(),
        "file names"
    );
    for (name, bytes) in &expected {
        assert_eq!(
            String::from_utf8_lossy(&actual[name]),
            String::from_utf8_lossy(bytes),
            "{name}"
        );
    }
    // Same data, same bytes.
    let again = dir.path().join("again.zip");
    workspace.export_markdown(&again, &options(None)).unwrap();
    assert_eq!(
        std::fs::read(&archive).unwrap(),
        std::fs::read(&again).unwrap()
    );
    workspace.close().unwrap();
}

#[test]
fn one_page_with_its_sub_pages() {
    let (dir, workspace) = open();
    let household = sample(&workspace);
    let archive = dir.path().join("haushalt.zip");
    let report = workspace
        .export_markdown(&archive, &options(Some(household)))
        .unwrap();
    assert_eq!((report.pages, report.attachments), (3, 0));
    let files = entries(&archive);
    assert_eq!(
        files.keys().collect::<Vec<_>>(),
        vec![
            "Haushalt.md",
            "Haushalt/Kühlschrank 🧊.md",
            "Haushalt/Projekte.md"
        ]
    );
    let fridge = String::from_utf8(files["Haushalt/Kühlschrank 🧊.md"].clone()).unwrap();
    // Within the export a link; outside it only the title.
    assert!(fridge.contains("[Projekte](<Projekte.md>)"), "{fridge}");
    assert!(fridge.contains("siehe Garten und"), "{fridge}");

    let trashed = workspace
        .export_markdown(
            &dir.path().join("x.zip"),
            &options(Some("gibt-es-nicht".into())),
        )
        .unwrap_err();
    assert!(trashed.to_string().contains("cannot be exported"));
    workspace.close().unwrap();
}

#[test]
fn paragraph_markers_become_tags_at_the_end_of_the_text() {
    let (dir, workspace) = open();
    let tree = Tree::new();
    let page = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(&workspace, tree.set_title(&page, "Plan"));
    let nodes = vec![element(
        "blockGroup",
        json!({}),
        vec![
            block(
                "b1",
                "paragraph",
                json!({}),
                plain("Rechnung bezahlen"),
                vec![],
            ),
            block(
                "b2",
                "heading",
                json!({ "level": 2 }),
                plain("Ideen"),
                vec![],
            ),
            block("b3", "codeBlock", json!({}), plain("let x = 1;"), vec![]),
            block("b4", "bulletListItem", json!({}), plain("Brot"), vec![]),
            block("b5", "paragraph", json!({}), plain("Ohne"), vec![]),
        ],
    )];
    let page_maps: BTreeMap<String, Value> = BTreeMap::from([(
        "blockMarkers".to_owned(),
        json!({
            "b1": { "$map": { "important": null, "todo": 1_794_000_000_000_i64 } },
            "b2": { "$map": { "m1": null } },
            "b3": { "$map": { "important": null } },
            "b4": { "$map": { "todo": null, "gone": null } },
        }),
    )]);
    workspace
        .save_updates(
            &page,
            vec![export::maps_update(&page_maps, &nodes).unwrap()],
        )
        .unwrap();
    let defs: BTreeMap<String, Value> = BTreeMap::from([(
        "markerDefs".to_owned(),
        json!({
            "todo": { "$map": { "name": "Aufgabe", "symbol": "check", "checkable": true, "sortKey": "a0" } },
            "important": { "$map": { "name": "Wichtig", "symbol": "star", "checkable": false, "sortKey": "a1" } },
            "m1": { "$map": { "name": "Später lesen!", "symbol": "book", "checkable": false, "sortKey": "a2" } },
            "gone": { "$map": { "name": "Alt", "symbol": "flag", "checkable": false, "sortKey": "a3", "deletedAt": 5 } },
        }),
    )]);
    save_tree(&workspace, export::maps_update(&defs, &[]).unwrap());

    let archive = dir.path().join("tags.zip");
    workspace.export_markdown(&archive, &options(None)).unwrap();
    let files = entries(&archive);
    let text = String::from_utf8_lossy(&files["Plan.md"]).into_owned();
    assert_eq!(
        text,
        "# Plan\n\nRechnung bezahlen #aufgabe/erledigt #wichtig\n\n## Ideen #später-lesen\n\n\
         ```\nlet x = 1;\n```\n\n- Brot #aufgabe\n\nOhne\n"
    );
    workspace.close().unwrap();
}
