# Security policy

al:turing stores personal notes, an encrypted password vault and mail credentials. Security reports are taken
seriously and handled before anything else.

## Supported versions

al:turing is pre-1.0. Fixes are made for the latest released version only.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub: open the **Security** tab of this repository and choose
**Report a vulnerability**. Do not open a public issue.

Helpful details:

- the affected version and operating system,
- the component (for example the vault, storage, import of a file type, mail, deep links),
- steps to reproduce or a proof of concept, and the impact you expect.

You will get an answer as soon as possible, usually within a few days. Please give reasonable time for a fix before
any public disclosure.

## Scope and design

The threat model and cryptography of the password vault are described in [docs/ENIGMA.md](docs/ENIGMA.md), mail in
[docs/MAIL.md](docs/MAIL.md). In short:

- the vault is encrypted with XChaCha20-Poly1305 under a key derived from the master password with Argon2id;
  cryptography is limited to one module of the Rust core and uses audited libraries only;
- secrets are never logged and never written to search, version history, the database or exports, and are zeroed in
  memory when released;
- the app opens no network connections unless a feature that needs one is switched on, and runs under a strict
  content security policy.
