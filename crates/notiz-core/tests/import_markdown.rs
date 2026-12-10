//! Importing an archive of Markdown and CSV files (roadmap M9-2, IO-01, D-84, DS-T36), from synthetic
//! archives built in code from the format description; no real exports are used (D-28).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests)
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use notiz_core::collection::{self, Value, ViewQuery};
use notiz_core::crdt_text;
use notiz_core::import::markdown_archive::MarkdownArchive;
use notiz_core::import::{
    ImportControl, ImportLabels, ImportOutcome, ImportProgress, ImportResult,
};
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Doc, Map, Out, ReadTxn, Transact, Update};
use zip::write::SimpleFileOptions;

mod common;

const ID_A: &str = "0123456789abcdef0123456789abcdef";
const ID_B: &str = "fedcba9876543210fedcba9876543210";
const ID_C: &str = "aaaabbbbccccddddaaaabbbbccccdddd";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\nnur zum Testen";

fn zip_bytes(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in files {
        out.start_file(*name, SimpleFileOptions::default()).unwrap();
        out.write_all(bytes).unwrap();
    }
    out.finish().unwrap().into_inner()
}

fn archive(dir: &Path, files: &[(&str, &[u8])]) -> PathBuf {
    let path = dir.join("Export.zip");
    std::fs::write(&path, zip_bytes(files)).unwrap();
    path
}

fn import(workspace: &Workspace, path: &Path) -> ImportResult {
    let cancel = AtomicBool::new(false);
    let quiet = |_: ImportProgress| {};
    let labels = ImportLabels {
        title: "Import: {name}".into(),
        summary: "{pages} Seiten, {attachments} Anhänge".into(),
        complete: "Alles übernommen.".into(),
        problems: "Nicht übernommen".into(),
        findings: BTreeMap::new(),
    };
    let outcome = workspace
        .run_import(
            &mut MarkdownArchive::new(path),
            &labels,
            &ImportControl {
                cancel: &cancel,
                progress: &quiet,
            },
        )
        .unwrap();
    let ImportOutcome::Done(result) = outcome else {
        panic!("cancelled")
    };
    result
}

/// Page by title: id, parent's title, kind.
fn tree(workspace: &Workspace) -> BTreeMap<String, (String, String, String)> {
    let doc = Doc::new();
    let state = workspace.load_state(workspace.workspace_doc_id()).unwrap();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let txn = doc.transact();
    let pages = txn.get_map("pages").unwrap();
    let mut rows = Vec::new();
    for (id, entry) in pages.iter(&txn) {
        let Out::YMap(entry) = entry else { panic!() };
        let text = |key: &str| match entry.get(&txn, key) {
            Some(Out::Any(yrs::Any::String(value))) => value.to_string(),
            _ => String::new(),
        };
        rows.push((id.to_owned(), text("title"), text("parentId"), text("kind")));
    }
    let titles: BTreeMap<String, String> = rows
        .iter()
        .map(|row| (row.0.clone(), row.1.clone()))
        .collect();
    rows.into_iter()
        .map(|(id, title, parent, kind)| {
            let parent = titles.get(&parent).cloned().unwrap_or_default();
            (title, (id, parent, kind))
        })
        .collect()
}

fn text_of(workspace: &Workspace, id: &str) -> crdt_text::PageContent {
    crdt_text::page_content(&workspace.load_state(id).unwrap()).unwrap()
}

/// The stored form of a page, to look at its blocks.
fn stored_json(workspace: &Workspace, dir: &Path, id: &str) -> String {
    let path = dir.join("alles.zip");
    workspace.export_archive(&path).unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&path).unwrap()).unwrap();
    let mut text = String::new();
    zip.by_name(&format!("pages/{id}.json"))
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    text
}

