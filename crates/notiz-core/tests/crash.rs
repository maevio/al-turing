//! DS-T01: a writer process is killed hard (SIGKILL on Unix, TerminateProcess on Windows) at random
//! moments; every update it had confirmed must survive and the database must stay intact.
//!
//! The test binary plays both roles: started with NOTIZ_CRASH_CHILD it is the writing child.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use notiz_core::atomic;
use notiz_core::backup::{BackupReason, BackupStore};
use notiz_core::db::now_ms;
use notiz_core::snapshot::{self, CompactionPolicy};
use notiz_core::update_log::{self, DocKind};
use notiz_core::{db, writer};
use rusqlite::OptionalExtension;
use yrs::{Doc, Text, Transact};

const CHILD_ENV: &str = "NOTIZ_CRASH_CHILD";
const DOC_ID: &str = "crash-test-doc";
const ROUNDS: u64 = 50;

/// Child role: append one update after another and report every confirmed sequence number.
#[test]
fn crash_child() {
    let Ok(path) = std::env::var(CHILD_ENV) else {
        return; // normal test run: nothing to do
    };
    let round: u64 = std::env::var("NOTIZ_CRASH_ROUND").unwrap().parse().unwrap();
    let compact_mode = std::env::var("NOTIZ_CRASH_MODE").as_deref() == Ok("compact");
    if std::env::var("NOTIZ_CRASH_MODE").as_deref() == Ok("atomic") {
        atomic_write_child(Path::new(&path));
        return;
    }
    if std::env::var("NOTIZ_CRASH_MODE").as_deref() == Ok("backup") {
        backup_child(Path::new(&path));
        return;
    }
    let conn = db::open(Path::new(&path)).unwrap();
    let (writer, _thread) = writer::start(conn).unwrap();
    writer
        .run(|conn| {
            let exists = conn
                .query_row("SELECT 1 FROM doc WHERE id = ?1", [DOC_ID], |_| Ok(()))
                .optional()?
                .is_some();
            if !exists {
                update_log::create_doc(conn, DOC_ID, DocKind::Page)?;
            }
            Ok(())
        })
        .unwrap();

    // A distinct client id per round keeps all rounds' edits apart in the CRDT.
    let doc = Doc::with_client_id(round + 1);
    let text = doc.get_or_insert_text("t");
    let mut stdout = std::io::stdout().lock();
    loop {
        let update = {
            let mut txn = doc.transact_mut();
            text.push(&mut txn, "x");
            txn.encode_update_v1()
        };
        let seq = writer
            .run(move |conn| update_log::append(conn, DOC_ID, &[update], "crash-child"))
            .unwrap();
        writeln!(stdout, "ACK {seq}").unwrap();
        stdout.flush().unwrap();
        if compact_mode {
            // Small limits and no minimum age: compaction (snapshot + delete) runs constantly.
            writer
                .run(|conn| snapshot::compact(conn, DOC_ID, &AGGRESSIVE, now_ms()).map(|_| ()))
                .unwrap();
        }
    }
}

/// Writes generation after generation of a 2 MB file; every byte of generation `n` is `b'a' + n % 26`.
fn atomic_write_child(path: &Path) {
    let mut stdout = std::io::stdout().lock();
    let mut generation = 0u64;
    loop {
        let byte = b'a' + (generation % 26) as u8;
        atomic::write(path, &vec![byte; 2 * 1024 * 1024]).unwrap();
        writeln!(stdout, "ACK {generation}").unwrap();
        stdout.flush().unwrap();
        generation += 1;
    }
}

