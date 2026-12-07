//! Snapshots: compaction of the update log and the version history (ARCHITECTURE §4.3, §5.2; D-21).
//!
//! This is the only module allowed to delete rows from `doc_update` (docs/DEVELOPMENT.md). It only deletes
//! updates that the newest snapshot of the document already contains, inside the same transaction
//! that verified that snapshot, so a crash leaves either the old or the new state.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;
use yrs::updates::encoder::Encode;
use yrs::{ReadTxn, StateVector, Transact};

use crate::db::now_ms;
use crate::error::CoreError;
use crate::update_log;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const HOUR_MS: i64 = 60 * 60 * 1000;

/// Why a snapshot exists (column `doc_snapshot.kind`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SnapshotKind {
    /// Base for fast loading; created when the log grows too long.
    Compaction,
    /// Automatic version point while editing.
    Auto,
    /// Version the user named; never removed automatically.
    Named,
    /// Taken right before a version is restored.
    PreRestore,
    /// Taken right before a schema migration; never removed automatically.
    PreMigration,
}

impl SnapshotKind {
    fn as_str(self) -> &'static str {
        match self {
            SnapshotKind::Compaction => "compaction",
            SnapshotKind::Auto => "auto",
            SnapshotKind::Named => "named",
            SnapshotKind::PreRestore => "pre-restore",
            SnapshotKind::PreMigration => "pre-migration",
        }
    }

    fn is_prunable(kind: &str) -> bool {
        matches!(kind, "compaction" | "auto" | "pre-restore")
    }
}

/// When to compact and which updates may be removed afterwards.
#[derive(Debug, Clone, Copy)]
pub struct CompactionPolicy {
    pub max_updates: i64,
    pub max_bytes: i64,
    /// Updates younger than this stay in the log even if a snapshot covers them.
    pub min_age_ms: i64,
}

impl Default for CompactionPolicy {
    fn default() -> Self {
        CompactionPolicy {
            max_updates: 500,
            max_bytes: 1024 * 1024,
            min_age_ms: 7 * DAY_MS,
        }
    }
}

/// Result of a snapshot creation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotInfo {
    pub id: i64,
    pub upto_seq: i64,
}

/// Snapshot kinds the version history shows; compaction snapshots are only a loading base.
const VERSION_KINDS: &str = "('auto', 'named', 'pre-restore', 'pre-migration')";

/// Documents with a version history of their own (pages; later canvases and databases).
const VERSIONED_DOCS: &str = "('page', 'canvas', 'database')";

/// A version of a document as the history lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionInfo {
    pub id: i64,
    /// `auto`, `named`, `pre-restore` or `pre-migration`.
    pub kind: String,
    pub label: Option<String>,
    pub created_at: i64,
}

/// The versions of a document, newest first.
pub fn list_versions(conn: &Connection, doc_id: &str) -> Result<Vec<VersionInfo>, CoreError> {
    let mut statement = conn.prepare(&format!(
        "SELECT id, kind, label, created_at FROM doc_snapshot
         WHERE doc_id = ?1 AND kind IN {VERSION_KINDS}
         ORDER BY created_at DESC, id DESC"
    ))?;
    let versions = statement
        .query_map([doc_id], |row| {
            Ok(VersionInfo {
                id: row.get(0)?,
                kind: row.get(1)?,
                label: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(versions)
}

/// The full state of one version of the document (one update), or `None` if it has no such version.
pub fn version_state(
    conn: &Connection,
    doc_id: &str,
    version_id: i64,
) -> Result<Option<Vec<u8>>, CoreError> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT state FROM doc_snapshot WHERE id = ?1 AND doc_id = ?2 AND kind IN {VERSION_KINDS}"
            ),
            params![version_id, doc_id],
            |row| row.get(0),
        )
        .optional()?)
}

