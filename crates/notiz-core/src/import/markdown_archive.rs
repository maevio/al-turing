//! A ZIP archive of Markdown files with CSV files for tables, as other note apps export them (IO-01,
//! D-84). There is no specification of it, so reading is tolerant: file names end
//! in an id that goes, sub-pages stand in a folder named like their page, a CSV file's folder holds
//! its rows as pages. Everything that does not fit goes into the report. Front matter above a page
//! gives it its tags (D-144); its other fields stay as a block of text at the start of the page.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};

use zip::ZipArchive;

use super::front_matter::{self, FrontMatter};
use super::markdown::{self, Links, Target};
use super::{ImportSource, Importer};
use crate::collection::csv;
use crate::error::CoreError;
use crate::export::Node;

/// Limits against damaged or hostile archives (a few bytes can unpack to gigabytes), and because a file
/// is held in memory while it is read.
const MAX_TEXT_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_PARTS_BYTES: u64 = 4 * MAX_FILE_BYTES;
/// A file name's id: long hexadecimal.
const MIN_ID_LENGTH: usize = 16;

trait ReadSeek: Read + Seek {}
impl<T: Read + Seek> ReadSeek for T {}
type Archive = ZipArchive<Box<dyn ReadSeek>>;

fn invalid(message: impl std::fmt::Display) -> CoreError {
    CoreError::Export(format!("archive: {message}"))
}

pub struct MarkdownArchive {
    path: PathBuf,
}

impl MarkdownArchive {
    pub fn new(path: &Path) -> Self {
        MarkdownArchive {
            path: path.to_owned(),
        }
    }
}

/// What stands in the archive, under normalized paths, across parts of a split export.
struct Contents {
    archives: Vec<Archive>,
    entries: BTreeMap<String, (usize, usize)>,
}

