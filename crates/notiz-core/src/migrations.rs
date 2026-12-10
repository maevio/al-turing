//! Numbered, immutable schema migrations (docs/DEVELOPMENT.md). The schema version is `PRAGMA user_version`.

use rusqlite::{Connection, TransactionBehavior};

use crate::error::CoreError;

/// One migration step. `version` must increase by exactly one from step to step.
pub struct Migration {
    pub version: i64,
    pub sql: &'static str,
}

/// All migrations of the app, oldest first. Never edit a committed entry; append a new one.
pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        sql: include_str!("../migrations/0001_init.sql"),
    },
    Migration {
        version: 2,
        sql: include_str!("../migrations/0002_update_seq_autoincrement.sql"),
    },
    Migration {
        version: 3,
        sql: include_str!("../migrations/0003_page_text.sql"),
    },
    Migration {
        version: 4,
        sql: include_str!("../migrations/0004_attachment_unused.sql"),
    },
    Migration {
        version: 5,
        sql: include_str!("../migrations/0005_collections.sql"),
    },
    Migration {
        version: 6,
        sql: include_str!("../migrations/0006_record_values.sql"),
    },
    Migration {
        version: 7,
        sql: include_str!("../migrations/0007_value_sort_index.sql"),
    },
    Migration {
        version: 8,
        sql: include_str!("../migrations/0008_view_positions.sql"),
    },
    Migration {
        version: 9,
        sql: include_str!("../migrations/0009_index_records.sql"),
    },
    Migration {
        version: 10,
        sql: include_str!("../migrations/0010_link_places.sql"),
    },
    Migration {
        version: 11,
        sql: include_str!("../migrations/0011_page_activity.sql"),
    },
    Migration {
        version: 12,
        sql: include_str!("../migrations/0012_page_trigram.sql"),
    },
    Migration {
        version: 13,
        sql: include_str!("../migrations/0013_block_marker.sql"),
    },
    Migration {
        version: 14,
        sql: include_str!("../migrations/0014_record_templates.sql"),
    },
    Migration {
        version: 15,
        sql: include_str!("../migrations/0015_record_preview.sql"),
    },
    Migration {
        version: 16,
        sql: include_str!("../migrations/0016_record_cover.sql"),
    },
    Migration {
        version: 17,
        sql: include_str!("../migrations/0017_record_links.sql"),
    },
];

/// Schema version this build understands.
pub fn latest_version() -> i64 {
    MIGRATIONS.last().map_or(0, |migration| migration.version)
}

pub fn schema_version(conn: &Connection) -> Result<i64, CoreError> {
    Ok(conn.query_row("PRAGMA user_version", [], |row| row.get(0))?)
}

/// Brings the database to the newest schema. Each step runs in its own transaction, together with
/// the version bump, so a failing step leaves the file exactly as it was before that step.
pub fn run(conn: &mut Connection) -> Result<(), CoreError> {
    run_with(conn, MIGRATIONS)
}

/// Brings a database only up to `version`: for the example databases of earlier versions in
/// `fixtures/` (DS-T08), never for real workspaces.
pub fn run_until(conn: &mut Connection, version: i64) -> Result<(), CoreError> {
    let count = MIGRATIONS
        .iter()
        .take_while(|migration| migration.version <= version)
        .count();
    run_with(conn, &MIGRATIONS[..count])
}

pub(crate) fn run_with(conn: &mut Connection, migrations: &[Migration]) -> Result<(), CoreError> {
    let current = schema_version(conn)?;
    let supported = migrations.last().map_or(0, |migration| migration.version);
    if current > supported {
        return Err(CoreError::SchemaTooNew {
            found: current,
            supported,
        });
    }
    for migration in migrations.iter().filter(|m| m.version > current) {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(migration.sql)
            .map_err(|source| CoreError::Migration {
                version: migration.version,
                source,
            })?;
        // user_version lives in the database header and is part of the transaction.
        tx.pragma_update(None, "user_version", migration.version)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_increase_by_one() {
        for (index, migration) in MIGRATIONS.iter().enumerate() {
            assert_eq!(migration.version, index as i64 + 1);
        }
    }

    // DS-T09: a migration that fails halfway is rolled back completely.
    #[test]
    fn failing_migration_is_rolled_back() {
        let mut conn = Connection::open_in_memory().unwrap();
        let steps = [
            Migration {
                version: 1,
                sql: "CREATE TABLE a (x INTEGER);",
            },
            Migration {
                version: 2,
                sql: "CREATE TABLE b (x INTEGER); THIS IS NOT SQL;",
            },
        ];
        let error = run_with(&mut conn, &steps).unwrap_err();
        assert!(matches!(error, CoreError::Migration { version: 2, .. }));
        assert_eq!(schema_version(&conn).unwrap(), 1);
        let has_b: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name = 'b'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(has_b, 0, "table from the failed step must not exist");
    }

    // Sequence numbers must stay above everything a snapshot covers, even if all rows were deleted
    // before migration 0002 (the data-loss scenario it fixes).
    #[test]
    fn migration_2_keeps_sequence_above_snapshots() {
        let mut conn = Connection::open_in_memory().unwrap();
        run_with(&mut conn, &MIGRATIONS[..1]).unwrap();
        conn.execute_batch(
            "INSERT INTO doc (id, kind, created_at) VALUES ('d', 'page', 0);
             INSERT INTO doc_update (seq, doc_id, data, device_id, created_at) VALUES (7, 'd', x'00', 'x', 0);
             INSERT INTO doc_snapshot (doc_id, upto_seq, state, state_vector, kind, created_at)
               VALUES ('d', 7, x'00', x'00', 'compaction', 0);
             DELETE FROM doc_update;",
        )
        .unwrap();
        run(&mut conn).unwrap();
        conn.execute(
            "INSERT INTO doc_update (doc_id, data, device_id, created_at) VALUES ('d', x'00', 'x', 0)",
            [],
        )
        .unwrap();
        assert!(conn.last_insert_rowid() > 7);
    }

    #[test]
    fn migration_2_keeps_existing_updates() {
        let mut conn = Connection::open_in_memory().unwrap();
        run_with(&mut conn, &MIGRATIONS[..1]).unwrap();
        conn.execute_batch(
            "INSERT INTO doc (id, kind, created_at) VALUES ('d', 'page', 0);
             INSERT INTO doc_update (seq, doc_id, data, device_id, created_at) VALUES (3, 'd', x'01', 'x', 0);
             INSERT INTO doc_update (seq, doc_id, data, device_id, created_at) VALUES (9, 'd', x'02', 'x', 0);",
        )
        .unwrap();
        run(&mut conn).unwrap();
        let rows: Vec<(i64, Vec<u8>)> = conn
            .prepare("SELECT seq, data FROM doc_update ORDER BY seq")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(rows, vec![(3, vec![1]), (9, vec![2])]);
    }

    #[test]
    fn refuses_newer_schema() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", 99).unwrap();
        let error = run(&mut conn).unwrap_err();
        assert!(matches!(
            error,
            CoreError::SchemaTooNew {
                found: 99,
                supported: _
            }
        ));
    }
}
