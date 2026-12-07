// A picture from a file the user chose (D-136): the square from its middle, at most 256 × 256 pixels,
// made in the app. A large photo then neither fills the workspace nor slows the sidebar down, and
// nothing of the original (its location data, for instance) is kept.

export const PICTURE_PIXELS = 256;
/**
 * The largest picture kept. Its data address still fits the value of a profile (picture.ts); only a
 * noisy picture with transparent parts gets larger as PNG, and is then drawn smaller.
 */
export const MAX_PICTURE_BYTES = 200 * 1024;
const MIN_PIXELS = 64;
/** Larger files are refused before they are read: decoding them could take the window's memory. */
export const MAX_PICTURE_FILE_BYTES = 25 * 1024 * 1024;

export class PictureError extends Error {
  constructor(readonly reason: "tooLarge" | "unreadable") {
    super(reason);
  }
}

/** The square from the middle of a picture of this size: where it starts and how long its side is. */
export function middleSquare(
  width: number,
  height: number,
): { x: number; y: number; side: number } {
  const side = Math.min(width, height);
  return { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), side };
}

function hasTransparency(context: CanvasRenderingContext2D, pixels: number): boolean {
  const { data } = context.getImageData(0, 0, pixels, pixels);
  for (let index = 3; index < data.length; index += 4) if (data[index] !== 255) return true;
  return false;
}

/**
 * The picture as a small PNG (if it has transparent parts, so a logo keeps its shape) or JPEG. Refuses
 * files above {@link MAX_PICTURE_FILE_BYTES} and anything the window cannot show as a picture.
 */
export async function shrinkImage(file: Blob): Promise<Blob> {
  if (file.size > MAX_PICTURE_FILE_BYTES) throw new PictureError("tooLarge");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new PictureError("unreadable");
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new PictureError("unreadable");
    // A small picture is not blown up: the tile scales it, and the file stays small.
    let pixels = Math.min(
      PICTURE_PIXELS,
      middleSquare(image.naturalWidth, image.naturalHeight).side,
    );
    for (;;) {
      const blob = await draw(image, pixels);
      if (blob.size <= MAX_PICTURE_BYTES || pixels <= MIN_PIXELS) return blob;
      pixels = Math.max(MIN_PIXELS, Math.floor(pixels / 2));
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The square from the middle of `image`, `pixels` wide, as PNG or JPEG. */
async function draw(image: HTMLImageElement, pixels: number): Promise<Blob> {
  const { x, y, side } = middleSquare(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = pixels;
  canvas.height = pixels;
  const context = canvas.getContext("2d");
  if (!context) throw new PictureError("unreadable");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, x, y, side, side, 0, 0, pixels, pixels);
  let type = "image/jpeg";
  try {
    if (hasTransparency(context, pixels)) type = "image/png";
  } catch {
    // A picture the window may show but not read back (an SVG with outside parts): refused.
    throw new PictureError("unreadable");
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  if (!blob) throw new PictureError("unreadable");
  return blob;
}

/** The small picture as a data address, for a value that holds it itself (a profile, D-136). */
export function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new PictureError("unreadable"));
    reader.readAsDataURL(blob);
  });
}
