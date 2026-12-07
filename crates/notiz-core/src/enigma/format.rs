//! The vault file (docs/ENIGMA.md §4): a magic number, a JSON header and the encrypted content.
//! The header is readable by design (it holds only what is needed to derive the key); it goes into
//! the content's authentication, so header and content cannot be mixed or changed unnoticed.

use serde::{Deserialize, Serialize};

use super::crypto::{KEY_LEN, KdfParams, NONCE_LEN, SALT_LEN};
use crate::error::CoreError;

pub const MAGIC: &[u8; 8] = b"ALTENIGM";
/// Newest format this build reads and writes.
pub const FORMAT_VERSION: u32 = 1;
const MAX_HEADER_LEN: usize = 64 * 1024;
const ARGON2ID: &str = "argon2id";
/// The wrapped data key: the key itself plus the 16-byte authentication tag.
const WRAPPED_LEN: usize = KEY_LEN + 16;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub version: u32,
    pub kdf: KdfHeader,
    pub key: KeyHeader,
    pub data: DataHeader,
    /// Counts the writes of this vault; names the earlier states kept next to it.
    pub generation: u64,
    pub written_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KdfHeader {
    pub algorithm: String,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
    /// Hex.
    pub salt: String,
}

/// The data key, encrypted with the key derived from the master password.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyHeader {
    pub nonce: String,
    pub wrapped: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataHeader {
    pub nonce: String,
}

impl KdfHeader {
    pub fn new(params: KdfParams, salt: &[u8; SALT_LEN]) -> Self {
        KdfHeader {
            algorithm: ARGON2ID.into(),
            memory_kib: params.memory_kib,
            iterations: params.iterations,
            parallelism: params.parallelism,
            salt: to_hex(salt),
        }
    }

    pub fn params(&self) -> Result<KdfParams, CoreError> {
        if self.algorithm != ARGON2ID {
            return Err(damaged("unknown key derivation"));
        }
        KdfParams {
            memory_kib: self.memory_kib,
            iterations: self.iterations,
            parallelism: self.parallelism,
        }
        .checked()
    }

    pub fn salt(&self) -> Result<[u8; SALT_LEN], CoreError> {
        fixed(&self.salt, "salt")
    }
}

impl KeyHeader {
    pub fn new(nonce: &[u8; NONCE_LEN], wrapped: &[u8]) -> Self {
        KeyHeader {
            nonce: to_hex(nonce),
            wrapped: to_hex(wrapped),
        }
    }

    pub fn nonce(&self) -> Result<[u8; NONCE_LEN], CoreError> {
        fixed(&self.nonce, "key nonce")
    }

    pub fn wrapped(&self) -> Result<[u8; WRAPPED_LEN], CoreError> {
        fixed(&self.wrapped, "wrapped key")
    }
}

impl DataHeader {
    pub fn new(nonce: &[u8; NONCE_LEN]) -> Self {
        DataHeader {
            nonce: to_hex(nonce),
        }
    }

    pub fn nonce(&self) -> Result<[u8; NONCE_LEN], CoreError> {
        fixed(&self.nonce, "data nonce")
    }
}

/// A vault file taken apart; nothing is decrypted yet.
pub struct VaultFile {
    pub header: Header,
    /// What the content's authentication covers: magic, header length and the header as written.
    pub aad: Vec<u8>,
    pub ciphertext: Vec<u8>,
}

fn damaged(what: &str) -> CoreError {
    CoreError::VaultDamaged(what.to_owned())
}

/// Additional data of the wrapped key: it belongs to this file format and nothing else.
pub fn key_aad() -> Vec<u8> {
    [MAGIC.as_slice(), b"/key/1"].concat()
}

/// Puts a vault file together. Returns the bytes before the content (they are the content's
/// additional data) – the caller encrypts with them and appends the result.
pub fn prefix(header: &Header) -> Result<Vec<u8>, CoreError> {
    let json = serde_json::to_vec(header)
        .map_err(|error| CoreError::Vault(format!("header could not be written: {error}")))?;
    let length = u32::try_from(json.len())
        .ok()
        .filter(|_| json.len() <= MAX_HEADER_LEN)
        .ok_or_else(|| CoreError::Vault("header too large".into()))?;
    let mut bytes = Vec::with_capacity(MAGIC.len() + 4 + json.len());
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(&length.to_le_bytes());
    bytes.extend_from_slice(&json);
    Ok(bytes)
}

