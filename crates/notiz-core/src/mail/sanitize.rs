//! Making the HTML of a mail harmless (docs/MAIL.md §3) with `ammonia`'s allow-list: no scripts,
//! forms, frames, event attributes or style sheets, links only to web and mail addresses, and
//! images only from the mail itself. Images from outside are removed and counted – loading them
//! would tell the sender that and when the mail was read.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use ammonia::UrlRelative;

/// The document shown in the mail's frame: the cleaned body, a strict policy of its own and
/// plain styles. The frame runs no scripts (its sandbox has no `allow-scripts`).
const DOCUMENT_HEAD: &str = concat!(
    "<!doctype html><html><head><meta charset=\"utf-8\">",
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; ",
    "style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'\">",
    "<meta name=\"referrer\" content=\"no-referrer\">",
    "<style>html{background:#fff;color:#1f2328}body{margin:0;padding:16px;",
    "font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;",
    "overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}",
    "blockquote{margin:0 0 0 8px;padding-left:12px;border-left:3px solid #d0d7de;color:#57606a}",
    "pre{white-space:pre-wrap}a{color:#0b5cad}</style></head><body>"
);
const DOCUMENT_TAIL: &str = "</body></html>";

/// Style properties kept in `style` attributes: none of them can load anything from outside.
const STYLE_PROPERTIES: &[&str] = &[
    "color",
    "background-color",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "line-height",
    "text-align",
    "text-decoration",
    "text-transform",
    "letter-spacing",
    "vertical-align",
    "white-space",
    "width",
    "max-width",
    "min-width",
    "height",
    "margin",
    "margin-top",
    "margin-right",
    "margin-bottom",
    "margin-left",
    "padding",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    "border",
    "border-top",
    "border-right",
    "border-bottom",
    "border-left",
    "border-color",
    "border-style",
    "border-width",
    "border-collapse",
    "border-radius",
    "border-spacing",
    "display",
];

/// Image types a `data:` address may carry. SVG is left out: it can hold scripts and links.
const IMAGE_TYPES: &[&str] = &[
    "data:image/png",
    "data:image/jpeg",
    "data:image/jpg",
    "data:image/gif",
    "data:image/webp",
];

/// The cleaned mail and what was left out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cleaned {
    /// A complete document for the mail's frame.
    pub document: String,
    /// Images from outside that were removed.
    pub blocked_images: usize,
}

fn is_inline_image(value: &str) -> bool {
    let lower = value.trim_start().to_ascii_lowercase();
    IMAGE_TYPES.iter().any(|kind| {
        lower
            .strip_prefix(kind)
            .is_some_and(|rest| rest.starts_with(';') || rest.starts_with(','))
    })
}

fn is_link(value: &str) -> bool {
    let lower = value.trim_start().to_ascii_lowercase();
    ["http://", "https://", "mailto:"]
        .iter()
        .any(|scheme| lower.starts_with(scheme))
}

