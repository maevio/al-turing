//! Folder names in IMAP's modified UTF-7 (RFC 3501 §5.1.3), e.g. `Entw&APw-rfe` for
//! "Entwürfe". Only decoding is needed: commands always use the name as the server sent it.

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+,";

fn sextet(byte: u8) -> Option<u32> {
    ALPHABET
        .iter()
        .position(|&known| known == byte)
        .map(|index| index as u32)
}

/// UTF-16 code units from the base64 part between `&` and `-`.
fn units(encoded: &[u8]) -> Option<Vec<u16>> {
    let mut bits = 0u32;
    let mut count = 0u32;
    let mut bytes = Vec::new();
    for &byte in encoded {
        bits = (bits << 6) | sextet(byte)?;
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push((bits >> count) as u8);
            bits &= (1 << count) - 1;
        }
    }
    if bytes.len() % 2 != 0 || bits != 0 {
        return None;
    }
    Some(
        bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_be_bytes(*pair))
            .collect(),
    )
}

/// The readable name; a name that is not valid modified UTF-7 is shown as it is.
pub fn decode(name: &str) -> String {
    let bytes = name.as_bytes();
    let mut out = String::with_capacity(name.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] != b'&' {
            let next = name[index..].find('&').map_or(bytes.len(), |at| index + at);
            out.push_str(&name[index..next]);
            index = next;
            continue;
        }
        let Some(end) = name[index + 1..].find('-').map(|at| index + 1 + at) else {
            return name.to_owned();
        };
        if end == index + 1 {
            out.push('&');
        } else {
            let Some(decoded) =
                units(&bytes[index + 1..end]).and_then(|units| String::from_utf16(&units).ok())
            else {
                return name.to_owned();
            };
            out.push_str(&decoded);
        }
        index = end + 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::decode;

    #[test]
    fn decodes_names_of_real_servers() {
        assert_eq!(decode("INBOX"), "INBOX");
        assert_eq!(decode("Entw&APw-rfe"), "Entwürfe");
        assert_eq!(decode("Gel&APY-scht"), "Gelöscht");
        assert_eq!(decode("Tom &- Jerry"), "Tom & Jerry");
        assert_eq!(decode("&ZeVnLIqe-"), "日本語");
        assert_eq!(
            decode("[Gmail]/Alle Nachrichten"),
            "[Gmail]/Alle Nachrichten"
        );
    }

    #[test]
    fn broken_names_stay_as_they_are() {
        assert_eq!(decode("A&B"), "A&B");
        assert_eq!(decode("&!!-"), "&!!-");
        assert_eq!(decode("&AP-"), "&AP-");
    }
}
