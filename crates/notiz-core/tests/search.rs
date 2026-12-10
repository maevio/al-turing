//! Search queries (roadmap M4-2): ranking, trash, excerpts, paths, odd input, operators, filters and
//! speed.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::time::Instant;

use common::{Tree, add_page, open, save_tree};
use notiz_core::db;
use notiz_core::search::{self, SearchHit};
use notiz_core::search_filter::{PageKind, SearchFilter};
use notiz_core::search_text::normalize;
use notiz_core::update_log::DocKind;
use notiz_core::workspace::Workspace;
use rusqlite::params;
use yrs::Any;

fn ids(hits: &[SearchHit]) -> Vec<&str> {
    hits.iter().map(|hit| hit.page_id.as_str()).collect()
}

fn marked(text: &str, ranges: &[(usize, usize)]) -> Vec<String> {
    ranges
        .iter()
        .map(|(start, end)| text.chars().skip(*start).take(end - start).collect())
        .collect()
}

#[test]
fn title_hits_come_first_and_the_trash_stays_out() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let body_hit = add_page(&workspace, &tree, "Notizen", "Urlaub im Sommer am Meer");
    let title_hit = add_page(&workspace, &tree, "Urlaub planen", "Koffer packen");
    let trashed = add_page(&workspace, &tree, "Urlaub alt", "Urlaub 2020");
    let below_trashed = add_page(&workspace, &tree, "Hotel", "Urlaub im Hotel");
    save_tree(&workspace, tree.set_parent(&below_trashed, &trashed));
    save_tree(&workspace, tree.trash(&trashed));
    workspace.flush_search_index();

    let hits = workspace.search("urlaub", 50).unwrap();
    assert_eq!(ids(&hits), vec![title_hit.as_str(), body_hit.as_str()]);
    assert_eq!(
        marked(&hits[0].title, &hits[0].title_highlights),
        vec!["Urlaub"]
    );
    workspace.close().unwrap();
}

#[test]
fn excerpts_and_highlights_come_from_the_original_text() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let parent = add_page(&workspace, &tree, "Haushalt", "Übersicht");
    let page = add_page(
        &workspace,
        &tree,
        "Küche",
        "Der neue Kühlschrank kommt am Dienstag. Die Straße ist gesperrt.",
    );
    save_tree(&workspace, tree.set_parent(&page, &parent));
    workspace.flush_search_index();

    // While typing, "kuehlschr" is a prefix; "strasse" meets "Straße".
    let hits = workspace.search("kuehlschr", 50).unwrap();
    assert_eq!(ids(&hits), vec![page.as_str()]);
    let hit = &hits[0];
    assert_eq!(
        marked(&hit.excerpt, &hit.excerpt_highlights),
        vec!["Kühlschrank"]
    );
    assert_eq!(hit.path, vec!["Haushalt"]);
    let hits = workspace.search("strasse gesperrt", 50).unwrap();
    assert_eq!(
        marked(&hits[0].excerpt, &hits[0].excerpt_highlights),
        vec!["Straße", "gesperrt"]
    );
    // An exact phrase must appear as such.
    assert_eq!(
        workspace.search("\"neue Kühlschrank\"", 50).unwrap().len(),
        1
    );
    assert!(
        workspace
            .search("\"Kühlschrank neue\"", 50)
            .unwrap()
            .is_empty()
    );
    workspace.close().unwrap();
}

#[test]
fn odd_input_never_fails() {
    let (_dir, workspace) = open();
    add_page(&workspace, &Tree::new(), "Test", "NEAR und AND und OR");
    workspace.flush_search_index();
    for input in [
        "\"",
        "\"\"",
        "\"\"\"\"",
        "*",
        "**",
        "-",
        "-x",
        "NEAR(a b)",
        "a AND",
        "AND",
        "OR",
        "NOT",
        "^x",
        "title:x",
        "{title}: x",
        "(",
        ")",
        "x\"y",
        "\\",
        "'",
        "%",
        "a OR (b",
        "e-mail",
        "😀",
        "   ",
        "",
    ] {
        let result = workspace.search(input, 50);
        assert!(result.is_ok(), "input {input:?}: {result:?}");
    }
    assert_eq!(
        workspace.search("NEAR", 50).unwrap().len(),
        1,
        "operators are plain words"
    );
    workspace.close().unwrap();
}

