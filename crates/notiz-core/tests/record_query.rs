//! What a view asks for (roadmap M7-4, DB-18, DB-25, DB-26, DB-35, BH-BIG-07; docs/DATABASES.md
//! §5–6): ranges, totals, sorting by every type, filters, the quick search, and that empty values
//! stay at the end.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::collection::{
    Condition, FIELD_CHANGED, FIELD_CREATED, FIELD_TEXT, FIELD_TITLE, Filter, MANUAL_ORDER,
    PROPERTIES, Sort, VIEWS, Value, ViewQuery,
};
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, Out, ReadTxn, Transact, Update};

mod common;

type Options<'a> = &'a [(&'a str, &'a str)];

fn write_schema(workspace: &Workspace, id: &str, properties: &[(&str, &str, Options)]) {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let map = doc.get_or_insert_map(PROPERTIES);
    {
        let mut txn = doc.transact_mut();
        for (property, kind, options) in properties {
            let entry = map.insert(&mut txn, *property, MapPrelim::default());
            entry.insert(&mut txn, "name", *property);
            entry.insert(&mut txn, "type", *kind);
            entry.insert(&mut txn, "sortKey", "a0");
            entry.insert(&mut txn, "deletedAt", Any::Null);
            let list = entry.insert(&mut txn, "options", MapPrelim::default());
            for (at, (option, name)) in options.iter().enumerate() {
                let item = list.insert(&mut txn, *option, MapPrelim::default());
                item.insert(&mut txn, "name", *name);
                item.insert(&mut txn, "sortKey", format!("a{at}"));
            }
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
    workspace.refresh_collection(id).unwrap();
}

fn collection(workspace: &Workspace, properties: &[(&str, &str, Options)]) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    write_schema(workspace, &id, properties);
    id
}

fn sorted(field: &str, descending: bool) -> ViewQuery {
    ViewQuery {
        sorts: vec![Sort {
            field: field.into(),
            descending,
        }],
        ..ViewQuery::default()
    }
}

fn filtered(field: &str, condition: Condition) -> ViewQuery {
    ViewQuery {
        filters: vec![Filter {
            field: field.into(),
            condition,
        }],
        ..ViewQuery::default()
    }
}

fn titles(workspace: &Workspace, id: &str, query: &ViewQuery) -> Vec<String> {
    workspace
        .query_view(id, query, 0, 100)
        .unwrap()
        .rows
        .into_iter()
        .map(|row| row.title)
        .collect()
}

/// Records with these titles, in this order of creation; returns their ids.
fn records(workspace: &Workspace, id: &str, names: &[&str]) -> Vec<String> {
    workspace
        .create_records(id, names.iter().map(|name| (*name).to_owned()).collect())
        .unwrap()
        .into_iter()
        .map(|row| row.id)
        .collect()
}

#[test]
fn ranges_come_with_the_total_and_values() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("n", "number", &[])]);
    let names: Vec<String> = (0..25).map(|at| format!("Eintrag {at:02}")).collect();
    let rows = workspace.create_records(&id, names).unwrap();
    workspace
        .set_record_value(&rows[12].id, "n", Some(Value::Number { v: 7.0 }))
        .unwrap();

    let page = workspace
        .query_view(&id, &ViewQuery::default(), 10, 5)
        .unwrap();
    assert_eq!(page.total, 25);
    let shown: Vec<&str> = page.rows.iter().map(|row| row.title.as_str()).collect();
    assert_eq!(
        shown,
        [
            "Eintrag 10",
            "Eintrag 11",
            "Eintrag 12",
            "Eintrag 13",
            "Eintrag 14"
        ]
    );
    assert_eq!(page.rows[2].values["n"], Value::Number { v: 7.0 });
    assert!(page.rows[0].values.is_empty());

    // Past the end: no rows, the same total.
    let past = workspace
        .query_view(&id, &ViewQuery::default(), 100, 5)
        .unwrap();
    assert_eq!((past.total, past.rows.len()), (25, 0));

    // The trash is a view of its own.
    workspace
        .trash_records(vec![rows[0].id.clone()], true)
        .unwrap();
    let trash = ViewQuery {
        trashed: true,
        ..ViewQuery::default()
    };
    assert_eq!(titles(&workspace, &id, &trash), ["Eintrag 00"]);
    let page = workspace
        .query_view(&id, &ViewQuery::default(), 0, 1)
        .unwrap();
    assert_eq!(page.total, 24);
    workspace.close().unwrap();
}

