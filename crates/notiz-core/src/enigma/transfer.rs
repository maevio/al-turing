//! Taking in entries from the CSV files browsers and other password managers export
//! (docs/ENIGMA.md §7). Such a file is plain text – the interface says so before.

use super::model::Entry;
use super::totp;
use crate::collection::csv;
use crate::error::CoreError;

/// Column names in use, each list in the order of preference.
const TITLE: &[&str] = &["name", "title", "titel", "account"];
const URL: &[&str] = &[
    "url",
    "login_uri",
    "website",
    "web site",
    "origin",
    "adresse",
];
const USERNAME: &[&str] = &[
    "username",
    "user name",
    "login_username",
    "benutzername",
    "login",
    "user",
    "email",
];
const PASSWORD: &[&str] = &["password", "login_password", "passwort", "kennwort"];
const NOTES: &[&str] = &["note", "notes", "notiz", "notizen", "comments", "extra"];
const TOTP: &[&str] = &["otpauth", "totp", "login_totp"];

/// The first column whose name is in `names`.
fn column(headers: &[String], names: &[&str]) -> Option<usize> {
    names.iter().find_map(|name| {
        headers
            .iter()
            .position(|header| header.trim().trim_start_matches('\u{feff}').to_lowercase() == *name)
    })
}

/// "https://www.example.org/login" → "example.org", for rows without a title.
fn host_of(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let host = rest.split(['/', '?', '#']).next().unwrap_or(rest);
    host.strip_prefix("www.").unwrap_or(host)
}

/// Reads the rows of a CSV file as new entries. Fails if the file has no password column:
/// then it is not an export of passwords.
pub fn entries_from_csv(bytes: &[u8], now: i64) -> Result<Vec<Entry>, CoreError> {
    let parsed = csv::parse(bytes);
    let password = column(&parsed.headers, PASSWORD)
        .ok_or_else(|| CoreError::Vault("the file has no password column".into()))?;
    let columns = [TITLE, URL, USERNAME, NOTES, TOTP].map(|names| column(&parsed.headers, names));
    let mut entries = Vec::new();
    for row in &parsed.rows {
        let cell = |index: Option<usize>| {
            index
                .and_then(|index| row.get(index))
                .map_or("", |value| value.trim())
        };
        let [title, url, username, notes, code] = columns.map(cell);
        let password = row.get(password).map_or("", String::as_str);
        if password.is_empty() && username.is_empty() && url.is_empty() {
            continue;
        }
        let mut entry = Entry::new(uuid::Uuid::now_v7().to_string(), now);
        entry.title = if title.is_empty() {
            host_of(url)
        } else {
            title
        }
        .to_owned();
        entry.username = username.to_owned();
        entry.password = password.to_owned();
        entry.url = url.to_owned();
        entry.notes = notes.to_owned();
        if totp::parse(code).is_ok() {
            entry.totp = code.to_owned();
        } else if !code.is_empty() {
            // A secret that cannot make codes is kept in the note instead of being dropped.
            if !entry.notes.is_empty() {
                entry.notes.push('\n');
            }
            entry.notes.push_str(code);
        }
        entries.push(entry);
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn exports_of_common_browsers_are_read() {
        // Chromium family.
        let chromium = "name,url,username,password,note\n\
            Bank,https://bank.example/login,ada,geheim-1,\"Zeile 1\nZeile 2\"\n\
            Post,https://post.example,ada@example.org,\"mit,komma\",\n";
        let entries = entries_from_csv(chromium.as_bytes(), 5).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].title, "Bank");
        assert_eq!(entries[0].notes, "Zeile 1\nZeile 2");
        assert_eq!(entries[1].password, "mit,komma");
        assert_eq!(
            (entries[0].created_at, entries[0].password_changed_at),
            (5, 5)
        );
        assert_ne!(entries[0].id, entries[1].id);

        // Firefox: no name, more columns.
        let firefox = "\"url\",\"username\",\"password\",\"httpRealm\",\"formActionOrigin\",\"guid\"\n\
            \"https://www.shop.example/konto?x=1\",\"ada\",\"geheim-2\",\"\",\"https://www.shop.example\",\"{1}\"\n";
        let entries = entries_from_csv(firefox.as_bytes(), 5).unwrap();
        assert_eq!(entries[0].title, "shop.example");
        assert_eq!(entries[0].url, "https://www.shop.example/konto?x=1");

        // Safari: other spelling, a one-time code.
        let safari = "Title,URL,Username,Password,Notes,OTPAuth\n\
            Mail,https://mail.example,ada,geheim-3,,otpauth://totp/Mail?secret=GEZDGNBVGY3TQOJQ\n";
        let entries = entries_from_csv(safari.as_bytes(), 5).unwrap();
        assert_eq!(
            entries[0].totp,
            "otpauth://totp/Mail?secret=GEZDGNBVGY3TQOJQ"
        );
    }

    #[test]
    fn empty_rows_are_skipped_and_an_unusable_code_goes_into_the_note() {
        let text = "name,url,username,password,totp\n\
            Leer,,,,\n\
            Bank,https://bank.example,ada,geheim,kein-code!\n";
        let entries = entries_from_csv(text.as_bytes(), 1).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].totp, "");
        assert_eq!(entries[0].notes, "kein-code!");
    }

    #[test]
    fn a_file_without_a_password_column_is_refused() {
        assert!(entries_from_csv(b"Titel,Datum\nEinkauf,2026-11-12\n", 1).is_err());
        assert!(entries_from_csv(b"", 1).is_err());
    }
}
