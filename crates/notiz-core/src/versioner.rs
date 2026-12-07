//! Automatic version points (BH-SAVE-08, D-21, ARCHITECTURE §5.2): a background thread notes when
//! each document is edited and stores a version after 5 minutes without changes, at the latest
//! every 30 minutes of continuous editing, when the user leaves the page and when the app closes.
//!
//! A version is only stored if the document changed since its last version, and only through the
//! writer thread. A crash loses only pending version points, never content.

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::db::now_ms;
use crate::error::CoreError;
use crate::snapshot;
use crate::writer::Writer;

/// Nothing pending: the thread only wakes up for messages.
const IDLE: Duration = Duration::from_secs(3600);

/// When automatic versions are stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VersionPolicy {
    /// Quiet time after the last change.
    pub pause: Duration,
    /// Longest stretch of editing without a version.
    pub max_active: Duration,
}

impl Default for VersionPolicy {
    fn default() -> Self {
        VersionPolicy {
            pause: Duration::from_secs(5 * 60),
            max_active: Duration::from_secs(30 * 60),
        }
    }
}

/// When the version for changes made between `first` and `last` is due.
pub fn due_at(first: Instant, last: Instant, policy: &VersionPolicy) -> Instant {
    (last + policy.pause).min(first + policy.max_active)
}

/// Changes of one document that are not in a version yet.
#[derive(Clone, Copy)]
struct Editing {
    first: Instant,
    last: Instant,
}

enum Message {
    Changed(String),
    /// Store a version now if the document changed, and say whether one was stored.
    Now(String, mpsc::SyncSender<Result<bool, CoreError>>),
    Policy(VersionPolicy),
}

pub struct Versioner {
    sender: Option<Sender<Message>>,
    thread: Option<JoinHandle<()>>,
    last_error: Arc<Mutex<Option<String>>>,
}

impl Versioner {
    pub fn start(writer: Writer) -> Result<Versioner, CoreError> {
        let (sender, receiver) = mpsc::channel();
        let last_error = Arc::new(Mutex::new(None));
        let worker = Worker {
            writer,
            last_error: Arc::clone(&last_error),
        };
        let thread = std::thread::Builder::new()
            .name("versioner".into())
            .spawn(move || worker.run(&receiver))?;
        Ok(Versioner {
            sender: Some(sender),
            thread: Some(thread),
            last_error,
        })
    }

    /// A document was stored.
    pub fn changed(&self, doc_id: &str) {
        if let Some(sender) = &self.sender {
            // Without the thread only automatic version points are missing, never content.
            let _ = sender.send(Message::Changed(doc_id.to_owned()));
        }
    }

    /// Stores a version now if the document changed since its last one (e.g. leaving the page).
    pub fn version_point(&self, doc_id: &str) -> Result<bool, CoreError> {
        let (reply, answer) = mpsc::sync_channel(1);
        let sender = self.sender.as_ref().ok_or(CoreError::WriterStopped)?;
        sender
            .send(Message::Now(doc_id.to_owned(), reply))
            .map_err(|_| CoreError::WriterStopped)?;
        answer.recv().map_err(|_| CoreError::WriterStopped)?
    }

    pub fn set_policy(&self, policy: VersionPolicy) {
        if let Some(sender) = &self.sender {
            let _ = sender.send(Message::Policy(policy));
        }
    }

    /// The last error while storing an automatic version, if any.
    pub fn last_error(&self) -> Option<String> {
        self.last_error.lock().ok().and_then(|error| error.clone())
    }

    /// Stores the pending versions (closing the app leaves every page) and stops; called before
    /// the writer thread stops.
    pub fn stop(mut self) {
        self.sender.take();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

struct Worker {
    writer: Writer,
    last_error: Arc<Mutex<Option<String>>>,
}

impl Worker {
    fn run(self, receiver: &Receiver<Message>) {
        let mut editing: HashMap<String, Editing> = HashMap::new();
        let mut policy = VersionPolicy::default();
        loop {
            let next = editing
                .values()
                .map(|changes| due_at(changes.first, changes.last, &policy))
                .min();
            let wait = next.map_or(IDLE, |at| at.saturating_duration_since(Instant::now()));
            match receiver.recv_timeout(wait) {
                Ok(Message::Changed(doc_id)) => {
                    let now = Instant::now();
                    editing
                        .entry(doc_id)
                        .and_modify(|changes| changes.last = now)
                        .or_insert(Editing {
                            first: now,
                            last: now,
                        });
                }
                Ok(Message::Now(doc_id, reply)) => {
                    editing.remove(&doc_id);
                    let _ = reply.send(self.store(&doc_id));
                }
                Ok(Message::Policy(new_policy)) => policy = new_policy,
                Err(RecvTimeoutError::Timeout) => {
                    let now = Instant::now();
                    let due: Vec<String> = editing
                        .iter()
                        .filter(|(_, changes)| due_at(changes.first, changes.last, &policy) <= now)
                        .map(|(doc_id, _)| doc_id.clone())
                        .collect();
                    for doc_id in due {
                        if self.store(&doc_id).is_ok() {
                            editing.remove(&doc_id);
                        } else {
                            // Try again after the next pause rather than right away.
                            editing.insert(
                                doc_id,
                                Editing {
                                    first: now,
                                    last: now,
                                },
                            );
                        }
                    }
                }
                Err(RecvTimeoutError::Disconnected) => {
                    for doc_id in editing.keys() {
                        let _ = self.store(doc_id);
                    }
                    return;
                }
            }
        }
    }

    fn store(&self, doc_id: &str) -> Result<bool, CoreError> {
        let id = doc_id.to_owned();
        let result = self
            .writer
            .run(move |conn| Ok(snapshot::create_auto_version(conn, &id, now_ms())?.is_some()));
        if let Ok(mut last) = self.last_error.lock() {
            *last = result.as_ref().err().map(ToString::to_string);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: Duration = Duration::from_secs(60);

    #[test]
    fn a_version_follows_a_pause_or_long_editing() {
        let policy = VersionPolicy::default();
        let start = Instant::now();
        // One change: five minutes later.
        assert_eq!(due_at(start, start, &policy), start + 5 * MINUTE);
        // Typing on and off for 20 minutes: five minutes after the last change.
        assert_eq!(
            due_at(start, start + 20 * MINUTE, &policy),
            start + 25 * MINUTE
        );
        // Typing without a pause: at the latest 30 minutes after the first change.
        assert_eq!(
            due_at(start, start + 29 * MINUTE, &policy),
            start + 30 * MINUTE
        );
    }
}