#[test]
fn every_type_sorts_and_empty_values_stay_at_the_end() {
    let (_dir, workspace) = common::open();
    let options: Options = &[("o1", "Zuerst"), ("o2", "Danach"), ("o3", "Zuletzt")];
    let id = collection(
        &workspace,
        &[
            ("text", "text", &[]),
            ("num", "number", &[]),
            ("day", "date", &[]),
            ("done", "checkbox", &[]),
            ("one", "select", options),
            ("many", "multiSelect", options),
        ],
    );
    let [a, b, c, _empty] = &records(&workspace, &id, &["A", "B", "C", ""])[..] else {
        panic!("four records");
    };
    let set = |record: &str, property: &str, value: Value| {
        workspace
            .set_record_value(record, property, Some(value))
            .unwrap();
    };
    let text = |v: &str| Value::Text { v: v.into() };
    let date = |start: &str| Value::Date {
        start: start.into(),
        end: None,
        tz: None,
    };
    set(a, "text", text("Zucker"));
    set(b, "text", text("äpfel"));
    set(c, "text", text("Birne"));
    set(a, "num", Value::Number { v: 10.0 });
    set(b, "num", Value::Number { v: -1.5 });
    set(c, "num", Value::Number { v: 2.0 });
    set(a, "day", date("2026-10-28"));
    set(b, "day", date("2026-10-27T23:30:00+00:00"));
    set(c, "day", date("2026-11-01"));
    set(a, "done", Value::Checkbox { v: true });
    set(b, "done", Value::Checkbox { v: false });
    // Options sort by their place in the schema, not by id or name.
    set(a, "one", Value::Select { v: "o3".into() });
    set(b, "one", Value::Select { v: "o1".into() });
    set(c, "one", Value::Select { v: "o2".into() });
    set(
        a,
        "many",
        Value::MultiSelect {
            v: vec!["o3".into()],
        },
    );
    set(
        b,
        "many",
        Value::MultiSelect {
            v: vec!["o2".into(), "o3".into()],
        },
    );
    set(
        c,
        "many",
        Value::MultiSelect {
            v: vec!["o1".into(), "o3".into()],
        },
    );

    let up = |field: &str| titles(&workspace, &id, &sorted(field, false));
    let down = |field: &str| titles(&workspace, &id, &sorted(field, true));
    assert_eq!(
        up("text"),
        ["B", "C", "A", ""],
        "äpfel next to A, not after Z"
    );
    assert_eq!(down("text"), ["A", "C", "B", ""]);
    assert_eq!(up("num"), ["B", "C", "A", ""]);
    assert_eq!(down("num"), ["A", "C", "B", ""]);
    assert_eq!(up("day"), ["B", "A", "C", ""]);
    assert_eq!(down("day"), ["C", "A", "B", ""]);
    assert_eq!(up("one"), ["B", "C", "A", ""]);
    assert_eq!(down("one"), ["A", "C", "B", ""]);
    assert_eq!(up("many"), ["C", "B", "A", ""]);
    assert_eq!(down("many"), ["A", "B", "C", ""]);
    // An untouched checkbox counts as "no", like one that was switched off.
    assert_eq!(down("done"), ["A", "B", "C", ""]);
    assert_eq!(up("done"), ["B", "C", "", "A"]);
    // The title: an empty one stays last.
    assert_eq!(up(FIELD_TITLE), ["A", "B", "C", ""]);
    assert_eq!(down(FIELD_TITLE), ["C", "B", "A", ""]);
    // Created and changed: what is newer comes last, or first when descending.
    std::thread::sleep(std::time::Duration::from_millis(5));
    records(&workspace, &id, &["Neu"]);
    assert_eq!(up(FIELD_CREATED).last().map(String::as_str), Some("Neu"));
    assert_eq!(down(FIELD_CREATED).first().map(String::as_str), Some("Neu"));
    std::thread::sleep(std::time::Duration::from_millis(5));
    set(a, "num", Value::Number { v: 11.0 });
    assert_eq!(down(FIELD_CHANGED).first().map(String::as_str), Some("A"));
    assert_eq!(up(FIELD_CHANGED).last().map(String::as_str), Some("A"));
    workspace.close().unwrap();
}

