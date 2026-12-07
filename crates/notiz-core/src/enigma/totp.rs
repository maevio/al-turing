//! One-time codes as authenticator apps make them (TOTP, RFC 6238, built on HOTP, RFC 4226). The
//! secret is given as Base32 text or as an `otpauth://totp/...` address.

use hmac::{Hmac, KeyInit, Mac};
use serde::Serialize;
use sha1::Sha1;
use sha2::{Sha256, Sha512};
use zeroize::Zeroizing;

use crate::error::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Algorithm {
    Sha1,
    Sha256,
    Sha512,
}

/// How the codes of one entry are made.
pub struct Config {
    secret: Zeroizing<Vec<u8>>,
    pub algorithm: Algorithm,
    pub digits: u32,
    /// Seconds one code is valid.
    pub period: u64,
}

/// A code and how long it still holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Code {
    pub code: String,
    pub seconds_left: u64,
    pub period: u64,
}

fn invalid(what: &str) -> CoreError {
    CoreError::Vault(format!("one-time code: {what}"))
}

/// Base32 (RFC 4648) without regard to case; spaces, hyphens and padding are skipped.
fn base32(text: &str) -> Result<Zeroizing<Vec<u8>>, CoreError> {
    let mut bytes = Zeroizing::new(Vec::with_capacity(text.len() * 5 / 8));
    let (mut buffer, mut bits) = (0u32, 0u32);
    for c in text.chars() {
        let value = match c.to_ascii_uppercase() {
            ' ' | '-' | '=' => continue,
            letter @ 'A'..='Z' => u32::from(letter) - u32::from('A'),
            digit @ '2'..='7' => u32::from(digit) - u32::from('2') + 26,
            _ => return Err(invalid("the secret is not Base32")),
        };
        buffer = (buffer << 5) | value;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            bytes.push(u8::try_from((buffer >> bits) & 0xff).unwrap_or(0));
        }
    }
    if bytes.is_empty() {
        return Err(invalid("the secret is empty"));
    }
    Ok(bytes)
}

