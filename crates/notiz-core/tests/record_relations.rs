//! Relations between records (roadmap M41-2 to M41-5, DB-15; docs/DATABASES.md §3–5, D-145;
//! DS-T71): links live only in the owning record's document, survive a restart, merge when two
//! devices link at the same time, follow the trash, come back from the documents when the projection
//! is rebuilt, and only link records of the target collection. The reverse side of a two-way
//! relation writes into the owning records. Copies keep their links, exports write the titles,
//! and an archive brings the links back.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io::Read;
use std::path::Path;

use notiz_core::collection::csv::{self, CsvHeaders};
use notiz_core::collection::{
    Condition, Filter, PROPERTIES, RecordCopy, VALUE_LINKS, Value, ViewQuery,
};
use notiz_core::export::MarkdownOptions;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use rusqlite::Connection;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, Out, ReadTxn, Transact, Update};

mod common;

/// A property of a collection: id, type and, for a relation, its configuration.
type Property<'a> = (&'a str, &'a str, &'a [(&'a str, &'a str)]);

/// Writes properties into a collection document, as the frontend does.
fn write_schema(workspace: &Workspace, id: &str, properties: &[Property]) {
    let doc = load(workspace, id);
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        for (property, kind, config) in properties {
            let entry = map.insert(&mut txn, *property, MapPrelim::default());
            entry.insert(&mut txn, "name", *property);
            entry.insert(&mut txn, "type", *kind);
            entry.insert(&mut txn, "sortKey", "a0");
            entry.insert(&mut txn, "deletedAt", Any::Null);
            let settings = entry.insert(&mut txn, "config", MapPrelim::default());
            for (key, value) in *config {
                settings.insert(&mut txn, *key, *value);
            }
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
    workspace.refresh_collection(id).unwrap();
}

/// Marks a property as deleted, or brings it back.
fn set_deleted(workspace: &Workspace, collection: &str, property: &str, deleted: bool) {
    let doc = load(workspace, collection);
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        let Some(Out::YMap(entry)) = map.get(&txn, property) else {
            panic!("no property {property}");
        };
        let at = if deleted {
            Any::from(1_800_000_000_000.0)
        } else {
            Any::Null
        };
        entry.insert(&mut txn, "deletedAt", at);
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(collection, vec![update]).unwrap();
    workspace.refresh_collection(collection).unwrap();
}

fn load(workspace: &Workspace, id: &str) -> Doc {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    doc
}

/// A collection in the page tree.
fn collection(workspace: &Workspace, tree: &common::Tree, title: &str) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    common::save_tree(workspace, tree.set_title(&id, title));
    workspace.flush_search_index();
    id
}

fn record(workspace: &Workspace, collection: &str, title: &str) -> String {
    workspace
        .create_records(collection, vec![title.into()])
        .unwrap()
        .remove(0)
        .id
}

fn relation(ids: &[&str]) -> Option<Value> {
    Some(Value::Relation {
        v: ids.iter().map(|id| (*id).to_owned()).collect(),
    })
}

/// Titles of the records a record links to through a property.
fn linked(workspace: &Workspace, record: &str, property: &str) -> Vec<String> {
    workspace.flush_search_index();
    workspace
        .record_info(record)
        .unwrap()
        .unwrap()
        .links
        .remove(property)
        .unwrap_or_default()
        .into_iter()
        .map(|linked| linked.title)
        .collect()
}

/// Two collections: projects with a relation `people` to persons, and three persons.
struct Setup {
    projects: String,
    persons: String,
    project: String,
    anna: String,
    ben: String,
    carla: String,
}

fn setup(workspace: &Workspace, tree: &common::Tree) -> Setup {
    let projects = collection(workspace, tree, "Projekte");
    let persons = collection(workspace, tree, "Personen");
    write_schema(
        workspace,
        &projects,
        &[
            ("people", "relation", &[("target", persons.as_str())]),
            ("note", "text", &[]),
        ],
    );
    write_schema(workspace, &persons, &[("note", "text", &[])]);
    Setup {
        project: record(workspace, &projects, "Umzug"),
        anna: record(workspace, &persons, "Anna"),
        ben: record(workspace, &persons, "Ben"),
        carla: record(workspace, &persons, "Carla"),
        projects,
        persons,
    }
}