/// Creates an automatic version if the document changed since its last version (BH-SAVE-08), then
/// thins out old versions (D-21). `None` if nothing changed or the document has no history of its
/// own. Writer thread only.
pub fn create_auto_version(
    conn: &mut Connection,
    doc_id: &str,
    now: i64,
) -> Result<Option<SnapshotInfo>, CoreError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (latest, versioned): (i64, i64) = tx
        .query_row(
            &format!(
                "SELECT
               max(coalesce((SELECT max(seq) FROM doc_update WHERE doc_id = ?1), 0),
                   coalesce((SELECT max(upto_seq) FROM doc_snapshot WHERE doc_id = ?1), 0)),
               coalesce((SELECT max(upto_seq) FROM doc_snapshot
                         WHERE doc_id = ?1 AND kind IN {VERSION_KINDS}), 0)
             FROM doc WHERE id = ?1 AND kind IN {VERSIONED_DOCS}"
            ),
            [doc_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .unwrap_or((0, 0));
    if latest <= versioned {
        return Ok(None);
    }
    let info = insert_snapshot(&tx, doc_id, SnapshotKind::Auto, None)?;
    tx.commit()?;
    apply_retention(conn, doc_id, now)?;
    Ok(Some(info))
}

/// Stores the current full state of a document. Writer thread only.
pub fn create(
    conn: &mut Connection,
    doc_id: &str,
    kind: SnapshotKind,
    label: Option<&str>,
) -> Result<SnapshotInfo, CoreError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let info = insert_snapshot(&tx, doc_id, kind, label)?;
    tx.commit()?;
    Ok(info)
}

fn insert_snapshot(
    conn: &Connection,
    doc_id: &str,
    kind: SnapshotKind,
    label: Option<&str>,
) -> Result<SnapshotInfo, CoreError> {
    let upto_seq: i64 = conn.query_row(
        "SELECT max(coalesce((SELECT max(seq) FROM doc_update WHERE doc_id = ?1), 0),
                    coalesce((SELECT max(upto_seq) FROM doc_snapshot WHERE doc_id = ?1), 0))",
        [doc_id],
        |row| row.get(0),
    )?;
    let doc = update_log::load_doc(conn, doc_id)?;
    let txn = doc.transact();
    let state = txn.encode_state_as_update_v1(&StateVector::default());
    let state_vector = txn.state_vector().encode_v1();
    conn.execute(
        "INSERT INTO doc_snapshot (doc_id, upto_seq, state, state_vector, kind, label, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            doc_id,
            upto_seq,
            state,
            state_vector,
            kind.as_str(),
            label,
            now_ms()
        ],
    )?;
    Ok(SnapshotInfo {
        id: conn.last_insert_rowid(),
        upto_seq,
    })
}

/// True when the log since the newest snapshot exceeds the policy limits.
pub fn needs_compaction(
    conn: &Connection,
    doc_id: &str,
    policy: &CompactionPolicy,
) -> Result<bool, CoreError> {
    let (count, bytes): (i64, i64) = conn.query_row(
        "SELECT count(*), coalesce(sum(length(data)), 0) FROM doc_update
         WHERE doc_id = ?1
           AND seq > coalesce((SELECT max(upto_seq) FROM doc_snapshot WHERE doc_id = ?1), 0)",
        [doc_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    Ok(count > policy.max_updates || bytes > policy.max_bytes)
}

/// Outcome of [`compact`].
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct CompactionResult {
    pub snapshot: Option<SnapshotInfo>,
    pub deleted_updates: usize,
}

/// Creates a compaction snapshot if needed and removes old updates the newest snapshot covers.
/// Everything happens in one transaction. Writer thread only.
pub fn compact(
    conn: &mut Connection,
    doc_id: &str,
    policy: &CompactionPolicy,
    now: i64,
) -> Result<CompactionResult, CoreError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let snapshot = if needs_compaction(&tx, doc_id, policy)? {
        Some(insert_snapshot(
            &tx,
            doc_id,
            SnapshotKind::Compaction,
            None,
        )?)
    } else {
        None
    };
    let newest_upto: i64 = tx.query_row(
        "SELECT coalesce(max(upto_seq), 0) FROM doc_snapshot WHERE doc_id = ?1",
        [doc_id],
        |row| row.get(0),
    )?;
    let deleted_updates = tx.execute(
        "DELETE FROM doc_update WHERE doc_id = ?1 AND seq <= ?2 AND created_at <= ?3",
        params![doc_id, newest_upto, now - policy.min_age_ms],
    )?;
    tx.commit()?;
    Ok(CompactionResult {
        snapshot,
        deleted_updates,
    })
}

/// A snapshot as seen by the retention rules.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RetentionEntry {
    pub id: i64,
    pub kind: String,
    pub upto_seq: i64,
    pub created_at: i64,
}