/// Benchmark with 10,000 pages (spike S3). Release build only:
/// cargo test --release -p notiz-core --test search -- --ignored --nocapture
#[test]
#[ignore = "benchmark; run in release mode"]
fn search_10000_pages_p95_below_100_ms() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("bench.sqlite");
    let mut conn = db::open(&path).unwrap();
    notiz_core::migrations::run(&mut conn).unwrap();
    let words = [
        "und",
        "die",
        "projekt",
        "rechnung",
        "urlaub",
        "datenbank",
        "verteilte",
        "notiz",
        "kühlschrank",
        "besprechung",
        "garten",
        "planung",
        "küche",
        "straße",
        "termin",
        "budget",
        "angebot",
        "kunde",
        "bericht",
        "idee",
    ];
    let mut seed: u64 = 42;
    let mut next = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as usize
    };
    let tx = conn.transaction().unwrap();
    for page in 0..10_000 {
        let id = format!("p{page}");
        let body: Vec<&str> = (0..300)
            .map(|_| {
                // Zipf-like: low indexes are much more frequent.
                let rank = (next() % 100).pow(2) / 500;
                words[rank.min(words.len() - 1)]
            })
            .collect();
        let body = body.join(" ");
        let title = format!("Seite {page} {}", words[next() % words.len()]);
        tx.execute(
            "INSERT INTO page (id, parent_id, sort_key, title, kind, created_at, updated_at)
             VALUES (?1, NULL, 'a0', ?2, 'flow', 0, 0)",
            params![id, title],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO page_text (page_id, title, body) VALUES (?1, ?2, ?3)",
            params![id, title, body],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO page_fts (rowid, page_id, title, body)
             VALUES (last_insert_rowid(), ?1, ?2, ?3)",
            params![id, normalize(&title), normalize(&body)],
        )
        .unwrap();
        tx.execute(
            "INSERT INTO page_trigram (rowid, title, body)
             SELECT rowid, ?1, ?2 FROM page_text WHERE page_id = ?3",
            params![normalize(&title), normalize(&body), id],
        )
        .unwrap();
    }
    tx.commit().unwrap();
    let reader = db::open_reader(&path).unwrap();
    println!("| query | hits | p50 ms | p95 ms |\n|---|---:|---:|---:|");
    for query in [
        "und",
        "budget",
        "projekt",
        "\"verteilte datenbank\"",
        "rechnung urlaub",
        "kuehlschrank",
        "stra",
        // Parts of words only (M14-4): no word starts with these.
        "echnung",
        "tenban",
        "esprech planu",
    ] {
        let mut times = Vec::new();
        let mut count = 0;
        for _ in 0..30 {
            let started = Instant::now();
            count = search::search(&reader, query, 50, &SearchFilter::default())
                .unwrap()
                .len();
            times.push(started.elapsed().as_secs_f64() * 1000.0);
        }
        times.sort_by(f64::total_cmp);
        let (p50, p95) = (times[15], times[28]);
        println!("| `{query}` | {count} | {p50:.2} | {p95:.2} |");
        assert!(p95 < 100.0, "{query}: p95 {p95:.1} ms");
    }
    // What the index of parts of words costs on disk (M14-4).
    drop(reader);
    let size = |conn: &rusqlite::Connection| -> i64 {
        conn.query_row(
            "SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()",
            [],
            |row| row.get(0),
        )
        .unwrap()
    };
    let with = size(&conn);
    conn.execute_batch("DROP TABLE page_trigram; VACUUM;")
        .unwrap();
    let without = size(&conn);
    println!(
        "database: {:.1} MB with the index of parts of words, {:.1} MB without",
        with as f64 / 1e6,
        without as f64 / 1e6
    );
}

#[test]
fn parts_of_words_are_found_after_whole_words() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let whole = add_page(&workspace, &tree, "Einkauf", "Eine Notiz zum Einkauf");
    let part = add_page(&workspace, &tree, "Besprechungsnotizen", "vom Montag");
    let in_body = add_page(&workspace, &tree, "Projekt", "siehe Gartennotizbuch");
    let trashed = add_page(&workspace, &tree, "Altnotizen", "weg");
    save_tree(&workspace, tree.trash(&trashed));
    workspace.flush_search_index();

    let hits = workspace.search("notiz", 50).unwrap();
    // Whole words (and their beginnings) first, then parts: in the title before the text.
    assert_eq!(
        ids(&hits),
        vec![whole.as_str(), part.as_str(), in_body.as_str()]
    );
    assert_eq!(
        marked(&hits[1].title, &hits[1].title_highlights),
        vec!["notiz"]
    );
    assert_eq!(
        marked(&hits[2].excerpt, &hits[2].excerpt_highlights),
        vec!["notiz"]
    );
    // A word shorter than three letters has no part to look for: only whole words then.
    assert!(workspace.search("zu notiz", 50).unwrap().len() <= 1);
    // Umlauts and case count as in the rest of the search.
    let fridge = add_page(&workspace, &tree, "Haushalt", "Großer Kühlschrankmotor");
    workspace.flush_search_index();
    assert_eq!(
        ids(&workspace.search("SCHRANKMOT", 50).unwrap()),
        vec![fridge.as_str()]
    );
    assert_eq!(
        ids(&workspace.search("kuehlschr", 50).unwrap()),
        vec![fridge.as_str()]
    );
    workspace.close().unwrap();
}