/// Creates one verified backup after another of a small workspace.
fn backup_child(path: &Path) {
    let mut conn = db::open(path).unwrap();
    let has_doc = conn
        .query_row("SELECT 1 FROM doc WHERE id = ?1", [DOC_ID], |_| Ok(()))
        .optional()
        .unwrap()
        .is_some();
    if !has_doc {
        update_log::create_doc(&conn, DOC_ID, DocKind::Page).unwrap();
        let doc = Doc::with_client_id(999);
        let text = doc.get_or_insert_text("t");
        for _ in 0..200 {
            let update = {
                let mut txn = doc.transact_mut();
                text.push(&mut txn, "y");
                txn.encode_update_v1()
            };
            update_log::append(&mut conn, DOC_ID, &[update], "backup-child").unwrap();
        }
    }
    let store = BackupStore::new(path.parent().unwrap().join("backups"));
    let reader = db::open_reader(path).unwrap();
    let mut stdout = std::io::stdout().lock();
    let mut count = 0u64;
    loop {
        store.create(&reader, BackupReason::Regular).unwrap();
        writeln!(stdout, "ACK {count}").unwrap();
        stdout.flush().unwrap();
        count += 1;
    }
}

const AGGRESSIVE: CompactionPolicy = CompactionPolicy {
    max_updates: 15,
    max_bytes: 1024 * 1024,
    min_age_ms: 0,
};

/// Tiny deterministic random generator (xorshift) so the test needs no extra crate.
struct Random(u64);
impl Random {
    fn below(&mut self, limit: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % limit
    }
}

/// Starts the child `rounds` times on the same database and kills it at random moments.
/// Returns every sequence number the child reported as committed.
fn kill_rounds(path: &Path, rounds: u64, mode: &str) -> HashSet<i64> {
    let mut total_acks = 0usize;
    let seed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos() as u64
        | 1;
    let mut random = Random(seed);
    let mut acknowledged: HashSet<i64> = HashSet::new();
    for round in 0..rounds {
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "crash_child", "--nocapture", "--test-threads=1"])
            .env(CHILD_ENV, path)
            .env("NOTIZ_CRASH_ROUND", round.to_string())
            .env("NOTIZ_CRASH_MODE", mode)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdout = child.stdout.take().unwrap();
        let (sender, receiver) = std::sync::mpsc::channel::<i64>();
        let reader = std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                // libtest prints "test crash_child ... " without a newline, so the first ACK of a
                // run shares its line; look for the marker anywhere in the line.
                if let Some(position) = line.find("ACK ") {
                    let _ = sender.send(line[position + 4..].trim().parse().unwrap());
                }
            }
        });

        // Wait for the first confirmation, then kill at a random moment while writes are running.
        let deadline = Instant::now() + Duration::from_secs(20);
        let first = receiver
            .recv_timeout(Duration::from_secs(20))
            .expect("child never wrote");
        acknowledged.insert(first);
        total_acks += 1;
        std::thread::sleep(Duration::from_millis(5 + random.below(120)));
        child.kill().unwrap();
        child.wait().unwrap();
        reader.join().unwrap();
        for seq in receiver.try_iter() {
            acknowledged.insert(seq);
            total_acks += 1;
        }
        assert!(Instant::now() < deadline, "round {round} took too long");
    }
    // A sequence number reported twice would mean two updates shared one number.
    assert_eq!(
        total_acks,
        acknowledged.len(),
        "sequence numbers were reused"
    );
    acknowledged
}

fn assert_integrity(conn: &rusqlite::Connection) {
    let integrity: String = conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .unwrap();
    assert_eq!(integrity, "ok");
}

/// The document text has one "x" per committed update.
fn document_length(conn: &rusqlite::Connection) -> usize {
    let doc = update_log::load_doc(conn, DOC_ID).unwrap();
    let text = doc.get_or_insert_text("t");
    let txn = doc.transact();
    yrs::GetString::get_string(&text, &txn).len()
}

