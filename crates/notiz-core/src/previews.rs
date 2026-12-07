//! Preview images for large photos (BH-BIG-09, D-66).
//!
//! A page shows its images at most about 800 points wide, on Retina screens 1600 pixels. A photo
//! from a camera has 4000 or more and needs 50 MB of memory once decoded. So for display the app
//! uses a smaller copy, made once and kept in the cache folder; the original stays untouched in
//! the attachment store (MED-03) and is what export, copying and "open" use. Only still images in
//! JPEG, PNG and WebP get a preview; GIFs keep their animation, other formats the webview shows
//! itself. Whatever cannot be read is shown as the original.

use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageReader};

use crate::atomic;
use crate::attachments::AttachmentStore;
use crate::error::CoreError;

/// Longest edge of a preview in pixels.
pub const PREVIEW_EDGE: u32 = 1600;
/// Part of the cache file name: a new way of making previews must not reuse old ones.
const PREVIEW_VERSION: u32 = 1;
const JPEG_QUALITY: u8 = 85;

/// Bytes to show and their media type.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shown {
    pub mime: String,
    pub bytes: Vec<u8>,
}

fn previewable(mime: &str) -> bool {
    matches!(mime, "image/jpeg" | "image/png" | "image/webp")
}

fn cached(folder: &Path, hash: &str, ending: &str) -> PathBuf {
    folder.join(format!("{hash}-{PREVIEW_EDGE}-v{PREVIEW_VERSION}.{ending}"))
}

/// What to show for an attachment: its preview if it is a large still photo, else the original.
/// Previews are kept in `folder` (a cache: deleting it only costs time).
pub fn shown(
    store: &AttachmentStore,
    hash: &str,
    mime: &str,
    folder: &Path,
) -> Result<Shown, CoreError> {
    // Checks the hash before it becomes part of a cache path.
    store.path_of(hash)?;
    let original = |bytes: Vec<u8>| Shown {
        mime: mime.to_owned(),
        bytes,
    };
    if !previewable(mime) {
        return Ok(original(store.get(hash)?));
    }
    for (ending, preview_mime) in [("jpg", "image/jpeg"), ("png", "image/png")] {
        let path = cached(folder, hash, ending);
        if let Ok(bytes) = fs::read(&path) {
            mark_used(&path);
            return Ok(Shown {
                mime: preview_mime.to_owned(),
                bytes,
            });
        }
    }
    let bytes = store.get(hash)?;
    match make_preview(&bytes) {
        Some((ending, preview_mime, preview)) => {
            // Best effort: without the cache the preview is made again next time.
            let _ = atomic::write(&cached(folder, hash, ending), &preview);
            Ok(Shown {
                mime: preview_mime.to_owned(),
                bytes: preview,
            })
        }
        None => Ok(original(bytes)),
    }
}

/// A smaller copy as (file ending, media type, bytes); `None` if the original is small enough or
/// cannot be read (the webview then shows the original as it is).
fn make_preview(bytes: &[u8]) -> Option<(&'static str, &'static str, Vec<u8>)> {
    let mut decoder = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?
        .into_decoder()
        .ok()?;
    let (width, height) = decoder.dimensions();
    if width.max(height) <= PREVIEW_EDGE {
        return None;
    }
    // Cameras store photos as taken and note the turn; the preview has no note, so it is turned.
    let orientation = decoder.orientation().ok();
    // Wide-gamut photos (e.g. Display P3) keep their colors.
    let icc = decoder.icc_profile().ok().flatten();
    let mut image = DynamicImage::from_decoder(decoder).ok()?;
    if let Some(orientation) = orientation {
        image.apply_orientation(orientation);
    }
    let image = image.thumbnail(PREVIEW_EDGE, PREVIEW_EDGE);
    let mut out = Vec::new();
    if image.color().has_alpha() {
        let rgba = image.to_rgba8();
        let mut encoder = PngEncoder::new(&mut out);
        if let Some(icc) = icc {
            let _ = encoder.set_icc_profile(icc);
        }
        encoder
            .write_image(
                &rgba,
                rgba.width(),
                rgba.height(),
                image::ExtendedColorType::Rgba8,
            )
            .ok()?;
        Some(("png", "image/png", out))
    } else {
        let rgb = image.to_rgb8();
        let mut encoder = JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY);
        if let Some(icc) = icc {
            let _ = encoder.set_icc_profile(icc);
        }
        encoder
            .write_image(
                &rgb,
                rgb.width(),
                rgb.height(),
                image::ExtendedColorType::Rgb8,
            )
            .ok()?;
        Some(("jpg", "image/jpeg", out))
    }
}

/// How long a preview stays without being shown.
pub const PREVIEWS_KEPT_FOR: Duration = Duration::from_secs(90 * 24 * 60 * 60);
const MARK_EVERY: Duration = Duration::from_secs(24 * 60 * 60);

/// Notes that a preview was shown (its file time), at most once a day; best effort.
fn mark_used(path: &Path) {
    let stale = fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .is_ok_and(|modified| modified.elapsed().is_ok_and(|age| age > MARK_EVERY));
    if stale && let Ok(file) = fs::OpenOptions::new().write(true).open(path) {
        let _ = file.set_modified(SystemTime::now());
    }
}

/// Removes previews not shown for `kept_for`; they are made again when needed. Returns how many.
pub fn tidy(folder: &Path, kept_for: Duration) -> Result<usize, CoreError> {
    let Some(cutoff) = SystemTime::now().checked_sub(kept_for) else {
        return Ok(0);
    };
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(error.into()),
    };
    let mut removed = 0;
    for entry in entries {
        let entry = entry?;
        let metadata = entry.metadata()?;
        if metadata.is_file() && metadata.modified().is_ok_and(|modified| modified < cutoff) {
            fs::remove_file(entry.path())?;
            removed += 1;
        }
    }
    Ok(removed)
}