#[test]
fn operators_leave_out_pages_and_look_in_titles_only() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let garden = add_page(&workspace, &tree, "Garten", "Tomaten und Bohnen pflanzen");
    let balcony = add_page(&workspace, &tree, "Balkon", "Tomaten im Kübel, alte Sorte");
    let plan = add_page(&workspace, &tree, "Tomatenplan", "wann gießen");
    let notes = add_page(&workspace, &tree, "Notizen", "Plan für den Garten");
    workspace.flush_search_index();
    let found = |input: &str| -> Vec<String> {
        let mut found: Vec<String> = ids(&workspace.search(input, 50).unwrap())
            .into_iter()
            .map(str::to_owned)
            .collect();
        found.sort();
        found
    };
    let sorted = |pages: &[&String]| -> Vec<String> {
        let mut pages: Vec<String> = pages.iter().map(|page| (*page).clone()).collect();
        pages.sort();
        pages
    };

    // `-` leaves out what contains the word or the phrase; also the parts of words found later.
    assert_eq!(found("tomaten -bohnen"), sorted(&[&balcony, &plan]));
    assert_eq!(found("tomaten -\"alte sorte\""), sorted(&[&garden, &plan]));
    assert_eq!(found("tomaten -bohnen -kübel"), sorted(&[&plan]));
    // A word to leave out counts as a whole word: "Tomatenplan" stays with "-plan".
    assert_eq!(found("tomaten -plan"), sorted(&[&garden, &balcony, &plan]));
    // Only something to leave out: nothing to search for.
    assert!(found("-tomaten").is_empty());

    // `titel:` and `title:` look in the title only, in any letter case.
    assert_eq!(found("titel:garten"), sorted(&[&garden]));
    assert_eq!(found("Title:Garten "), sorted(&[&garden]));
    assert_eq!(found("garten"), sorted(&[&garden, &notes]));
    assert_eq!(found("plan -titel:notizen"), sorted(&[&plan]));
    // Alone, the signs are text.
    assert_eq!(found("- titel:"), Vec::<String>::new());

    // What is left out is not marked in the hits.
    let hits = workspace.search("tomaten -bohnen", 50).unwrap();
    let balcony_hit = hits.iter().find(|hit| hit.page_id == balcony).unwrap();
    assert_eq!(
        marked(&balcony_hit.excerpt, &balcony_hit.excerpt_highlights),
        vec!["Tomaten"]
    );
    workspace.close().unwrap();
}

#[test]
fn a_day_is_found_as_iso_and_with_dots() {
    // Dates in the text are in the index as "04.12.2026" (crdt_text.rs); whoever sees them as
    // ISO 8601 (SET-12) searches "2026-12-04".
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let due = add_page(
        &workspace,
        &tree,
        "Abgabe",
        "120 Stück, fällig am 04.12.2026 um zehn",
    );
    let later = add_page(&workspace, &tree, "05.12.2026", "Besprechung");
    workspace.flush_search_index();
    let found = |input: &str| ids(&workspace.search(input, 50).unwrap()).join(" ");

    assert_eq!(found("2026-12-04"), due);
    assert_eq!(found("4.12.2026"), due);
    assert_eq!(found("fällig 2026-12-04 "), due);
    assert_eq!(found("titel:2026-12-05"), later);
    assert_eq!(found("titel:2026-12-04"), "");
    assert_eq!(found("2026-12-04 -2026-12-04"), "");
    // A day that does not exist stays text and finds nothing here.
    assert_eq!(found("2026-12-32"), "");
    let hit = &workspace.search("2026-12-04", 50).unwrap()[0];
    assert_eq!(
        marked(&hit.excerpt, &hit.excerpt_highlights),
        vec!["04.12.2026"]
    );
    workspace.close().unwrap();
}

/// The titles of the hits for `query` under `filter`, in order.
fn titles_in(workspace: &Workspace, query: &str, filter: &SearchFilter) -> Vec<String> {
    workspace
        .search_in(query, 50, filter)
        .unwrap()
        .into_iter()
        .map(|hit| hit.title)
        .collect()
}