/// Like [`setup`], with the relation shown in the persons as `projects` (two-way).
fn two_way(workspace: &Workspace, tree: &common::Tree) -> Setup {
    let projects = collection(workspace, tree, "Projekte");
    let persons = collection(workspace, tree, "Personen");
    write_schema(
        workspace,
        &projects,
        &[(
            "people",
            "relation",
            &[("target", persons.as_str()), ("reverse", "projects")],
        )],
    );
    write_schema(
        workspace,
        &persons,
        &[(
            "projects",
            "relation",
            &[("target", projects.as_str()), ("reverseOf", "people")],
        )],
    );
    Setup {
        project: record(workspace, &projects, "Umzug"),
        anna: record(workspace, &persons, "Anna"),
        ben: record(workspace, &persons, "Ben"),
        carla: record(workspace, &persons, "Carla"),
        projects,
        persons,
    }
}

#[test]
fn ds_t71_links_survive_a_restart_in_the_order_they_were_linked() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journal) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journal).unwrap();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);

    let before = workspace
        .set_record_value(&s.project, "people", relation(&[&s.ben, &s.anna]))
        .unwrap();
    assert_eq!(before, None);
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben", "Anna"]);
    // Links that stay keep their place; a new one comes last, whatever order is sent.
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.carla, &s.anna, &s.ben]))
        .unwrap();
    assert_eq!(
        linked(&workspace, &s.project, "people"),
        ["Ben", "Anna", "Carla"]
    );
    // Nothing is written into the linked records.
    let anna = load(&workspace, &s.anna);
    assert!(anna.transact().get_map(VALUE_LINKS).is_none());
    workspace.close().unwrap();

    let workspace = Workspace::open(&folder, &journal).unwrap();
    assert_eq!(
        linked(&workspace, &s.project, "people"),
        ["Ben", "Anna", "Carla"]
    );
    // The rows of a view carry them as well.
    let page = workspace
        .query_view(&s.projects, &ViewQuery::default(), 0, 10)
        .unwrap();
    let ids: Vec<&str> = page.rows[0].links["people"]
        .iter()
        .map(|linked| linked.id.as_str())
        .collect();
    assert_eq!(ids, [s.ben.as_str(), s.anna.as_str(), s.carla.as_str()]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_the_value_before_comes_back_for_undo() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna, &s.ben]))
        .unwrap();

    let before = workspace
        .set_record_value(&s.project, "people", relation(&[&s.carla]))
        .unwrap();
    assert_eq!(before, relation(&[&s.anna, &s.ben]));
    let cleared = workspace
        .set_record_value(&s.project, "people", before)
        .unwrap();
    assert_eq!(cleared, relation(&[&s.carla]));
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna", "Ben"]);
    let gone = workspace
        .set_record_value(&s.project, "people", None)
        .unwrap();
    assert_eq!(gone, relation(&[&s.anna, &s.ben]));
    assert!(linked(&workspace, &s.project, "people").is_empty());
    workspace.close().unwrap();
}

#[test]
fn ds_t71_only_records_of_the_target_are_linked() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    let other = record(&workspace, &s.projects, "Garten");

    for wrong in [other.as_str(), "no-such-record", "a/b", ""] {
        let result = workspace.set_record_value(&s.project, "people", relation(&[wrong]));
        assert!(result.is_err(), "{wrong:?} was linked");
    }
    // A relation takes only links, and other properties take none.
    assert!(
        workspace
            .set_record_value(&s.project, "people", Some(Value::Text { v: "Anna".into() }))
            .is_err()
    );
    assert!(
        workspace
            .set_record_value(&s.project, "note", relation(&[&s.anna]))
            .is_err()
    );
    assert!(linked(&workspace, &s.project, "people").is_empty());
    let doc = load(&workspace, &s.project);
    assert!(
        doc.transact()
            .get_map(VALUE_LINKS)
            .is_none_or(|links| links.len(&doc.transact()) == 0)
    );
    workspace.close().unwrap();
}

