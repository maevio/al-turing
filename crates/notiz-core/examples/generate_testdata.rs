//! Reproducible test data sets from a seed (roadmap M5-7, docs/TESTING.md), and measurements
//! on them. Writes a data folder the app opens with NOTIZ_DATA_DIR (debug builds):
//!
//!   cargo run -p notiz-core --release --example generate_testdata -- klein target/testdata/klein
//!   cargo run -p notiz-core --release --example generate_testdata -- gross target/testdata/gross --measure
//!   cargo run -p notiz-core --release --example generate_testdata -- sammlung target/testdata/sammlung --measure
//!
//! Options: `--seed N` (default 42), `--attachment-bytes N` (default 10 240; the full 10 GB of
//! *large* need 524 288), `--measure` (open, index, search, load, backup, index rebuild – printed
//! as JSON), with `--existing` measuring a folder generated before.
//! "sammlung" is the *large collection*: one collection with 100,000 records and 30 properties
//! (formulas and relations do not exist yet; further plain properties stand in for them).
//! The data sets contain no canvases.

// A development tool, not app code: failing fast is fine here.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::time::Instant;

use notiz_core::attachments::{self, AttachmentStore};
use notiz_core::collection::{
    self, Condition, FIELD_TITLE, Filter, PROPERTIES, Sort, Value as CellValue, ViewQuery,
};
use notiz_core::db;
use notiz_core::export::{Node, Run, content_update};
use notiz_core::update_log::{self, DocKind};
use notiz_core::workspace::{DATABASE_FILE, Workspace};
use serde_json::{Value, json};
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, Out, ReadTxn, Transact, Update};

struct Set {
    name: &'static str,
    pages: usize,
    blocks: usize,
    attachments: usize,
}

const KLEIN: Set = Set {
    name: "Testbestand Klein",
    pages: 200,
    blocks: 5_000,
    attachments: 50,
};
const GROSS: Set = Set {
    name: "Testbestand Groß",
    pages: 20_000,
    blocks: 1_000_000,
    attachments: 20_000,
};

const WORDS: &[&str] = &[
    "Garten",
    "Küche",
    "Projekt",
    "Termin",
    "Rechnung",
    "Urlaub",
    "Größe",
    "Straße",
    "Bericht",
    "Idee",
    "Besprechung",
    "Einkauf",
    "Kühlschrank",
    "Fahrrad",
    "Werkstatt",
    "Notiz",
    "Plan",
    "Liste",
    "Woche",
    "Montag",
    "Dienstag",
    "Ablage",
    "Vertrag",
    "Server",
    "Backup",
    "Netzwerk",
    "Datenbank",
    "Familie",
    "Geburtstag",
    "Rezept",
    "Suppe",
    "Ingwer",
    "Tomaten",
    "Zwiebel",
    "prüfen",
    "planen",
    "kaufen",
    "schreiben",
    "lesen",
    "erledigen",
    "anrufen",
    "reparieren",
    "schnell",
    "wichtig",
    "später",
    "morgen",
    "heute",
    "neu",
    "alt",
    "groß",
    "klein",
    "für",
    "und",
    "mit",
    "ohne",
    "bis",
    "nach",
    "vor",
    "der",
    "die",
    "das",
    "ein",
    "eine",
    "noch",
];