/// `%41` → `A`; anything else stays as it is.
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        let hex = (bytes[index] == b'%')
            .then(|| text.get(index + 1..index + 3))
            .flatten()
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        if let Some(byte) = hex {
            out.push(byte);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads a secret as the user pasted it: plain Base32 or an `otpauth://totp/` address with
/// `secret` and optionally `algorithm`, `digits` and `period`.
pub fn parse(input: &str) -> Result<Config, CoreError> {
    let input = input.trim();
    let mut config = Config {
        secret: Zeroizing::new(Vec::new()),
        algorithm: Algorithm::Sha1,
        digits: 6,
        period: 30,
    };
    let Some(address) = input.strip_prefix("otpauth://") else {
        config.secret = base32(input)?;
        return Ok(config);
    };
    if !address.starts_with("totp/") {
        return Err(invalid("only time-based codes (totp) are supported"));
    }
    let query = address.split_once('?').map_or("", |(_, query)| query);
    for (name, value) in query.split('&').filter_map(|pair| pair.split_once('=')) {
        let value = percent_decoded(value);
        match name.to_ascii_lowercase().as_str() {
            "secret" => config.secret = base32(&value)?,
            "algorithm" => {
                config.algorithm = match value.to_ascii_uppercase().as_str() {
                    "SHA1" => Algorithm::Sha1,
                    "SHA256" => Algorithm::Sha256,
                    "SHA512" => Algorithm::Sha512,
                    _ => return Err(invalid("unknown algorithm")),
                }
            }
            "digits" => {
                config.digits = value
                    .parse()
                    .ok()
                    .filter(|digits| (6..=8).contains(digits))
                    .ok_or_else(|| invalid("digits must be 6 to 8"))?;
            }
            "period" => {
                config.period = value
                    .parse()
                    .ok()
                    .filter(|period| (5..=300).contains(period))
                    .ok_or_else(|| invalid("period must be 5 to 300 seconds"))?;
            }
            _ => {}
        }
    }
    if config.secret.is_empty() {
        return Err(invalid("the address has no secret"));
    }
    Ok(config)
}

fn mac<M: Mac + KeyInit>(key: &[u8], message: &[u8]) -> Result<Vec<u8>, CoreError> {
    let mut mac =
        <M as KeyInit>::new_from_slice(key).map_err(|_| invalid("the secret cannot be used"))?;
    mac.update(message);
    Ok(mac.finalize().into_bytes().to_vec())
}

impl Config {
    /// The code for the moment `unix_seconds`.
    pub fn code_at(&self, unix_seconds: u64) -> Result<Code, CoreError> {
        let counter = (unix_seconds / self.period).to_be_bytes();
        let hash = match self.algorithm {
            Algorithm::Sha1 => mac::<Hmac<Sha1>>(&self.secret, &counter)?,
            Algorithm::Sha256 => mac::<Hmac<Sha256>>(&self.secret, &counter)?,
            Algorithm::Sha512 => mac::<Hmac<Sha512>>(&self.secret, &counter)?,
        };
        // RFC 4226 §5.3: the last four bits choose where four bytes are taken from.
        let offset = usize::from(hash.last().copied().unwrap_or(0) & 0x0f);
        let window = hash
            .get(offset..offset + 4)
            .ok_or_else(|| invalid("the code could not be made"))?;
        let number = u32::from_be_bytes([window[0] & 0x7f, window[1], window[2], window[3]]);
        let code = number % 10u32.pow(self.digits);
        Ok(Code {
            code: format!("{code:0width$}", width = self.digits as usize),
            seconds_left: self.period - unix_seconds % self.period,
            period: self.period,
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    /// Base32 of the RFC's ASCII secrets ("12345678901234567890" and its longer forms).
    const SHA1_SECRET: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const SHA256_SECRET: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====";
    const SHA512_SECRET: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA=";

    fn eight_digits(secret: &str, algorithm: &str) -> Config {
        parse(&format!(
            "otpauth://totp/Test?secret={secret}&algorithm={algorithm}&digits=8"
        ))
        .unwrap()
    }

    // The test vectors of RFC 6238, appendix B.
    #[test]
    fn codes_match_the_rfc_vectors() {
        let vectors: [(u64, &str, &str, &str); 6] = [
            (59, "94287082", "46119246", "90693936"),
            (1_111_111_109, "07081804", "68084774", "25091201"),
            (1_111_111_111, "14050471", "67062674", "99943326"),
            (1_234_567_890, "89005924", "91819424", "93441116"),
            (2_000_000_000, "69279037", "90698825", "38618901"),
            (20_000_000_000, "65353130", "77737706", "47863826"),
        ];
        for (time, sha1, sha256, sha512) in vectors {
            assert_eq!(
                eight_digits(SHA1_SECRET, "SHA1")
                    .code_at(time)
                    .unwrap()
                    .code,
                sha1
            );
            assert_eq!(
                eight_digits(SHA256_SECRET, "SHA256")
                    .code_at(time)
                    .unwrap()
                    .code,
                sha256
            );
            assert_eq!(
                eight_digits(SHA512_SECRET, "SHA512")
                    .code_at(time)
                    .unwrap()
                    .code,
                sha512
            );
        }
    }

    #[test]
    fn a_plain_secret_gives_six_digits_every_thirty_seconds() {
        let config = parse("gezd gnbv-gy3t qojq GEZDGNBVGY3TQOJQ").unwrap();
        let code = config.code_at(59).unwrap();
        // The last six digits of the RFC's eight.
        assert_eq!(code.code, "287082");
        assert_eq!((code.seconds_left, code.period), (1, 30));
        assert_eq!(config.code_at(60).unwrap().seconds_left, 30);
        assert_ne!(config.code_at(60).unwrap().code, code.code);
    }

    #[test]
    fn addresses_are_read_with_their_settings() {
        let config = parse(
            "otpauth://totp/Bank:ada%40example.org?secret=GEZDGNBVGY3TQOJQ&issuer=Bank&period=60&digits=7&algorithm=sha256",
        )
        .unwrap();
        assert_eq!(
            (config.period, config.digits, config.algorithm),
            (60, 7, Algorithm::Sha256)
        );
        assert_eq!(config.code_at(0).unwrap().code.len(), 7);
    }

    #[test]
    fn what_cannot_be_a_secret_is_refused() {
        for input in [
            "",
            "kein base32 !!",
            "otpauth://hotp/Bank?secret=GEZDGNBVGY3TQOJQ",
            "otpauth://totp/Bank?issuer=Bank",
            "otpauth://totp/Bank?secret=GEZDGNBVGY3TQOJQ&digits=12",
            "otpauth://totp/Bank?secret=GEZDGNBVGY3TQOJQ&period=0",
            "otpauth://totp/Bank?secret=GEZDGNBVGY3TQOJQ&algorithm=MD5",
        ] {
            assert!(parse(input).is_err(), "{input}");
        }
    }
}
