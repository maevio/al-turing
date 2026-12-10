//! The HTML export as a site (IO-13, D-147): the layout of the Markdown export with HTML files, the
//! overview `index.html` at the top, and on every page the way up and down the tree. Each file is a
//! complete page with its own small stylesheet and no scripts, so the unpacked folder reads offline
//! in any browser and can be put on a web server as it is.

use std::collections::BTreeMap;
use std::path::Path;

use super::files::{
    self, CollectionFiles, MarkdownOptions, MarkdownReport, PageLinks, Plan, relative,
};
use super::html::{self, escape, path_link};
use super::write_zip;
use crate::attachments::AttachmentStore;
use crate::error::CoreError;

pub struct HtmlOptions {
    /// Which pages, and the names of files and folders, as for the Markdown export.
    pub files: MarkdownOptions,
    /// Language of the texts, for `<html lang>` (for example "de").
    pub language: String,
    /// Heading of the overview: the workspace's name, or the title of the exported page.
    pub title: String,
    /// The link back to the overview (in the user's language).
    pub overview: String,
    /// The heading above the pages below a page (in the user's language).
    pub subpages: String,
}

const INDEX: &str = "index.html";

/// Should anything slip through the escaping, the browser still runs no script, plug-in or form.
const POLICY: &str =
    "script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