/// Small, fast, reproducible random numbers (xorshift64*).
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    fn below(&mut self, limit: usize) -> usize {
        (self.next() % limit.max(1) as u64) as usize
    }

    fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }

    fn words(&mut self, count: usize) -> String {
        (0..count)
            .map(|_| WORDS[self.below(WORDS.len())])
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// The app's sort keys (fractional-indexing integers): a0…az, b00…bzz, c000…
fn sort_key(index: usize) -> String {
    const DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    let (mut rest, mut width, mut head) = (index, 1u32, b'a');
    while rest >= 62usize.pow(width) {
        rest -= 62usize.pow(width);
        width += 1;
        head += 1;
    }
    let mut digits = vec![b'0'; width as usize];
    for slot in digits.iter_mut().rev() {
        *slot = DIGITS[rest % 62];
        rest /= 62;
    }
    format!("{}{}", head as char, String::from_utf8(digits).unwrap())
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

fn text(runs: Vec<(String, Value)>) -> Node {
    Node::Text {
        text: runs
            .into_iter()
            .map(|(insert, marks)| Run {
                insert,
                attributes: marks
                    .as_object()
                    .map(|object| object.clone().into_iter().collect())
                    .unwrap_or_default(),
            })
            .collect(),
    }
}

/// One page: mixed block types like real notes, some links to other pages, maybe an image.
fn page_content(
    random: &mut Random,
    page: usize,
    blocks: usize,
    links: &[String],
    image: Option<&str>,
) -> Vec<Node> {
    let mut containers = Vec::with_capacity(blocks);
    for block in 0..blocks {
        let id = format!("b-{page}-{block}");
        let roll = random.below(100);
        let (kind, attributes) = match roll {
            0..=59 => ("paragraph", json!({})),
            60..=69 => ("heading", json!({ "level": 1 + random.below(3) })),
            70..=84 => ("bulletListItem", json!({})),
            85..=92 => ("checkListItem", json!({ "checked": random.chance(40) })),
            93..=97 => ("numberedListItem", json!({})),
            _ => ("quote", json!({})),
        };
        let count = 3 + random.below(12);
        let mut runs = vec![(random.words(count), json!({}))];
        if random.chance(15) {
            runs.push((format!(" {}", random.words(2)), json!({ "bold": {} })));
        }
        let mut inline = vec![text(runs)];
        if kind == "paragraph" && !links.is_empty() && random.chance(5) {
            let target = &links[random.below(links.len())];
            inline.push(text(vec![(" siehe ".into(), json!({}))]));
            inline.push(element("pageRef", json!({ "pageId": target }), Vec::new()));
        }
        let content = element(kind, attributes, inline);
        containers.push(element(
            "blockContainer",
            json!({ "id": id }),
            vec![content],
        ));
    }
    if let Some(hash) = image {
        containers.push(element(
            "blockContainer",
            json!({ "id": format!("b-{page}-image") }),
            vec![element(
                "image",
                json!({ "url": format!("attachment:{hash}"), "name": "Foto.png", "caption": "" }),
                Vec::new(),
            )],
        ));
    }
    vec![element("blockGroup", json!({}), containers)]
}

fn arguments() -> (Set, PathBuf, u64, usize, bool) {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let set = match args.first().map(String::as_str) {
        Some("klein") => KLEIN,
        Some("gross") => GROSS,
        _ => panic!(
            "usage: generate_testdata klein|gross|sammlung <folder> [--seed N] [--attachment-bytes N] [--measure]"
        ),
    };
    let folder = PathBuf::from(args.get(1).expect("target folder"));
    let value = |flag: &str, default: u64| {
        args.iter()
            .position(|arg| arg == flag)
            .and_then(|at| args.get(at + 1))
            .map_or(default, |value| value.parse().expect("number"))
    };
    let measure = args.iter().any(|arg| arg == "--measure");
    (
        set,
        folder,
        value("--seed", 42),
        value("--attachment-bytes", 10_240) as usize,
        measure,
    )
}

/// The *large collection*: properties of each simple type, in turn.
const RECORDS: usize = 100_000;
const PROPERTY_TYPES: [&str; 30] = [
    "text",
    "number",
    "select",
    "date",
    "checkbox",
    "multiSelect",
    "text",
    "number",
    "select",
    "date",
    "text",
    "number",
    "select",
    "date",
    "checkbox",
    "multiSelect",
    "text",
    "number",
    "select",
    "date",
    "text",
    "number",
    "select",
    "date",
    "checkbox",
    "multiSelect",
    "text",
    "number",
    "select",
    "date",
];
const COLLECTION_OPTIONS: usize = 8;
const COLLECTION_ID: &str = "grosse-sammlung";

fn property_id(at: usize) -> String {
    format!("p{at:02}")
}

fn option_id(property: usize, option: usize) -> String {
    format!("o{property:02}-{option}")
}

/// The collection document: 30 properties, each select type with 8 options.
fn collection_schema() -> Vec<u8> {
    let doc = Doc::new();
    let properties = doc.get_or_insert_map(PROPERTIES);
    let mut txn = doc.transact_mut();
    for (at, kind) in PROPERTY_TYPES.iter().enumerate() {
        let entry = properties.insert(&mut txn, property_id(at), MapPrelim::default());
        entry.insert(&mut txn, "name", format!("Eigenschaft {}", at + 1));
        entry.insert(&mut txn, "type", *kind);
        entry.insert(&mut txn, "sortKey", sort_key(at));
        entry.insert(&mut txn, "config", MapPrelim::default());
        entry.insert(&mut txn, "deletedAt", Any::Null);
        let options = entry.insert(&mut txn, "options", MapPrelim::default());
        if matches!(*kind, "select" | "multiSelect") {
            for option in 0..COLLECTION_OPTIONS {
                let item = options.insert(&mut txn, option_id(at, option), MapPrelim::default());
                item.insert(&mut txn, "name", WORDS[(at + option) % WORDS.len()]);
                item.insert(&mut txn, "color", "gray");
                item.insert(&mut txn, "sortKey", sort_key(option));
                item.insert(&mut txn, "deletedAt", Any::Null);
            }
        }
    }
    txn.encode_update_v1()
}

/// Values of one record: most properties filled, as in a table that is really used.
fn record_values(random: &mut Random) -> Vec<(String, CellValue)> {
    let mut values = Vec::with_capacity(PROPERTY_TYPES.len());
    for (at, kind) in PROPERTY_TYPES.iter().enumerate() {
        if random.chance(10) {
            continue;
        }
        let value = match *kind {
            "text" => {
                let count = 1 + random.below(4);
                CellValue::Text {
                    v: random.words(count),
                }
            }
            "number" => CellValue::Number {
                v: random.below(1_000_000) as f64 / 100.0,
            },
            "select" => CellValue::Select {
                v: option_id(at, random.below(COLLECTION_OPTIONS)),
            },
            "multiSelect" => {
                let mut chosen: Vec<String> = (0..1 + random.below(3))
                    .map(|_| option_id(at, random.below(COLLECTION_OPTIONS)))
                    .collect();
                chosen.sort();
                chosen.dedup();
                CellValue::MultiSelect { v: chosen }
            }
            "date" => CellValue::Date {
                start: format!(
                    "20{:02}-{:02}-{:02}",
                    20 + random.below(10),
                    1 + random.below(12),
                    1 + random.below(28)
                ),
                end: None,
                tz: None,
            },
            _ => CellValue::Checkbox {
                v: random.chance(50),
            },
        };
        values.push((property_id(at), value));
    }
    values
}

/// Writes the *large collection* into a new workspace.
fn generate_collection(folder: &Path, seed: u64, measure: bool) {
    let workspace_dir = folder.join("workspaces").join("default");
    assert!(
        !workspace_dir.join(DATABASE_FILE).exists(),
        "{} has a workspace already; choose a new folder",
        workspace_dir.display()
    );
    let started = Instant::now();
    let journal = folder.join("journal");
    let tree_id = {
        let workspace = Workspace::open(&workspace_dir, &journal).unwrap();
        workspace.init_meta("Testbestand Große Sammlung").unwrap();
        let id = workspace.workspace_doc_id().to_owned();
        workspace.close().unwrap();
        id
    };
    let mut random = Random(seed.max(1));
    let mut conn = db::open(&workspace_dir.join(DATABASE_FILE)).unwrap();
    let device: String = conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'device_id'",
            [],
            |row| row.get(0),
        )
        .unwrap();

    let tree = Doc::new();
    let pages = tree.get_or_insert_map("pages");
    {
        let mut txn = tree.transact_mut();
        let fields: Vec<(&str, Any)> = vec![
            ("title", Any::from("Große Sammlung")),
            ("parentId", Any::Null),
            ("sortKey", Any::from(sort_key(0))),
            ("icon", Any::Null),
            ("kind", Any::from("database")),
            ("createdAt", Any::from(1_790_000_000_000.0)),
            ("updatedAt", Any::from(1_790_000_000_000.0)),
            ("trashedAt", Any::Null),
        ];
        pages.insert(
            &mut txn,
            COLLECTION_ID,
            fields.into_iter().collect::<MapPrelim>(),
        );
    }
    let tree_update = tree
        .transact()
        .encode_state_as_update_v1(&yrs::StateVector::default());
    update_log::append(&mut conn, &tree_id, &[tree_update], &device).unwrap();

    {
        let tx = conn.transaction().unwrap();
        update_log::create_doc(&tx, COLLECTION_ID, DocKind::Database).unwrap();
        update_log::append_in(&tx, COLLECTION_ID, &[collection_schema()], &device).unwrap();
        collection::project_collection(&tx, COLLECTION_ID).unwrap();
        tx.commit().unwrap();
    }

    for batch in (0..RECORDS).collect::<Vec<_>>().chunks(1000) {
        let tx = conn.transaction().unwrap();
        for &record in batch {
            let id = format!("r-{seed}-{record:06}");
            let count = 1 + random.below(3);
            let title = random.words(count);
            let values = record_values(&mut random);
            let refs: Vec<(&str, CellValue)> = values
                .iter()
                .map(|(property, value)| (property.as_str(), value.clone()))
                .collect();
            let created = 1_790_000_000_000 + record as i64;
            let new = collection::NewRecord {
                title: &title,
                created_at: created,
                ..collection::NewRecord::default()
            };
            let update = collection::record_update(COLLECTION_ID, &new, &refs).unwrap();
            update_log::create_doc(&tx, &id, DocKind::Page).unwrap();
            update_log::append_in(&tx, &id, &[update], &device).unwrap();
            collection::project_record(&tx, &id).unwrap();
        }
        tx.commit().unwrap();
        if batch.last().is_some_and(|last| (last + 1) % 10_000 == 0) {
            eprintln!("records: {}", batch.last().map_or(0, |last| last + 1));
        }
    }
    drop(conn);
    let mut report = json!({
        "set": "Große Sammlung",
        "folder": folder.display().to_string(),
        "seed": seed,
        "records": RECORDS,
        "properties": PROPERTY_TYPES.len(),
        "generatedSeconds": (started.elapsed().as_secs_f64() * 10.0).round() / 10.0,
        "databaseMb": std::fs::metadata(workspace_dir.join(DATABASE_FILE)).unwrap().len() / 1_048_576,
    });
    if measure {
        report["measure"] = measure_collection(&workspace_dir, &journal);
    }
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
}

/// BH-BIG-07 in the core: opening the table, sorting and filtering, scrolling far down, one edit.
fn measure_collection(dir: &Path, journal: &Path) -> Value {
    let started = Instant::now();
    let workspace = Workspace::open(dir, journal).unwrap();
    let open_ms = millis(started);
    let time = |query: &ViewQuery, offset: usize| {
        let started = Instant::now();
        let page = workspace
            .query_view(COLLECTION_ID, query, offset, 100)
            .unwrap();
        (millis(started), page)
    };
    let sorted = |field: &str, descending: bool| ViewQuery {
        sorts: vec![Sort {
            field: field.into(),
            descending,
        }],
        ..ViewQuery::default()
    };
    let filtered = |field: &str, condition: Condition| ViewQuery {
        filters: vec![Filter {
            field: field.into(),
            condition,
        }],
        ..ViewQuery::default()
    };
    let at_type = |kind: &str| {
        property_id(
            PROPERTY_TYPES
                .iter()
                .position(|candidate| *candidate == kind)
                .unwrap(),
        )
    };
    let (text, number, select, date, checkbox, many) = (
        at_type("text"),
        at_type("number"),
        at_type("select"),
        at_type("date"),
        at_type("checkbox"),
        at_type("multiSelect"),
    );
    let select_at: usize = select[1..].parse().unwrap();
    let many_at: usize = many[1..].parse().unwrap();
    let mut queries = serde_json::Map::new();
    let mut record = |name: &str, query: ViewQuery, offset: usize| {
        let (ms, page) = time(&query, offset);
        queries.insert(
            name.to_owned(),
            json!({ "ms": ms, "total": page.total, "rows": page.rows.len() }),
        );
    };
    record("open: first 100 in default order", ViewQuery::default(), 0);
    record("scroll to record 90,000", ViewQuery::default(), 90_000);
    record("sort by title", sorted(FIELD_TITLE, false), 0);
    record("sort by text", sorted(&text, false), 0);
    record("sort by text, descending", sorted(&text, true), 0);
    record("sort by number", sorted(&number, true), 0);
    record("sort by date", sorted(&date, false), 0);
    record("sort by select", sorted(&select, false), 0);
    record("sort by multi-select", sorted(&many, false), 0);
    record("sort by checkbox", sorted(&checkbox, true), 0);
    record(
        "sort by number, scrolled to 50,000",
        sorted(&number, true),
        50_000,
    );
    record(
        "filter number > 5000",
        filtered(&number, Condition::Greater { number: 5000.0 }),
        0,
    );
    record(
        "filter text contains",
        filtered(&text, Condition::Contains { text: "ber".into() }),
        0,
    );
    record(
        "filter title contains",
        filtered(FIELD_TITLE, Condition::Contains { text: "ber".into() }),
        0,
    );
    record(
        "filter select",
        filtered(
            &select,
            Condition::AnyOption {
                ids: vec![option_id(select_at, 3)],
            },
        ),
        0,
    );
    record(
        "filter multi-select",
        filtered(
            &many,
            Condition::AnyOption {
                ids: vec![option_id(many_at, 3)],
            },
        ),
        0,
    );
    record("filter empty", filtered(&number, Condition::Empty), 0);
    record(
        "filter and sort",
        ViewQuery {
            filters: vec![
                Filter {
                    field: select.clone(),
                    condition: Condition::AnyOption {
                        ids: vec![option_id(select_at, 3)],
                    },
                },
                Filter {
                    field: number.clone(),
                    condition: Condition::Greater { number: 5000.0 },
                },
            ],
            sorts: vec![Sort {
                field: text.clone(),
                descending: false,
            }],
            ..ViewQuery::default()
        },
        0,
    );
    // A board: one question per option and one for the rest, with the first cards of each.
    let board = Instant::now();
    let option_ids: Vec<String> = (0..COLLECTION_OPTIONS)
        .map(|option| option_id(select_at, option))
        .collect();
    let in_order = |filter: Filter| ViewQuery {
        filters: vec![filter],
        manual_view: Some("board".into()),
        ..ViewQuery::default()
    };
    let mut cards = 0;
    for option in &option_ids {
        let condition = Condition::AnyOption {
            ids: vec![option.clone()],
        };
        let query = in_order(Filter {
            field: select.clone(),
            condition,
        });
        cards += workspace
            .query_view(COLLECTION_ID, &query, 0, 50)
            .unwrap()
            .rows
            .len();
    }
    let rest = in_order(Filter {
        field: select.clone(),
        condition: Condition::NoOption { ids: option_ids },
    });
    cards += workspace
        .query_view(COLLECTION_ID, &rest, 0, 50)
        .unwrap()
        .rows
        .len();
    let board_ms = millis(board);
    let edit = Instant::now();
    let first = format!("r-42-{:06}", 500);
    workspace
        .set_record_value(&first, &number, Some(CellValue::Number { v: 1.0 }))
        .unwrap();
    let edit_ms = millis(edit);
    let preview = Instant::now();
    workspace
        .type_change_preview(COLLECTION_ID, &number, "text")
        .unwrap();
    let preview_ms = millis(preview);
    // A change of type there and back: the sort columns of 90,000 values follow, nothing else.
    let change_type = |kind: &str| {
        let doc = Doc::new();
        let state = workspace.load_state(COLLECTION_ID).unwrap();
        doc.transact_mut()
            .apply_update(Update::decode_v1(&state).unwrap())
            .unwrap();
        let before = doc.transact().state_vector();
        let properties = doc.get_or_insert_map(PROPERTIES);
        {
            let mut txn = doc.transact_mut();
            let Some(Out::YMap(entry)) = properties.get(&txn, number.as_str()) else {
                panic!("no such property");
            };
            entry.insert(&mut txn, "type", kind);
        }
        let update = doc.transact().encode_state_as_update_v1(&before);
        workspace.save_updates(COLLECTION_ID, vec![update]).unwrap();
        let started = Instant::now();
        workspace.refresh_collection(COLLECTION_ID).unwrap();
        millis(started)
    };
    let type_change_ms = change_type("text");
    let type_back_ms = change_type("number");
    let result = json!({
        "openMs": open_ms,
        "queries": queries,
        "boardMs": board_ms,
        "boardCards": cards,
        "editOneValueMs": edit_ms,
        "typeChangePreviewMs": preview_ms,
        "typeChangeMs": type_change_ms,
        "typeChangeBackMs": type_back_ms,
    });
    workspace.close().unwrap();
    result
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("sammlung") {
        let args: Vec<String> = std::env::args().skip(2).collect();
        let folder = PathBuf::from(args.first().expect("target folder"));
        let measure = args.iter().any(|arg| arg == "--measure");
        if measure && args.iter().any(|arg| arg == "--existing") {
            let dir = folder.join("workspaces").join("default");
            let report = measure_collection(&dir, &folder.join("journal"));
            println!("{}", serde_json::to_string_pretty(&report).unwrap());
        } else {
            generate_collection(&folder, 42, measure);
        }
        return;
    }
    let (set, folder, seed, attachment_bytes, measure) = arguments();
    let workspace_dir = folder.join("workspaces").join("default");
    if measure && std::env::args().any(|arg| arg == "--existing") {
        let ids: Vec<String> = (0..set.pages)
            .map(|page| format!("p-{seed}-{page:05}"))
            .collect();
        let report = measurements(&workspace_dir, &folder.join("journal"), &ids);
        println!("{}", serde_json::to_string_pretty(&report).unwrap());
        return;
    }
    assert!(
        !workspace_dir.join(DATABASE_FILE).exists(),
        "{} has a workspace already; choose a new folder",
        workspace_dir.display()
    );
    let started = Instant::now();
    let journal = folder.join("journal");
    let tree_id = {
        let workspace = Workspace::open(&workspace_dir, &journal).unwrap();
        workspace.init_meta(set.name).unwrap();
        let id = workspace.workspace_doc_id().to_owned();
        workspace.close().unwrap();
        id
    };
    let mut random = Random(seed.max(1));
    let mut conn = db::open(&workspace_dir.join(DATABASE_FILE)).unwrap();
    let device: String = conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'device_id'",
            [],
            |row| row.get(0),
        )
        .unwrap();

    // Page tree: about a third on the top level, the rest below earlier pages (depth up to 4).
    let ids: Vec<String> = (0..set.pages)
        .map(|page| format!("p-{seed}-{page:05}"))
        .collect();
    let mut depth = vec![0usize; set.pages];
    let mut parent: Vec<Option<usize>> = vec![None; set.pages];
    let mut siblings: std::collections::HashMap<Option<usize>, usize> = Default::default();
    let tree = Doc::new();
    let pages_map = tree.get_or_insert_map("pages");
    {
        let mut txn = tree.transact_mut();
        for page in 0..set.pages {
            if page > 0 && random.chance(66) {
                let candidate = random.below(page);
                if depth[candidate] < 3 {
                    parent[page] = Some(candidate);
                    depth[page] = depth[candidate] + 1;
                }
            }
            let index = siblings.entry(parent[page]).or_insert(0);
            let key = sort_key(*index);
            *index += 1;
            let title = {
                let count = 1 + random.below(3);
                let words = random.words(count);
                let mut chars = words.chars();
                chars.next().map_or(words.clone(), |first| {
                    first.to_uppercase().chain(chars).collect()
                })
            };
            let fields: Vec<(&str, Any)> = vec![
                ("title", Any::from(title)),
                (
                    "parentId",
                    parent[page].map_or(Any::Null, |at| Any::from(ids[at].as_str())),
                ),
                ("sortKey", Any::from(key)),
                ("icon", Any::Null),
                ("kind", Any::from("flow")),
                ("createdAt", Any::from(1_790_000_000_000.0 + page as f64)),
                ("updatedAt", Any::from(1_790_000_000_000.0 + page as f64)),
                ("trashedAt", Any::Null),
            ];
            pages_map.insert(
                &mut txn,
                ids[page].as_str(),
                fields.into_iter().collect::<MapPrelim>(),
            );
        }
    }
    let tree_update = tree
        .transact()
        .encode_state_as_update_v1(&yrs::StateVector::default());
    update_log::append(&mut conn, &tree_id, &[tree_update], &device).unwrap();

    // Attachments: distinct bytes each, so every one is its own file.
    let store = AttachmentStore::new(workspace_dir.join("attachments"));
    let mut hashes = Vec::with_capacity(set.attachments);
    for attachment in 0..set.attachments {
        let mut bytes = vec![0u8; attachment_bytes];
        let mut fill = Random(seed ^ (attachment as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
        for chunk in bytes.chunks_mut(8) {
            let value = fill.next().to_le_bytes();
            chunk.copy_from_slice(&value[..chunk.len()]);
        }
        let info = store.put(&bytes).unwrap();
        attachments::record(&conn, &info, "image/png", Some("Foto.png")).unwrap();
        hashes.push(info.hash);
        if attachment % 2000 == 1999 {
            eprintln!("attachments: {}", attachment + 1);
        }
    }

    // Page contents in batches of 200 pages per transaction.
    let per_page = set.blocks / set.pages;
    let mut written_blocks = 0;
    for batch in (0..set.pages).collect::<Vec<_>>().chunks(200) {
        let tx = conn.transaction().unwrap();
        for &page in batch {
            let spread = random.below(per_page * 8 / 5 + 1);
            let blocks = (per_page / 5 + spread).max(1);
            written_blocks += blocks;
            let image = (page < hashes.len()).then(|| hashes[page].as_str());
            let content = page_content(&mut random, page, blocks, &ids, image);
            update_log::create_doc(&tx, &ids[page], DocKind::Page).unwrap();
            update_log::append_in(
                &tx,
                &ids[page],
                &[content_update(&content).unwrap()],
                &device,
            )
            .unwrap();
        }
        tx.commit().unwrap();
        eprintln!("pages: {}", batch.last().map_or(0, |last| last + 1));
    }
    drop(conn);
    let generated_s = started.elapsed().as_secs_f64();
    let mut report = json!({
        "set": set.name,
        "folder": folder.display().to_string(),
        "seed": seed,
        "pages": set.pages,
        "blocks": written_blocks,
        "attachments": set.attachments,
        "attachmentBytes": attachment_bytes,
        "generatedSeconds": (generated_s * 10.0).round() / 10.0,
        "databaseMb": std::fs::metadata(workspace_dir.join(DATABASE_FILE)).unwrap().len() / 1_048_576,
    });
    if measure {
        report["measure"] = measurements(&workspace_dir, &journal, &ids);
    }
    println!("{}", serde_json::to_string_pretty(&report).unwrap());
}

fn millis(started: Instant) -> f64 {
    (started.elapsed().as_secs_f64() * 10_000.0).round() / 10.0
}

/// Core operations on the set (release build): what the app does at start, while searching, when
/// opening a page and when backing up.
fn measurements(dir: &Path, journal: &Path, ids: &[String]) -> Value {
    let started = Instant::now();
    let workspace = Workspace::open(dir, journal).unwrap();
    let open_ms = millis(started);
    // The integrity check runs in the background from the start (D-63); writes wait for it.
    workspace.integrity().wait().unwrap();
    let checked_ms = millis(started);
    let started = Instant::now();
    workspace.flush_search_index();
    let index_ms = millis(started);
    let tree_ms = {
        let started = Instant::now();
        workspace.load_state(workspace.workspace_doc_id()).unwrap();
        millis(started)
    };
    let mut searches: Vec<f64> = [
        "kühl",
        "garten projekt",
        "rechnung",
        "strasse",
        "ingwer suppe",
        "montag",
    ]
    .iter()
    .cycle()
    .take(60)
    .map(|query| {
        let started = Instant::now();
        workspace.search(query, 50).unwrap();
        millis(started)
    })
    .collect();
    searches.sort_by(f64::total_cmp);
    let mut loads: Vec<f64> = ids
        .iter()
        .step_by((ids.len() / 50).max(1))
        .map(|id| {
            let started = Instant::now();
            workspace.load_state(id).unwrap();
            millis(started)
        })
        .collect();
    loads.sort_by(f64::total_cmp);
    let started = Instant::now();
    workspace.backup_if_changed().unwrap();
    let backup_ms = millis(started);
    // Looking for unused attachments (D-67): every page, version and backup is read.
    let started = Instant::now();
    workspace
        .scan_attachments(None, notiz_core::db::now_ms())
        .unwrap();
    let scan_ms = millis(started);
    // "Rebuild the index" from scratch, as after damage (DS-T10).
    let started = Instant::now();
    workspace.rebuild_search_index();
    let rebuild_ms = millis(started);
    let device_id = workspace.device_id().to_owned();
    workspace.close().unwrap();
    let salvage_ms = salvage_time(dir, &device_id);
    let percentile = |values: &[f64], p: f64| values[((values.len() - 1) as f64 * p) as usize];
    json!({
        "openMs": open_ms,
        "checkDoneMs": checked_ms,
        "indexAllMs": index_ms,
        "loadTreeMs": tree_ms,
        "searchP50Ms": percentile(&searches, 0.5),
        "searchP95Ms": percentile(&searches, 0.95),
        "loadPageP50Ms": percentile(&loads, 0.5),
        "loadPageP95Ms": percentile(&loads, 0.95),
        "backupMs": backup_ms,
        "attachmentScanMs": scan_ms,
        "rebuildIndexMs": rebuild_ms,
        "salvageMs": salvage_ms,
    })
}

/// Rescue after a recovery (M5-10) in its slowest form: every document of the damaged file has to
/// be read and compared, here with a copy of the healthy database standing in for the backup.
fn salvage_time(dir: &Path, device_id: &str) -> f64 {
    let original = dir.join(DATABASE_FILE);
    let copy = dir.with_file_name("salvage-measure.sqlite");
    std::fs::copy(&original, &copy).unwrap();
    let mut conn = db::open(&copy).unwrap();
    let started = Instant::now();
    let report = notiz_core::salvage::salvage(&mut conn, &original, device_id, false);
    let elapsed = millis(started);
    assert!(
        report.failed.is_none() && report.unreadable.is_empty(),
        "{report:?}"
    );
    drop(conn);
    for suffix in ["", "-wal", "-shm"] {
        let mut name = copy.as_os_str().to_owned();
        name.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(name));
    }
    elapsed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sort_keys_follow_the_apps_order() {
        assert_eq!(sort_key(0), "a0");
        assert_eq!(sort_key(61), "az");
        assert_eq!(sort_key(62), "b00");
        assert_eq!(sort_key(62 + 62 * 62), "c000");
        let keys: Vec<String> = (0..5000).map(sort_key).collect();
        assert!(keys.windows(2).all(|pair| pair[0] < pair[1]));
    }
}
