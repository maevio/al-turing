//! Integration tests for the writer thread and the append-only update log (roadmap M1-2).

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::thread;

use notiz_core::update_log::{self, DocKind};
use notiz_core::{CoreError, db, writer};
use rusqlite::params;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, StateVector, Text, Transact, Update};

/// Produces `count` separate Yjs updates, each appending one character, from one client.
fn text_updates(client_id: u64, count: usize) -> Vec<Vec<u8>> {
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

fn text_of_state(state: &[u8]) -> String {
    let doc = Doc::new();
    let text = doc.get_or_insert_text("t");
    let mut txn = doc.transact_mut();
    txn.apply_update(Update::decode_v1(state).unwrap()).unwrap();
    text.get_string(&txn)
}

fn setup() -> (
    tempfile::TempDir,
    PathBuf,
    writer::Writer,
    writer::WriterThread,
    String,
) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let conn = db::open(&path).unwrap();
    let (writer, thread) = writer::start(conn).unwrap();
    let doc_id = update_log::new_id();
    let id = doc_id.clone();
    writer
        .run(move |conn| update_log::create_doc(conn, &id, DocKind::Page))
        .unwrap();
    (dir, path, writer, thread, doc_id)
}

#[test]
fn thousand_updates_from_four_threads_keep_order_and_content() {
    let (_dir, path, writer, writer_thread, doc_id) = setup();
    let sent: Vec<Vec<Vec<u8>>> = (1..=4).map(|client| text_updates(client, 250)).collect();

    let workers: Vec<_> = sent
        .iter()
        .cloned()
        .enumerate()
        .map(|(index, updates)| {
            let writer = writer.clone();
            let doc_id = doc_id.clone();
            thread::spawn(move || {
                for update in updates {
                    let doc_id = doc_id.clone();
                    let device = format!("device-{index}");
                    writer
                        .run(move |conn| update_log::append(conn, &doc_id, &[update], &device))
                        .unwrap();
                }
            })
        })
        .collect();
    for worker in workers {
        worker.join().unwrap();
    }

    let reader = db::open_reader(&path).unwrap();
    for (index, expected) in sent.iter().enumerate() {
        let mut statement = reader
            .prepare("SELECT data FROM doc_update WHERE device_id = ?1 ORDER BY seq")
            .unwrap();
        let stored: Vec<Vec<u8>> = statement
            .query_map([format!("device-{index}")], |row| row.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(&stored, expected, "order of device-{index}");
    }

    let state = update_log::load_state(&reader, &doc_id).unwrap();
    assert_eq!(text_of_state(&state).len(), 1000);

    drop(writer);
    writer_thread.join().unwrap();
}

#[test]
fn reader_sees_data_as_soon_as_append_returns() {
    let (_dir, path, writer, _thread, doc_id) = setup();
    let reader = db::open_reader(&path).unwrap();
    let update = text_updates(7, 1).remove(0);
    let id = doc_id.clone();
    let seq = writer
        .run(move |conn| update_log::append(conn, &id, &[update], "d"))
        .unwrap();
    let count: i64 = reader
        .query_row(
            "SELECT count(*) FROM doc_update WHERE doc_id = ?1 AND seq = ?2",
            params![doc_id, seq],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn several_updates_are_one_transaction() {
    let (_dir, path, writer, _thread, doc_id) = setup();
    let mut updates = text_updates(3, 3);
    updates.push(vec![0xff, 0x00, 0x13]); // corrupt: the whole batch must be rejected
    let id = doc_id.clone();
    let result = writer.run(move |conn| update_log::append(conn, &id, &updates, "d"));
    assert!(matches!(result, Err(CoreError::InvalidUpdate(_))));
    let reader = db::open_reader(&path).unwrap();
    let count: i64 = reader
        .query_row("SELECT count(*) FROM doc_update", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 0, "nothing of a rejected batch may be stored");
}

#[test]
fn unknown_document_is_rejected() {
    let (_dir, _path, writer, _thread, _doc_id) = setup();
    let update = text_updates(1, 1).remove(0);
    let result = writer.run(move |conn| update_log::append(conn, "no-such-doc", &[update], "d"));
    assert!(matches!(result, Err(CoreError::UnknownDocument(_))));
}

#[test]
fn reader_cannot_write() {
    let (_dir, path, _writer, _thread, _doc_id) = setup();
    let reader = db::open_reader(&path).unwrap();
    assert!(reader.execute("DELETE FROM doc_update", []).is_err());
}

#[test]
fn load_uses_snapshot_plus_later_updates() {
    let (_dir, path, writer, _thread, doc_id) = setup();
    let updates = text_updates(5, 20);
    let (first, second) = updates.split_at(10);

    let id = doc_id.clone();
    let first_batch = first.to_vec();
    let upto = writer
        .run(move |conn| update_log::append(conn, &id, &first_batch, "d"))
        .unwrap();

    // Snapshot of the first ten updates, stored the way M1-4 will do it.
    let reader = db::open_reader(&path).unwrap();
    let doc = update_log::load_doc(&reader, &doc_id).unwrap();
    let state = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    let vector = doc.transact().state_vector();
    let id = doc_id.clone();
    writer
        .run(move |conn| {
            conn.execute(
                "INSERT INTO doc_snapshot (doc_id, upto_seq, state, state_vector, kind, created_at)
                 VALUES (?1, ?2, ?3, ?4, 'compaction', 0)",
                params![
                    id,
                    upto,
                    state,
                    yrs::updates::encoder::Encode::encode_v1(&vector)
                ],
            )?;
            // Remove the covered updates so loading must rely on the snapshot.
            conn.execute(
                "DELETE FROM doc_update WHERE doc_id = ?1 AND seq <= ?2",
                params![id, upto],
            )?;
            Ok(())
        })
        .unwrap();

    let id = doc_id.clone();
    let second_batch = second.to_vec();
    writer
        .run(move |conn| update_log::append(conn, &id, &second_batch, "d"))
        .unwrap();

    let state = update_log::load_state(&reader, &doc_id).unwrap();
    assert_eq!(text_of_state(&state), "01234567890123456789");
}
