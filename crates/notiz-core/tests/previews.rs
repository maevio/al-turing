//! Preview images for large photos (roadmap M6-2, BH-BIG-09, D-66): smaller copies for display,
//! made once, turned like the camera noted; everything else shown as the original.

// Test-only code: failing fast with unwrap() is the point (docs/DEVELOPMENT.md forbids it only outside tests).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageEncoder, ImageFormat, ImageReader, Rgb, RgbImage, Rgba, RgbaImage};
use notiz_core::attachments::AttachmentStore;
use notiz_core::previews::{PREVIEW_EDGE, shown};

/// EXIF block that says "turn by 90° clockwise to show" (orientation 6), as phones write it.
const EXIF_TURNED: [u8; 26] = [
    0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, // TIFF header, first directory at 8
    0x01, 0x00, // one entry
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, // orientation = 6
    0x00, 0x00, 0x00, 0x00, // no further directory
];

fn photo(width: u32, height: u32, exif: Option<&[u8]>) -> Vec<u8> {
    let image = RgbImage::from_fn(width, height, |x, y| {
        Rgb([(x % 256) as u8, (y % 256) as u8, 90])
    });
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, 80);
    if let Some(exif) = exif {
        encoder.set_exif_metadata(exif.to_vec()).unwrap();
    }
    encoder
        .write_image(&image, width, height, image::ExtendedColorType::Rgb8)
        .unwrap();
    out
}

fn encoded(image: DynamicImage, format: ImageFormat) -> Vec<u8> {
    let mut out = Cursor::new(Vec::new());
    image.write_to(&mut out, format).unwrap();
    out.into_inner()
}

fn size_of(bytes: &[u8]) -> (u32, u32) {
    ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .unwrap()
        .into_dimensions()
        .unwrap()
}

struct Setup {
    dir: tempfile::TempDir,
    store: AttachmentStore,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let store = AttachmentStore::new(dir.path().join("attachments"));
    Setup { dir, store }
}

impl Setup {
    fn put(&self, bytes: &[u8]) -> String {
        self.store.put(bytes).unwrap().hash
    }
    fn cache(&self) -> std::path::PathBuf {
        self.dir.path().join("previews")
    }
}

#[test]
fn a_large_photo_is_shown_as_a_smaller_copy_made_once() {
    let setup = setup();
    let original = photo(3200, 2000, None);
    let hash = setup.put(&original);
    let first = shown(&setup.store, &hash, "image/jpeg", &setup.cache()).unwrap();
    assert_eq!(first.mime, "image/jpeg");
    assert_eq!(size_of(&first.bytes), (PREVIEW_EDGE, 1000));
    assert!(first.bytes.len() < original.len());
    // The original is untouched; the preview comes from the cache the next time.
    assert_eq!(setup.store.get(&hash).unwrap(), original);
    assert_eq!(std::fs::read_dir(setup.cache()).unwrap().count(), 1);
    let again = shown(&setup.store, &hash, "image/jpeg", &setup.cache()).unwrap();
    assert_eq!(again, first);
}

#[test]
fn a_photo_turned_by_the_camera_is_shown_upright() {
    let setup = setup();
    let hash = setup.put(&photo(3200, 2000, Some(&EXIF_TURNED)));
    let preview = shown(&setup.store, &hash, "image/jpeg", &setup.cache()).unwrap();
    assert_eq!(size_of(&preview.bytes), (1000, PREVIEW_EDGE));
}

#[test]
fn transparency_is_kept() {
    let setup = setup();
    let image = RgbaImage::from_fn(2400, 1200, |x, _| Rgba([200, 30, 30, (x % 256) as u8]));
    let hash = setup.put(&encoded(DynamicImage::ImageRgba8(image), ImageFormat::Png));
    let preview = shown(&setup.store, &hash, "image/png", &setup.cache()).unwrap();
    assert_eq!(preview.mime, "image/png");
    let decoded = image::load_from_memory(&preview.bytes).unwrap();
    assert!(decoded.color().has_alpha());
    assert_eq!((decoded.width(), decoded.height()), (PREVIEW_EDGE, 800));
}

#[test]
fn small_images_animations_and_unreadable_files_are_shown_as_they_are() {
    let setup = setup();
    let small = encoded(
        DynamicImage::ImageRgb8(RgbImage::new(800, 600)),
        ImageFormat::Png,
    );
    let gif = encoded(
        DynamicImage::ImageRgb8(RgbImage::new(3000, 2000)),
        ImageFormat::Gif,
    );
    let broken = b"\xFF\xD8\xFF not really a photo".to_vec();
    for (bytes, mime) in [
        (small, "image/png"),
        (gif, "image/gif"),
        (broken, "image/jpeg"),
        (b"<svg/>".to_vec(), "image/svg+xml"),
    ] {
        let hash = setup.put(&bytes);
        let result = shown(&setup.store, &hash, mime, &setup.cache()).unwrap();
        assert_eq!(
            (result.mime.as_str(), result.bytes),
            (mime, bytes),
            "{mime}"
        );
    }
    assert!(!setup.cache().exists(), "no previews were needed");
}

#[test]
fn a_damaged_attachment_is_not_shown() {
    let setup = setup();
    let hash = setup.put(&photo(100, 100, None));
    let stored = setup.store.path_of(&hash).unwrap();
    let mut permissions = std::fs::metadata(&stored).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    std::fs::set_permissions(&stored, permissions).unwrap();
    std::fs::write(&stored, b"anders").unwrap();
    assert!(shown(&setup.store, &hash, "image/jpeg", &setup.cache()).is_err());
}

#[test]
fn a_malformed_hash_never_becomes_a_path() {
    let setup = setup();
    for hash in ["../../etc/passwd", "abc", ""] {
        assert!(
            shown(&setup.store, hash, "image/jpeg", &setup.cache()).is_err(),
            "{hash}"
        );
    }
    assert!(!setup.cache().exists());
}
