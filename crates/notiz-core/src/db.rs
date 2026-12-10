//! Opening the workspace database with the safety settings of D-09.

use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OpenFlags, OptionalExtension, params};

use crate::backup::{BackupReason, BackupStore};
use crate::error::CoreError;
use crate::migrations;

/// Opens (or creates) a workspace database, enforces the safety settings, migrates the schema and
/// makes sure the workspace and device ids exist. Call this before the writer thread starts.
pub fn open(path: &Path) -> Result<Connection, CoreError> {
    let mut conn = Connection::open(path).map_err(damaged_or)?;
    apply_pragmas(&conn).map_err(|error| match error {
        CoreError::Sqlite(inner) => damaged_or(inner),
        other => other,
    })?;
    quick_check(&conn)?;
    backup_before_migration(&conn, path)?;
    migrations::run(&mut conn)?;
    ensure_meta(&conn)?;
    Ok(conn)
}

/// Like [`open`], but without waiting for the integrity check when opening needs no write (current
/// schema, ids present): then the second value is `false` and the caller must have the check run
/// before the first write (see [`crate::integrity`]). Otherwise it checks first, like [`open`].
pub fn open_unchecked(path: &Path) -> Result<(Connection, bool), CoreError> {
    let conn = Connection::open(path).map_err(damaged_or)?;
    apply_pragmas(&conn).map_err(|error| match error {
        CoreError::Sqlite(inner) => damaged_or(inner),
        other => other,
    })?;
    let ready = (|| -> Result<bool, CoreError> {
        Ok(
            migrations::schema_version(&conn)? == migrations::latest_version()
                && meta_value(&conn, "workspace_id")?.is_some()
                && meta_value(&conn, "device_id")?.is_some(),
        )
    })()
    .map_err(|error| match error {
        CoreError::Sqlite(inner) => damaged_or(inner),
        other => other,
    })?;
    if ready {
        return Ok((conn, false));
    }
    drop(conn);
    Ok((open(path)?, true))
}

/// Fast structural check on every start (ARCHITECTURE §5). A damaged file is reported, never repaired
/// in place; the recovery module moves it aside and restores a backup.
pub(crate) fn quick_check(conn: &Connection) -> Result<(), CoreError> {
    let result: Result<Vec<String>, rusqlite::Error> = (|| {
        let mut statement = conn.prepare("PRAGMA quick_check")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        rows.collect()
    })();
    match result {
        Ok(lines) if lines.len() == 1 && lines[0] == "ok" => Ok(()),
        Ok(lines) => Err(CoreError::DatabaseDamaged(lines.join("; "))),
        Err(error) => Err(damaged_or(error)),
    }
}

/// Full integrity check (slow on big workspaces; run it in the background, e.g. weekly).
pub fn integrity_check(conn: &Connection) -> Result<Vec<String>, CoreError> {
    let mut statement = conn.prepare("PRAGMA integrity_check")?;
    let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
    let lines: Vec<String> = rows.collect::<Result<_, _>>()?;
    Ok(if lines == ["ok"] { Vec::new() } else { lines })
}

/// SQLite reports damage as "corrupt" or "not a database"; give that a clear error of its own.
fn damaged_or(error: rusqlite::Error) -> CoreError {
    use rusqlite::ffi::ErrorCode;
    match &error {
        rusqlite::Error::SqliteFailure(failure, _)
            if matches!(
                failure.code,
                ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase
            ) =>
        {
            CoreError::DatabaseDamaged(error.to_string())
        }
        _ => CoreError::Sqlite(error),
    }
}

/// OFF-13: an existing workspace with an older schema is backed up before it is migrated.
/// The backup goes to the `backups/` folder next to the database file.
fn backup_before_migration(conn: &Connection, path: &Path) -> Result<(), CoreError> {
    let version = migrations::schema_version(conn)?;
    if version == 0 || version >= migrations::latest_version() {
        return Ok(());
    }
    let folder = path.parent().unwrap_or(Path::new(".")).join("backups");
    BackupStore::new(folder).create(conn, BackupReason::PreMigration)?;
    Ok(())
}

/// Sets and then verifies every safety-relevant setting. A setting that silently does not apply
/// (for example WAL on some network drives) must stop us instead of risking data.
pub(crate) fn apply_pragmas(conn: &Connection) -> Result<(), CoreError> {
    conn.busy_timeout(Duration::from_secs(5))?;

    let mode: String = conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    expect_pragma("journal_mode", "wal", &mode.to_lowercase())?;

    // FULL syncs on every commit; fullfsync makes macOS really flush to the SSD (spike S3).
    for (name, value, expected) in [
        ("synchronous", "FULL", "2"),
        ("fullfsync", "ON", "1"),
        ("checkpoint_fullfsync", "ON", "1"),
        ("foreign_keys", "ON", "1"),
    ] {
        conn.pragma_update(None, name, value)?;
        let actual: i64 = conn.query_row(&format!("PRAGMA {name}"), [], |row| row.get(0))?;
        expect_pragma(name, expected, &actual.to_string())?;
    }
    Ok(())
}

fn expect_pragma(name: &'static str, expected: &str, actual: &str) -> Result<(), CoreError> {
    if actual == expected {
        Ok(())
    } else {
        Err(CoreError::PragmaNotApplied {
            name,
            expected: expected.to_owned(),
            actual: actual.to_owned(),
        })
    }
}