/// Decides which snapshots of one document may go (D-21): everything younger than 7 days stays;
/// up to 30 days one per hour, up to a year one per day, older one per week. Named and
/// pre-migration snapshots and the newest snapshot (the loading base) always stay.
pub fn snapshots_to_prune(entries: &[RetentionEntry], now: i64) -> Vec<i64> {
    let newest = entries
        .iter()
        .max_by_key(|entry| (entry.upto_seq, entry.id))
        .map(|entry| entry.id);
    let mut keep_per_bucket: HashMap<(i64, i64), &RetentionEntry> = HashMap::new();
    let mut candidates = Vec::new();
    for entry in entries {
        if Some(entry.id) == newest || !SnapshotKind::is_prunable(&entry.kind) {
            continue;
        }
        let age = now - entry.created_at;
        let bucket_size = if age < 7 * DAY_MS {
            continue;
        } else if age < 30 * DAY_MS {
            HOUR_MS
        } else if age < 365 * DAY_MS {
            DAY_MS
        } else {
            7 * DAY_MS
        };
        let key = (bucket_size, entry.created_at.div_euclid(bucket_size));
        candidates.push((key, entry));
        let current = keep_per_bucket.entry(key).or_insert(entry);
        if (entry.created_at, entry.id) > (current.created_at, current.id) {
            *current = entry;
        }
    }
    let mut prune: Vec<i64> = candidates
        .into_iter()
        .filter(|(key, entry)| keep_per_bucket.get(key).map(|kept| kept.id) != Some(entry.id))
        .map(|(_, entry)| entry.id)
        .collect();
    prune.sort_unstable();
    prune
}

/// Applies [`snapshots_to_prune`] to one document. Writer thread only.
pub fn apply_retention(conn: &mut Connection, doc_id: &str, now: i64) -> Result<usize, CoreError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let entries: Vec<RetentionEntry> = {
        let mut statement = tx
            .prepare("SELECT id, kind, upto_seq, created_at FROM doc_snapshot WHERE doc_id = ?1")?;
        let rows = statement.query_map([doc_id], |row| {
            Ok(RetentionEntry {
                id: row.get(0)?,
                kind: row.get(1)?,
                upto_seq: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?;
        rows.collect::<Result<_, _>>()?
    };
    let prune = snapshots_to_prune(&entries, now);
    for id in &prune {
        tx.execute("DELETE FROM doc_snapshot WHERE id = ?1", [id])?;
    }
    tx.commit()?;
    Ok(prune.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: i64, kind: &str, upto_seq: i64, created_at: i64) -> RetentionEntry {
        RetentionEntry {
            id,
            kind: kind.into(),
            upto_seq,
            created_at,
        }
    }

    const NOW: i64 = 1_000 * DAY_MS;

    #[test]
    fn keeps_everything_younger_than_a_week() {
        let entries: Vec<_> = (0..50)
            .map(|i| entry(i, "auto", i, NOW - i * HOUR_MS))
            .collect();
        assert!(snapshots_to_prune(&entries, NOW).is_empty());
    }

    #[test]
    fn keeps_one_per_hour_between_one_week_and_one_month() {
        let base = NOW - 10 * DAY_MS;
        let hour_start = base - base.rem_euclid(HOUR_MS);
        let entries = vec![
            entry(1, "auto", 1, hour_start + 1_000),
            entry(2, "auto", 2, hour_start + 2_000),
            entry(3, "auto", 3, hour_start + HOUR_MS + 1_000),
            entry(9, "auto", 9, NOW),
        ];
        assert_eq!(snapshots_to_prune(&entries, NOW), vec![1]);
    }

    #[test]
    fn keeps_one_per_day_after_a_month_and_one_per_week_after_a_year() {
        let day = NOW - 100 * DAY_MS;
        let day_start = day - day.rem_euclid(DAY_MS);
        let week = NOW - 400 * DAY_MS;
        let week_start = week - week.rem_euclid(7 * DAY_MS);
        let entries = vec![
            entry(1, "auto", 1, week_start + 1),
            entry(2, "auto", 2, week_start + DAY_MS),
            entry(3, "auto", 3, day_start + 1),
            entry(4, "auto", 4, day_start + HOUR_MS),
            entry(9, "auto", 9, NOW),
        ];
        assert_eq!(snapshots_to_prune(&entries, NOW), vec![1, 3]);
    }

    #[test]
    fn never_prunes_named_pre_migration_or_newest() {
        let old = NOW - 500 * DAY_MS;
        let entries = vec![
            entry(1, "named", 1, old),
            entry(2, "named", 2, old + 1),
            entry(3, "pre-migration", 3, old + 2),
            entry(4, "pre-migration", 4, old + 3),
            entry(5, "compaction", 5, old + 4),
        ];
        // id 5 is the newest snapshot (highest upto_seq) and therefore the loading base.
        assert!(snapshots_to_prune(&entries, NOW).is_empty());
    }
}
