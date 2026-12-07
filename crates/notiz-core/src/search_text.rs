//! Text normalisation for the search index (D-10): umlauts and their spellings count as equal
//! ("Kühlschrank" = "Kuehlschrank"), as do ß and ss. The same function runs on indexed text and on
//! queries, so both sides always agree. FTS5 then removes the remaining diacritics (ä -> a).

/// "ae"/"oe"/"ue" become "a"/"o"/"u" and "ß" becomes "ss", in either letter case. Deliberately a
/// little fuzzy ("Quelle" is indexed as "Qulle"), so that every spelling of an umlaut is found.
pub fn normalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            'ß' => out.push_str("ss"),
            'ẞ' => out.push_str("SS"),
            'a' | 'A' | 'o' | 'O' | 'u' | 'U' => {
                out.push(c);
                if matches!(chars.peek(), Some('e' | 'E')) {
                    chars.next();
                }
            }
            _ => out.push(c),
        }
    }
    out
}

/// Text as the search compares it – lower case, without accents, umlaut spellings joined (like the
/// index) – plus, for every character of the result, its position in the original text. Used to
/// find and highlight hits in the original text for excerpts.
pub fn fold_with_positions(text: &str) -> (Vec<char>, Vec<usize>) {
    let original: Vec<char> = text.chars().collect();
    let mut folded = Vec::with_capacity(original.len());
    let mut positions = Vec::with_capacity(original.len());
    let mut index = 0;
    while index < original.len() {
        let c = original[index];
        let base = base_letter(c);
        for letter in base.chars() {
            folded.push(letter);
            positions.push(index);
        }
        // The same spellings as `normalize`: "ae" counts as "a", so the "e" is skipped.
        let next = original.get(index + 1).copied().map(base_letter);
        if matches!(base.as_str(), "a" | "o" | "u") && next.as_deref() == Some("e") {
            index += 1;
        }
        index += 1;
    }
    (folded, positions)
}

/// Lower case without accents; "ß" becomes "ss". Covers the Latin letters of Western European
/// languages; other characters are only lower-cased.
fn base_letter(c: char) -> String {
    let lower = c.to_lowercase().collect::<String>();
    let plain = match lower.as_str() {
        "à" | "á" | "â" | "ã" | "ä" | "å" => "a",
        "ç" => "c",
        "è" | "é" | "ê" | "ë" => "e",
        "ì" | "í" | "î" | "ï" => "i",
        "ñ" => "n",
        "ò" | "ó" | "ô" | "õ" | "ö" | "ø" => "o",
        "ù" | "ú" | "û" | "ü" => "u",
        "ý" | "ÿ" => "y",
        "ß" => "ss",
        _ => return lower,
    };
    plain.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn umlaut_spellings_meet() {
        assert_eq!(normalize("Kuehlschrank"), "Kuhlschrank");
        // "ü" stays; FTS5 (remove_diacritics) turns it into "u" on both sides.
        assert_eq!(normalize("Kühlschrank"), "Kühlschrank");
        assert_eq!(normalize("AERGER Ärger"), "ARGER Ärger");
        assert_eq!(normalize("Straße STRASSE"), "Strasse STRASSE");
        assert_eq!(normalize("Groẞ"), "GroSS");
    }

    #[test]
    fn folding_keeps_the_way_back_to_the_original() {
        let (folded, positions) = fold_with_positions("Kühl-Schränke, Straße");
        assert_eq!(folded.iter().collect::<String>(), "kuhl-schranke, strasse");
        // "ss" comes from the single "ß" at position 19.
        assert_eq!(&positions[19..21], &[19, 19]);
        let (folded, positions) = fold_with_positions("Kuehlschrank");
        assert_eq!(folded.iter().collect::<String>(), "kuhlschrank");
        assert_eq!(positions[1], 1, "the 'u' of 'ue'");
        assert_eq!(positions[2], 3, "the 'h' after the skipped 'e'");
    }

    #[test]
    fn leaves_everything_else_alone() {
        assert_eq!(normalize(""), "");
        assert_eq!(normalize("Notiz 42 – éclair"), "Notiz 42 – éclair");
        assert_eq!(normalize("ea io"), "ea io");
    }
}