#[test]
fn ds_t71_records_in_the_trash_are_left_out_and_come_back() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna, &s.ben]))
        .unwrap();

    workspace.trash_records(vec![s.ben.clone()], true).unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna"]);
    workspace.trash_records(vec![s.ben.clone()], false).unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna", "Ben"]);

    // With the linked collection in the trash, its records are hidden and come back with it.
    common::save_tree(&workspace, tree.trash(&s.persons));
    workspace.flush_search_index();
    assert!(linked(&workspace, &s.project, "people").is_empty());
    common::save_tree(
        &workspace,
        tree.set_field(&s.persons, "trashedAt", Any::Null),
    );
    workspace.flush_search_index();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna", "Ben"]);

    // Deleted for good, a record shows nowhere; the link stays in the document, nothing else.
    workspace.trash_records(vec![s.ben.clone()], true).unwrap();
    workspace
        .delete_records_forever(vec![s.ben.clone()])
        .unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna"]);
    let doc = load(&workspace, &s.project);
    let txn = doc.transact();
    let links = txn.get_map(VALUE_LINKS).unwrap();
    assert!(links.get(&txn, &format!("people/{}", s.ben)).is_some());
    drop(txn);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_links_the_interface_cannot_show_stay_when_it_writes() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna, &s.ben]))
        .unwrap();

    // Ben is in the trash: the interface shows Anna only and sends what it shows.
    workspace.trash_records(vec![s.ben.clone()], true).unwrap();
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna, &s.carla]))
        .unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna", "Carla"]);
    let before = workspace
        .set_record_value(&s.project, "people", None)
        .unwrap();
    // The value before names Ben too, so undo brings back all of it.
    assert_eq!(before, relation(&[&s.anna, &s.ben, &s.carla]));
    assert!(linked(&workspace, &s.project, "people").is_empty());
    workspace.trash_records(vec![s.ben.clone()], false).unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben"]);

    // With the linked collection in the trash, nothing shows and nothing is lost.
    common::save_tree(&workspace, tree.trash(&s.persons));
    workspace.flush_search_index();
    workspace
        .set_record_value(&s.project, "people", None)
        .unwrap();
    common::save_tree(
        &workspace,
        tree.set_field(&s.persons, "trashedAt", Any::Null),
    );
    workspace.flush_search_index();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_a_deleted_relation_shows_nothing_until_it_comes_back() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna]))
        .unwrap();

    set_deleted(&workspace, &s.projects, "people", true);
    assert!(linked(&workspace, &s.project, "people").is_empty());
    set_deleted(&workspace, &s.projects, "people", false);
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_links_of_two_devices_at_the_same_time_are_both_kept() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    // Two replicas of the record, each linking another person before they meet: the first link
    // of each, so the map is new on both sides.
    let updates: Vec<Vec<u8>> = [&s.anna, &s.ben]
        .into_iter()
        .map(|person| {
            let doc = load(&workspace, &s.project);
            let before = doc.transact().state_vector();
            let links = doc.get_or_insert_map(VALUE_LINKS);
            links.insert(
                &mut doc.transact_mut(),
                format!("people/{person}"),
                Any::from(1_800_000_000_000.0),
            );
            doc.transact().encode_state_as_update_v1(&before)
        })
        .collect();
    workspace.save_updates(&s.project, updates).unwrap();

    let mut both = linked(&workspace, &s.project, "people");
    both.sort();
    assert_eq!(both, ["Anna", "Ben"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_the_projection_comes_back_from_the_documents() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.carla, &s.anna]))
        .unwrap();
    // The indexer is done with the record, so nothing writes the rows again behind our back.
    workspace.flush_search_index();
    {
        let conn = Connection::open(workspace.dir().join(DATABASE_FILE)).unwrap();
        conn.execute_batch("DELETE FROM record_link;").unwrap();
    }
    assert!(linked(&workspace, &s.project, "people").is_empty());
    workspace.rebuild_collections().unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Carla", "Anna"]);
    workspace.close().unwrap();
}

/// Titles of the projects a filter on `people` lets through, sorted.
fn filtered(workspace: &Workspace, projects: &str, condition: Condition) -> Vec<String> {
    let query = ViewQuery {
        filters: vec![Filter {
            field: "people".into(),
            condition,
        }],
        ..ViewQuery::default()
    };
    let mut titles: Vec<String> = workspace
        .query_view(projects, &query, 0, 100)
        .unwrap()
        .rows
        .into_iter()
        .map(|row| row.title)
        .collect();
    titles.sort();
    titles
}

