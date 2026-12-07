//! Keys and authenticated encryption of the vault (docs/ENIGMA.md §3). Nothing here is home-made:
//! Argon2id and XChaCha20-Poly1305 come from audited crates, randomness from the operating system.

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};
use unicode_normalization::UnicodeNormalization;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::error::CoreError;

pub const KEY_LEN: usize = 32;
pub const NONCE_LEN: usize = 24;
pub const SALT_LEN: usize = 16;

/// Longest master password taken, in bytes: far beyond any real one, and it bounds the work.
const MAX_PASSWORD_BYTES: usize = 1024;

/// A 256-bit key; overwritten when dropped.
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct SecretKey([u8; KEY_LEN]);

impl SecretKey {
    pub fn random() -> Result<Self, CoreError> {
        Ok(SecretKey(random_bytes()?))
    }

    pub fn from_slice(bytes: &[u8]) -> Option<Self> {
        <[u8; KEY_LEN]>::try_from(bytes).ok().map(SecretKey)
    }

    pub fn bytes(&self) -> &[u8; KEY_LEN] {
        &self.0
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&Key::from(self.0))
    }

    /// Encrypts `plaintext`; `aad` is not encrypted but must be the same when opening.
    pub fn seal(
        &self,
        nonce: &[u8; NONCE_LEN],
        plaintext: &[u8],
        aad: &[u8],
    ) -> Result<Vec<u8>, CoreError> {
        self.cipher()
            .encrypt(
                &XNonce::from(*nonce),
                Payload {
                    msg: plaintext,
                    aad,
                },
            )
            .map_err(|_| CoreError::Vault("encryption failed".into()))
    }

    /// Decrypts and checks `ciphertext`. `None` if the key is wrong or anything was changed.
    pub fn open(
        &self,
        nonce: &[u8; NONCE_LEN],
        ciphertext: &[u8],
        aad: &[u8],
    ) -> Option<Zeroizing<Vec<u8>>> {
        self.cipher()
            .decrypt(
                &XNonce::from(*nonce),
                Payload {
                    msg: ciphertext,
                    aad,
                },
            )
            .ok()
            .map(Zeroizing::new)
    }
}

impl SecretKey {
    /// Encrypts one entry of a store (the mail store, docs/MAIL.md §4): a fresh random nonce in
    /// front of the ciphertext.
    pub fn seal_blob(&self, plaintext: &[u8], aad: &[u8]) -> Result<Vec<u8>, CoreError> {
        let nonce = random_bytes::<NONCE_LEN>()?;
        let mut blob = Vec::with_capacity(NONCE_LEN + plaintext.len() + 16);
        blob.extend_from_slice(&nonce);
        blob.extend(self.seal(&nonce, plaintext, aad)?);
        Ok(blob)
    }

    /// Opens what [`SecretKey::seal_blob`] made. `None` if the key or `aad` differ or anything
    /// was changed.
    pub fn open_blob(&self, blob: &[u8], aad: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
        let (nonce, ciphertext) = blob.split_first_chunk::<NONCE_LEN>()?;
        self.open(nonce, ciphertext, aad)
    }
}

/// Cost of deriving the key from the master password (Argon2id).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KdfParams {
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

impl KdfParams {
    /// For new vaults: 128 MiB and 3 passes – twice the memory of RFC 9106's second
    /// recommendation; about a quarter of a second on a current computer.
    pub const STANDARD: KdfParams = KdfParams {
        memory_kib: 128 * 1024,
        iterations: 3,
        parallelism: 1,
    };

    /// The weakest parameters a vault file may ask for; tests use them to stay fast.
    pub const MINIMUM: KdfParams = KdfParams {
        memory_kib: 19 * 1024,
        iterations: 2,
        parallelism: 1,
    };

    /// Refuses parameters of a file that would make guessing cheap or stall the computer.
    pub fn checked(self) -> Result<Self, CoreError> {
        let within = (Self::MINIMUM.memory_kib..=1024 * 1024).contains(&self.memory_kib)
            && (Self::MINIMUM.iterations..=20).contains(&self.iterations)
            && (1..=8).contains(&self.parallelism);
        if within {
            Ok(self)
        } else {
            Err(CoreError::VaultDamaged(
                "key derivation parameters out of range".into(),
            ))
        }
    }
}

/// The master password as it goes into the key derivation: Unicode NFC, so the same input gives
/// the same key on every system.
fn normalized(password: &str) -> Zeroizing<String> {
    Zeroizing::new(password.nfc().collect())
}

/// Derives the password key with Argon2id.
pub fn derive_key(password: &str, salt: &[u8], params: KdfParams) -> Result<SecretKey, CoreError> {
    let params = params.checked()?;
    let password = normalized(password);
    if password.len() > MAX_PASSWORD_BYTES {
        return Err(CoreError::Vault("the master password is too long".into()));
    }
    let argon = Argon2::new(
        Algorithm::Argon2id,
        Version::V0x13,
        Params::new(
            params.memory_kib,
            params.iterations,
            params.parallelism,
            Some(KEY_LEN),
        )
        .map_err(|error| CoreError::Vault(format!("key derivation: {error}")))?,
    );
    let mut key = [0u8; KEY_LEN];
    let derived = argon.hash_password_into(password.as_bytes(), salt, &mut key);
    let result = derived
        .map(|()| SecretKey(key))
        .map_err(|error| CoreError::Vault(format!("key derivation: {error}")));
    key.zeroize();
    result
}