/// The look of the app: calm planes, hairlines, the cobalt accent; light or dark like the system.
const STYLE: &str = r#":root {
  color-scheme: light dark;
  --text: #131729; --muted: #565e78; --line: #e2e5ef; --soft: #f4f5fa; --paper: #fcfcfe;
  --accent: #2145c4;
  --note: #eaf0fc; --note-ink: #1f5fa8; --tip: #e6f4ec; --tip-ink: #2f6b4f;
  --important: #f2eefa; --important-ink: #6b4fa0; --warning: #fbf0e0; --warning-ink: #8a5200;
  --caution: #fcedeb; --caution-ink: #b3261e;
}
@media (prefers-color-scheme: dark) {
  :root {
    --text: #e8eaef; --muted: #9ba2b1; --line: #2e3440; --soft: #181b22; --paper: #12141a;
    --accent: #8eadff;
    --note: #152036; --note-ink: #8fb4f0; --tip: #11261d; --tip-ink: #7fcf9f;
    --important: #1f1934; --important-ink: #c3a9f2; --warning: #2a1f0f; --warning-ink: #eba45c;
    --caution: #2c1616; --caution-ink: #f2a29b;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0 auto; max-width: 48rem; padding: 2rem 1.25rem 4rem;
  background: var(--paper); color: var(--text);
  font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui,
    Ubuntu, Cantarell, "Noto Sans", sans-serif;
}
a { color: var(--accent); }
nav.path { font-size: 0.875rem; color: var(--muted); margin-bottom: 2rem; }
nav.path a { color: inherit; }
h1 { font-size: 2.25rem; line-height: 1.2; margin: 0 0 1rem; }
h2 { font-size: 1.5rem; line-height: 1.3; }
h3 { font-size: 1.25rem; line-height: 1.3; }
p, ul, ol, pre, blockquote, figure, aside, details, dl, .table { margin: 0 0 0.75rem; }
.children { margin-left: 1.5rem; }
ul.checks { list-style: none; padding-left: 0.25rem; }
ul.checks li.done > span { color: var(--muted); text-decoration: line-through; }
details.toggle > summary { cursor: pointer; }
details.toggle > summary > :is(h1, h2, h3, h4, h5, h6) { display: inline; }
details.toggle > :not(summary) { margin-left: 1.5rem; }
blockquote { border-left: 3px solid var(--line); padding-left: 1rem; color: var(--muted); }
aside.callout {
  background: var(--note); border-left: 4px solid var(--note-ink);
  padding: 0.75rem 1rem; border-radius: 8px;
}
aside.callout > :last-child { margin-bottom: 0; }
.callout-tip { background: var(--tip); border-color: var(--tip-ink); }
.callout-important { background: var(--important); border-color: var(--important-ink); }
.callout-warning { background: var(--warning); border-color: var(--warning-ink); }
.callout-caution { background: var(--caution); border-color: var(--caution-ink); }
code {
  font: 0.9em ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background: var(--soft); padding: 0.1em 0.3em; border-radius: 4px;
}
pre { background: var(--soft); padding: 0.75rem 1rem; border-radius: 8px; overflow-x: auto; }
pre code { background: none; padding: 0; }
hr { border: 0; border-top: 1px solid var(--line); margin: 1.5rem 0; }
.table { overflow-x: auto; }
table { border-collapse: collapse; }
th, td { border: 1px solid var(--line); padding: 0.375rem 0.625rem; text-align: left; vertical-align: top; }
th { background: var(--soft); }
img { max-width: 100%; height: auto; }
figcaption, .caption, .tag { color: var(--muted); font-size: 0.875rem; }
ul.tags { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 0.375rem; }
ul.tags li {
  border: 1px solid var(--line); border-radius: 999px; padding: 0 0.625rem; font-size: 0.875rem;
}
dl.values { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; }
dl.values dt { color: var(--muted); }
dl.values dd { margin: 0; }
nav.subpages { margin-top: 2.5rem; border-top: 1px solid var(--line); padding-top: 1rem; }
nav.subpages h2 { font-size: 1rem; color: var(--muted); }
ul.tree { padding-left: 1.25rem; }
.c-gray { color: #78808f; } .c-brown { color: #9a6b4f; } .c-red { color: #d33a32; }
.c-orange { color: #d9730d; } .c-yellow { color: #b38900; } .c-green { color: #2f8a57; }
.c-blue { color: #2f6fd0; } .c-purple { color: #8a5cc7; } .c-pink { color: #c94f8f; }
.bg-gray { background: rgba(120, 128, 143, 0.2); } .bg-brown { background: rgba(154, 107, 79, 0.2); }
.bg-red { background: rgba(211, 58, 50, 0.2); } .bg-orange { background: rgba(217, 115, 13, 0.2); }
.bg-yellow { background: rgba(230, 180, 0, 0.25); } .bg-green { background: rgba(47, 138, 87, 0.2); }
.bg-blue { background: rgba(47, 111, 208, 0.2); } .bg-purple { background: rgba(138, 92, 199, 0.2); }
.bg-pink { background: rgba(201, 79, 143, 0.2); }
@media print { nav { display: none; } body { max-width: none; padding: 0; } }
"#;

/// Writes the pages as an HTML site into a ZIP archive at `target` (atomically).
pub fn write_html(
    database: &Path,
    store: &AttachmentStore,
    workspace_doc_id: &str,
    target: &Path,
    options: &HtmlOptions,
) -> Result<MarkdownReport, CoreError> {
    let plan = files::plan(database, workspace_doc_id, &options.files, &files::HTML)?;
    let site = Site::new(&plan, options);
    write_zip(target, |add| {
        add(INDEX, true, site.index().as_bytes())?;
        for id in &plan.layout.order {
            add(
                &plan.layout.files[id].join("/"),
                true,
                site.page(id).as_bytes(),
            )?;
        }
        for (hash, file) in &plan.layout.attachments {
            add(&file.join("/"), false, &store.get(hash)?)?;
        }
        Ok(())
    })?;
    files::report(&plan.layout, target)
}

/// A complete page: language, title, stylesheet, policy and body.
fn document(language: &str, title: &str, body: &str) -> String {
    let language: String = language
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    format!(
        "<!DOCTYPE html>\n<html lang=\"{language}\">\n<head>\n<meta charset=\"utf-8\">\n\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
         <meta http-equiv=\"Content-Security-Policy\" content=\"{POLICY}\">\n\
         <meta name=\"referrer\" content=\"no-referrer\">\n\
         <title>{}</title>\n<style>\n{STYLE}</style>\n</head>\n<body>\n{body}</body>\n</html>\n",
        escape(title)
    )
}

struct Site<'a> {
    plan: &'a Plan,
    options: &'a HtmlOptions,
    /// The pages below each page in tree order, `None` for the top. Records are not in the tree:
    /// their collection's table lists them.
    below: BTreeMap<Option<&'a str>, Vec<&'a str>>,
}

impl<'a> Site<'a> {
    fn new(plan: &'a Plan, options: &'a HtmlOptions) -> Self {
        let mut below: BTreeMap<Option<&str>, Vec<&str>> = BTreeMap::new();
        for id in &plan.layout.order {
            if plan.record_values.contains_key(id) {
                continue;
            }
            let parent = plan.layout.parents.get(id).and_then(Option::as_deref);
            below.entry(parent).or_default().push(id.as_str());
        }
        Self {
            plan,
            options,
            below,
        }
    }

    fn title(&self, id: &str) -> &'a str {
        let title = self.plan.layout.titles.get(id).map_or("", String::as_str);
        if title.trim().is_empty() {
            &self.options.files.untitled
        } else {
            title
        }
    }

    /// Link from a page in `folder` to another exported page.
    fn link(&self, folder: &[String], id: &str) -> String {
        self.plan
            .layout
            .files
            .get(id)
            .map(|file| path_link(&relative(folder, file)))
            .unwrap_or_default()
    }

    /// The pages above a page, the top one first.
    fn ancestors(&self, id: &str) -> Vec<&'a str> {
        let parents = &self.plan.layout.parents;
        let mut found = Vec::new();
        let mut current = parents.get(id).and_then(Option::as_deref);
        while let Some(parent) = current {
            found.push(parent);
            current = parents.get(parent).and_then(Option::as_deref);
        }
        found.reverse();
        found
    }

    /// `index.html`: the whole exported tree, nested as in the sidebar.
    fn index(&self) -> String {
        let mut body = format!("<main>\n<h1>{}</h1>\n", escape(&self.options.title));
        let mut open = 0usize;
        for id in &self.plan.layout.order {
            if self.plan.record_values.contains_key(id) {
                continue;
            }
            let depth = self.ancestors(id).len() + 1;
            if depth > open {
                while open < depth {
                    body.push_str("\n<ul class=\"tree\">\n");
                    open += 1;
                }
            } else {
                body.push_str("</li>\n");
                while open > depth {
                    body.push_str("</ul>\n</li>\n");
                    open -= 1;
                }
            }
            body.push_str(&format!(
                "<li><a href=\"{}\">{}</a>",
                self.link(&[], id),
                escape(self.title(id))
            ));
        }
        if open > 0 {
            body.push_str("</li>\n");
            while open > 1 {
                body.push_str("</ul>\n</li>\n");
                open -= 1;
            }
            body.push_str("</ul>\n");
        }
        body.push_str("</main>\n");
        document(&self.options.language, &self.options.title, &body)
    }

    /// One page: the way back up, title, tags, a record's values, the content, the pages below.
    fn page(&self, id: &str) -> String {
        let layout = &self.plan.layout;
        let file = &layout.files[id];
        let folder = &file[..file.len() - 1];
        let title = self.title(id);
        // Two navigations on a page: each gets a name, so a screen reader tells them apart.
        let overview = escape(&self.options.overview);
        let mut body = format!(
            "<nav class=\"path\" aria-label=\"{overview}\"><a href=\"{}\">{overview}</a>",
            path_link(&relative(folder, &[INDEX.to_owned()])),
        );
        for ancestor in self.ancestors(id) {
            body.push_str(&format!(
                " › <a href=\"{}\">{}</a>",
                self.link(folder, ancestor),
                escape(self.title(ancestor))
            ));
        }
        body.push_str(&format!("</nav>\n<main>\n<h1>{}</h1>\n", escape(title)));
        if let Some(tags) = self.plan.page_tags.get(id).filter(|tags| !tags.is_empty()) {
            body.push_str("<ul class=\"tags\">");
            for tag in tags {
                body.push_str(&format!("<li>{}</li>", escape(tag)));
            }
            body.push_str("</ul>\n");
        }
        if let Some(values) = self.plan.record_values.get(id).filter(|v| !v.is_empty()) {
            body.push_str("<dl class=\"values\">\n");
            for (name, value) in values {
                body.push_str(&format!(
                    "<dt>{}</dt><dd>{}</dd>\n",
                    escape(name),
                    escape(value)
                ));
            }
            body.push_str("</dl>\n");
        }
        match self.plan.collections.get(id) {
            Some(collection) => body.push_str(&self.records(collection, folder)),
            None => {
                let links = PageLinks::new(layout, folder, self.plan.block_tags.get(id));
                let content = self.plan.contents.get(id).map_or(&[][..], Vec::as_slice);
                body.push_str(&html::content(content, &links));
            }
        }
        body.push_str("</main>\n");
        if let Some(below) = self.below.get(&Some(id)) {
            body.push_str(&format!(
                "<nav class=\"subpages\" aria-labelledby=\"subpages\">\n<h2 id=\"subpages\">{}</h2>\n<ul>\n",
                escape(&self.options.subpages)
            ));
            for child in below {
                body.push_str(&format!(
                    "<li><a href=\"{}\">{}</a></li>\n",
                    self.link(folder, child),
                    escape(self.title(child))
                ));
            }
            body.push_str("</ul>\n</nav>\n");
        }
        document(&self.options.language, title, &body)
    }

    /// A collection's records as a table: the title links to the record, then its values in the
    /// order of the properties.
    fn records(&self, collection: &CollectionFiles, folder: &[String]) -> String {
        if collection.records.is_empty() {
            return String::new();
        }
        let mut out = format!(
            "<div class=\"table\"><table>\n<thead><tr><th>{}</th>",
            escape(&self.options.files.collection_headers.title)
        );
        for column in &collection.columns {
            out.push_str(&format!("<th>{}</th>", escape(column)));
        }
        out.push_str("</tr></thead>\n<tbody>\n");
        for record in &collection.records {
            out.push_str(&format!(
                "<tr><td><a href=\"{}\">{}</a></td>",
                self.link(folder, &record.id),
                escape(self.title(&record.id))
            ));
            for cell in &record.cells {
                out.push_str(&format!("<td>{}</td>", escape(cell)));
            }
            out.push_str("</tr>\n");
        }
        out.push_str("</tbody>\n</table></div>\n");
        out
    }
}
