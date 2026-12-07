//! Links leave the app only through the system's default app, after the user confirmed in the UI
//! (ARCHITECTURE §8, ED-22). The webview itself never navigates away from the app.

use tauri::plugin::TauriPlugin;
use tauri::{Manager, Runtime, Url};

/// Schemes that may be handed to the system: web pages, e-mail and phone numbers (DB-11).
const OPENABLE: [&str; 4] = ["http", "https", "mailto", "tel"];

/// The parsed link if the system may open it.
pub fn openable(url: &str) -> Option<Url> {
    let url = Url::parse(url).ok()?;
    OPENABLE.contains(&url.scheme()).then_some(url)
}

/// True for the app's own pages: bundled assets in release builds, and in debug builds the dev server
/// the configuration names (`devUrl`, which a measurement may move to another port).
pub fn is_app_url(url: &Url, dev_url: Option<&Url>) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", _) => true,
        ("http" | "https", Some("tauri.localhost")) => true,
        _ => cfg!(debug_assertions) && dev_url.is_some_and(|dev| dev.origin() == url.origin()),
    }
}

/// Refuses every navigation of a webview away from the app (a clicked link must not replace it).
pub fn navigation_guard<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("navigation-guard")
        .on_navigation(|webview, url| is_app_url(url, webview.config().build.dev_url.as_ref()))
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_web_mail_and_phone_links() {
        assert!(openable("https://example.org/a?b=c").is_some());
        assert!(openable("http://example.org").is_some());
        assert!(openable("mailto:someone@example.org").is_some());
        assert!(openable("tel:+4930123456").is_some());
        for refused in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "tauri://localhost/",
            "data:text/html,hi",
            "attachment:abc",
            "not a url",
        ] {
            assert!(openable(refused).is_none(), "{refused}");
        }
    }

    #[test]
    fn only_the_app_itself_may_be_shown_in_the_webview() {
        let url = |text: &str| Url::parse(text).expect("valid test url");
        let dev = url("http://localhost:1420");
        let dev = Some(&dev);
        assert!(is_app_url(&url("tauri://localhost/index.html"), dev));
        assert!(is_app_url(&url("http://tauri.localhost/"), dev));
        assert!(!is_app_url(&url("https://example.org/"), dev));
        assert!(!is_app_url(&url("http://localhost:8080/"), dev));
        assert!(!is_app_url(&url("https://localhost:1420/"), dev));
        assert!(!is_app_url(&url("file:///tmp/x.html"), dev));
        assert!(!is_app_url(&url("http://localhost:1420/"), None));
        assert_eq!(
            is_app_url(&url("http://localhost:1420/page?x=1"), dev),
            cfg!(debug_assertions)
        );
    }
}