#[test]
fn ds_t71_filters_ask_whether_and_whom_a_record_links() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    let garden = record(&workspace, &s.projects, "Garten");
    record(&workspace, &s.projects, "Keller");
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna, &s.ben]))
        .unwrap();
    workspace
        .set_record_value(&garden, "people", relation(&[&s.carla]))
        .unwrap();
    let contains = |text: &str| Condition::Contains { text: text.into() };
    let not_contains = |text: &str| Condition::NotContains { text: text.into() };

    assert_eq!(
        filtered(&workspace, &s.projects, Condition::Empty),
        ["Keller"]
    );
    assert_eq!(
        filtered(&workspace, &s.projects, Condition::NotEmpty),
        ["Garten", "Umzug"]
    );
    // Titles without regard to case and accents, parts of words are enough.
    assert_eq!(
        filtered(&workspace, &s.projects, contains("ANN")),
        ["Umzug"]
    );
    assert_eq!(
        filtered(&workspace, &s.projects, not_contains("ann")),
        ["Garten", "Keller"]
    );

    // A record in the trash is no link, as on screen.
    workspace
        .trash_records(vec![s.carla.clone()], true)
        .unwrap();
    assert_eq!(
        filtered(&workspace, &s.projects, Condition::Empty),
        ["Garten", "Keller"]
    );
    // With the linked collection in the trash, every record counts as empty.
    common::save_tree(&workspace, tree.trash(&s.persons));
    workspace.flush_search_index();
    assert_eq!(
        filtered(&workspace, &s.projects, Condition::Empty),
        ["Garten", "Keller", "Umzug"]
    );
    assert!(filtered(&workspace, &s.projects, Condition::NotEmpty).is_empty());
    workspace.close().unwrap();
}