#[test]
fn several_sorts_apply_in_order_and_ties_keep_the_order_of_creation() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("n", "number", &[]), ("t", "text", &[])]);
    let ids = records(&workspace, &id, &["a", "b", "c", "d"]);
    for (record, number, text) in [(0, 1.0, "x"), (1, 2.0, "x"), (2, 1.0, "y"), (3, 2.0, "y")] {
        workspace
            .set_record_value(&ids[record], "n", Some(Value::Number { v: number }))
            .unwrap();
        workspace
            .set_record_value(&ids[record], "t", Some(Value::Text { v: text.into() }))
            .unwrap();
    }
    let by_text = sorted("t", true);
    assert_eq!(titles(&workspace, &id, &by_text), ["c", "d", "a", "b"]);
    let both = ViewQuery {
        sorts: vec![
            Sort {
                field: "t".into(),
                descending: true,
            },
            Sort {
                field: "n".into(),
                descending: true,
            },
        ],
        ..ViewQuery::default()
    };
    assert_eq!(titles(&workspace, &id, &both), ["d", "c", "b", "a"]);
    workspace.close().unwrap();
}

#[test]
fn filters_narrow_the_records_and_the_total() {
    let (_dir, workspace) = common::open();
    let options: Options = &[("o1", "Markt"), ("o2", "Bäcker")];
    let id = collection(
        &workspace,
        &[
            ("note", "text", &[]),
            ("num", "number", &[]),
            ("done", "checkbox", &[]),
            ("one", "select", options),
            ("many", "multiSelect", options),
        ],
    );
    let ids = records(&workspace, &id, &["Äpfel", "Birnen", "Leer"]);
    let set = |at: usize, property: &str, value: Value| {
        workspace
            .set_record_value(&ids[at], property, Some(value))
            .unwrap();
    };
    set(
        0,
        "note",
        Value::Text {
            v: "Grüße 100% bio".into(),
        },
    );
    set(
        1,
        "note",
        Value::Text {
            v: "Konventionell".into(),
        },
    );
    set(0, "num", Value::Number { v: 1.0 });
    set(1, "num", Value::Number { v: 5.0 });
    set(0, "done", Value::Checkbox { v: true });
    set(1, "done", Value::Checkbox { v: false });
    set(0, "one", Value::Select { v: "o1".into() });
    set(1, "one", Value::Select { v: "o2".into() });
    set(
        0,
        "many",
        Value::MultiSelect {
            v: vec!["o1".into(), "o2".into()],
        },
    );
    set(
        1,
        "many",
        Value::MultiSelect {
            v: vec!["o2".into()],
        },
    );

    let found =
        |field: &str, condition: Condition| titles(&workspace, &id, &filtered(field, condition));
    let text = |text: &str| text.to_owned();

    // Text: without regard to case and accents; % and _ are ordinary characters.
    assert_eq!(
        found(
            "note",
            Condition::Contains {
                text: text("GRUSSE")
            }
        ),
        ["Äpfel"]
    );
    assert_eq!(
        found("note", Condition::Contains { text: text("100%") }),
        ["Äpfel"]
    );
    assert_eq!(
        found("note", Condition::Contains { text: text("1%0") }),
        [""; 0]
    );
    assert_eq!(
        found("note", Condition::NotContains { text: text("bio") }),
        ["Birnen", "Leer"]
    );
    assert_eq!(
        found(FIELD_TITLE, Condition::Contains { text: text("apf") }),
        ["Äpfel"]
    );

    assert_eq!(
        found(
            "note",
            Condition::TextIs {
                text: text("KONVENTIONELL")
            }
        ),
        ["Birnen"]
    );
    assert_eq!(
        found(
            "note",
            Condition::TextIsNot {
                text: text("konventionell")
            }
        ),
        ["Äpfel", "Leer"]
    );
    assert_eq!(
        found(
            FIELD_TITLE,
            Condition::TextIs {
                text: text("APFEL")
            }
        ),
        ["Äpfel"]
    );

    // Numbers: a record without a value matches no comparison, but "not equal".
    assert_eq!(found("num", Condition::Greater { number: 1.0 }), ["Birnen"]);
    assert_eq!(
        found("num", Condition::GreaterOrEqual { number: 1.0 }),
        ["Äpfel", "Birnen"]
    );
    assert_eq!(found("num", Condition::Less { number: 5.0 }), ["Äpfel"]);
    assert_eq!(
        found("num", Condition::LessOrEqual { number: 5.0 }),
        ["Äpfel", "Birnen"]
    );
    assert_eq!(found("num", Condition::Equals { number: 5.0 }), ["Birnen"]);
    assert_eq!(
        found("num", Condition::NotEquals { number: 5.0 }),
        ["Äpfel", "Leer"]
    );

    // Checkbox: untouched counts as "no".
    assert_eq!(found("done", Condition::Checked), ["Äpfel"]);
    assert_eq!(found("done", Condition::Unchecked), ["Birnen", "Leer"]);

    // Options, single and multiple.
    let one = |id: &str| vec![id.to_owned()];
    assert_eq!(
        found("one", Condition::AnyOption { ids: one("o2") }),
        ["Birnen"]
    );
    assert_eq!(
        found("one", Condition::NoOption { ids: one("o2") }),
        ["Äpfel", "Leer"]
    );
    assert_eq!(
        found("many", Condition::AnyOption { ids: one("o1") }),
        ["Äpfel"]
    );
    assert_eq!(
        found("many", Condition::AnyOption { ids: one("o2") }),
        ["Äpfel", "Birnen"]
    );
    assert_eq!(
        found("many", Condition::NoOption { ids: one("o1") }),
        ["Birnen", "Leer"]
    );

    // Empty and not empty, for every type.
    for property in ["note", "num", "done", "one", "many"] {
        assert_eq!(found(property, Condition::Empty), ["Leer"], "{property}");
        assert_eq!(
            found(property, Condition::NotEmpty),
            ["Äpfel", "Birnen"],
            "{property}"
        );
    }

    // Several filters: all must match, the total counts only what matches.
    let both = ViewQuery {
        filters: vec![
            Filter {
                field: "many".into(),
                condition: Condition::AnyOption { ids: one("o2") },
            },
            Filter {
                field: "num".into(),
                condition: Condition::Greater { number: 2.0 },
            },
        ],
        ..ViewQuery::default()
    };
    let page = workspace.query_view(&id, &both, 0, 10).unwrap();
    assert_eq!(page.total, 1);
    assert_eq!(page.rows[0].title, "Birnen");
    workspace.close().unwrap();
}