/// Takes a vault file apart. A file of a newer format is reported as such, anything else that
/// does not fit as damaged.
pub fn parse(bytes: &[u8]) -> Result<VaultFile, CoreError> {
    #[derive(Deserialize)]
    struct VersionOnly {
        version: u32,
    }

    let rest = bytes
        .strip_prefix(MAGIC.as_slice())
        .ok_or_else(|| damaged("not a vault file"))?;
    let (length, rest) = rest
        .split_first_chunk::<4>()
        .ok_or_else(|| damaged("the file is cut off"))?;
    let length = u32::from_le_bytes(*length) as usize;
    if length > MAX_HEADER_LEN || length > rest.len() {
        return Err(damaged("the file is cut off"));
    }
    let (json, ciphertext) = rest.split_at(length);
    let version = serde_json::from_slice::<VersionOnly>(json)
        .map_err(|_| damaged("unreadable header"))?
        .version;
    if version > FORMAT_VERSION {
        return Err(CoreError::VaultTooNew {
            found: version,
            supported: FORMAT_VERSION,
        });
    }
    let header: Header = serde_json::from_slice(json).map_err(|_| damaged("unreadable header"))?;
    if version == 0 {
        return Err(damaged("unreadable header"));
    }
    Ok(VaultFile {
        header,
        aad: bytes[..MAGIC.len() + 4 + length].to_vec(),
        ciphertext: ciphertext.to_vec(),
    })
}

pub fn to_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut text = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        text.push(char::from(DIGITS[usize::from(byte >> 4)]));
        text.push(char::from(DIGITS[usize::from(byte & 15)]));
    }
    text
}

pub(crate) fn from_hex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) || !text.is_ascii() {
        return None;
    }
    text.as_bytes()
        .chunks(2)
        .map(|pair| {
            let high = char::from(pair[0]).to_digit(16)?;
            let low = char::from(pair[1]).to_digit(16)?;
            u8::try_from(high * 16 + low).ok()
        })
        .collect()
}

fn fixed<const N: usize>(hex: &str, what: &str) -> Result<[u8; N], CoreError> {
    from_hex(hex)
        .and_then(|bytes| <[u8; N]>::try_from(bytes).ok())
        .ok_or_else(|| damaged(&format!("unreadable {what}")))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    fn header() -> Header {
        Header {
            version: FORMAT_VERSION,
            kdf: KdfHeader::new(KdfParams::MINIMUM, &[3; SALT_LEN]),
            key: KeyHeader::new(&[4; NONCE_LEN], &[5; WRAPPED_LEN]),
            data: DataHeader::new(&[6; NONCE_LEN]),
            generation: 7,
            written_at: 8,
        }
    }

    #[test]
    fn a_file_is_taken_apart_as_it_was_put_together() {
        let prefix = prefix(&header()).unwrap();
        let bytes = [prefix.as_slice(), b"inhalt"].concat();
        let file = parse(&bytes).unwrap();
        assert_eq!(file.header, header());
        assert_eq!(file.aad, prefix);
        assert_eq!(file.ciphertext, b"inhalt");
        assert_eq!(file.header.kdf.params().unwrap(), KdfParams::MINIMUM);
        assert_eq!(file.header.kdf.salt().unwrap(), [3; SALT_LEN]);
        assert_eq!(file.header.key.wrapped().unwrap(), [5; WRAPPED_LEN]);
    }

    #[test]
    fn other_files_and_cut_off_files_are_damaged() {
        let bytes = [prefix(&header()).unwrap().as_slice(), b"inhalt"].concat();
        for broken in [&b""[..], b"SQLite format 3\0", &bytes[..10], &bytes[..40]] {
            assert!(matches!(parse(broken), Err(CoreError::VaultDamaged(_))));
        }
        let mut wrong_hex = header();
        wrong_hex.kdf.salt = "zz".into();
        assert!(wrong_hex.kdf.salt().is_err());
    }

    #[test]
    fn a_newer_format_is_named_as_such() {
        let mut newer = header();
        newer.version = FORMAT_VERSION + 1;
        let bytes = prefix(&newer).unwrap();
        assert!(matches!(
            parse(&bytes),
            Err(CoreError::VaultTooNew { found, supported })
                if found == FORMAT_VERSION + 1 && supported == FORMAT_VERSION
        ));
    }

    #[test]
    fn hex_round_trip() {
        assert_eq!(to_hex(&[0, 15, 16, 255]), "000f10ff");
        assert_eq!(from_hex("000f10ff").unwrap(), [0, 15, 16, 255]);
        assert!(from_hex("abc").is_none());
        assert!(from_hex("zz").is_none());
    }
}