impl Contents {
    fn read(&mut self, path: &str, limit: u64) -> Result<Option<Vec<u8>>, CoreError> {
        let Some(&(archive, index)) = self.entries.get(path) else {
            return Ok(None);
        };
        let entry = self.archives[archive].by_index(index).map_err(invalid)?;
        if entry.size() > limit {
            return Ok(None);
        }
        let mut bytes = Vec::with_capacity(usize::try_from(entry.size()).unwrap_or(0));
        // The size in the archive may lie; the limit holds anyway.
        entry.take(limit + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > limit {
            return Ok(None);
        }
        Ok(Some(bytes))
    }
}

fn is_junk(path: &str) -> bool {
    path.split('/').any(|part| {
        part == "__MACOSX" || part == ".DS_Store" || part == "Thumbs.db" || part.starts_with("._")
    })
}

/// Parts that could not be read, with why.
type Unreadable = Vec<(String, Option<String>)>;

fn is_text(path: &str) -> bool {
    let lower = path.to_lowercase();
    lower.ends_with(".md") || lower.ends_with(".csv")
}

fn add_entries(
    archive: &mut Archive,
    number: usize,
    entries: &mut BTreeMap<String, (usize, usize)>,
    problems: &mut Unreadable,
) -> Result<(), CoreError> {
    for index in 0..archive.len() {
        let entry = archive.by_index(index).map_err(invalid)?;
        let name = entry.name().map_err(invalid)?.replace('\\', "/");
        if entry.is_dir() || is_junk(&name) {
            continue;
        }
        match normalized(&name) {
            Some(clean) => {
                entries.insert(clean, (number, index));
            }
            // Nothing is written by these paths, but one out of the archive is not to be trusted.
            None => problems.push((name, None)),
        }
    }
    Ok(())
}

/// Reads the archive, and its parts if it is a large export split into archives. Only then: an archive
/// next to pages is a file like any other, and parts hold no further parts.
fn open_all(path: &Path) -> Result<(Contents, Unreadable), CoreError> {
    let outer: Box<dyn ReadSeek> = Box::new(File::open(path)?);
    let mut outer = ZipArchive::new(outer).map_err(invalid)?;
    let mut problems = Vec::new();
    let mut entries = BTreeMap::new();
    add_entries(&mut outer, 0, &mut entries, &mut problems)?;
    let mut archives = vec![outer];
    if entries.keys().any(|name| is_text(name)) {
        return Ok((Contents { archives, entries }, problems));
    }
    let parts: Vec<(String, usize)> = entries
        .iter()
        .filter(|(name, _)| name.to_lowercase().ends_with(".zip"))
        .map(|(name, &(_, index))| (name.clone(), index))
        .collect();
    let mut memory = 0_u64;
    for (name, index) in parts {
        let entry = archives[0].by_index(index).map_err(invalid)?;
        if entry.size() > MAX_FILE_BYTES || memory + entry.size() > MAX_PARTS_BYTES {
            problems.push((name, None));
            continue;
        }
        let mut bytes = Vec::new();
        entry.take(MAX_FILE_BYTES + 1).read_to_end(&mut bytes)?;
        memory += bytes.len() as u64;
        let inner: Box<dyn ReadSeek> = Box::new(Cursor::new(bytes));
        match ZipArchive::new(inner) {
            Ok(mut inner) => {
                entries.remove(&name);
                add_entries(&mut inner, archives.len(), &mut entries, &mut problems)?;
                archives.push(inner);
            }
            Err(error) => {
                entries.remove(&name);
                problems.push((name, Some(error.to_string())));
            }
        }
    }
    Ok((Contents { archives, entries }, problems))
}

/// A path without `.` and `..`; `None` if it leaves the archive.
fn normalized(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = (bytes[at] == b'%')
            .then(|| bytes.get(at + 1..at + 3))
            .flatten()
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        if let Some(byte) = hex {
            out.push(byte);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn folder_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

fn file_name_of(path: &str) -> &str {
    path.rsplit_once('/').map_or(path, |(_, name)| name)
}

/// A name without the id at its end.
fn clean_name(name: &str) -> String {
    match name.rsplit_once(' ') {
        Some((title, id))
            if id.len() >= MIN_ID_LENGTH && id.chars().all(|c| c.is_ascii_hexdigit()) =>
        {
            title.trim().to_owned()
        }
        _ => name.trim().to_owned(),
    }
}

fn stem(name: &str, ending: &str) -> Option<String> {
    let length = name.len().checked_sub(ending.len())?;
    let (head, tail) = (name.get(..length)?, name.get(length..)?);
    tail.eq_ignore_ascii_case(ending).then(|| head.to_owned())
}

fn mime_of(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    let ending = lower.rsplit('.').next().unwrap_or("");
    match ending {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        _ => "application/octet-stream",
    }
}

fn plain_form(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// The first heading is the title if it is what the file is called: file names are cut off and cleaned
/// up, so it may hold more. Any other heading is simply the start of the text.
fn split_title<'a>(text: &'a str, file_name: &str) -> (Option<String>, &'a str) {
    let trimmed = text.trim_start();
    let Some(rest) = trimmed.strip_prefix("# ") else {
        return (None, text);
    };
    let (line, body) = rest.split_once('\n').unwrap_or((rest, ""));
    let (heading, name) = (plain_form(line), plain_form(file_name));
    if heading.starts_with(&name) || name.starts_with(&heading) {
        (Some(line.trim().to_owned()), body)
    } else {
        (None, text)
    }
}

/// Fields of front matter as a code block, with a fence longer than any run of backticks in them.
fn yaml_block(fields: &str) -> String {
    let mut longest = 0;
    let mut run = 0;
    for c in fields.chars() {
        run = if c == '`' { run + 1 } else { 0 };
        longest = longest.max(run);
    }
    let fence = "`".repeat((longest + 1).max(3));
    format!("{fence}yaml\n{fields}\n{fence}\n\n")
}

/// What a row's page writes below its title about the columns is in the table already.
fn without_properties<'a>(body: &'a str, headers: &[String]) -> &'a str {
    let mut rest = body;
    loop {
        let (line, after) = rest.split_once('\n').unwrap_or((rest, ""));
        let is_property = line
            .split_once(':')
            .is_some_and(|(key, _)| headers.iter().any(|header| header.trim() == key.trim()));
        if line.trim().is_empty() && !after.is_empty() || is_property {
            rest = after;
        } else {
            return rest;
        }
    }
}

struct Reading<'a, 'b> {
    contents: &'a mut Contents,
    importer: &'a mut Importer<'b>,
    /// Page or row by the path of its file.
    targets: &'a HashMap<String, String>,
    stored: &'a mut HashMap<String, Option<String>>,
    /// Where the file being read is, for links and the report.
    file: &'a str,
    /// A file that could not be stored ends the import: it is no missing link.
    error: Option<CoreError>,
}

impl Reading<'_, '_> {
    /// Stores a file of the archive once, however often it is named.
    fn address_of(&mut self, path: &str) -> Result<Option<String>, CoreError> {
        if let Some(known) = self.stored.get(path) {
            return Ok(known.clone());
        }
        let name = file_name_of(path);
        let address = match self.contents.read(path, MAX_FILE_BYTES)? {
            Some(bytes) => Some(
                self.importer
                    .add_attachment(&bytes, mime_of(name), Some(name))?,
            ),
            None => {
                self.importer.finding("tooLarge", path, None);
                None
            }
        };
        self.stored.insert(path.to_owned(), address.clone());
        Ok(address)
    }
}

impl Links for Reading<'_, '_> {
    fn resolve(&mut self, href: &str) -> Target {
        // Only what can be meant to leave: foreign archives can hold anything else (`javascript:`).
        let lower = href.to_lowercase();
        if ["http://", "https://", "mailto:"]
            .iter()
            .any(|scheme| lower.starts_with(scheme))
        {
            return Target::Outside;
        }
        let plain = href.split(['#', '?']).next().unwrap_or("");
        if plain.is_empty() {
            return Target::Missing;
        }
        let joined = format!("{}/{}", folder_of(self.file), percent_decoded(plain));
        let Some(path) = normalized(&joined) else {
            return Target::Missing;
        };
        if let Some(id) = self.targets.get(&path) {
            return Target::Page(id.clone());
        }
        if !self.contents.entries.contains_key(&path) {
            return Target::Missing;
        }
        match self.address_of(&path) {
            Ok(Some(address)) => Target::File {
                address,
                name: file_name_of(&path).to_owned(),
            },
            Ok(None) => Target::Missing,
            Err(error) => {
                self.error.get_or_insert(error);
                Target::Missing
            }
        }
    }