#[test]
fn sorts_and_filters_on_unknown_properties_are_left_out() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    records(&workspace, &id, &["a", "b"]);
    assert_eq!(titles(&workspace, &id, &sorted("gone", true)), ["a", "b"]);
    assert_eq!(
        titles(&workspace, &id, &filtered("gone", Condition::Checked)),
        ["a", "b"]
    );
    workspace.close().unwrap();
}

#[test]
fn a_text_that_became_a_number_sorts_and_filters_as_one() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("price", "text", &[])]);
    let ids = records(&workspace, &id, &["zehn", "zwei", "kaputt", "leer"]);
    for (at, text) in [(0, "10"), (1, "2,5"), (2, "viel")] {
        workspace
            .set_record_value(&ids[at], "price", Some(Value::Text { v: text.into() }))
            .unwrap();
    }
    // As text, "10" comes before "2,5".
    assert_eq!(
        titles(&workspace, &id, &sorted("price", false)),
        ["zehn", "zwei", "kaputt", "leer"]
    );
    write_schema(&workspace, &id, &[("price", "number", &[])]);
    // As numbers, 2.5 comes first; what cannot be converted goes with the empty ones.
    assert_eq!(
        titles(&workspace, &id, &sorted("price", false)),
        ["zwei", "zehn", "kaputt", "leer"]
    );
    assert_eq!(
        titles(
            &workspace,
            &id,
            &filtered("price", Condition::Greater { number: 3.0 })
        ),
        ["zehn"]
    );
    workspace.close().unwrap();
}

/// Moves records by hand in a view of the collection document, as the frontend does.
fn move_by_hand(workspace: &Workspace, id: &str, view: &str, moves: &[(&str, f64)]) {
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&workspace.load_state(id).unwrap()).unwrap())
        .unwrap();
    let before = doc.transact().state_vector();
    let views = doc.get_or_insert_map(VIEWS);
    {
        let mut txn = doc.transact_mut();
        let order = match views.get(&txn, view) {
            Some(Out::YMap(existing)) => match existing.get(&txn, MANUAL_ORDER) {
                Some(Out::YMap(order)) => order,
                _ => panic!("a view without an order"),
            },
            _ => {
                let created = views.insert(&mut txn, view, MapPrelim::default());
                created.insert(&mut txn, MANUAL_ORDER, MapPrelim::default())
            }
        };
        for (record, position) in moves {
            order.insert(&mut txn, *record, Any::from(*position));
        }
    }
    let update = doc.transact().encode_state_as_update_v1(&before);
    workspace.save_updates(id, vec![update]).unwrap();
    workspace.refresh_collection(id).unwrap();
}