/// Cleans `html`. `inline` maps the Content-IDs of images in the mail (without `<>`) to
/// `data:` addresses, so images that belong to the mail are shown.
pub fn clean(html: &str, inline: HashMap<String, String>) -> Cleaned {
    let blocked = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&blocked);
    let inline = Arc::new(inline);

    let mut builder = ammonia::Builder::default();
    builder
        .add_tags(["font", "center"])
        .add_tag_attributes("font", ["color", "size", "face"])
        .add_tag_attributes(
            "table",
            ["width", "border", "cellpadding", "cellspacing", "bgcolor"],
        )
        .add_tag_attributes("td", ["width", "height", "valign", "bgcolor", "nowrap"])
        .add_tag_attributes("th", ["width", "height", "valign", "bgcolor", "nowrap"])
        .add_tag_attributes("tr", ["valign", "bgcolor"])
        .add_tag_attributes("div", ["align"])
        .add_tag_attributes("p", ["align"])
        .add_generic_attributes(["style", "dir"])
        .filter_style_properties(STYLE_PROPERTIES.iter().copied().collect())
        // `data` and `cid` pass the scheme check only to reach the filter below, which keeps
        // them for images of the mail and nowhere else.
        .url_schemes(HashSet::from(["http", "https", "mailto", "data", "cid"]))
        .url_relative(UrlRelative::Deny)
        .link_rel(Some("noopener noreferrer"))
        .strip_comments(true)
        .attribute_filter(
            move |element, attribute, value| match (element, attribute) {
                ("img", "src") => {
                    let trimmed = value.trim();
                    if let Some(id) = trimmed
                        .get(..4)
                        .filter(|scheme| scheme.eq_ignore_ascii_case("cid:"))
                        .map(|_| &trimmed[4..])
                    {
                        let id = id.trim_start_matches('<').trim_end_matches('>');
                        return inline.get(id).map(|data| Cow::Owned(data.clone()));
                    }
                    if is_inline_image(trimmed) {
                        Some(Cow::Borrowed(value))
                    } else {
                        counter.fetch_add(1, Ordering::Relaxed);
                        None
                    }
                }
                (_, "href") => is_link(value).then_some(Cow::Borrowed(value)),
                (_, "cite") => None,
                _ => Some(Cow::Borrowed(value)),
            },
        );
    let body = builder.clean(html).to_string();
    Cleaned {
        document: format!("{DOCUMENT_HEAD}{body}{DOCUMENT_TAIL}"),
        blocked_images: blocked.load(Ordering::Relaxed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(html: &str) -> Cleaned {
        clean(html, HashMap::new())
    }

    #[test]
    fn scripts_handlers_frames_and_forms_are_removed() {
        let cleaned = body(concat!(
            "<p onclick=\"steal()\">Hallo</p><script>alert(1)</script>",
            "<iframe src=\"https://evil.example\"></iframe>",
            "<form action=\"https://evil.example\"><input name=pw></form>",
            "<svg><script>alert(2)</script></svg><object data=x></object>",
            "<a href=\"javascript:alert(3)\">x</a><style>p{color:red}</style>",
            "<meta http-equiv=refresh content=\"0;url=https://evil.example\">",
            "<base href=\"https://evil.example/\"><link rel=stylesheet href=\"https://evil.example/a.css\">"
        ));
        let lower = cleaned.document.to_lowercase();
        for bad in [
            "onclick",
            "alert",
            "iframe src",
            "<form",
            "<input",
            "javascript:",
            "<object",
            "url=https",
            "evil.example",
        ] {
            assert!(!lower.contains(bad), "{bad} in {lower}");
        }
        assert!(cleaned.document.contains("<p>Hallo</p>"));
    }

    #[test]
    fn images_from_outside_are_removed_and_counted() {
        let cleaned = body(concat!(
            "<img src=\"https://tracker.example/pixel.gif\" width=1 height=1>",
            "<img src=\"http://ads.example/x.png\">",
            "<img src=\"data:image/svg+xml;base64,PHN2Zz4=\">",
            "<img src=\"data:image/png;base64,iVBORw0KGgo=\" alt=logo>"
        ));
        assert_eq!(cleaned.blocked_images, 3);
        assert!(!cleaned.document.contains("tracker.example"));
        assert!(!cleaned.document.contains("svg+xml"));
        assert!(
            cleaned
                .document
                .contains("data:image/png;base64,iVBORw0KGgo=")
        );
    }

    #[test]
    fn images_of_the_mail_itself_are_shown() {
        let inline = HashMap::from([(
            "logo@firma".to_owned(),
            "data:image/png;base64,AAAA".to_owned(),
        )]);
        let cleaned = clean(
            "<img src=\"cid:logo@firma\"><img src=\"cid:fehlt\">",
            inline,
        );
        assert!(
            cleaned
                .document
                .contains("src=\"data:image/png;base64,AAAA\"")
        );
        assert!(!cleaned.document.contains("cid:"));
        assert_eq!(cleaned.blocked_images, 0);
    }

    #[test]
    fn styles_cannot_load_anything() {
        let cleaned = body(concat!(
            "<p style=\"color:red;background-image:url(https://evil.example/a.png);",
            "behavior:url(x.htc)\">Text</p>",
            "<div style=\"background:url(https://evil.example/b.png)\">x</div>"
        ));
        assert!(!cleaned.document.contains("evil.example"));
        assert!(cleaned.document.contains("color:red"));
    }

    #[test]
    fn links_keep_web_and_mail_addresses_only() {
        let cleaned = body(concat!(
            "<a href=\"https://example.org/x\">a</a><a href=\"mailto:a@example.org\">b</a>",
            "<a href=\"data:text/html,<script>alert(1)</script>\">c</a>",
            "<a href=\"file:///etc/passwd\">d</a><a href=\"relative/path\">e</a>"
        ));
        assert!(cleaned.document.contains("href=\"https://example.org/x\""));
        assert!(cleaned.document.contains("href=\"mailto:a@example.org\""));
        assert!(cleaned.document.contains("rel=\"noopener noreferrer\""));
        for bad in ["data:text", "file:", "relative/path"] {
            assert!(!cleaned.document.contains(bad), "{bad}");
        }
    }

    #[test]
    fn the_document_carries_its_own_strict_policy() {
        let cleaned = body("<p>x</p>");
        assert!(cleaned.document.contains("default-src 'none'"));
        assert!(cleaned.document.starts_with("<!doctype html>"));
    }
}