#[test]
fn ds_t71_the_reverse_side_writes_into_the_owning_records() {
    let dir = tempfile::tempdir().unwrap();
    let (folder, journal) = (dir.path().join("ws"), dir.path().join("journal"));
    let workspace = Workspace::open(&folder, &journal).unwrap();
    let tree = common::Tree::new();
    let s = two_way(&workspace, &tree);
    let garden = record(&workspace, &s.projects, "Garten");

    let before = workspace
        .set_record_value(&s.anna, "projects", relation(&[&garden, &s.project]))
        .unwrap();
    assert_eq!(before, None);
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Garten", "Umzug"]);
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna"]);
    assert_eq!(linked(&workspace, &garden, "people"), ["Anna"]);
    // The link lives in the owning record only.
    let anna = load(&workspace, &s.anna);
    assert!(anna.transact().get_map(VALUE_LINKS).is_none());
    let project = load(&workspace, &s.project);
    let txn = project.transact();
    let links = txn.get_map(VALUE_LINKS).unwrap();
    assert!(links.get(&txn, &format!("people/{}", s.anna)).is_some());
    drop(txn);

    // Both sides edit the same links.
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna, &s.ben]))
        .unwrap();
    assert_eq!(linked(&workspace, &s.ben, "projects"), ["Umzug"]);
    let before = workspace
        .set_record_value(&s.anna, "projects", relation(&[&garden]))
        .unwrap();
    assert_eq!(before, relation(&[&garden, &s.project]));
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben"]);
    // Undo links Anna again, at the end of the project's list.
    workspace
        .set_record_value(&s.anna, "projects", before)
        .unwrap();
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben", "Anna"]);
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Garten", "Umzug"]);

    // Only records of the owning collection can link.
    for wrong in [s.carla.as_str(), "no-such-record", "a/b", ""] {
        let result = workspace.set_record_value(&s.anna, "projects", relation(&[wrong]));
        assert!(result.is_err(), "{wrong:?} was linked");
    }
    assert!(
        workspace
            .set_record_value(&s.anna, "projects", Some(Value::Text { v: "x".into() }))
            .is_err()
    );
    workspace.close().unwrap();

    let workspace = Workspace::open(&folder, &journal).unwrap();
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Garten", "Umzug"]);
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben", "Anna"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_owning_records_the_interface_cannot_show_stay_linked() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = two_way(&workspace, &tree);
    let garden = record(&workspace, &s.projects, "Garten");
    workspace
        .set_record_value(&s.anna, "projects", relation(&[&s.project, &garden]))
        .unwrap();

    workspace.trash_records(vec![garden.clone()], true).unwrap();
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Umzug"]);
    let before = workspace
        .set_record_value(&s.anna, "projects", None)
        .unwrap();
    assert_eq!(before, relation(&[&s.project, &garden]));
    assert!(linked(&workspace, &s.anna, "projects").is_empty());
    workspace
        .trash_records(vec![garden.clone()], false)
        .unwrap();
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Garten"]);
    assert_eq!(linked(&workspace, &garden, "people"), ["Anna"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_the_reverse_side_follows_its_owning_property() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = two_way(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.anna]))
        .unwrap();
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Umzug"]);

    // Without its owning property the reverse side shows nothing and takes nothing.
    set_deleted(&workspace, &s.projects, "people", true);
    assert!(linked(&workspace, &s.anna, "projects").is_empty());
    assert!(
        workspace
            .set_record_value(&s.ben, "projects", relation(&[&s.project]))
            .is_err()
    );
    set_deleted(&workspace, &s.projects, "people", false);
    assert_eq!(linked(&workspace, &s.anna, "projects"), ["Umzug"]);

    // Deleting the reverse property only takes the view from the other side away.
    set_deleted(&workspace, &s.persons, "projects", true);
    assert!(linked(&workspace, &s.anna, "projects").is_empty());
    assert_eq!(linked(&workspace, &s.project, "people"), ["Anna"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_a_two_way_relation_within_one_collection() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let tasks = collection(&workspace, &tree, "Aufgaben");
    write_schema(
        &workspace,
        &tasks,
        &[
            (
                "blocks",
                "relation",
                &[("target", tasks.as_str()), ("reverse", "blockedBy")],
            ),
            (
                "blockedBy",
                "relation",
                &[("target", tasks.as_str()), ("reverseOf", "blocks")],
            ),
        ],
    );
    let paint = record(&workspace, &tasks, "Streichen");
    let sand = record(&workspace, &tasks, "Schleifen");

    workspace
        .set_record_value(&paint, "blockedBy", relation(&[&sand]))
        .unwrap();
    assert_eq!(linked(&workspace, &sand, "blocks"), ["Streichen"]);
    assert_eq!(linked(&workspace, &paint, "blockedBy"), ["Schleifen"]);
    assert!(linked(&workspace, &paint, "blocks").is_empty());
    workspace.close().unwrap();
}

/// The ids of the records a record links to through a property.
#[test]
fn ds_t71_new_links_come_after_those_just_made() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = two_way(&workspace, &tree);
    let garden = record(&workspace, &s.projects, "Garten");
    // Links written right after others never share their time, whatever the ids.
    for _ in 0..5 {
        workspace
            .set_record_value(&s.project, "people", relation(&[&s.ben, &s.anna]))
            .unwrap();
        workspace
            .set_record_value(&s.project, "people", relation(&[&s.ben, &s.anna, &s.carla]))
            .unwrap();
        assert_eq!(
            linked(&workspace, &s.project, "people"),
            ["Ben", "Anna", "Carla"]
        );
        workspace
            .set_record_value(&s.anna, "projects", relation(&[&s.project]))
            .unwrap();
        workspace
            .set_record_value(&s.anna, "projects", relation(&[&s.project, &garden]))
            .unwrap();
        assert_eq!(linked(&workspace, &s.anna, "projects"), ["Umzug", "Garten"]);
        workspace
            .set_record_value(&s.project, "people", None)
            .unwrap();
        workspace
            .set_record_value(&s.anna, "projects", None)
            .unwrap();
    }
    workspace.close().unwrap();
}

