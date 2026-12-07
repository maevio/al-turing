//! The frame of an import (roadmap M9-1, IO-10, BH-BIG-10, BH-UR-12, D-83, DS-T35): nothing is visible
//! before everything is read; it lands below one page of its own, whose content is the report; what
//! was there stays as it was; cancelling and failing leave no page behind.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests)
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use notiz_core::crdt_text;
use notiz_core::error::CoreError;
use notiz_core::export::{Node, Run};
use notiz_core::import::{
    IMPORT_ROOT, ImportControl, ImportLabels, ImportOutcome, ImportPhase, ImportProgress,
    ImportResult, ImportSource, Importer,
};
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Doc, Map, Out, ReadTxn, Transact, Update};

mod common;

fn labels() -> ImportLabels {
    ImportLabels {
        title: "Import: {name}".into(),
        summary: "{pages} Seiten, {attachments} Anhänge".into(),
        complete: "Alles übernommen.".into(),
        problems: "Nicht übernommen".into(),
        findings: BTreeMap::from([("kaputt".to_owned(), "Datei beschädigt".to_owned())]),
    }
}

fn paragraph(line: &str) -> Vec<Node> {
    let element = |name: &str, children: Vec<Node>| Node::Element {
        element: name.into(),
        attributes: BTreeMap::new(),
        children,
    };
    let text = vec![Run {
        insert: line.into(),
        attributes: BTreeMap::new(),
    }];
    vec![element(
        "blockGroup",
        vec![element(
            "blockContainer",
            vec![element("paragraph", vec![Node::Text { text }])],
        )],
    )]
}

/// Reads a small tree of pages, a file, one problem.
struct Sample {
    fail: bool,
}

impl ImportSource for Sample {
    fn name(&self) -> String {
        "Beispiel.zip".into()
    }

    fn read(&mut self, importer: &mut Importer<'_>) -> Result<(), CoreError> {
        importer.step(0, 3)?;
        let top = importer.add_page(None, "Oben", paragraph("Text oben Zaunkönig"));
        importer.step(1, 3)?;
        importer.add_page(Some(&top), "Unten", paragraph("Text unten"));
        importer.add_page(None, "Daneben", paragraph("Text daneben"));
        importer.add_attachment(b"Bilddaten", "image/png", Some("bild.png"))?;
        importer.finding("kaputt", "Oben/film.mov", Some("12 Bytes".into()));
        importer.finding("unbekannt", "Oben/x.bin", None);
        if self.fail {
            return Err(CoreError::Export("die Datei endet mitten im Archiv".into()));
        }
        importer.step(3, 3)
    }
}

fn run(workspace: &Workspace, source: &mut dyn ImportSource) -> Result<ImportOutcome, CoreError> {
    let cancel = AtomicBool::new(false);
    let quiet = |_: ImportProgress| {};
    workspace.run_import(
        source,
        &labels(),
        &ImportControl {
            cancel: &cancel,
            progress: &quiet,
        },
    )
}

fn done(outcome: ImportOutcome) -> ImportResult {
    match outcome {
        ImportOutcome::Done(result) => result,
        ImportOutcome::Cancelled => panic!("cancelled"),
    }
}

/// The page tree as stored: id, title, parent, key, whether it is an import's top.
fn pages(workspace: &Workspace) -> Vec<(String, String, Option<String>, String, bool)> {
    let doc = Doc::new();
    let state = workspace.load_state(workspace.workspace_doc_id()).unwrap();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state).unwrap())
        .unwrap();
    let txn = doc.transact();
    let Some(pages) = txn.get_map("pages") else {
        return Vec::new();
    };
    let mut rows: Vec<_> = pages
        .iter(&txn)
        .map(|(id, entry)| {
            let Out::YMap(entry) = entry else {
                panic!("not a map")
            };
            let text = |key: &str| match entry.get(&txn, key) {
                Some(Out::Any(yrs::Any::String(value))) => Some(value.to_string()),
                _ => None,
            };
            (
                id.to_owned(),
                text("title").unwrap_or_default(),
                text("parentId"),
                text("sortKey").unwrap_or_default(),
                entry.get(&txn, IMPORT_ROOT).is_some(),
            )
        })
        .collect();
    rows.sort_by(|a, b| a.3.as_bytes().cmp(b.3.as_bytes()));
    rows
}

fn text_of(workspace: &Workspace, id: &str) -> String {
    crdt_text::page_content(&workspace.load_state(id).unwrap())
        .unwrap()
        .text
}