#[test]
fn kill_9_never_loses_acknowledged_updates() {
    if std::env::var(CHILD_ENV).is_ok() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let acknowledged = kill_rounds(&path, ROUNDS, "append");

    let conn = db::open(&path).unwrap();
    assert_integrity(&conn);
    let stored: HashSet<i64> = conn
        .prepare("SELECT seq FROM doc_update WHERE doc_id = ?1")
        .unwrap()
        .query_map([DOC_ID], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    let lost: Vec<_> = acknowledged.difference(&stored).collect();
    assert!(lost.is_empty(), "lost acknowledged updates: {lost:?}");
    assert!(acknowledged.len() >= ROUNDS as usize);
    // At most one commit per kill can be missing its acknowledgement.
    assert!(stored.len() <= acknowledged.len() + ROUNDS as usize);
    assert_eq!(document_length(&conn), stored.len());
    println!(
        "DS-T01: {ROUNDS} hard kills, {} acknowledged, {} stored, 0 lost, integrity ok",
        acknowledged.len(),
        stored.len()
    );
}

// DS-T02: killing the process in the middle of snapshot + delete leaves the old or the new state.
#[test]
fn kill_9_during_compaction_keeps_old_or_new_state() {
    if std::env::var(CHILD_ENV).is_ok() {
        return;
    }
    const COMPACT_ROUNDS: u64 = 30;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let acknowledged = kill_rounds(&path, COMPACT_ROUNDS, "compact");

    let conn = db::open(&path).unwrap();
    assert_integrity(&conn);
    let snapshots: i64 = conn
        .query_row("SELECT count(*) FROM doc_snapshot", [], |row| row.get(0))
        .unwrap();
    assert!(snapshots > 0, "compaction must have run");
    // Updates were deleted by compaction, so compare with the document: every acknowledged update is
    // in it, plus at most one committed-but-unacknowledged update per kill.
    let length = document_length(&conn);
    assert!(
        length >= acknowledged.len() && length <= acknowledged.len() + COMPACT_ROUNDS as usize,
        "document has {length} entries, {} were acknowledged",
        acknowledged.len()
    );
    println!(
        "DS-T02: {COMPACT_ROUNDS} hard kills during compaction, {} acknowledged, document {length}, {snapshots} snapshots, integrity ok",
        acknowledged.len()
    );
}

// DS-T04: killing the process during atomic writes never leaves a half-written or mixed file.
#[test]
fn kill_9_during_atomic_write_keeps_old_or_new_file() {
    if std::env::var(CHILD_ENV).is_ok() {
        return;
    }
    const WRITE_ROUNDS: u64 = 25;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.bin");
    for round in 0..WRITE_ROUNDS {
        let acknowledged = kill_rounds(&path, 1, "atomic");
        let last = *acknowledged.iter().max().unwrap() as u64;
        let contents = std::fs::read(&path).unwrap();
        assert_eq!(
            contents.len(),
            2 * 1024 * 1024,
            "round {round}: file has wrong size"
        );
        let first = contents[0];
        assert!(
            contents.iter().all(|&byte| byte == first),
            "round {round}: mixed content"
        );
        // The file holds the last acknowledged generation or the one being written at the kill.
        let expected = [b'a' + (last % 26) as u8, b'a' + ((last + 1) % 26) as u8];
        assert!(
            expected.contains(&first),
            "round {round}: unexpected generation"
        );
        atomic::remove_temp_files(dir.path()).unwrap();
    }
    let leftovers = std::fs::read_dir(dir.path()).unwrap().count();
    assert_eq!(leftovers, 1, "only the target file remains after cleanup");
    println!("DS-T04: {WRITE_ROUNDS} hard kills during 2 MB atomic writes, file always complete");
}

// DS-T03: killing the process while backups are written never leaves a listed but broken backup.
#[test]
fn kill_9_during_backup_never_lists_a_broken_backup() {
    if std::env::var(CHILD_ENV).is_ok() {
        return;
    }
    const BACKUP_ROUNDS: u64 = 20;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut acknowledged = 0;
    for _ in 0..BACKUP_ROUNDS {
        acknowledged += kill_rounds(&path, 1, "backup").len();
    }
    let store = BackupStore::new(dir.path().join("backups"));
    let listed = store.list().unwrap();
    assert!(
        listed.len() >= acknowledged,
        "every acknowledged backup is listed"
    );
    for entry in &listed {
        store.verify(entry).unwrap();
    }
    // The next backup cleans up leftovers and works normally.
    store
        .create(&db::open_reader(&path).unwrap(), BackupReason::Regular)
        .unwrap();
    println!(
        "DS-T03: {BACKUP_ROUNDS} hard kills during backups, {} listed, all verified",
        listed.len()
    );
}