/// A collection in the page tree with records, as the app creates them.
fn collection_with(workspace: &Workspace, tree: &Tree, title: &str, records: &[&str]) -> String {
    let id = workspace.create_doc(DocKind::Database).unwrap();
    save_tree(workspace, tree.set_title(&id, title));
    save_tree(
        workspace,
        tree.set_field(&id, "kind", Any::from("database")),
    );
    workspace.refresh_collection(&id).unwrap();
    let names = records.iter().map(|name| (*name).to_owned()).collect();
    workspace.create_records(&id, names).unwrap();
    id
}

#[test]
fn filters_narrow_by_place_kind_and_time() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let kitchen = add_page(&workspace, &tree, "Küche", "Übersicht");
    let cake = add_page(&workspace, &tree, "Rezept Kuchen", "Mehl und Zucker");
    save_tree(&workspace, tree.set_parent(&cake, &kitchen));
    let recipes = collection_with(&workspace, &tree, "Rezeptsammlung", &["Rezept Brot"]);
    save_tree(&workspace, tree.set_parent(&recipes, &kitchen));
    let soup = add_page(&workspace, &tree, "Rezept Suppe", "Gemüse");
    let sketch = workspace.create_doc(DocKind::Canvas).unwrap();
    save_tree(&workspace, tree.set_title(&sketch, "Rezept als Skizze"));
    save_tree(
        &workspace,
        tree.set_field(&sketch, "kind", Any::from("canvas")),
    );
    // Created and changed long ago: an entry in the tree without any content.
    let old = workspace.create_doc(DocKind::Page).unwrap();
    save_tree(&workspace, tree.set_title(&old, "Rezept von früher"));
    workspace.flush_search_index();
    let all = |query: &str| {
        let mut found = titles_in(&workspace, query, &SearchFilter::default());
        found.sort();
        found
    };
    let sorted = |query: &str, filter: SearchFilter| {
        let mut found = titles_in(&workspace, query, &filter);
        found.sort();
        found
    };
    assert_eq!(
        all("rezept "),
        vec![
            "Rezept Brot",
            "Rezept Kuchen",
            "Rezept Suppe",
            "Rezept als Skizze",
            "Rezept von früher",
            // A part of a longer word (D-98).
            "Rezeptsammlung"
        ]
    );

    // Below a page: its subpages and the records of collections among them; the page itself too.
    let under = |id: &str| SearchFilter {
        under: Some(id.to_owned()),
        ..SearchFilter::default()
    };
    assert_eq!(
        sorted("rezept", under(&kitchen)),
        vec!["Rezept Brot", "Rezept Kuchen", "Rezeptsammlung"]
    );
    assert_eq!(
        sorted("kuche", under(&kitchen)),
        vec!["Küche", "Rezept Kuchen"]
    );
    assert_eq!(sorted("rezept ", under(&soup)), vec!["Rezept Suppe"]);
    assert!(sorted("rezept", under("gibt-es-nicht")).is_empty());

    // By kind: a collection comes with its records.
    let kind = |kind: PageKind| SearchFilter {
        kind: Some(kind),
        ..SearchFilter::default()
    };
    assert_eq!(
        sorted("rezept", kind(PageKind::Database)),
        vec!["Rezept Brot", "Rezeptsammlung"]
    );
    assert_eq!(
        sorted("rezept", kind(PageKind::Canvas)),
        vec!["Rezept als Skizze"]
    );
    assert_eq!(
        sorted("rezept ", kind(PageKind::Flow)),
        vec!["Rezept Kuchen", "Rezept Suppe", "Rezept von früher"]
    );

    // By time: the test pages were created at 1000 (ms since 1970), their content now.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    let changed = SearchFilter {
        changed_since: Some(now - 3_600_000),
        ..SearchFilter::default()
    };
    let found = sorted("rezept ", changed);
    assert!(found.contains(&"Rezept Suppe".to_owned()), "{found:?}");
    assert!(found.contains(&"Rezept Brot".to_owned()), "{found:?}");
    assert!(
        !found.contains(&"Rezept von früher".to_owned()),
        "{found:?}"
    );
    let created = SearchFilter {
        created_since: Some(now - 3_600_000),
        ..SearchFilter::default()
    };
    // Only the record was created now; the pages carry the creation time of the tree entry.
    assert_eq!(sorted("rezept ", created), vec!["Rezept Brot"]);
    save_tree(
        &workspace,
        tree.set_field(&soup, "createdAt", Any::from(now as f64)),
    );
    workspace.flush_search_index();
    let created = SearchFilter {
        created_since: Some(now - 3_600_000),
        kind: Some(PageKind::Flow),
        ..SearchFilter::default()
    };
    assert_eq!(sorted("rezept ", created), vec!["Rezept Suppe"]);
    let later = SearchFilter {
        changed_since: Some(now + 3_600_000),
        ..SearchFilter::default()
    };
    assert!(sorted("rezept ", later).is_empty());

    // Parts of words keep to the filter too.
    assert_eq!(sorted("zept", under(&kitchen)).len(), 3);
    assert_eq!(sorted("zept", under(&soup)), vec!["Rezept Suppe"]);
    workspace.close().unwrap();
}

