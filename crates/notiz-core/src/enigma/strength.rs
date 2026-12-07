//! A careful rule of thumb for how hard a password is to guess (D-106). It is a hint for the
//! interface, not a proof: it knows a few typical shapes ("Word2024!") and very common passwords,
//! no dictionary. In doubt it rates lower.

/// Passwords that are tried first by everyone; compared without regard to case.
const COMMON: &[&str] = &[
    "password",
    "passwort",
    "passwort1",
    "password1",
    "123456",
    "1234567",
    "12345678",
    "123456789",
    "1234567890",
    "qwerty",
    "qwertz",
    "qwertzuiop",
    "qwertyuiop",
    "abc123",
    "111111",
    "000000",
    "123123",
    "654321",
    "letmein",
    "welcome",
    "willkommen",
    "hallo",
    "hallo123",
    "admin",
    "administrator",
    "login",
    "master",
    "geheim",
    "test",
    "test123",
    "iloveyou",
    "ichliebedich",
    "schatz",
    "sommer",
    "winter",
    "dragon",
    "monkey",
    "football",
    "fussball",
    "baseball",
    "superman",
    "batman",
    "starwars",
    "sunshine",
    "princess",
    "qazwsx",
    "asdfgh",
    "asdfghjkl",
    "zxcvbnm",
    "yxcvbnm",
    "1q2w3e4r",
    "1qaz2wsx",
    "passw0rd",
    "changeme",
    "default",
    "root",
    "user",
    "guest",
    "secret",
    "enigma",
    "turing",
];

/// Rows of common keyboards, for runs like "asdf" or "qwertz".
const KEYBOARD_ROWS: &[&str] = &[
    "qwertzuiop",
    "qwertyuiop",
    "asdfghjkl",
    "yxcvbnm",
    "zxcvbnm",
    "1234567890",
];

fn class_pool(password: &str) -> f64 {
    let mut pool = 0.0;
    if password.chars().any(|c| c.is_ascii_lowercase()) {
        pool += 26.0;
    }
    if password.chars().any(|c| c.is_ascii_uppercase()) {
        pool += 26.0;
    }
    if password.chars().any(|c| c.is_ascii_digit()) {
        pool += 10.0;
    }
    if password
        .chars()
        .any(|c| c.is_ascii() && !c.is_ascii_alphanumeric())
    {
        pool += 33.0;
    }
    if !password.is_ascii() {
        pool += 64.0;
    }
    pool
}

/// Characters that only continue a run: the same again, the next or previous in the alphabet or
/// in the digits, or the neighbour on a keyboard row.
fn run_characters(password: &str) -> usize {
    let lower: Vec<char> = password.to_lowercase().chars().collect();
    lower
        .windows(2)
        .filter(|pair| {
            let (a, b) = (pair[0], pair[1]);
            let step = i64::from(u32::from(b)) - i64::from(u32::from(a));
            a == b
                || (step.abs() == 1 && a.is_ascii_alphanumeric() && b.is_ascii_alphanumeric())
                || KEYBOARD_ROWS
                    .iter()
                    .any(|row| row.contains(&format!("{a}{b}")) || row.contains(&format!("{b}{a}")))
        })
        .count()
}

/// The typical shape "word, some digits, a symbol or two": worth far less than its length.
fn simple_shape_bits(password: &str) -> Option<f64> {
    let chars: Vec<char> = password.chars().collect();
    let letters = chars.iter().take_while(|c| c.is_alphabetic()).count();
    let digits = chars[letters..]
        .iter()
        .take_while(|c| c.is_ascii_digit())
        .count();
    let symbols = chars.len() - letters - digits;
    let tail_is_symbols = chars[letters + digits..]
        .iter()
        .all(|c| !c.is_alphanumeric());
    let word = &chars[..letters];
    let plain_case =
        word.iter().skip(1).all(|c| c.is_lowercase()) || word.iter().all(|c| c.is_uppercase());
    if letters == 0 || letters > 12 || digits > 4 || symbols > 2 || !tail_is_symbols || !plain_case
    {
        return None;
    }
    let digit_text: String = chars[letters..letters + digits].iter().collect();
    let digit_bits = match digit_text.as_str() {
        "" => 0.0,
        year if year.len() == 4 && (year.starts_with("19") || year.starts_with("20")) => 7.0,
        other => other.len() as f64 * 3.3,
    };
    Some(10.0 + 2.0 * letters as f64 + digit_bits + 5.0 * symbols as f64)
}

/// Estimated bits of guessing work.
pub fn bits(password: &str) -> f64 {
    let lower = password.to_lowercase();
    if password.is_empty() || COMMON.contains(&lower.as_str()) {
        return 0.0;
    }
    // A common password with something appended ("passwort123!") is hardly better.
    let base = lower.trim_end_matches(|c: char| !c.is_alphabetic());
    if COMMON.contains(&base) {
        return (lower.chars().count() - base.chars().count()) as f64 * 3.3;
    }
    let length = password.chars().count();
    // Characters that only continue a run add next to nothing.
    let effective = (length - run_characters(password)) as f64;
    let distinct = {
        let mut seen: Vec<char> = password.chars().collect();
        seen.sort_unstable();
        seen.dedup();
        seen.len() as f64
    };
    // Few different characters: "abababab" is no better than "ab" a few times.
    let variety = (distinct * 2.0 / length as f64).min(1.0);
    let naive = effective * class_pool(password).max(2.0).log2() * variety;
    simple_shape_bits(password).map_or(naive, |shape| shape.min(naive))
}

/// 0 (very weak) to 4 (very strong).
pub fn score(password: &str) -> u8 {
    match bits(password) {
        bits if bits < 28.0 => 0,
        bits if bits < 40.0 => 1,
        bits if bits < 60.0 => 2,
        bits if bits < 80.0 => 3,
        _ => 4,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn common_and_empty_passwords_are_very_weak() {
        for password in [
            "",
            "passwort",
            "Passwort",
            "123456",
            "QWERTZ",
            "enigma",
            "passwort123",
            "Hallo2024!",
        ] {
            assert_eq!(score(password), 0, "{password}");
        }
    }

    #[test]
    fn word_year_symbol_is_weak_however_long_it_looks() {
        for password in [
            "Sommer2024!",
            "Thomas1990",
            "Berlin2025",
            "Hund123!",
            "ANNA2001",
        ] {
            assert!(score(password) <= 1, "{password}: {}", bits(password));
        }
    }

    #[test]
    fn runs_and_repeats_count_for_little() {
        for password in [
            "aaaaaaaaaaaa",
            "abcdefghijkl",
            "asdfghjkl123",
            "121212121212",
            "0987654321",
        ] {
            assert!(score(password) <= 1, "{password}: {}", bits(password));
        }
    }

    #[test]
    fn random_passwords_are_rated_by_length_and_variety() {
        assert_eq!(score("x7Kp2mQ9"), 2);
        assert_eq!(score("x7Kp2mQ9vT4n"), 3);
        assert_eq!(score("gT7#kQ2!xV9$mN4@wZ6&"), 4);
        assert_eq!(score("hqzvkwpnxutgbmrdyfjl"), 4);
        // Longer is never weaker.
        let mut previous = 0.0;
        for length in [6, 10, 14, 18, 24] {
            let password: String = "k3V!x8Qz#m2Ww9Rt$b5Np7Yd".chars().take(length).collect();
            assert!(bits(&password) > previous);
            previous = bits(&password);
        }
    }
}