    fn finding(&mut self, code: &str, detail: Option<String>) {
        self.importer.finding(code, self.file, detail);
    }
}

/// A table of the archive: its rows, and where each row's page will go.
struct Table {
    id: String,
    rows: csv::ParsedCsv,
    record_ids: Vec<String>,
    by_title: HashMap<String, Vec<usize>>,
    bodies: BTreeMap<usize, Vec<Node>>,
    plan: csv::RowsPlan,
}

impl ImportSource for MarkdownArchive {
    fn name(&self) -> String {
        self.path
            .file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
    }

    fn read(&mut self, importer: &mut Importer<'_>) -> Result<(), CoreError> {
        let (mut contents, problems) = open_all(&self.path)?;
        for (name, detail) in problems {
            importer.finding("badArchive", &name, detail);
        }
        let total = contents.entries.len() * 2;
        let mut done = 0;
        let paths: Vec<String> = contents.entries.keys().cloned().collect();

        // The table of a folder. A table often comes twice, `Name.csv` for its view and `Name_all.csv`
        // with every column: the fuller one counts.
        let mut table_paths: BTreeMap<String, String> = BTreeMap::new();
        for path in &paths {
            let Some(base) = stem(path, ".csv") else {
                continue;
            };
            if let Some(full) = stem(&base, "_all") {
                table_paths.insert(full, path.clone());
            } else {
                table_paths.entry(base).or_insert_with(|| path.clone());
            }
        }

        // Pages in the order of their folders, so that every parent exists when its child is added.
        let page_paths: Vec<String> = paths
            .iter()
            .filter(|path| stem(path, ".md").is_some())
            .cloned()
            .collect();
        let mut folders: Vec<String> = Vec::new();
        let mut seen = HashSet::new();
        for path in page_paths.iter().chain(table_paths.values()) {
            let mut folder = folder_of(path);
            while !folder.is_empty() && seen.insert(folder.to_owned()) {
                folders.push(folder.to_owned());
                folder = folder_of(folder);
            }
        }
        let depth = |path: &str| path.matches('/').count();
        folders.sort_by(|a, b| (depth(a), a).cmp(&(depth(b), b)));

        // The text of every page first: a title stands in it, and links can point forward.
        let mut texts: HashMap<String, String> = HashMap::new();
        let mut matters: HashMap<String, FrontMatter> = HashMap::new();
        for path in &page_paths {
            importer.step(done, total)?;
            done += 1;
            match contents.read(path, MAX_TEXT_BYTES)? {
                Some(bytes) => {
                    let text = match String::from_utf8(bytes) {
                        Ok(text) => text,
                        Err(error) => {
                            importer.finding("badEncoding", path, None);
                            String::from_utf8_lossy(error.as_bytes()).into_owned()
                        }
                    };
                    // The title follows the front matter, if there is any.
                    let text = match front_matter::split(&text) {
                        Some((matter, rest)) => {
                            let rest = rest.to_owned();
                            matters.insert(path.clone(), matter);
                            rest
                        }
                        None => text,
                    };
                    texts.insert(path.clone(), text);
                }
                None => importer.finding("tooLarge", path, None),
            }
        }

        // Pages of a folder: its file, its table, or a page made for the folder.
        let mut folder_pages: HashMap<String, String> = HashMap::new();
        let mut targets: HashMap<String, String> = HashMap::new();
        let mut tables: BTreeMap<String, Table> = BTreeMap::new();
        let mut row_folders: HashSet<String> = HashSet::new();
        let parent_of =
            |path: &str, pages: &HashMap<String, String>| pages.get(folder_of(path)).cloned();

        let mut everything: Vec<(usize, String, bool)> = folders
            .iter()
            .map(|folder| (depth(folder), folder.clone(), true))
            .chain(
                page_paths
                    .iter()
                    .chain(table_paths.values())
                    .map(|path| (depth(path), path.clone(), false)),
            )
            .collect();
        everything.sort();
        // A file comes before the folder of the same name, which then belongs to it.
        let mut owned = HashSet::new();
        for (_, path, _) in &everything {
            if let Some(base) = stem(path, ".md") {
                owned.insert(base);
            }
        }
        for base in table_paths.keys() {
            owned.insert(base.clone());
        }
        for (_, path, is_folder) in &everything {
            if *is_folder {
                if owned.contains(path) {
                    continue;
                }
                let title = clean_name(file_name_of(path));
                let parent = parent_of(path, &folder_pages);
                let id = importer.add_page(parent.as_deref(), &title, Vec::new());
                folder_pages.insert(path.clone(), id);
            } else if let Some(base) = stem(path, ".md") {
                let parent = parent_of(path, &folder_pages);
                // A row of a table in the same folder: it has no page of its own in the tree.
                if let Some(table) = tables.get(folder_of(path)) {
                    // What stands below a row's page has no place in the tree: below the table.
                    folder_pages.insert(base.clone(), table.id.clone());
                    row_folders.insert(base);
                    continue;
                }
                if row_folders.contains(folder_of(path)) {
                    importer.finding("subpageOfRow", path, None);
                }
                let name = clean_name(file_name_of(&base));
                let heading = texts.get(path).and_then(|text| split_title(text, &name).0);
                let title = heading.filter(|title| !title.is_empty()).unwrap_or(name);
                let id = importer.add_page(parent.as_deref(), &title, Vec::new());
                targets.insert(path.clone(), id.clone());
                folder_pages.insert(base, id);
            } else {
                importer.step(done, total)?;
                let Some(bytes) = contents.read(path, MAX_FILE_BYTES)? else {
                    importer.finding("tooLarge", path, None);
                    continue;
                };
                let rows = csv::parse(&bytes);
                let base = stem(path, ".csv").unwrap_or_default();
                let base = stem(&base, "_all").unwrap_or(base);
                let title = clean_name(file_name_of(&base));
                let parent = parent_of(path, &folder_pages);
                let preview = csv::preview(&rows);
                let title_at = csv::title_column(&preview);
                let plan = csv::plan_from_preview(&preview, title_at);
                let (id, record_ids) =
                    importer.add_collection(parent.as_deref(), &title, rows.rows.len());
                let mut by_title: HashMap<String, Vec<usize>> = HashMap::new();
                for (at, row) in rows.rows.iter().enumerate() {
                    if let Some(cell) = row.get(title_at) {
                        by_title.entry(cell.trim().to_owned()).or_default().push(at);
                    }
                }
                // Links may name the file with all columns or the one of its view: both mean the table.
                targets.insert(path.clone(), id.clone());
                targets.insert(format!("{base}.csv"), id.clone());
                folder_pages.insert(base.clone(), id.clone());
                tables.insert(
                    base,
                    Table {
                        id,
                        rows,
                        record_ids,
                        by_title,
                        bodies: BTreeMap::new(),
                        plan,
                    },
                );
            }
        }

        // Rows: a page in a table's folder belongs to the row of its title.
        let mut row_of_file: HashMap<String, (String, usize)> = HashMap::new();
        for path in &page_paths {
            let folder = folder_of(path);
            let Some(table) = tables.get_mut(folder) else {
                continue;
            };
            let base = stem(path, ".md").unwrap_or_default();
            let name = clean_name(file_name_of(&base));
            let heading = texts.get(path).and_then(|text| split_title(text, &name).0);
            let row = heading.iter().chain([&name]).find_map(|title| {
                let rows = table.by_title.get_mut(title.trim())?;
                (!rows.is_empty()).then(|| rows.remove(0))
            });
            match row {
                Some(row) => {
                    if let Some(id) = table.record_ids.get(row) {
                        targets.insert(path.clone(), id.clone());
                    }
                    row_of_file.insert(path.clone(), (folder.to_owned(), row));
                }
                None => {
                    // Not lost: a page of its own below the table's parent.
                    importer.finding("recordWithoutRow", path, None);
                    let title = heading.unwrap_or(name);
                    let parent = parent_of(folder, &folder_pages);
                    let id = importer.add_page(parent.as_deref(), &title, Vec::new());
                    targets.insert(path.clone(), id);
                }
            }
        }

        // Now every link has its target.
        let mut stored: HashMap<String, Option<String>> = HashMap::new();
        for path in &page_paths {
            importer.step(done, total)?;
            done += 1;
            let Some(text) = texts.get(path) else {
                continue;
            };
            let name = clean_name(file_name_of(&stem(path, ".md").unwrap_or_default()));
            let (_, body) = split_title(text, &name);
            let row = row_of_file.get(path);
            let body = match row.and_then(|(folder, _)| tables.get(folder)) {
                Some(table) => without_properties(body, &table.rows.headers),
                None => body,
            };
            // A row has no tags: its front matter stays text in full, a page's without the tags.
            let matter = matters.remove(path);
            let kept = matter.as_ref().and_then(|matter| match row {
                Some(_) => Some(matter.all.as_str()),
                None => matter.rest.as_deref(),
            });
            let body = match kept {
                Some(fields) => format!("{}{body}", yaml_block(fields)),
                None => body.to_owned(),
            };
            let mut reading = Reading {
                contents: &mut contents,
                importer,
                targets: &targets,
                stored: &mut stored,
                file: path,
                error: None,
            };
            let nodes = markdown::blocks(&body, &mut reading);
            if let Some(error) = reading.error {
                return Err(error);
            }
            match row {
                Some((folder, at)) => {
                    if let Some(table) = tables.get_mut(folder) {
                        table.bodies.insert(*at, nodes);
                    }
                }
                None => {
                    if let Some(id) = targets.get(path) {
                        importer.set_content(id, nodes);
                        if let Some(matter) = matter.filter(|matter| !matter.tags.is_empty()) {
                            importer.set_tags(id, matter.tags);
                        }
                    }
                }
            }
        }

        // Files nobody names still belong somewhere: on the page of their folder.
        let mut extra: BTreeMap<String, Vec<Node>> = BTreeMap::new();
        for path in &paths {
            let is_text = stem(path, ".md").is_some() || stem(path, ".csv").is_some();
            if is_text || stored.contains_key(path) {
                continue;
            }
            importer.step(done, total)?;
            // A table's page has no blocks to put it in.
            let owner = folder_pages
                .get(folder_of(path))
                .filter(|id| !tables.values().any(|table| &table.id == *id))
                .cloned();
            let Some(owner) = owner else {
                importer.finding("unusedFile", path, None);
                continue;
            };
            let mut reading = Reading {
                contents: &mut contents,
                importer,
                targets: &targets,
                stored: &mut stored,
                file: path,
                error: None,
            };
            if let Some(address) = reading.address_of(path)? {
                let name = file_name_of(path);
                let kind = if markdown::is_picture(name) {
                    "image"
                } else {
                    "file"
                };
                extra
                    .entry(owner)
                    .or_default()
                    .push(markdown::media_block(kind, &address, name));
            }
        }
        for (owner, blocks) in extra {
            importer.append_blocks(&owner, blocks);
        }

        for table in tables.into_values() {
            importer.fill_collection(&table.id, table.rows, table.plan, table.bodies);
        }
        importer.step(total, total)
    }
}