#[test]
fn ds_t71_the_reverse_side_is_not_written_on_a_template() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = two_way(&workspace, &tree);
    let template = workspace
        .copy_record(
            &s.anna,
            RecordCopy {
                title: "Vorlage".into(),
                template: true,
                content: Doc::new().transact_mut().encode_update_v1(),
            },
        )
        .unwrap();
    let error = workspace
        .set_record_value(&template.id, "projects", relation(&[&s.project]))
        .unwrap_err();
    assert!(error.to_string().contains("template"), "{error}");
    // Nothing was written into the owning record.
    assert!(linked(&workspace, &s.project, "people").is_empty());
    let project = load(&workspace, &s.project);
    assert!(project.transact().get_map(VALUE_LINKS).is_none());
    workspace.close().unwrap();
}

fn linked_ids(workspace: &Workspace, record: &str, property: &str) -> Vec<String> {
    workspace.flush_search_index();
    workspace
        .record_info(record)
        .unwrap()
        .unwrap()
        .links
        .remove(property)
        .unwrap_or_default()
        .into_iter()
        .map(|linked| linked.id)
        .collect()
}

#[test]
fn ds_t71_a_copy_of_a_record_links_the_same_records() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.ben, &s.anna]))
        .unwrap();
    for template in [false, true] {
        let copy = workspace
            .copy_record(
                &s.project,
                RecordCopy {
                    title: "Umzug (Kopie)".into(),
                    template,
                    content: Doc::new().transact_mut().encode_update_v1(),
                },
            )
            .unwrap();
        // In the same order: the links keep their times.
        assert_eq!(
            linked(&workspace, &copy.id, "people"),
            ["Ben", "Anna"],
            "as a template: {template}"
        );
    }
    assert_eq!(linked(&workspace, &s.project, "people"), ["Ben", "Anna"]);
    workspace.close().unwrap();
}

#[test]
fn ds_t71_a_duplicate_links_the_copies_of_its_own_records() {
    let (_dir, workspace) = common::open();
    let tree = common::Tree::new();
    let tasks = collection(&workspace, &tree, "Aufgaben");
    let persons = collection(&workspace, &tree, "Personen");
    write_schema(
        &workspace,
        &tasks,
        &[
            (
                "blocks",
                "relation",
                &[("target", tasks.as_str()), ("reverse", "blockedBy")],
            ),
            (
                "blockedBy",
                "relation",
                &[("target", tasks.as_str()), ("reverseOf", "blocks")],
            ),
            (
                "people",
                "relation",
                &[("target", persons.as_str()), ("reverse", "tasks")],
            ),
        ],
    );
    write_schema(
        &workspace,
        &persons,
        &[(
            "tasks",
            "relation",
            &[("target", tasks.as_str()), ("reverseOf", "people")],
        )],
    );
    let paint = record(&workspace, &tasks, "Streichen");
    let sand = record(&workspace, &tasks, "Schleifen");
    let wash = record(&workspace, &tasks, "Waschen");
    let anna = record(&workspace, &persons, "Anna");
    workspace
        .set_record_value(&sand, "blocks", relation(&[&paint, &wash]))
        .unwrap();
    workspace
        .set_record_value(&paint, "people", relation(&[&anna]))
        .unwrap();
    workspace.trash_records(vec![wash.clone()], true).unwrap();

    let copy = collection(&workspace, &tree, "Aufgaben (Kopie)");
    let copies = workspace.copy_records_into(&tasks, &copy).unwrap();
    // The schema follows from the frontend: relations within the collection point to the copy, and
    // the copy shows in no other collection.
    write_schema(
        &workspace,
        &copy,
        &[
            (
                "blocks",
                "relation",
                &[("target", copy.as_str()), ("reverse", "blockedBy")],
            ),
            (
                "blockedBy",
                "relation",
                &[("target", copy.as_str()), ("reverseOf", "blocks")],
            ),
            ("people", "relation", &[("target", persons.as_str())]),
        ],
    );
    let copy_of = |source: &str| {
        copies
            .iter()
            .find(|copied| copied.source_id == source)
            .map(|copied| copied.id.clone())
            .unwrap()
    };
    let (paint2, sand2) = (copy_of(&paint), copy_of(&sand));

    // Within the duplicate, links point to the copies; the record in the trash was not copied, and
    // its link goes.
    assert_eq!(linked_ids(&workspace, &sand2, "blocks"), [paint2.as_str()]);
    assert_eq!(
        linked_ids(&workspace, &paint2, "blockedBy"),
        [sand2.as_str()]
    );
    let doc = load(&workspace, &sand2);
    let txn = doc.transact();
    let links = txn.get_map(VALUE_LINKS).unwrap();
    assert_eq!(links.len(&txn), 1, "no link to the record left behind");
    drop(txn);
    // Links into another collection stay; the other side lists only the original.
    assert_eq!(linked_ids(&workspace, &paint2, "people"), [anna.as_str()]);
    assert_eq!(linked_ids(&workspace, &anna, "tasks"), [paint.as_str()]);
    // The original keeps its links, the one in the trash included.
    assert_eq!(linked_ids(&workspace, &sand, "blocks"), [paint.as_str()]);
    workspace.trash_records(vec![wash.clone()], false).unwrap();
    assert_eq!(
        linked_ids(&workspace, &sand, "blocks"),
        [paint.as_str(), wash.as_str()]
    );

    // Writing the other side leaves the duplicate alone, and the value before does not name it.
    let before = workspace.set_record_value(&anna, "tasks", None).unwrap();
    assert_eq!(before, relation(&[&paint]));
    assert!(linked_ids(&workspace, &paint, "people").is_empty());
    assert_eq!(linked_ids(&workspace, &paint2, "people"), [anna.as_str()]);
    workspace.close().unwrap();
}