fn ensure_meta(conn: &Connection) -> Result<(), CoreError> {
    let now = now_ms().to_string();
    let workspace_id = uuid::Uuid::now_v7().to_string();
    let device_id = uuid::Uuid::now_v7().to_string();
    // INSERT OR IGNORE keeps existing ids stable across openings.
    conn.execute_batch("BEGIN IMMEDIATE")?;
    let result = (|| -> Result<(), rusqlite::Error> {
        for (key, value) in [
            ("workspace_id", workspace_id.as_str()),
            ("device_id", device_id.as_str()),
            ("created_at", now.as_str()),
        ] {
            conn.execute(
                "INSERT OR IGNORE INTO meta (key, value) VALUES (?1, ?2)",
                params![key, value],
            )?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn.execute_batch("COMMIT")?,
        Err(error) => {
            conn.execute_batch("ROLLBACK")?;
            return Err(error.into());
        }
    }
    Ok(())
}

// Negative means KiB in SQLite.
const READER_CACHE_KIB: i64 = -64_000;

/// The id of the workspace whose database is `database`, read without opening the workspace
/// (deep links to another workspace, D-107): read-only and without touching its files.
/// `None` if the file is not there or has no id.
pub fn workspace_id_of(database: &Path) -> Result<Option<String>, CoreError> {
    if !database.is_file() {
        return Ok(None);
    }
    // `immutable` reads without creating the WAL index next to a closed workspace's file.
    let uri = format!(
        "file:{}?mode=ro&immutable=1",
        database
            .to_string_lossy()
            .replace('%', "%25")
            .replace('?', "%3f")
            .replace('#', "%23")
    );
    let conn = Connection::open_with_flags(
        uri,
        OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_URI
            | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    let id = conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'workspace_id'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    Ok(id)
}

/// Opens a read-only connection for queries. WAL lets it read while the writer thread writes.
pub fn open_reader(path: &Path) -> Result<Connection, CoreError> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_URI,
    )?;
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "query_only", "ON")?;
    // Sorting a large collection touches many pages; without a cache each is read again and again.
    // Only an upper limit: the memory is used only as far as reading really needs it.
    conn.pragma_update(None, "cache_size", READER_CACHE_KIB)?;
    crate::text_order::register(&conn)?;
    Ok(conn)
}

/// Reads one value from the `meta` table.
pub fn meta_value(conn: &Connection, key: &str) -> Result<Option<String>, CoreError> {
    Ok(conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()?)
}

/// Milliseconds since 1970; 0 if the system clock is before 1970.
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| {
            i64::try_from(duration.as_millis()).unwrap_or(i64::MAX)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.sqlite");
        (dir, path)
    }

    #[test]
    fn creates_all_tables() {
        let (_dir, path) = temp_db();
        let conn = open(&path).unwrap();
        for table in [
            "meta",
            "doc",
            "doc_update",
            "doc_snapshot",
            "page",
            "page_fts",
            "page_trigram",
            "page_activity",
            "page_link",
            "index_state",
            "attachment",
            "attachment_ref",
            "attachment_unused",
            "collection_property",
            "record",
            "record_template",
            "record_value",
            "record_item",
            "record_link",
            "view_position",
        ] {
            let count: i64 = conn
                .query_row(
                    "SELECT count(*) FROM sqlite_schema WHERE name = ?1",
                    [table],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(count, 1, "missing table {table}");
        }
        assert_eq!(
            migrations::schema_version(&conn).unwrap(),
            migrations::latest_version()
        );
    }

    #[test]
    fn applies_safety_pragmas() {
        let (_dir, path) = temp_db();
        let conn = open(&path).unwrap();
        let mode: String = conn
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        for (name, expected) in [
            ("synchronous", 2),
            ("fullfsync", 1),
            ("checkpoint_fullfsync", 1),
            ("foreign_keys", 1),
        ] {
            let value: i64 = conn
                .query_row(&format!("PRAGMA {name}"), [], |row| row.get(0))
                .unwrap();
            assert_eq!(value, expected, "PRAGMA {name}");
        }
    }

    #[test]
    fn opening_twice_keeps_ids_and_schema() {
        let (_dir, path) = temp_db();
        let first = open(&path).unwrap();
        let workspace_id = meta_value(&first, "workspace_id").unwrap();
        let device_id = meta_value(&first, "device_id").unwrap();
        drop(first);

        let second = open(&path).unwrap();
        assert!(workspace_id.is_some());
        assert_eq!(meta_value(&second, "workspace_id").unwrap(), workspace_id);
        assert_eq!(meta_value(&second, "device_id").unwrap(), device_id);
        assert_eq!(
            migrations::schema_version(&second).unwrap(),
            migrations::latest_version()
        );
    }

    #[test]
    fn full_text_search_works() {
        let (_dir, path) = temp_db();
        let conn = open(&path).unwrap();
        conn.execute(
            "INSERT INTO page_fts (page_id, title, body) VALUES ('p1', 'Einkauf', 'Kühlschrank')",
            [],
        )
        .unwrap();
        let hits: i64 = conn
            .query_row(
                "SELECT count(*) FROM page_fts WHERE page_fts MATCH 'kuhlschrank'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(hits, 1);
    }

    #[test]
    fn refuses_database_from_newer_app() {
        let (_dir, path) = temp_db();
        drop(open(&path).unwrap());
        let raw = Connection::open(&path).unwrap();
        raw.pragma_update(None, "user_version", 999).unwrap();
        drop(raw);
        assert!(matches!(
            open(&path),
            Err(CoreError::SchemaTooNew { found: 999, .. })
        ));
    }
}
