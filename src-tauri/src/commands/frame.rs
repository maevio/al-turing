//! Framing for binary messages: `u16 little-endian header length | header (UTF-8) | payload`.
//! The header is a document id (updates) or a small JSON/text header (attachments). Carrying it
//! inside the body works the same with the real IPC and the test mocks.

pub fn split(body: &[u8]) -> Option<(&str, &[u8])> {
    let length = u16::from_le_bytes([*body.first()?, *body.get(1)?]) as usize;
    let id = body.get(2..2 + length)?;
    let update = body.get(2 + length..)?;
    if id.is_empty() || update.is_empty() {
        return None;
    }
    Some((std::str::from_utf8(id).ok()?, update))
}

/// Inverse of [`split`]. Headers longer than `u16::MAX` bytes are cut (only short headers are sent).
pub fn join(header: &str, payload: &[u8]) -> Vec<u8> {
    let header = &header.as_bytes()[..header.len().min(u16::MAX as usize)];
    let length = u16::try_from(header.len()).unwrap_or(u16::MAX);
    let mut frame = Vec::with_capacity(2 + header.len() + payload.len());
    frame.extend_from_slice(&length.to_le_bytes());
    frame.extend_from_slice(header);
    frame.extend_from_slice(payload);
    frame
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_a_valid_frame() {
        let mut body = vec![3, 0];
        body.extend_from_slice(b"abc");
        body.extend_from_slice(&[9, 8, 7]);
        assert_eq!(split(&body), Some(("abc", &[9u8, 8, 7][..])));
    }

    #[test]
    fn join_is_the_inverse_of_split() {
        let frame = join("image/png", &[1, 2, 3]);
        assert_eq!(split(&frame), Some(("image/png", &[1u8, 2, 3][..])));
    }

    #[test]
    fn rejects_malformed_frames() {
        assert_eq!(split(&[]), None);
        assert_eq!(split(&[5, 0, b'a']), None, "id longer than body");
        assert_eq!(split(&[1, 0, b'a']), None, "empty update");
        assert_eq!(split(&[0, 0, 1]), None, "empty id");
        assert_eq!(split(&[2, 0, 0xff, 0xfe, 1]), None, "id not UTF-8");
    }
}
