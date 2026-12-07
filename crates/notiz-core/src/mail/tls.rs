//! TLS for mail connections (docs/MAIL.md §2, D-115): rustls with TLS 1.2 or 1.3 and the
//! certificate checked against the trust store of the operating system. There is no way to
//! accept an invalid certificate; only tests bring their own root.

use std::sync::Arc;
use std::time::Duration;

use rustls::ClientConfig;
use rustls::pki_types::{CertificateDer, ServerName};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use tokio_rustls::client::TlsStream;

use super::{MailFailure, mail_error};
use crate::error::CoreError;

/// Longest wait for a connection (name lookup, TCP and TLS together).
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);

/// Whom a connection trusts.
#[derive(Clone)]
pub enum Trust {
    /// The trust store of the operating system: what the app always uses.
    System,
    /// Only these roots: for tests against a local server with its own certificate.
    Roots(Vec<CertificateDer<'static>>),
}

fn provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

fn tls_failure(error: impl std::fmt::Display) -> CoreError {
    mail_error(
        MailFailure::Tls,
        &format!("secure connection failed: {error}"),
    )
}

/// The client settings for `trust`.
pub fn client_config(trust: &Trust) -> Result<Arc<ClientConfig>, CoreError> {
    let provider = provider();
    let builder = ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .map_err(tls_failure)?;
    let config = match trust {
        Trust::System => builder
            .dangerous()
            // "dangerous" only names the API for a custom verifier: this one is the system's
            // own, with full checks of chain, name, dates and revocation where the system has it.
            .with_custom_certificate_verifier(Arc::new(
                rustls_platform_verifier::Verifier::new(provider).map_err(tls_failure)?,
            ))
            .with_no_client_auth(),
        Trust::Roots(roots) => {
            let mut store = rustls::RootCertStore::empty();
            for root in roots {
                store.add(root.clone()).map_err(tls_failure)?;
            }
            builder.with_root_certificates(store).with_no_client_auth()
        }
    };
    Ok(Arc::new(config))
}

/// Opens a TCP connection to `host:port`.
pub async fn connect_tcp(host: &str, port: u16) -> Result<TcpStream, CoreError> {
    let connect = TcpStream::connect((host, port));
    match tokio::time::timeout(CONNECT_TIMEOUT, connect).await {
        Ok(Ok(stream)) => {
            // Small commands should leave at once; the default waits for more data.
            let _ = stream.set_nodelay(true);
            Ok(stream)
        }
        Ok(Err(error)) => Err(mail_error(
            MailFailure::Connect,
            &format!("{host}:{port} is not reachable: {error}"),
        )),
        Err(_) => Err(mail_error(
            MailFailure::Connect,
            &format!("{host}:{port} did not answer in time"),
        )),
    }
}

/// Turns `stream` into a TLS connection with `host`, checking its certificate.
pub async fn upgrade(
    stream: TcpStream,
    host: &str,
    trust: &Trust,
) -> Result<TlsStream<TcpStream>, CoreError> {
    let name = ServerName::try_from(host.to_owned())
        .map_err(|_| mail_error(MailFailure::Invalid, "the server name is not valid"))?;
    let connector = TlsConnector::from(client_config(trust)?);
    match tokio::time::timeout(CONNECT_TIMEOUT, connector.connect(name, stream)).await {
        Ok(Ok(stream)) => Ok(stream),
        Ok(Err(error)) => Err(tls_failure(error)),
        Err(_) => Err(mail_error(
            MailFailure::Connect,
            &format!("{host} did not finish the secure connection in time"),
        )),
    }
}
