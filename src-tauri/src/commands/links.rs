//! Deep links (NAV-23, D-107): `alturing://open?...` from outside the app. Rust only collects
//! them and hands them to the interface, which decides what to open – a link never changes
//! anything by itself.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

/// The scheme the app registers; a later rename keeps this one registered as well (D-107).
pub const SCHEME: &str = "alturing";
/// Longer addresses are no links of this app.
const MAX_LINK_LEN: usize = 2048;
/// Links that came in before the interface asked for them (e.g. the app was started by one).
const MAX_PENDING: usize = 20;

/// Links not yet taken by the interface.
#[derive(Default)]
pub struct DeepLinks(Mutex<Vec<String>>);

/// Whether `url` can be a link of this app at all (the interface checks the rest).
fn is_ours(url: &str) -> bool {
    url.len() <= MAX_LINK_LEN
        && url
            .split_once("://")
            .is_some_and(|(scheme, _)| scheme.eq_ignore_ascii_case(SCHEME))
}

/// Takes links from the system: keeps them for the interface and tells it.
pub fn accept(app: &AppHandle, urls: impl IntoIterator<Item = String>) {
    let ours: Vec<String> = urls.into_iter().filter(|url| is_ours(url)).collect();
    if ours.is_empty() {
        return;
    }
    if let Some(state) = app.try_state::<DeepLinks>()
        && let Ok(mut pending) = state.0.lock()
    {
        pending.extend(ours);
        let excess = pending.len().saturating_sub(MAX_PENDING);
        pending.drain(..excess);
    }
    let _ = app.emit("deep-link", ());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// The links that came in since the interface asked last.
#[tauri::command]
pub fn take_deep_links(state: tauri::State<'_, DeepLinks>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut pending| std::mem::take(&mut *pending))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_links_of_this_app_are_taken() {
        assert!(is_ours("alturing://open?workspace=a&page=b"));
        assert!(is_ours("ALTURING://open?page=b"));
        assert!(!is_ours("https://example.org"));
        assert!(!is_ours("alturingx://open"));
        assert!(!is_ours("alturing:open"));
        assert!(!is_ours(&format!(
            "alturing://open?page={}",
            "a".repeat(MAX_LINK_LEN)
        )));
    }
}
