//! Keys that order pages among their siblings. The frontend makes them with the `fractional-indexing`
//! library and goes on computing between any two of them, so ours have to be valid in its format:
//! a head letter telling the length of an integer in base 62, then that integer.

const DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/// The first key of a list, as the library starts one.
const FIRST: &str = "a0";

fn integer_length(head: u8) -> Option<usize> {
    match head {
        b'a'..=b'z' => Some(usize::from(head - b'a') + 2),
        b'A'..=b'Z' => Some(usize::from(b'Z' - head) + 2),
        _ => None,
    }
}

/// The next integer with its head, or `None` beyond the largest there is.
fn incremented(integer: &[u8]) -> Option<String> {
    let (&head, digits) = integer.split_first()?;
    let mut digits = digits.to_vec();
    for digit in digits.iter_mut().rev() {
        let at = DIGITS.iter().position(|one| one == digit)?;
        if let Some(&next) = DIGITS.get(at + 1) {
            *digit = next;
            return String::from_utf8(std::iter::once(head).chain(digits).collect()).ok();
        }
        *digit = b'0';
    }
    // All digits ran over: one digit more or less, depending on the side of zero.
    let next = match head {
        b'Z' => return Some(FIRST.to_owned()),
        b'z' => return None,
        other => other + 1,
    };
    if next > b'a' {
        digits.push(b'0');
    } else {
        digits.pop();
    }
    String::from_utf8(std::iter::once(next).chain(digits).collect()).ok()
}

/// A key that sorts after `last`, or the first of a list.
pub fn after(last: Option<&str>) -> String {
    let Some(last) = last else {
        return FIRST.to_owned();
    };
    let bytes = last.as_bytes();
    let next = bytes
        .first()
        .and_then(|head| integer_length(*head))
        .and_then(|length| bytes.get(..length))
        .and_then(incremented);
    // At the very end of the range, or a key not made by the library: a fraction after it still sorts
    // after it, and the frontend can still compute from there.
    next.unwrap_or_else(|| format!("{last}V"))
}

#[cfg(test)]
mod tests {
    use super::after;

    #[test]
    fn follows_the_library() {
        // Values as `generateKeyBetween(key, null)` of fractional-indexing gives them.
        for (key, next) in [
            ("a0", "a1"),
            ("a9", "aA"),
            ("aZ", "aa"),
            ("az", "b00"),
            ("b0z", "b10"),
            ("bzz", "c000"),
            ("Zz", "a0"),
            ("Yzz", "Z0"),
            ("a1V", "a2"),
        ] {
            assert_eq!(after(Some(key)), next, "after {key}");
        }
        assert_eq!(after(None), "a0");
    }

    #[test]
    fn always_sorts_after() {
        let mut key = after(None);
        for _ in 0..5000 {
            let next = after(Some(&key));
            assert!(next.as_bytes() > key.as_bytes(), "{next} after {key}");
            key = next;
        }
        for odd in ["", "?", "é", "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"] {
            assert!(after(Some(odd)).as_bytes() > odd.as_bytes());
        }
    }
}