/// Random bytes from the operating system.
pub fn random_bytes<const N: usize>() -> Result<[u8; N], CoreError> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes)
        .map_err(|error| CoreError::Vault(format!("no randomness from the system: {error}")))?;
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn sealed_data_opens_only_with_the_same_key_nonce_and_aad() {
        let key = SecretKey::random().unwrap();
        let nonce = random_bytes::<NONCE_LEN>().unwrap();
        let sealed = key.seal(&nonce, b"geheim", b"kopf").unwrap();
        assert_ne!(&sealed[..6], b"geheim");
        assert_eq!(
            key.open(&nonce, &sealed, b"kopf").unwrap().as_slice(),
            b"geheim"
        );

        assert!(key.open(&nonce, &sealed, b"anderer kopf").is_none());
        assert!(
            SecretKey::random()
                .unwrap()
                .open(&nonce, &sealed, b"kopf")
                .is_none()
        );
        let other_nonce = random_bytes::<NONCE_LEN>().unwrap();
        assert!(key.open(&other_nonce, &sealed, b"kopf").is_none());
        let mut changed = sealed.clone();
        changed[0] ^= 1;
        assert!(key.open(&nonce, &changed, b"kopf").is_none());
    }

    #[test]
    fn blobs_carry_their_nonce_and_open_only_where_they_belong() {
        let key = SecretKey::random().unwrap();
        let first = key.seal_blob(b"Betreff", b"mail|1").unwrap();
        let second = key.seal_blob(b"Betreff", b"mail|1").unwrap();
        assert_ne!(first, second, "every blob has a nonce of its own");
        assert_eq!(
            key.open_blob(&first, b"mail|1").unwrap().as_slice(),
            b"Betreff"
        );
        assert!(key.open_blob(&first, b"mail|2").is_none());
        assert!(key.open_blob(&first[..10], b"mail|1").is_none());
        assert!(
            SecretKey::random()
                .unwrap()
                .open_blob(&first, b"mail|1")
                .is_none()
        );
    }

    // RFC 9106 gives no vector for these exact parameters; what matters here: the same input gives
    // the same key, and password, salt and cost each change it.
    #[test]
    fn the_key_depends_on_password_salt_and_cost() {
        let salt = [7u8; SALT_LEN];
        let key = |password: &str, salt: &[u8], params| {
            *derive_key(password, salt, params).unwrap().bytes()
        };
        let base = key("Korrekt Pferd Batterie", &salt, KdfParams::MINIMUM);
        assert_eq!(
            base,
            key("Korrekt Pferd Batterie", &salt, KdfParams::MINIMUM)
        );
        assert_ne!(
            base,
            key("Korrekt Pferd Batterie!", &salt, KdfParams::MINIMUM)
        );
        assert_ne!(
            base,
            key(
                "Korrekt Pferd Batterie",
                &[8u8; SALT_LEN],
                KdfParams::MINIMUM
            )
        );
        let costlier = KdfParams {
            iterations: 3,
            ..KdfParams::MINIMUM
        };
        assert_ne!(base, key("Korrekt Pferd Batterie", &salt, costlier));
    }

    #[test]
    fn composed_and_decomposed_umlauts_give_the_same_key() {
        let salt = [1u8; SALT_LEN];
        let composed = derive_key("Schl\u{00fc}ssel", &salt, KdfParams::MINIMUM).unwrap();
        let decomposed = derive_key("Schlu\u{0308}ssel", &salt, KdfParams::MINIMUM).unwrap();
        assert_eq!(composed.bytes(), decomposed.bytes());
    }

    // The parameters of real vaults: 128 MiB must be available, and it should not take long (the
    // time is printed, not checked: test machines differ).
    #[test]
    fn the_standard_parameters_derive_a_key() {
        let started = std::time::Instant::now();
        let key = derive_key(
            "Korrekt Pferd Batterie",
            &[9u8; SALT_LEN],
            KdfParams::STANDARD,
        )
        .unwrap();
        println!(
            "Argon2id with the standard parameters: {:?}",
            started.elapsed()
        );
        assert_ne!(key.bytes(), &[0u8; KEY_LEN]);
    }

    #[test]
    fn parameters_out_of_range_are_refused() {
        let cheap = KdfParams {
            memory_kib: 8,
            ..KdfParams::MINIMUM
        };
        assert!(cheap.checked().is_err());
        let huge = KdfParams {
            memory_kib: 4 * 1024 * 1024,
            ..KdfParams::MINIMUM
        };
        assert!(huge.checked().is_err());
        assert!(KdfParams::STANDARD.checked().is_ok());
    }
}