#[test]
fn a_filter_still_finds_hits_beyond_the_first_candidates() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    // Many better hits elsewhere; the one page below "Archiv" ranks last.
    for index in 0..600 {
        add_page(
            &workspace,
            &tree,
            &format!("Notiz {index}"),
            "notiz notiz notiz",
        );
    }
    let archive = add_page(&workspace, &tree, "Archiv", "Ablage");
    let deep = add_page(
        &workspace,
        &tree,
        "Alt",
        "Eine lange Seite, irgendwo steht notiz.",
    );
    save_tree(&workspace, tree.set_parent(&deep, &archive));
    workspace.flush_search_index();
    let filter = SearchFilter {
        under: Some(archive),
        ..SearchFilter::default()
    };
    assert_eq!(titles_in(&workspace, "notiz ", &filter), vec!["Alt"]);
    workspace.close().unwrap();
}

#[test]
fn pages_with_tags_narrow_the_search_and_alone_are_listed() {
    let (_dir, workspace) = open();
    let tree = Tree::new();
    let trip = add_page(&workspace, &tree, "Reise nach Rom", "Packliste und Plan");
    let budget = add_page(&workspace, &tree, "Budget", "Plan für das Jahr");
    let recipes = collection_with(&workspace, &tree, "Rezepte", &["Plan für Brot"]);
    let old = add_page(&workspace, &tree, "Alter Plan", "verworfen");
    let trashed = add_page(&workspace, &tree, "Plan im Papierkorb", "weg");
    save_tree(&workspace, tree.trash(&trashed));
    // The last change decides the order of a list of tagged pages.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as f64;
    save_tree(
        &workspace,
        tree.set_field(&trip, "updatedAt", Any::from(now + 7_200_000.0)),
    );
    save_tree(
        &workspace,
        tree.set_field(&old, "updatedAt", Any::from(now + 3_600_000.0)),
    );
    workspace.flush_search_index();
    let only = |ids: &[&String]| SearchFilter {
        only_pages: Some(ids.iter().map(|id| (*id).clone()).collect()),
        ..SearchFilter::default()
    };
    let except = |ids: &[&String]| SearchFilter {
        except_pages: Some(ids.iter().map(|id| (*id).clone()).collect()),
        ..SearchFilter::default()
    };
    let sorted = |query: &str, filter: SearchFilter| {
        let mut found = titles_in(&workspace, query, &filter);
        found.sort();
        found
    };

    // Words within the tagged pages; a tagged collection brings its records along.
    assert_eq!(
        sorted("plan ", only(&[&trip, &recipes])),
        vec!["Plan für Brot", "Reise nach Rom"]
    );
    assert_eq!(
        sorted("plan ", except(&[&trip, &recipes])),
        vec!["Alter Plan", "Budget"]
    );
    // A tag no page carries finds nothing.
    assert!(sorted("plan ", only(&[])).is_empty());

    // Tags alone list the tagged pages (not the records), the last changed first, without the trash.
    assert_eq!(
        titles_in(&workspace, "", &only(&[&budget, &old, &trip, &trashed])),
        vec!["Reise nach Rom", "Alter Plan", "Budget"]
    );
    assert_eq!(
        titles_in(&workspace, " ", &only(&[&recipes])),
        vec!["Rezepte"]
    );
    let listed = workspace.search_in("", 50, &only(&[&trip])).unwrap();
    assert_eq!(listed[0].excerpt, "Packliste und Plan");
    assert!(listed[0].title_highlights.is_empty());
    // Words to leave out still count; the other filters too.
    assert_eq!(
        titles_in(&workspace, "-verworfen", &only(&[&old, &trip])),
        vec!["Reise nach Rom"]
    );
    let below_nothing = SearchFilter {
        under: Some(budget.clone()),
        ..only(&[&old, &trip])
    };
    assert!(titles_in(&workspace, "", &below_nothing).is_empty());
    // Nothing named, nothing listed.
    assert!(titles_in(&workspace, "", &SearchFilter::default()).is_empty());
    assert!(titles_in(&workspace, "", &except(&[&trip])).is_empty());
    workspace.close().unwrap();
}