#[test]
fn pages_keep_their_tree_without_ids_and_with_their_blocks() {
    let (dir, workspace) = common::open();
    let page = "# Reise nach Rom\n\nErster **fetter** und *kursiver* Satz mit `Code` und ~~weg~~.\n\nFormel: x<sup>2</sup>, H<sub>2</sub>O und <u>unter</u>.\n\n## Plan\n\n- Punkt eins\n    - darunter\n- Punkt zwei\n\n1. erstens\n\n- [x] gepackt\n- [ ] gebucht\n\n> Ein Zitat\n\n```rust\nfn main() {}\n```\n\n---\n\n| Ort | Tag |\n|---|---|\n| Rom | 1 |\n\nSiehe [die Webseite](https://beispiel.invalid/a).\n";
    let parent = format!("Reise {ID_A}.md");
    let child = format!("Reise {ID_A}/Packliste {ID_B}.md");
    let lone = format!("Ordner ohne Seite/Lose {ID_C}.md");
    let path = archive(
        dir.path(),
        &[
            (&parent, page.as_bytes()),
            (&child, b"Socken\n"),
            (&lone, b"# Lose\n\nText"),
            ("__MACOSX/._Reise.md", b"junk"),
            (".DS_Store", b"junk"),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);

    assert_eq!(
        pages["Reise nach Rom"].1, "Import: Export.zip",
        "title from its heading"
    );
    assert_eq!(
        pages["Packliste"].1, "Reise nach Rom",
        "id gone, below its page"
    );
    assert_eq!(
        pages["Ordner ohne Seite"].1, "Import: Export.zip",
        "a folder gets a page"
    );
    assert_eq!(pages["Lose"].1, "Ordner ohne Seite");
    assert_eq!(result.pages, 4);
    assert!(
        !pages
            .keys()
            .any(|title| title.contains("MACOSX") || title.contains("DS_Store"))
    );

    let id = &pages["Reise nach Rom"].0;
    let content = text_of(&workspace, id);
    assert!(
        !content.text.contains("Reise nach Rom"),
        "the title stands once"
    );
    assert!(
        content
            .text
            .contains("Erster fetter und kursiver Satz mit Code und weg.")
    );
    assert!(content.text.contains("Formel: x2, H2O und unter."));
    let json = stored_json(&workspace, dir.path(), id);
    for expected in [
        "\"heading\"",
        "\"bulletListItem\"",
        "\"numberedListItem\"",
        "\"checkListItem\"",
        "\"quote\"",
        "\"codeBlock\"",
        "\"divider\"",
        "\"table\"",
        "\"tableRow\"",
        "\"bold\"",
        "\"italic\"",
        "\"strike\"",
        "\"code\"",
        "\"superscript\"",
        "\"subscript\"",
        "\"underline\"",
        "https://beispiel.invalid/a",
    ] {
        assert!(json.contains(expected), "{expected} in {json}");
    }
    assert!(result.findings.is_empty(), "{:?}", result.findings);
}

#[test]
fn links_become_links_to_pages_files_become_attachments_and_what_is_missing_is_reported() {
    let (dir, workspace) = common::open();
    let first = format!(
        "# Eins\n\nZu [Zwei](Zwei%20{ID_B}.md) und [weg](Fehlt%20{ID_C}.md).\n\n![Foto](Eins%20{ID_A}/foto.png)\n\n![kaputt](Eins%20{ID_A}/nirgends.png)\n\nDer [Plan](Eins%20{ID_A}/Plan.pdf) liegt bei.\n\n![fern](https://beispiel.invalid/bild.png)\n"
    );
    let path = archive(
        dir.path(),
        &[
            (&format!("Eins {ID_A}.md"), first.as_bytes()),
            (&format!("Zwei {ID_B}.md"), b"# Zwei\n"),
            (&format!("Eins {ID_A}/foto.png"), PNG),
            (&format!("Eins {ID_A}/Plan.pdf"), b"%PDF-1.4"),
            (
                &format!("Eins {ID_A}/liegt-nur-so.txt"),
                b"niemand nennt mich",
            ),
            ("Ganz oben.txt", b"keine Seite weit und breit"),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);
    let content = text_of(&workspace, &pages["Eins"].0);
    assert!(
        content.links.contains(&pages["Zwei"].0),
        "a link to the page"
    );
    assert!(
        content.text.contains("und weg."),
        "text of a broken link stays: {}",
        content.text
    );

    let json = stored_json(&workspace, dir.path(), &pages["Eins"].0);
    assert!(json.contains("attachment:"), "{json}");
    assert!(json.contains("\"image\""));
    assert!(json.contains("Plan.pdf"));
    assert!(
        json.contains("liegt-nur-so.txt"),
        "an unnamed file lands on the page of its folder"
    );
    assert!(
        json.contains("https://beispiel.invalid/bild.png"),
        "kept, never loaded"
    );
    assert_eq!(result.attachments, 3);

    let codes: Vec<(&str, &str)> = result
        .findings
        .iter()
        .map(|finding| (finding.code.as_str(), finding.location.as_str()))
        .collect();
    let file = format!("Eins {ID_A}.md");
    assert!(codes.contains(&("brokenLink", file.as_str())), "{codes:?}");
    assert!(codes.contains(&("missingFile", file.as_str())), "{codes:?}");
    assert!(
        codes.contains(&("unusedFile", "Ganz oben.txt")),
        "{codes:?}"
    );
    // The report names them.
    let report = text_of(&workspace, &result.root_id).text;
    assert!(report.contains("nirgends.png"), "{report}");
}

#[test]
fn a_table_becomes_a_collection_with_its_rows_pages() {
    let (dir, workspace) = common::open();
    let csv = "Name,Preis,Laden,Fertig,Tag,Notiz\n\
               Äpfel,1.5,Markt,Yes,2026-11-01,süß\n\
               Brot,2.25,Bäcker,No,2026-11-02,frisch\n\
               Milch,0.99,Markt,Yes,2026-11-03,kalt\n\
               Eier,3,Markt,No,2026-11-04,bio\n\
               Zucker,1,Markt,No,2026-11-05,fein\n\
               Mehl,1,Markt,No,2026-11-06,hell\n";
    let apples =
        format!("# Äpfel\n\nPreis: 1.5\nLaden: Markt\n\nVom Hof in [Brot](Brot%20{ID_B}.md).\n");
    let path = archive(
        dir.path(),
        &[
            (&format!("Einkauf {ID_A}.csv"), b"Name\nnur die Ansicht\n"),
            (&format!("Einkauf {ID_A}_all.csv"), csv.as_bytes()),
            (
                &format!("Einkauf {ID_A}/Äpfel {ID_C}.md"),
                apples.as_bytes(),
            ),
            (
                &format!("Einkauf {ID_A}/Brot {ID_B}.md"),
                b"# Brot\n\nPreis: 2.25\n",
            ),
            (
                &format!("Einkauf {ID_A}/Niemand 11112222333344445555666677778888.md"),
                b"# Niemand\n\nOhne Zeile",
            ),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);
    let (id, parent, kind) = &pages["Einkauf"];
    assert_eq!(parent, "Import: Export.zip");
    assert_eq!(kind, "database");

    // Every row, the fuller file, each cell by its guessed type.
    let rows = workspace
        .query_view(id, &ViewQuery::default(), 0, 100)
        .unwrap();
    assert_eq!(rows.total, 6);
    let schema = Doc::new();
    schema
        .transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    let names = collection::properties_of(&schema);
    let property = |name: &str| names.iter().find(|one| one.name == name).unwrap();
    assert_eq!(property("Preis").kind, "number");
    assert_eq!(property("Fertig").kind, "checkbox");
    assert_eq!(property("Tag").kind, "date");
    let apple = rows.rows.iter().find(|row| row.title == "Äpfel").unwrap();
    assert!(
        matches!(apple.values.get(&property("Preis").id), Some(Value::Number { v }) if *v == 1.5),
        "{:?}",
        apple.values
    );

    // A row's page: its blocks, without what the table says anyway, with its links.
    let content = text_of(&workspace, &apple.id);
    assert!(content.text.contains("Vom Hof in"), "{}", content.text);
    assert!(!content.text.contains("Preis: 1.5"), "{}", content.text);
    let bread = rows.rows.iter().find(|row| row.title == "Brot").unwrap();
    assert!(content.links.contains(&bread.id), "a link to another row");

    // A page in the folder with no row of its own stays, and is reported.
    assert_eq!(pages["Niemand"].1, "Import: Export.zip");
    assert!(
        result
            .findings
            .iter()
            .any(|finding| finding.code == "recordWithoutRow")
    );

    // Found like anything else.
    let started = std::time::Instant::now();
    while workspace.search("Hof", 5).unwrap().is_empty() {
        assert!(started.elapsed().as_secs() < 10, "not found");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

#[test]
fn large_exports_in_parts_html_and_damaged_text_are_read_as_far_as_possible() {
    let (dir, workspace) = common::open();
    let part_one = zip_bytes(&[(&format!("Eins {ID_A}.md"), b"# Eins\n\nText eins" as &[u8])]);
    let part_two = zip_bytes(&[(
        &format!("Zwei {ID_B}.md"),
        b"# Zwei\n\n<aside>\nEin Hinweis\n</aside>\n\nDanach" as &[u8],
    )]);
    let part_three = zip_bytes(&[
        ("Latin.md", b"Gr\xfc\xdfe" as &[u8]),
        ("../Oben raus.md", b"# Oben raus\n"),
    ]);
    let path = archive(
        dir.path(),
        &[
            ("Teil-1.zip", &part_one),
            ("Teil-2.zip", &part_two),
            ("Teil-3.zip", &part_three),
            ("kaputt.zip", b"kein Archiv"),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);
    assert!(pages.contains_key("Eins"));
    assert!(
        text_of(&workspace, &pages["Zwei"].0)
            .text
            .contains("Ein Hinweis")
    );
    let codes: Vec<&str> = result
        .findings
        .iter()
        .map(|one| one.code.as_str())
        .collect();
    assert!(codes.contains(&"html"), "{codes:?}");
    assert!(codes.contains(&"badEncoding"), "{codes:?}");
    assert!(codes.contains(&"badArchive"), "{codes:?}");
    // Its text is there as far as it can be read.
    assert!(text_of(&workspace, &pages["Latin"].0).text.contains("Gr"));
    // A path out of the archive is not read, and the report says so.
    assert!(!pages.contains_key("Oben raus"));
    assert!(
        result
            .findings
            .iter()
            .any(|one| one.location == "../Oben raus.md")
    );
}

#[test]
fn an_archive_next_to_pages_is_a_file_and_parts_hold_no_further_parts() {
    let (dir, workspace) = common::open();
    let attached = zip_bytes(&[("Darin.md", b"# Darin\n" as &[u8])]);
    let page = format!("# Seite\n\nDie [Sicherung](Seite%20{ID_A}/sicherung.zip) liegt bei.\n");
    let path = archive(
        dir.path(),
        &[
            (&format!("Seite {ID_A}.md"), page.as_bytes()),
            (&format!("Seite {ID_A}/sicherung.zip"), &attached),
        ],
    );
    import(&workspace, &path);
    let pages = tree(&workspace);
    assert!(!pages.contains_key("Darin"), "not unpacked");
    let json = stored_json(&workspace, dir.path(), &pages["Seite"].0);
    assert!(json.contains("sicherung.zip"), "{json}");

    let (other_dir, other) = common::open();
    let inner = zip_bytes(&[("Tief.md", b"# Tief\n" as &[u8])]);
    let part = zip_bytes(&[("Oben.md", b"# Oben\n" as &[u8]), ("innen.zip", &inner)]);
    let path = archive(other_dir.path(), &[("Teil.zip", &part)]);
    import(&other, &path);
    let pages = tree(&other);
    assert!(pages.contains_key("Oben"));
    assert!(!pages.contains_key("Tief"), "a part holds no further parts");
}

#[test]
fn only_web_and_mail_addresses_stay_and_a_colon_can_be_part_of_a_name() {
    let (dir, workspace) = common::open();
    let page = format!(
        "# Seite\n\n[Böse](javascript:alert%281%29) [Datei](file:///etc/passwd) [Post](mailto:a@b.invalid) [Termin](12%3A30%20{ID_B}.md)\n\n![Bild](file:///etc/bild.png)\n"
    );
    let path = archive(
        dir.path(),
        &[
            (&format!("Seite {ID_A}.md"), page.as_bytes()),
            (&format!("12:30 {ID_B}.md"), b"# 12:30\n"),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);
    let json = stored_json(&workspace, dir.path(), &pages["Seite"].0);
    assert!(!json.contains("javascript:"), "{json}");
    assert!(!json.contains("file:///"), "{json}");
    assert!(json.contains("mailto:a@b.invalid"), "{json}");
    assert!(text_of(&workspace, &pages["Seite"].0).text.contains("Böse"));
    assert!(
        text_of(&workspace, &pages["Seite"].0)
            .links
            .contains(&pages["12:30"].0)
    );
    let broken = result
        .findings
        .iter()
        .filter(|one| one.code == "brokenLink")
        .count();
    assert_eq!(broken, 2);
    assert!(result.findings.iter().any(|one| one.code == "missingFile"));
}

#[test]
fn a_link_to_the_file_of_a_tables_view_is_a_link_to_the_table() {
    let (dir, workspace) = common::open();
    let page = format!("# Seite\n\nSiehe [Einkauf](Einkauf%20{ID_A}.csv).\n");
    let path = archive(
        dir.path(),
        &[
            (&format!("Seite {ID_B}.md"), page.as_bytes()),
            (&format!("Einkauf {ID_A}.csv"), b"Name\nBrot\n"),
            (&format!("Einkauf {ID_A}_all.csv"), b"Name,Preis\nBrot,1\n"),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);
    assert!(
        text_of(&workspace, &pages["Seite"].0)
            .links
            .contains(&pages["Einkauf"].0)
    );
    assert_eq!(result.attachments, 0);
}

#[test]
fn sub_pages_of_a_row_stay_together_with_a_note() {
    let (dir, workspace) = common::open();
    let path = archive(
        dir.path(),
        &[
            (&format!("Einkauf {ID_A}.csv"), b"Name\nBrot\n"),
            (&format!("Einkauf {ID_A}/Brot {ID_B}.md"), b"# Brot\n\nText"),
            (
                &format!("Einkauf {ID_A}/Brot {ID_B}/Rezept {ID_C}.md"),
                b"# Rezept\n",
            ),
            (&format!("Einkauf {ID_A}/Brot {ID_B}/foto.png"), PNG),
        ],
    );
    let result = import(&workspace, &path);
    let pages = tree(&workspace);
    assert_eq!(pages["Rezept"].1, "Einkauf");
    let codes: Vec<&str> = result
        .findings
        .iter()
        .map(|one| one.code.as_str())
        .collect();
    assert!(codes.contains(&"subpageOfRow"), "{codes:?}");
    assert!(
        codes.contains(&"unusedFile"),
        "not silently on the table's page: {codes:?}"
    );
}

#[test]
fn only_a_heading_that_names_the_file_is_the_title_and_html_keeps_its_text() {
    let (dir, workspace) = common::open();
    let path = archive(
        dir.path(),
        &[
            ("Notizen.md", b"# Kapitel 1\n\nText\n"),
            (
                "Lang abgeschnittener Na.md",
                b"# Lang abgeschnittener Name\n\nText\n",
            ),
            (
                "Hinweis.md",
                b"<aside>\nWenn a < b &amp; c gilt, dann gut\n</aside>\n",
            ),
        ],
    );
    import(&workspace, &path);
    let pages = tree(&workspace);
    assert!(pages.contains_key("Notizen"));
    assert!(
        text_of(&workspace, &pages["Notizen"].0)
            .text
            .contains("Kapitel 1")
    );
    assert!(pages.contains_key("Lang abgeschnittener Name"));
    let hint = text_of(&workspace, &pages["Hinweis"].0).text;
    assert!(hint.contains("Wenn a < b & c gilt, dann gut"), "{hint}");
}

#[cfg(unix)]
#[test]
fn a_file_that_cannot_be_stored_ends_the_import_with_nothing_landed() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, workspace) = common::open();
    let page = format!("# Seite\n\n![Foto](Seite%20{ID_A}/foto.png)\n");
    let path = archive(
        dir.path(),
        &[
            (&format!("Seite {ID_A}.md"), page.as_bytes()),
            (&format!("Seite {ID_A}/foto.png"), PNG),
        ],
    );
    let store = workspace.attachments().root().to_owned();
    std::fs::create_dir_all(&store).unwrap();
    std::fs::set_permissions(&store, std::fs::Permissions::from_mode(0o500)).unwrap();
    let cancel = AtomicBool::new(false);
    let quiet = |_: ImportProgress| {};
    let outcome = workspace.run_import(
        &mut MarkdownArchive::new(&path),
        &ImportLabels::default(),
        &ImportControl {
            cancel: &cancel,
            progress: &quiet,
        },
    );
    std::fs::set_permissions(&store, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(outcome.is_err(), "{outcome:?}");
    let state = workspace.load_state(workspace.workspace_doc_id()).unwrap();
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let txn = doc.transact();
    assert!(
        txn.get_map("pages")
            .is_none_or(|pages| pages.len(&txn) == 0)
    );
}

#[test]
fn deep_lists_do_not_overflow_and_empty_files_are_pages() {
    let (dir, workspace) = common::open();
    let mut deep = String::new();
    for level in 0..200 {
        deep.push_str(&"  ".repeat(level));
        deep.push_str("- x\n");
    }
    let path = archive(
        dir.path(),
        &[
            ("Tief.md", deep.as_bytes()),
            ("Leer.md", b""),
            ("Nur.csv", b""),
        ],
    );
    import(&workspace, &path);
    let pages = tree(&workspace);
    assert!(pages.contains_key("Tief"));
    assert!(pages.contains_key("Leer"));
    let archive_path = dir.path().join("danach.zip");
    workspace.export_archive(&archive_path).unwrap();
}

/// Applies a change to the workspace document: `change` gets the document as it is stored.
fn change_tree(workspace: &Workspace, change: impl FnOnce(&Doc)) {
    let doc = Doc::new();
    let state = workspace.load_state(workspace.workspace_doc_id()).unwrap();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    change(&doc);
    common::save_tree(workspace, doc.transact().encode_diff_v1(&before));
}

/// Tag names by page title.
type TagsByPage = BTreeMap<String, Vec<String>>;
/// Tag id → (name, color).
type TagDefs = BTreeMap<String, (String, String)>;

/// The tags of each page by its title, sorted; and every tag as id → (name, color).
fn tags_of(workspace: &Workspace) -> (TagsByPage, TagDefs) {
    let doc = Doc::new();
    let state = workspace.load_state(workspace.workspace_doc_id()).unwrap();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let txn = doc.transact();
    let mut defs = BTreeMap::new();
    if let Some(map) = txn.get_map("tagDefs") {
        for (id, entry) in map.iter(&txn) {
            let Out::YMap(entry) = entry else { panic!() };
            let field = |key: &str| {
                entry
                    .get(&txn, key)
                    .map(|value| value.to_string(&txn))
                    .unwrap_or_default()
            };
            defs.insert(id.to_owned(), (field("name"), field("color")));
        }
    }
    let titles: BTreeMap<String, String> = tree(workspace)
        .into_iter()
        .map(|(title, (id, _, _))| (id, title))
        .collect();
    let mut tags: BTreeMap<String, Vec<String>> = BTreeMap::new();
    if let Some(map) = txn.get_map("pageTags") {
        for key in map.keys(&txn) {
            let (page, tag) = key.rsplit_once(':').unwrap();
            tags.entry(titles[page].clone())
                .or_default()
                .push(defs[tag].0.clone());
        }
    }
    for list in tags.values_mut() {
        list.sort();
    }
    (tags, defs)
}

#[test]
fn front_matter_gives_pages_their_tags_and_keeps_its_other_fields_as_text() {
    let (dir, workspace) = common::open();
    // A tag of the same name exists already: the import uses it, whatever the letter case.
    change_tree(&workspace, |doc| {
        let defs = doc.get_or_insert_map("tagDefs");
        let mut txn = doc.transact_mut();
        let own = defs.insert(&mut txn, "tag-own", yrs::MapPrelim::default());
        own.insert(&mut txn, "name", "Urlaub");
        own.insert(&mut txn, "color", "blue");
    });
    let path = archive(
        dir.path(),
        &[
            (
                "Reise.md",
                b"---\ntags:\n  - \"urlaub\"\n  - \"Rom\"\n---\n\n# Reise\n\nKoffer packen",
            ),
            (
                "Notiz.md",
                b"---\ntitle: Notiz\ntags: [URLAUB]\n---\n# Notiz\n\nInhalt",
            ),
            ("Liste.csv", b"Name,Ort\nZeile,Rom\n"),
            (
                "Liste/Zeile.md",
                b"---\ntags: [Zeilentag]\n---\n# Zeile\n\nOrt: Rom\n\nMehr",
            ),
            ("Linie.md", b"---\nEin Absatz zwischen Linien.\n---\n\nText"),
        ],
    );
    let result = import(&workspace, &path);
    assert!(result.findings.is_empty(), "{:?}", result.findings);
    let pages = tree(&workspace);
    let (tags, defs) = tags_of(&workspace);
    assert_eq!(tags["Reise"], vec!["Rom", "Urlaub"]);
    assert_eq!(tags["Notiz"], vec!["Urlaub"]);
    assert_eq!(tags.len(), 2, "rows carry no tags: {tags:?}");
    assert_eq!(defs.len(), 2, "one new tag, the old one used: {defs:?}");
    assert_eq!(defs["tag-own"], ("Urlaub".into(), "blue".into()));
    assert!(
        defs.values()
            .any(|def| def == &("Rom".into(), "gray".into()))
    );

    // The title below the front matter is found; the other fields stay at the start as text.
    let reise = text_of(&workspace, &pages["Reise"].0).text;
    assert!(
        !reise.contains("tags") && !reise.contains("Reise"),
        "{reise}"
    );
    let notiz = text_of(&workspace, &pages["Notiz"].0).text;
    assert!(notiz.starts_with("title: Notiz"), "{notiz}");
    assert!(!notiz.contains("URLAUB"), "{notiz}");
    let json = stored_json(&workspace, dir.path(), &pages["Notiz"].0);
    assert!(json.contains("\"codeBlock\""), "{json}");
    // A row cannot have tags: its front matter stays text in full.
    let rows = workspace
        .query_view(&pages["Liste"].0, &ViewQuery::default(), 0, 10)
        .unwrap();
    let row = text_of(&workspace, &rows.rows[0].id).text;
    assert!(row.contains("tags: [Zeilentag]"), "{row}");
    // Two rules around a paragraph are no front matter.
    let linie = text_of(&workspace, &pages["Linie"].0).text;
    assert!(linie.contains("Ein Absatz zwischen Linien."), "{linie}");
}

/// A page with one paragraph in the editor's block structure, which the Markdown export reads.
fn paragraph_page(workspace: &Workspace, tree: &common::Tree, title: &str, text: &str) -> String {
    use notiz_core::export::{self, Node, Run};
    let element =
        |name: &str, attributes: BTreeMap<String, serde_json::Value>, children| Node::Element {
            element: name.into(),
            attributes,
            children,
        };
    let run = Node::Text {
        text: vec![Run {
            insert: text.into(),
            attributes: BTreeMap::new(),
        }],
    };
    let paragraph = element("paragraph", BTreeMap::new(), vec![run]);
    let id_attribute = BTreeMap::from([("id".to_owned(), serde_json::json!("b1"))]);
    let block = element("blockContainer", id_attribute, vec![paragraph]);
    let group = element("blockGroup", BTreeMap::new(), vec![block]);
    let id = workspace
        .create_doc(notiz_core::update_log::DocKind::Page)
        .unwrap();
    common::save_tree(workspace, tree.set_title(&id, title));
    let content = export::maps_update(&BTreeMap::new(), &[group]).unwrap();
    workspace.save_updates(&id, vec![content]).unwrap();
    id
}

#[test]
fn tags_go_out_with_the_markdown_export_and_come_back_with_its_import() {
    let (dir, original) = common::open();
    let tree_ids = common::Tree::new();
    let page = paragraph_page(&original, &tree_ids, "Reise", "Koffer packen");
    change_tree(&original, |doc| {
        let defs = doc.get_or_insert_map("tagDefs");
        let assigned = doc.get_or_insert_map("pageTags");
        let mut txn = doc.transact_mut();
        for (id, name) in [("t1", "Urlaub"), ("t2", "Sagte \"ja\""), ("t3", "Gelöscht")] {
            let entry = defs.insert(&mut txn, id, yrs::MapPrelim::default());
            entry.insert(&mut txn, "name", name);
            entry.insert(&mut txn, "color", "green");
            assigned.insert(&mut txn, format!("{page}:{id}"), 1.0);
        }
        let Some(Out::YMap(gone)) = defs.get(&txn, "t3") else {
            panic!()
        };
        gone.insert(&mut txn, "deletedAt", 2.0);
    });
    let zip = dir.path().join("markdown.zip");
    original
        .export_markdown(
            &zip,
            &notiz_core::export::MarkdownOptions {
                root: None,
                untitled: "Ohne Titel".into(),
                attachments_folder: "Anhänge".into(),
                collection_headers: collection::csv::CsvHeaders {
                    title: "Titel".into(),
                    created: "Erstellt".into(),
                    changed: "Geändert".into(),
                },
                done_tag: "erledigt".into(),
            },
        )
        .unwrap();
    let mut file = zip::ZipArchive::new(std::fs::File::open(&zip).unwrap()).unwrap();
    let mut text = String::new();
    file.by_name("Reise.md")
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    assert_eq!(
        text,
        "---\ntags:\n  - \"Sagte \\\"ja\\\"\"\n  - \"Urlaub\"\n---\n\n# Reise\n\nKoffer packen\n"
    );

    let (_other, copy) = common::open();
    import(&copy, &zip);
    let (tags, _) = tags_of(&copy);
    assert_eq!(tags["Reise"], vec!["Sagte \"ja\"", "Urlaub"]);
    let content = text_of(&copy, &tree(&copy)["Reise"].0).text;
    assert_eq!(content.trim(), "Koffer packen");
}
