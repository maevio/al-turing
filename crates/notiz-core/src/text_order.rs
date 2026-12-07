//! How the views order and compare text (DB-25, DB-28): without regard to case and accents, "ß" as
//! "ss" – so "Äpfel" stands next to "Apfel", not after "Zucker". Registered on the reading
//! connections only; no index or stored data depends on it.

use std::cmp::Ordering;

use rusqlite::Connection;
use rusqlite::functions::FunctionFlags;

use crate::error::CoreError;

/// Collation for `ORDER BY … COLLATE bw_text`.
pub const COLLATION: &str = "bw_text";
/// SQL function: text as [`fold`] folds it, for "contains".
pub const FOLD_FUNCTION: &str = "bw_fold";

fn plain(c: char) -> (char, Option<char>) {
    let base = match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a',
        'ç' => 'c',
        'è' | 'é' | 'ê' | 'ë' => 'e',
        'ì' | 'í' | 'î' | 'ï' => 'i',
        'ñ' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' => 'o',
        'ù' | 'ú' | 'û' | 'ü' => 'u',
        'ý' | 'ÿ' => 'y',
        'ß' => return ('s', Some('s')),
        other => other,
    };
    (base, None)
}

/// The letters a text is compared by; no allocation, because sorting calls this very often.
fn letters(text: &str) -> impl Iterator<Item = char> + '_ {
    text.chars().flat_map(char::to_lowercase).flat_map(|c| {
        let (first, second) = plain(c);
        std::iter::once(first).chain(second)
    })
}

/// The order of two texts. Texts equal apart from case and accents still get a fixed order, so
/// that a sorted list always comes out the same.
pub fn compare(a: &str, b: &str) -> Ordering {
    letters(a).cmp(letters(b)).then_with(|| a.cmp(b))
}

pub fn fold(text: &str) -> String {
    letters(text).collect()
}

/// Makes the collation and the function available on a connection.
pub fn register(conn: &Connection) -> Result<(), CoreError> {
    conn.create_collation(COLLATION, compare)?;
    conn.create_scalar_function(
        FOLD_FUNCTION,
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let text = context.get_raw(0).as_str_or_null()?;
            Ok(text.map(fold))
        },
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn umlauts_and_case_do_not_push_words_to_the_end() {
        let mut words = vec![
            "Zucker",
            "äpfel",
            "Apfel",
            "apfelsaft",
            "Straße",
            "strasse",
            "Öl",
        ];
        words.sort_by(|a, b| compare(a, b));
        assert_eq!(
            words,
            [
                "Apfel",
                "äpfel",
                "apfelsaft",
                "Öl",
                "Straße",
                "strasse",
                "Zucker"
            ]
        );
    }

    #[test]
    fn the_order_is_total() {
        assert_eq!(compare("Apfel", "Apfel"), Ordering::Equal);
        assert_ne!(compare("Apfel", "apfel"), Ordering::Equal);
        assert_eq!(
            compare("Apfel", "apfel"),
            compare("apfel", "Apfel").reverse()
        );
        assert_eq!(fold("STRAẞE Äpfel"), "straße apfel".replace('ß', "ss"));
    }
}