#[test]
fn lands_below_one_page_of_its_own_after_what_was_there() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let before = common::add_page(&workspace, &tree, "Vorher", "Bleibt wie es ist");
    let unchanged = workspace.load_state(&before).unwrap();

    let result = done(run(&workspace, &mut Sample { fail: false }).unwrap());
    assert_eq!((result.pages, result.attachments), (3, 1));
    assert_eq!(result.findings.len(), 2);

    let rows = pages(&workspace);
    assert_eq!(rows.len(), 5);
    let root = rows.iter().find(|row| row.0 == result.root_id).unwrap();
    assert_eq!(root.1, "Import: Beispiel.zip");
    assert_eq!(root.2, None);
    assert!(root.4, "marked as the top of an import");
    let before_row = rows.iter().find(|row| row.0 == before).unwrap();
    assert!(
        root.3.as_bytes() > before_row.3.as_bytes(),
        "after what was there"
    );
    assert!(!before_row.4);

    let named = |title: &str| rows.iter().find(|row| row.1 == title).unwrap();
    assert_eq!(named("Oben").2.as_deref(), Some(result.root_id.as_str()));
    assert_eq!(named("Unten").2.as_deref(), Some(named("Oben").0.as_str()));
    assert_eq!(named("Daneben").2.as_deref(), Some(result.root_id.as_str()));
    assert!(named("Oben").3.as_bytes() < named("Daneben").3.as_bytes());
    assert_eq!(text_of(&workspace, &named("Unten").0), "Text unten");

    // BH-UR-12: what was there stays as it was.
    assert_eq!(workspace.load_state(&before).unwrap(), unchanged);
}

#[test]
fn the_report_says_what_came_over_and_what_did_not_with_where_it_was() {
    let (_dir, workspace) = common::open();
    let result = done(run(&workspace, &mut Sample { fail: false }).unwrap());
    let report = text_of(&workspace, &result.root_id);
    assert!(report.contains("3 Seiten, 1 Anhänge"), "{report}");
    assert!(report.contains("Nicht übernommen"));
    assert!(
        report.contains("Oben/film.mov: Datei beschädigt (12 Bytes)"),
        "{report}"
    );
    // A finding without a text of its own is still reported.
    assert!(report.contains("Oben/x.bin: unbekannt"), "{report}");

    struct Clean;
    impl ImportSource for Clean {
        fn name(&self) -> String {
            "Sauber".into()
        }
        fn read(&mut self, importer: &mut Importer<'_>) -> Result<(), CoreError> {
            importer.add_page(None, "Seite", paragraph("x"));
            Ok(())
        }
    }
    let result = done(run(&workspace, &mut Clean).unwrap());
    let report = text_of(&workspace, &result.root_id);
    assert!(report.contains("Alles übernommen."), "{report}");
    assert!(!report.contains("Nicht übernommen"));
}

#[test]
fn cancelling_leaves_no_page_and_failing_neither() {
    let (_dir, workspace) = common::open();
    let cancel = AtomicBool::new(false);
    let seen = Mutex::new(Vec::new());
    let progress = |step: ImportProgress| {
        seen.lock().unwrap().push(step);
        // The user cancels after the first page.
        if step.done == 1 {
            cancel.store(true, Ordering::Relaxed);
        }
    };
    let outcome = workspace
        .run_import(
            &mut Sample { fail: false },
            &labels(),
            &ImportControl {
                cancel: &cancel,
                progress: &progress,
            },
        )
        .unwrap();
    assert_eq!(outcome, ImportOutcome::Cancelled);
    assert!(pages(&workspace).is_empty());

    let failed = run(&workspace, &mut Sample { fail: true });
    assert!(failed.is_err());
    assert!(pages(&workspace).is_empty());
}

#[test]
fn tells_how_far_it_is() {
    let (_dir, workspace) = common::open();
    let cancel = AtomicBool::new(false);
    let seen = Mutex::new(Vec::new());
    let progress = |step: ImportProgress| seen.lock().unwrap().push(step);
    done(
        workspace
            .run_import(
                &mut Sample { fail: false },
                &labels(),
                &ImportControl {
                    cancel: &cancel,
                    progress: &progress,
                },
            )
            .unwrap(),
    );
    let seen = seen.lock().unwrap();
    assert_eq!(seen.first().map(|step| step.total), Some(3));
    assert_eq!(
        seen.last().map(|step| step.phase),
        Some(ImportPhase::Storing)
    );
}

#[test]
fn what_landed_is_found_and_exported() {
    let (dir, workspace) = common::open();
    let result = done(run(&workspace, &mut Sample { fail: false }).unwrap());
    let started = std::time::Instant::now();
    loop {
        if !workspace.search("Zaunkönig", 5).unwrap().is_empty() {
            break;
        }
        assert!(started.elapsed().as_secs() < 10, "not found");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    // The whole archive still works, and an import of it brings the import's page back with its mark.
    let archive = dir.path().join("alles.zip");
    workspace.export_archive(&archive).unwrap();
    let (_second, other) = common::open();
    other.import_archive(&archive).unwrap();
    let rows = pages(&other);
    let root = rows.iter().find(|row| row.0 == result.root_id).unwrap();
    assert!(root.4);
}

#[test]
fn two_imports_do_not_mix() {
    let (_dir, workspace) = common::open();
    let first = done(run(&workspace, &mut Sample { fail: false }).unwrap());
    let second = done(run(&workspace, &mut Sample { fail: false }).unwrap());
    assert_ne!(first.root_id, second.root_id);
    let rows = pages(&workspace);
    assert_eq!(rows.len(), 8);
    let key = |id: &str| rows.iter().find(|row| row.0 == id).unwrap().3.clone();
    assert!(key(&first.root_id).as_bytes() < key(&second.root_id).as_bytes());
    assert_eq!(rows.iter().filter(|row| row.4).count(), 2);
}