fn headers() -> CsvHeaders {
    CsvHeaders {
        title: "Titel".into(),
        created: "Erstellt".into(),
        changed: "Geändert".into(),
    }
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

#[test]
fn ds_t71_exports_write_the_titles_of_linked_records() {
    let (dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = setup(&workspace, &tree);
    let dana = record(&workspace, &s.persons, "Weber, Dana");
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.ben, &dana, &s.carla]))
        .unwrap();
    // A record in the trash shows nowhere, so it is not exported either.
    workspace
        .trash_records(vec![s.carla.clone()], true)
        .unwrap();

    let target = dir.path().join("projekte.csv");
    let fields = vec!["people".to_owned()];
    workspace
        .export_csv(
            &s.projects,
            &ViewQuery::default(),
            &fields,
            &headers(),
            &target,
        )
        .unwrap();
    let parsed = csv::parse(&std::fs::read(&target).unwrap());
    assert_eq!(parsed.headers, ["Titel", "people"]);
    assert_eq!(parsed.rows, [["Umzug", "Ben, Weber\\, Dana"]]);

    let archive = dir.path().join("alles.zip");
    let options = MarkdownOptions {
        root: None,
        untitled: "Ohne Titel".into(),
        attachments_folder: "Anhänge".into(),
        collection_headers: headers(),
        done_tag: "erledigt".into(),
    };
    workspace.export_markdown(&archive, &options).unwrap();
    let files = entries(&archive);
    let page = String::from_utf8(files["Projekte/Umzug.md"].clone()).unwrap();
    // Markdown marks the backslash in turn, so the page reads like the cell.
    assert!(page.contains("- people: Ben, Weber\\\\, Dana"), "{page}");
    let table = String::from_utf8_lossy(&files["Projekte.csv"]).into_owned();
    assert!(table.contains("\"Ben, Weber\\, Dana\""), "{table}");
    workspace.close().unwrap();
}

#[test]
fn ds_t71_links_come_back_from_an_archive() {
    let (dir, workspace) = common::open();
    let tree = common::Tree::new();
    let s = two_way(&workspace, &tree);
    workspace
        .set_record_value(&s.project, "people", relation(&[&s.ben, &s.anna]))
        .unwrap();
    let archive = dir.path().join("alles.zip");
    workspace.export_archive(&archive).unwrap();
    workspace.close().unwrap();

    let (_other, imported) = common::open();
    imported.import_archive(&archive).unwrap();
    assert_eq!(linked(&imported, &s.project, "people"), ["Ben", "Anna"]);
    assert_eq!(linked(&imported, &s.anna, "projects"), ["Umzug"]);
    // Still a two-way relation: linking from the other side writes into the project.
    imported
        .set_record_value(&s.carla, "projects", relation(&[&s.project]))
        .unwrap();
    assert_eq!(
        linked(&imported, &s.project, "people"),
        ["Ben", "Anna", "Carla"]
    );
    imported.close().unwrap();
}
