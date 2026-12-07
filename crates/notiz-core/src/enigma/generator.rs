//! The password generator: every password of the chosen shape is equally likely, the randomness
//! comes from the operating system (docs/ENIGMA.md §3).

use serde::Deserialize;
use zeroize::Zeroizing;

use super::crypto::random_bytes;
use crate::error::CoreError;

const LOWER: &str = "abcdefghijklmnopqrstuvwxyz";
const UPPER: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS: &str = "0123456789";
const SYMBOLS: &str = "!#$%&()*+,-./:;<=>?@[]^_{|}~";
/// Easily mixed up when read or typed.
const AMBIGUOUS: &str = "Il1O0o|";

pub const MIN_LENGTH: usize = 4;
pub const MAX_LENGTH: usize = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GeneratorOptions {
    pub length: usize,
    pub lower: bool,
    pub upper: bool,
    pub digits: bool,
    pub symbols: bool,
    /// Leaves out characters that look alike (l, 1, I, O, 0 ...).
    pub avoid_ambiguous: bool,
}

impl Default for GeneratorOptions {
    fn default() -> Self {
        GeneratorOptions {
            length: 20,
            lower: true,
            upper: true,
            digits: true,
            symbols: true,
            avoid_ambiguous: false,
        }
    }
}

impl GeneratorOptions {
    /// The chosen classes as their characters.
    fn classes(&self) -> Vec<Vec<char>> {
        [
            (self.lower, LOWER),
            (self.upper, UPPER),
            (self.digits, DIGITS),
            (self.symbols, SYMBOLS),
        ]
        .into_iter()
        .filter(|(chosen, _)| *chosen)
        .map(|(_, characters)| {
            characters
                .chars()
                .filter(|c| !(self.avoid_ambiguous && AMBIGUOUS.contains(*c)))
                .collect()
        })
        .collect()
    }
}

/// A random index below `bound` without bias: values that would favour small indexes are thrown
/// away and drawn again.
fn random_below(bound: usize) -> Result<usize, CoreError> {
    let bound = u32::try_from(bound).unwrap_or(u32::MAX).max(1);
    let limit = u32::MAX - u32::MAX % bound;
    loop {
        let value = u32::from_le_bytes(random_bytes::<4>()?);
        if value < limit {
            return Ok((value % bound) as usize);
        }
    }
}

/// A random password with at least one character of every chosen class.
pub fn generate(options: &GeneratorOptions) -> Result<Zeroizing<String>, CoreError> {
    let classes = options.classes();
    if classes.is_empty() {
        return Err(CoreError::Vault(
            "choose at least one kind of character".into(),
        ));
    }
    let length = options.length.clamp(MIN_LENGTH, MAX_LENGTH);
    let alphabet: Vec<char> = classes.iter().flatten().copied().collect();
    // Drawn again until every class occurs: that keeps all passwords of this shape equally
    // likely (patching single places afterwards would not).
    loop {
        let mut password = Zeroizing::new(String::with_capacity(length));
        for _ in 0..length {
            password.push(alphabet[random_below(alphabet.len())?]);
        }
        let complete = classes
            .iter()
            .all(|class| password.chars().any(|c| class.contains(&c)));
        if complete {
            return Ok(password);
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::collections::HashSet;

    use super::*;

    #[test]
    fn passwords_have_the_chosen_length_and_every_chosen_class() {
        for length in [4, 12, 20, 64, 128] {
            let options = GeneratorOptions {
                length,
                ..GeneratorOptions::default()
            };
            let password = generate(&options).unwrap();
            assert_eq!(password.chars().count(), length);
            assert!(password.chars().any(|c| c.is_ascii_lowercase()));
            assert!(password.chars().any(|c| c.is_ascii_uppercase()));
            assert!(password.chars().any(|c| c.is_ascii_digit()));
            assert!(password.chars().any(|c| SYMBOLS.contains(c)));
        }
    }

    #[test]
    fn only_chosen_classes_occur() {
        let digits = GeneratorOptions {
            length: 40,
            lower: false,
            upper: false,
            symbols: false,
            ..GeneratorOptions::default()
        };
        assert!(
            generate(&digits)
                .unwrap()
                .chars()
                .all(|c| c.is_ascii_digit())
        );

        let clear = GeneratorOptions {
            length: 128,
            avoid_ambiguous: true,
            ..GeneratorOptions::default()
        };
        for _ in 0..20 {
            assert!(
                !generate(&clear)
                    .unwrap()
                    .chars()
                    .any(|c| AMBIGUOUS.contains(c))
            );
        }
    }

    #[test]
    fn the_length_is_kept_in_range_and_no_class_is_an_error() {
        let short = GeneratorOptions {
            length: 1,
            ..GeneratorOptions::default()
        };
        assert_eq!(generate(&short).unwrap().len(), MIN_LENGTH);
        let long = GeneratorOptions {
            length: 10_000,
            ..GeneratorOptions::default()
        };
        assert_eq!(generate(&long).unwrap().len(), MAX_LENGTH);
        let nothing = GeneratorOptions {
            lower: false,
            upper: false,
            digits: false,
            symbols: false,
            ..GeneratorOptions::default()
        };
        assert!(generate(&nothing).is_err());
    }

    #[test]
    fn passwords_differ_and_use_the_whole_alphabet() {
        let options = GeneratorOptions::default();
        let passwords: HashSet<String> = (0..200)
            .map(|_| generate(&options).unwrap().to_string())
            .collect();
        assert_eq!(passwords.len(), 200);
        // 4000 characters from 90: every character turns up (missing one: about 1e-18).
        let seen: HashSet<char> = passwords
            .iter()
            .flat_map(|password| password.chars())
            .collect();
        let alphabet: usize = options.classes().iter().map(Vec::len).sum();
        assert_eq!(seen.len(), alphabet);
    }

    #[test]
    fn indexes_stay_below_the_bound() {
        for bound in [1, 2, 7, 90] {
            for _ in 0..200 {
                assert!(random_below(bound).unwrap() < bound);
            }
        }
    }
}
