//! The single database writer (ARCHITECTURE §1, principle 4).
//!
//! Exactly one thread owns the writing connection. Every write is a job sent over a channel;
//! the caller blocks until the job has committed. This gives one global order of writes and
//! one place where write errors surface.

use std::sync::{Arc, mpsc};
use std::thread::{self, JoinHandle};

use rusqlite::Connection;

use crate::error::CoreError;
use crate::integrity::IntegrityCheck;
use crate::watch::FileGuard;

type Job = Box<dyn FnOnce(&mut Connection) + Send>;

/// Handle for sending write jobs. Cheap to clone; the thread ends when the last handle is dropped.
#[derive(Clone)]
pub struct Writer {
    sender: mpsc::Sender<Job>,
    /// Checks before every write that the file is still the workspace's own (BH-SAVE-09).
    guard: Option<Arc<FileGuard>>,
    /// Holds every write back until the integrity check at start has passed (D-63).
    integrity: Option<Arc<IntegrityCheck>>,
}

/// The writer thread itself; join it after dropping every [`Writer`] to close the database cleanly.
pub struct WriterThread {
    handle: JoinHandle<()>,
}

/// Moves `conn` into a new writer thread.
pub fn start(conn: Connection) -> Result<(Writer, WriterThread), CoreError> {
    start_guarded(conn, None, None)
}

/// Like [`start`], with checks before every write: that the integrity check passed and that no
/// other program replaced the file.
pub fn start_guarded(
    conn: Connection,
    guard: Option<Arc<FileGuard>>,
    integrity: Option<Arc<IntegrityCheck>>,
) -> Result<(Writer, WriterThread), CoreError> {
    let (sender, receiver) = mpsc::channel::<Job>();
    let handle = thread::Builder::new()
        .name("db-writer".into())
        .spawn(move || {
            let mut conn = conn;
            for job in receiver {
                job(&mut conn);
            }
            // Dropping the connection here checkpoints the WAL on a clean shutdown.
        })
        .map_err(|_| CoreError::WriterStopped)?;
    Ok((
        Writer {
            sender,
            guard,
            integrity,
        },
        WriterThread { handle },
    ))
}

impl Writer {
    /// Runs `job` on the writer thread and waits for its result. Use one job per transaction.
    pub fn run<R, F>(&self, job: F) -> Result<R, CoreError>
    where
        R: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<R, CoreError> + Send + 'static,
    {
        let (reply_sender, reply_receiver) = mpsc::channel();
        let guard = self.guard.clone();
        let integrity = self.integrity.clone();
        self.sender
            .send(Box::new(move |conn: &mut Connection| {
                // Waits on the writer thread, so queued writes keep their order.
                let checked = integrity.as_ref().map_or(Ok(()), |check| check.wait());
                let result = checked
                    .and_then(|()| guard.as_ref().map_or(Ok(()), |guard| guard.check(conn)))
                    .and_then(|()| job(conn));
                // The caller may have given up waiting; nothing to do then.
                let _ = reply_sender.send(result);
            }))
            .map_err(|_| CoreError::WriterStopped)?;
        reply_receiver
            .recv()
            .map_err(|_| CoreError::WriterStopped)?
    }
}

impl WriterThread {
    /// Waits until the thread has finished all queued jobs (requires every `Writer` to be dropped).
    pub fn join(self) -> Result<(), CoreError> {
        self.handle.join().map_err(|_| CoreError::WriterStopped)
    }
}
