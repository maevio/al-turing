//! The structural check of the database at start (ARCHITECTURE §5, OFF-06, PF-01, D-63).
//!
//! `PRAGMA quick_check` reads the whole file: 0.65 s for the large test workspace. When the start
//! needs no write of its own, the check runs on a second, read-only connection while the app opens,
//! and the writer thread holds back every write until it has passed. Reading before the result is
//! harmless; writing into a damaged file is not – so nothing is written before the check is done.
//! If it finds damage, every write is refused (saves go to the emergency journal) until the
//! workspace is opened again with the check first, which restores the newest backup (DS-T06).
//! A check that takes unusually long (a slow or hanging drive) holds writes back only up to
//! [`WAIT_LIMIT`]; after that they go to the journal until the result is in.

use std::path::Path;
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use rusqlite::InterruptHandle;

use crate::db;
use crate::error::CoreError;

/// Where the check stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IntegrityStatus {
    Pending,
    Passed,
    /// The check found damage; what SQLite reported.
    Damaged(String),
    /// The check could not run (e.g. a read error); writes stay refused to be safe.
    Failed(String),
    /// The workspace was closed before the check finished.
    Stopped,
}

/// How long writes wait for the check at most, counted from its start. The large test workspace
/// needs about a second even with a cold cache; a slow USB disk with a big database far longer.
pub const WAIT_LIMIT: Duration = Duration::from_secs(30);

pub struct IntegrityCheck {
    status: Mutex<IntegrityStatus>,
    done: Condvar,
    /// From here on writes stop waiting for a check still running (see [`WAIT_LIMIT`]).
    wait_until: Instant,
    interrupt: Option<InterruptHandle>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl IntegrityCheck {
    /// For a database that was checked before it was opened for writing.
    pub fn passed() -> Arc<IntegrityCheck> {
        Arc::new(IntegrityCheck {
            status: Mutex::new(IntegrityStatus::Passed),
            done: Condvar::new(),
            wait_until: Instant::now(),
            interrupt: None,
            thread: Mutex::new(None),
        })
    }

    /// Starts the check of `path` in the background.
    pub fn start(path: &Path) -> Result<Arc<IntegrityCheck>, CoreError> {
        let conn = db::open_reader(path)?;
        let check = Arc::new(IntegrityCheck {
            status: Mutex::new(IntegrityStatus::Pending),
            done: Condvar::new(),
            wait_until: Instant::now() + WAIT_LIMIT,
            interrupt: Some(conn.get_interrupt_handle()),
            thread: Mutex::new(None),
        });
        let running = Arc::clone(&check);
        let handle = thread::Builder::new()
            .name("integrity-check".into())
            .spawn(move || {
                let status = match db::quick_check(&conn) {
                    Ok(()) => IntegrityStatus::Passed,
                    Err(CoreError::DatabaseDamaged(message)) => IntegrityStatus::Damaged(message),
                    Err(CoreError::Sqlite(rusqlite::Error::SqliteFailure(failure, _)))
                        if failure.code == rusqlite::ffi::ErrorCode::OperationInterrupted =>
                    {
                        IntegrityStatus::Stopped
                    }
                    Err(error) => IntegrityStatus::Failed(error.to_string()),
                };
                drop(conn);
                running.finish(status);
            })
            .map_err(CoreError::Io)?;
        *check.thread.lock().map_err(|_| CoreError::WriterStopped)? = Some(handle);
        Ok(check)
    }

    fn finish(&self, status: IntegrityStatus) {
        if let Ok(mut current) = self.status.lock() {
            *current = status;
        }
        self.done.notify_all();
    }

    pub fn status(&self) -> IntegrityStatus {
        self.status
            .lock()
            .map(|status| status.clone())
            .unwrap_or_else(|_| IntegrityStatus::Failed("the check state is unavailable".into()))
    }

    /// Waits for the result; `Ok` only when the check passed. A check still running after
    /// [`WAIT_LIMIT`] is an error too, so that saves go to the journal instead of hanging.
    pub fn wait(&self) -> Result<(), CoreError> {
        let mut status = self.status.lock().map_err(|_| CoreError::WriterStopped)?;
        while *status == IntegrityStatus::Pending {
            let left = self.wait_until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(CoreError::IntegrityCheck(
                    "the database check is taking unusually long".into(),
                ));
            }
            status = self
                .done
                .wait_timeout(status, left)
                .map_err(|_| CoreError::WriterStopped)?
                .0;
        }
        match &*status {
            IntegrityStatus::Passed => Ok(()),
            IntegrityStatus::Damaged(message) => Err(CoreError::DatabaseDamaged(message.clone())),
            IntegrityStatus::Failed(message) => Err(CoreError::IntegrityCheck(message.clone())),
            IntegrityStatus::Pending | IntegrityStatus::Stopped => Err(CoreError::WriterStopped),
        }
    }

    /// Ends a check still running (when the workspace closes) and waits for its thread.
    pub fn stop(&self) {
        if let Some(interrupt) = &self.interrupt {
            interrupt.interrupt();
        }
        let handle = self.thread.lock().ok().and_then(|mut thread| thread.take());
        if let Some(handle) = handle {
            let _ = handle.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pending(wait_until: Instant) -> Arc<IntegrityCheck> {
        Arc::new(IntegrityCheck {
            status: Mutex::new(IntegrityStatus::Pending),
            done: Condvar::new(),
            wait_until,
            interrupt: None,
            thread: Mutex::new(None),
        })
    }

    #[test]
    fn writes_wait_until_the_check_is_done() {
        let check = pending(Instant::now() + WAIT_LIMIT);
        let finishing = Arc::clone(&check);
        let thread = thread::spawn(move || {
            thread::sleep(Duration::from_millis(50));
            finishing.finish(IntegrityStatus::Passed);
        });
        assert!(check.wait().is_ok());
        thread.join().unwrap();
    }

    // A slow or hanging drive must not make saves hang: past the limit they are refused, which
    // sends them to the emergency journal (a storage problem, see journal::save).
    #[test]
    fn writes_stop_waiting_after_the_limit() {
        let check = pending(Instant::now() + Duration::from_millis(30));
        let started = Instant::now();
        let error = check.wait().unwrap_err();
        assert!(matches!(error, CoreError::IntegrityCheck(_)), "{error}");
        assert!(started.elapsed() < Duration::from_secs(5));
        // Once the result is in, writes go through again.
        check.finish(IntegrityStatus::Passed);
        assert!(check.wait().is_ok());
    }
}
