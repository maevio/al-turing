//! Sending over SMTP (docs/MAIL.md §1, §2) with `lettre`, only through TLS: TLS from the start
//! (465) or STARTTLS as a must (587). The app introduces itself as `[127.0.0.1]`, so the name of
//! the computer never ends up in a mail.

use std::net::Ipv4Addr;
use std::time::Duration;

use lettre::address::Envelope;
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::transport::smtp::client::{Certificate, CertificateStore, Tls, TlsParameters};
use lettre::transport::smtp::extension::ClientId;
use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};

use super::account::{MailAccount, Security};
use super::tls::Trust;
use super::{MailFailure, mail_error};
use crate::error::CoreError;

/// Longest wait for one answer of the server; sending a large mail may take longer as a whole.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(60);

fn smtp_error(error: &lettre::transport::smtp::Error, security: Security) -> CoreError {
    let text: String = error
        .to_string()
        .chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect();
    let code = error.status().map(|code| code.to_string());
    let failure = if error.is_tls() {
        MailFailure::Tls
    } else if error.is_timeout() {
        MailFailure::Connect
    } else if code.as_deref().is_some_and(|code| code.starts_with("53")) {
        MailFailure::Auth
    } else if error.is_client() && security == Security::StartTls && text.contains("STARTTLS") {
        MailFailure::NoStartTls
    } else if error.is_permanent() || error.is_transient() {
        MailFailure::Server
    } else {
        MailFailure::Connect
    };
    let message = match failure {
        MailFailure::Auth => "the server did not accept user name and password".to_owned(),
        MailFailure::NoStartTls => {
            "the server does not offer an encrypted connection (STARTTLS)".to_owned()
        }
        _ => format!("sending failed: {text}"),
    };
    mail_error(failure, &message)
}

fn transport(
    account: &MailAccount,
    trust: &Trust,
) -> Result<AsyncSmtpTransport<Tokio1Executor>, CoreError> {
    let server = &account.smtp;
    let tls_failure = |error: lettre::transport::smtp::Error| {
        mail_error(MailFailure::Tls, &format!("TLS settings: {error}"))
    };
    let mut builder = TlsParameters::builder(server.host.clone());
    builder = match trust {
        Trust::System => builder.certificate_store(CertificateStore::Default),
        Trust::Roots(roots) => {
            let mut builder = builder.certificate_store(CertificateStore::None);
            for root in roots {
                builder = builder.add_root_certificate(
                    Certificate::from_der(root.to_vec()).map_err(tls_failure)?,
                );
            }
            builder
        }
    };
    let parameters = builder.build_rustls().map_err(tls_failure)?;
    let tls = match server.security {
        Security::Tls => Tls::Wrapper(parameters),
        Security::StartTls => Tls::Required(parameters),
    };
    // "dangerous" only means: no TLS chosen for us. TLS is set right here and is never optional.
    Ok(
        AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(server.host.clone())
            .port(server.port)
            .tls(tls)
            .hello_name(ClientId::Ipv4(Ipv4Addr::LOCALHOST))
            .credentials(Credentials::new(
                account.username.clone(),
                account.password.clone(),
            ))
            .authentication(vec![Mechanism::Plain, Mechanism::Login])
            .timeout(Some(ANSWER_TIMEOUT))
            .build(),
    )
}

/// Logs in to the SMTP server and leaves again: the check when an account is set up.
pub async fn check(account: &MailAccount, trust: &Trust) -> Result<(), CoreError> {
    let security = account.smtp.security;
    let transport = transport(account, trust)?;
    match transport.test_connection().await {
        Ok(true) => Ok(()),
        Ok(false) => Err(mail_error(
            MailFailure::Connect,
            "the server closed the connection",
        )),
        Err(error) => Err(smtp_error(&error, security)),
    }
}

/// Sends `mail` (complete, as built by [`super::compose`]) to the recipients of `envelope`.
pub async fn send(
    account: &MailAccount,
    trust: &Trust,
    envelope: &Envelope,
    mail: &[u8],
) -> Result<(), CoreError> {
    let security = account.smtp.security;
    let transport = transport(account, trust)?;
    transport
        .send_raw(envelope, mail)
        .await
        .map(|_| ())
        .map_err(|error| smtp_error(&error, security))
}
