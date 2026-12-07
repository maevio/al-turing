//! Snapshots and compaction on a real database file (roadmap M1-4).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use notiz_core::db::{self, now_ms};
use notiz_core::snapshot::{self, CompactionPolicy, SnapshotKind};
use notiz_core::update_log::{self, DocKind};
use rusqlite::Connection;
use yrs::{Doc, Text, Transact};

fn updates(client_id: u64, count: usize) -> Vec<Vec<u8>> {
    let doc = Doc::with_client_id(client_id);
    let text = doc.get_or_insert_text("t");
    (0..count)
        .map(|index| {
            let mut txn = doc.transact_mut();
            text.push(&mut txn, &(index % 10).to_string());
            txn.encode_update_v1()
        })
        .collect()
}

fn setup() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let conn = db::open(&dir.path().join("w.sqlite")).unwrap();
    update_log::create_doc(&conn, "d", DocKind::Page).unwrap();
    (dir, conn)
}

fn count(conn: &Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

const NO_AGE: CompactionPolicy = CompactionPolicy {
    max_updates: 500,
    max_bytes: 1024 * 1024,
    min_age_ms: 0,
};

#[test]
fn compaction_keeps_the_document_identical() {
    let (_dir, mut conn) = setup();
    for update in updates(1, 600) {
        update_log::append(&mut conn, "d", &[update], "x").unwrap();
    }
    let before = update_log::load_state(&conn, "d").unwrap();
    assert!(snapshot::needs_compaction(&conn, "d", &NO_AGE).unwrap());

    let result = snapshot::compact(&mut conn, "d", &NO_AGE, now_ms()).unwrap();
    assert_eq!(result.snapshot.as_ref().map(|s| s.upto_seq), Some(600));
    assert_eq!(result.deleted_updates, 600);
    assert_eq!(count(&conn, "SELECT count(*) FROM doc_update"), 0);

    let after = update_log::load_state(&conn, "d").unwrap();
    assert_eq!(text(&before), text(&after));
    assert!(!snapshot::needs_compaction(&conn, "d", &NO_AGE).unwrap());
}

#[test]
fn young_updates_stay_in_the_log() {
    let (_dir, mut conn) = setup();
    for update in updates(1, 600) {
        update_log::append(&mut conn, "d", &[update], "x").unwrap();
    }
    let result = snapshot::compact(&mut conn, "d", &CompactionPolicy::default(), now_ms()).unwrap();
    assert!(result.snapshot.is_some(), "snapshot is still created");
    assert_eq!(
        result.deleted_updates, 0,
        "updates younger than 7 days are kept"
    );
}

// DS-T20: after compaction removed every update, new updates must still be loaded.
#[test]
fn new_updates_after_full_compaction_are_loaded() {
    let (_dir, mut conn) = setup();
    let all = updates(1, 20);
    for update in &all[..10] {
        update_log::append(&mut conn, "d", std::slice::from_ref(update), "x").unwrap();
    }
    snapshot::create(&mut conn, "d", SnapshotKind::Compaction, None).unwrap();
    snapshot::compact(&mut conn, "d", &NO_AGE, now_ms()).unwrap();
    assert_eq!(count(&conn, "SELECT count(*) FROM doc_update"), 0);

    for update in &all[10..] {
        let seq = update_log::append(&mut conn, "d", std::slice::from_ref(update), "x").unwrap();
        assert!(seq > 10, "sequence numbers must not be reused (got {seq})");
    }
    let state = update_log::load_state(&conn, "d").unwrap();
    assert_eq!(text(&state), "01234567890123456789");
}

#[test]
fn named_snapshot_keeps_label_and_old_state() {
    let (_dir, mut conn) = setup();
    let all = updates(1, 4);
    update_log::append(&mut conn, "d", &all[..2], "x").unwrap();
    let named = snapshot::create(&mut conn, "d", SnapshotKind::Named, Some("Entwurf 1")).unwrap();
    update_log::append(&mut conn, "d", &all[2..], "x").unwrap();

    let (label, state): (String, Vec<u8>) = conn
        .query_row(
            "SELECT label, state FROM doc_snapshot WHERE id = ?1",
            [named.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(label, "Entwurf 1");
    assert_eq!(text(&state), "01");
    assert_eq!(text(&update_log::load_state(&conn, "d").unwrap()), "0123");
}

#[test]
fn retention_never_removes_the_loading_base() {
    let (_dir, mut conn) = setup();
    update_log::append(&mut conn, "d", &updates(1, 3), "x").unwrap();
    snapshot::compact(
        &mut conn,
        "d",
        &CompactionPolicy {
            max_updates: 0,
            ..NO_AGE
        },
        now_ms(),
    )
    .unwrap();
    // Pretend the only snapshot is ten years old: it must survive because loading depends on it.
    conn.execute("UPDATE doc_snapshot SET created_at = 0", [])
        .unwrap();
    let removed = snapshot::apply_retention(&mut conn, "d", now_ms()).unwrap();
    assert_eq!(removed, 0);
    assert_eq!(text(&update_log::load_state(&conn, "d").unwrap()), "012");
}

fn text(state: &[u8]) -> String {
    use yrs::updates::decoder::Decode;
    let doc = Doc::new();
    let text = doc.get_or_insert_text("t");
    let mut txn = doc.transact_mut();
    txn.apply_update(yrs::Update::decode_v1(state).unwrap())
        .unwrap();
    yrs::GetString::get_string(&text, &txn)
}