fn in_view(view: &str) -> ViewQuery {
    ViewQuery {
        manual_view: Some(view.into()),
        ..ViewQuery::default()
    }
}

#[test]
fn records_moved_by_hand_stay_where_they_were_put_in_their_view() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    let rows = workspace
        .create_records(&id, ["a", "b", "c", "d"].map(str::to_owned).to_vec())
        .unwrap();
    let names = |query: &ViewQuery| titles(&workspace, &id, query);
    assert_eq!(names(&in_view("board")), ["a", "b", "c", "d"]);

    // "d" between "a" and "b": halfway between their creation times.
    let between = (rows[0].created_at + rows[1].created_at) as f64 / 2.0;
    move_by_hand(&workspace, &id, "board", &[(rows[3].id.as_str(), between)]);
    assert_eq!(names(&in_view("board")), ["a", "d", "b", "c"]);

    // Other views keep their own order, and a view with a sort ignores the positions.
    assert_eq!(names(&in_view("other")), ["a", "b", "c", "d"]);
    assert_eq!(names(&ViewQuery::default()), ["a", "b", "c", "d"]);
    let sorted_too = ViewQuery {
        sorts: vec![Sort {
            field: FIELD_TITLE.into(),
            descending: true,
        }],
        manual_view: Some("board".into()),
        ..ViewQuery::default()
    };
    assert_eq!(names(&sorted_too), ["d", "c", "b", "a"]);

    // The order is a projection like the others: rebuilt from the collection document.
    {
        let conn =
            rusqlite::Connection::open(workspace.dir().join(notiz_core::workspace::DATABASE_FILE))
                .unwrap();
        conn.execute("DELETE FROM view_position", []).unwrap();
    }
    assert_eq!(names(&in_view("board")), ["a", "b", "c", "d"]);
    workspace.rebuild_collections().unwrap();
    assert_eq!(names(&in_view("board")), ["a", "d", "b", "c"]);
    workspace.close().unwrap();
}

#[test]
fn records_created_together_keep_an_order_of_their_own() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[]);
    let rows = workspace
        .create_records(&id, ["a", "b", "c"].map(str::to_owned).to_vec())
        .unwrap();
    assert!(rows[0].created_at < rows[1].created_at);
    assert!(rows[1].created_at < rows[2].created_at);
    workspace.close().unwrap();
}

#[test]
fn dates_filter_by_the_calendar_day_they_were_entered_on() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("day", "date", &[]), ("note", "text", &[])]);
    let ids = records(
        &workspace,
        &id,
        &[
            "vorher",
            "Tag",
            "spät",
            "früh am Morgen in Tokio",
            "danach",
            "leer",
        ],
    );
    let set = |at: usize, start: &str| {
        workspace
            .set_record_value(
                &ids[at],
                "day",
                Some(Value::Date {
                    start: start.into(),
                    end: None,
                    tz: None,
                }),
            )
            .unwrap();
    };
    set(0, "2026-11-05");
    set(1, "2026-11-06");
    // Late on the day, and early on the day in a zone where it is still the day before in UTC.
    set(2, "2026-11-06T23:30:00+01:00");
    set(3, "2026-11-06T00:30:00+09:00");
    set(4, "2026-11-07");

    let range = |from: Option<&str>, until: Option<&str>| {
        titles(
            &workspace,
            &id,
            &filtered(
                "day",
                Condition::DateRange {
                    from: from.map(str::to_owned),
                    until: until.map(str::to_owned),
                },
            ),
        )
    };
    assert_eq!(
        range(Some("2026-11-06"), Some("2026-11-07")),
        ["Tag", "spät", "früh am Morgen in Tokio"]
    );
    assert_eq!(range(None, Some("2026-11-06")), ["vorher"]);
    assert_eq!(range(Some("2026-11-07"), None), ["danach"]);
    assert_eq!(range(None, None).len(), 5);

    // A text that is no date is on no day, also after the property became a date.
    let note = workspace
        .create_records(&id, vec!["Text".into()])
        .unwrap()
        .remove(0);
    workspace
        .set_record_value(
            &note.id,
            "day",
            Some(Value::Text {
                v: "irgendwann".into(),
            }),
        )
        .unwrap();
    assert_eq!(range(None, None).len(), 5);
    workspace.close().unwrap();
}

