//! Calculations over a column of a view (roadmap M34-4, DB-30, D-135): one query on the projections
//! answers how many records a view shows, how many have a value, the sum, smallest and largest
//! number, the earliest and latest date, and how many checkboxes are checked or statuses done. The
//! view's filters apply, the trash does not count, and values are taken as the table shows them.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::{
    ColumnSummary, Condition, FIELD_CREATED, FIELD_TITLE, Filter, PROPERTIES, Value, ViewQuery,
};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, ReadTxn, Transact, Update};

mod common;

/// An option: id, name, phase, deleted.
type OptionSpec<'a> = (&'a str, &'a str, &'a str, bool);

/// Writes properties into the collection's schema: id, type and options.
fn write_properties(workspace: &Workspace, id: &str, properties: &[(&str, &str, &[OptionSpec])]) {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        for (at, (property, kind, options)) in properties.iter().enumerate() {
            let entry = map.insert(&mut txn, *property, MapPrelim::default());
            entry.insert(&mut txn, "name", *property);
            entry.insert(&mut txn, "type", *kind);
            entry.insert(&mut txn, "sortKey", format!("a{at}"));
            entry.insert(&mut txn, "deletedAt", Any::Null);
            let list = entry.insert(&mut txn, "options", MapPrelim::default());
            for (place, (option, name, phase, deleted)) in options.iter().enumerate() {
                let item = list.insert(&mut txn, *option, MapPrelim::default());
                item.insert(&mut txn, "name", *name);
                item.insert(&mut txn, "sortKey", format!("a{place}"));
                item.insert(&mut txn, "phase", *phase);
                item.insert(
                    &mut txn,
                    "deletedAt",
                    if *deleted { Any::from(1.0) } else { Any::Null },
                );
            }
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
    workspace.refresh_collection(id).unwrap();
}

fn summary(workspace: &Workspace, id: &str, query: &ViewQuery, field: &str) -> ColumnSummary {
    workspace.summarize_column(id, query, field).unwrap()
}

fn number(v: f64) -> Value {
    Value::Number { v }
}

fn text(v: &str) -> Value {
    Value::Text { v: v.into() }
}

fn day(start: &str) -> Value {
    Value::Date {
        start: start.into(),
        end: None,
        tz: None,
    }
}

#[test]
fn a_column_adds_up_its_numbers_dates_and_checkboxes_within_the_view() {
    let (_dir, workspace) = common::open();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    write_properties(
        &workspace,
        &id,
        &[
            ("price", "number", &[]),
            ("due", "date", &[]),
            ("bought", "checkbox", &[]),
        ],
    );
    let titles = ["A", "B", "C", "D", "E", ""].map(str::to_owned).to_vec();
    let rows = workspace.create_records(&id, titles).unwrap();
    let set = |at: usize, property: &str, value: Value| {
        workspace
            .set_record_value(&rows[at].id, property, Some(value))
            .unwrap();
    };
    set(0, "price", number(10.0));
    set(1, "price", number(2.5));
    set(2, "price", number(-1.0));
    // Written as text, shown as a number: it counts like one.
    set(3, "price", text("4"));
    // An old text that is no number: filled, but nothing to add.
    set(4, "price", text("viel"));
    set(0, "due", day("2026-12-24"));
    set(1, "due", day("2026-01-05"));
    set(2, "due", day("2026-06-01T10:30"));
    set(0, "bought", Value::Checkbox { v: true });
    set(1, "bought", Value::Checkbox { v: false });
    set(2, "bought", Value::Checkbox { v: true });

    let all = ViewQuery::default();
    let price = summary(&workspace, &id, &all, "price");
    assert_eq!(
        (price.records, price.filled, price.numbers),
        (6, 5, 4),
        "{price:?}"
    );
    assert!((price.sum - 15.5).abs() < 1e-9);
    assert_eq!((price.min, price.max), (Some(-1.0), Some(10.0)));
    assert_eq!(
        (price.first, price.last, price.checked, price.done),
        (None, None, 0, 0)
    );

    let due = summary(&workspace, &id, &all, "due");
    assert_eq!((due.filled, due.numbers), (3, 3));
    assert_eq!(
        (due.first.as_deref(), due.last.as_deref()),
        (Some("2026-01-05"), Some("2026-12-24"))
    );

    let bought = summary(&workspace, &id, &all, "bought");
    assert_eq!((bought.filled, bought.checked), (3, 2));

    // Titles: one is empty.
    let title = summary(&workspace, &id, &all, FIELD_TITLE);
    assert_eq!((title.records, title.filled), (6, 5));

    // Created: from the first to the last record.
    let created = summary(&workspace, &id, &all, FIELD_CREATED);
    let times: Vec<f64> = rows.iter().map(|row| row.created_at as f64).collect();
    assert_eq!(created.numbers, 6);
    assert_eq!(created.min, times.iter().copied().reduce(f64::min));
    assert_eq!(created.max, times.iter().copied().reduce(f64::max));

    // The view's filters apply.
    let positive = ViewQuery {
        filters: vec![Filter {
            field: "price".into(),
            condition: Condition::Greater { number: 0.0 },
        }],
        ..ViewQuery::default()
    };
    let price = summary(&workspace, &id, &positive, "price");
    assert_eq!((price.records, price.numbers), (3, 3));
    assert!((price.sum - 16.5).abs() < 1e-9);
    assert_eq!((price.min, price.max), (Some(2.5), Some(10.0)));

    // Records in the trash do not count.
    workspace
        .trash_records(vec![rows[0].id.clone()], true)
        .unwrap();
    let price = summary(&workspace, &id, &all, "price");
    assert_eq!((price.records, price.numbers), (5, 3));
    assert!((price.sum - 5.5).abs() < 1e-9);
    assert_eq!(price.max, Some(4.0));
    workspace.close().unwrap();
}

#[test]
fn a_status_counts_as_done_what_stands_in_a_done_phase_now() {
    let (_dir, workspace) = common::open();
    let id = workspace.create_doc(DocKind::Database).unwrap();
    let options: [OptionSpec; 5] = [
        ("o1", "Offen", "todo", false),
        ("o2", "In Arbeit", "doing", false),
        ("o3", "Erledigt", "done", false),
        ("o4", "Abgelehnt", "done", false),
        ("o5", "Alt", "done", true),
    ];
    write_properties(&workspace, &id, &[("state", "status", &options)]);
    let titles = ["A", "B", "C", "D", "E"].map(str::to_owned).to_vec();
    let rows = workspace.create_records(&id, titles).unwrap();
    for (row, option) in rows.iter().zip(["o3", "o4", "o1", "o5"]) {
        workspace
            .set_record_value(&row.id, "state", Some(Value::Status { v: option.into() }))
            .unwrap();
    }
    let all = ViewQuery::default();
    let state = summary(&workspace, &id, &all, "state");
    // A deleted option is in no phase, so it is not done (as on the board).
    assert_eq!(
        (state.records, state.filled, state.done, state.numbers),
        (5, 4, 2, 0)
    );

    // Moving an option to "done" counts at once, without touching a record.
    let mut moved = options;
    moved[0].2 = "done";
    write_properties(&workspace, &id, &[("state", "status", &moved)]);
    assert_eq!(summary(&workspace, &id, &all, "state").done, 3);

    // A property that does not exist has no values; the records still count.
    let nothing = summary(&workspace, &id, &all, "nothing");
    assert_eq!(
        nothing,
        ColumnSummary {
            records: 5,
            ..ColumnSummary::default()
        }
    );
    workspace.close().unwrap();
}