#[test]
fn a_new_record_is_found_where_the_order_puts_it() {
    let (_dir, workspace) = common::open();
    let id = collection(&workspace, &[("done", "checkbox", &[])]);
    let ids = records(&workspace, &id, &["a", "b"]);
    workspace
        .set_record_value(&ids[0], "done", Some(Value::Checkbox { v: true }))
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(5));
    let new = records(&workspace, &id, &[""]).remove(0);
    let at = |query: &ViewQuery| workspace.record_position(&id, query, &new).unwrap();
    assert_eq!(at(&ViewQuery::default()), Some(2));
    assert_eq!(at(&sorted(FIELD_CREATED, true)), Some(0));
    assert_eq!(at(&sorted("done", false)), Some(1));
    assert_eq!(at(&filtered("done", Condition::Checked)), None);
    workspace.close().unwrap();
}

fn searched(text: &str, fields: &[&str]) -> Filter {
    Filter {
        field: FIELD_TEXT.into(),
        condition: Condition::Search {
            text: text.into(),
            fields: fields.iter().map(|field| (*field).to_owned()).collect(),
        },
    }
}

#[test]
fn the_quick_search_finds_every_word_in_the_title_or_the_texts_it_is_given() {
    let (_dir, workspace) = common::open();
    let id = collection(
        &workspace,
        &[
            ("note", "text", &[]),
            ("hidden", "text", &[]),
            ("site", "url", &[]),
            ("price", "number", &[]),
        ],
    );
    let ids = records(
        &workspace,
        &id,
        &["Hafermilch", "Brot", "Äpfel", "Kaffee 100%", "Tee_grün"],
    );
    let set = |at: usize, property: &str, value: Value| {
        workspace
            .set_record_value(&ids[at], property, Some(value))
            .unwrap();
    };
    set(
        0,
        "note",
        Value::Text {
            v: "ungesüßt, vom Markt".into(),
        },
    );
    set(
        1,
        "note",
        Value::Text {
            v: "Vollkorn vom Bäcker".into(),
        },
    );
    set(1, "hidden", Value::Text { v: "Hafer".into() });
    set(
        2,
        "site",
        Value::Url {
            v: "https://hof-markt.example".into(),
        },
    );
    set(3, "price", Value::Number { v: 12.0 });
    let fields = ["note", "site", "price"];
    let found = |filters: Vec<Filter>| {
        let query = ViewQuery {
            filters,
            ..ViewQuery::default()
        };
        let total = workspace.query_view(&id, &query, 0, 100).unwrap().total;
        let mut found = titles(&workspace, &id, &query);
        assert_eq!(total, found.len());
        found.sort();
        found
    };
    let search = |text: &str| found(vec![searched(text, &fields)]);

    // Every word somewhere: in the title or in a searched text; case and accents do not count.
    assert_eq!(search("markt"), ["Hafermilch", "Äpfel"]);
    assert_eq!(search("MARKT ungesusst"), ["Hafermilch"]);
    assert_eq!(search("apfel hof"), ["Äpfel"]);
    assert_eq!(search("vom"), ["Brot", "Hafermilch"]);
    // A property the view does not show is not searched, nor is one that holds no text.
    assert_eq!(search("hafer"), ["Hafermilch"]);
    assert_eq!(search("12"), Vec::<String>::new());
    // Signs of LIKE are text.
    assert_eq!(search("100%"), ["Kaffee 100%"]);
    assert_eq!(search("e_g"), ["Tee_grün"]);
    // Nothing typed narrows nothing; the search goes with the other filters.
    assert_eq!(search("  ").len(), 5);
    assert_eq!(
        found(vec![
            searched("vom", &fields),
            Filter {
                field: "note".into(),
                condition: Condition::Contains {
                    text: "bäcker".into(),
                },
            },
        ]),
        ["Brot"]
    );
    workspace.close().unwrap();
}
