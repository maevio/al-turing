// Reading a PDF with pdf.js (D-117), loaded only when a PDF is imported. pdf.js runs in a worker,
// loads its character maps, fonts and image decoders from the app itself (scripts/vite-pdfjs.ts) and
// never runs scripts inside a PDF. This module collects what the layout analysis needs: the text
// with position and font, the images with their place, and the web links drawn over text.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  layoutPdf,
  type PdfFont,
  type PdfImage,
  type PdfPage,
  type PdfTextItem,
} from "./pdfLayout";

type PdfJs = typeof import("pdfjs-dist");
type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
type PdfPageProxy = import("pdfjs-dist").PDFPageProxy;
type Matrix = [number, number, number, number, number, number];

/** How a PDF becomes page content. */
export type PdfMode = "text" | "pages";

export interface StoredImage {
  /** The address in the page ("attachment:<hash>"). */
  address: string;
  /** The content hash: equal pictures have equal keys. */
  key: string;
}

export interface PdfHooks {
  storeImage(image: Blob, name: string): Promise<StoredImage>;
  progress?(done: number, total: number): void;
  signal?: AbortSignal;
}

export interface PdfResult {
  html: string;
  pages: number;
  /** Pages (1-based) without text: scans, taken over as pictures. */
  pagesWithoutText: number[];
}

/** The PDF is locked with a password; `wrong` after a password that did not fit. */
export class PdfPasswordError extends Error {
  constructor(readonly wrong: boolean) {
    super(wrong ? "wrong PDF password" : "PDF needs a password");
  }
}

/** Width in pixels a whole page is drawn at when taken over as a picture. */
const PAGE_PICTURE_WIDTH = 1600;
/** PNG pictures above this size without transparency are stored as JPEG instead. */
const PNG_LIMIT = 1.5 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 15_000;

let loaded: Promise<PdfJs> | null = null;

function pdfjs(): Promise<PdfJs> {
  loaded ??= import("pdfjs-dist").then((module) => {
    module.GlobalWorkerOptions.workerSrc = workerUrl;
    return module;
  });
  return loaded;
}

function assetUrl(folder: string): string {
  return new URL(`pdfjs-assets/${folder}/`, document.baseURI).href;
}

/** Opens a PDF; throws {@link PdfPasswordError} if it is locked. */
async function open(
  lib: PdfJs,
  bytes: Uint8Array,
  password?: string,
): Promise<{ doc: PdfDocument; close: () => Promise<void> }> {
  const task = lib.getDocument({
    data: bytes,
    password,
    cMapUrl: assetUrl("cmaps"),
    cMapPacked: true,
    standardFontDataUrl: assetUrl("standard_fonts"),
    wasmUrl: assetUrl("wasm"),
    // The window loads these files, not the worker: the app's own address scheme is not known
    // to workers everywhere.
    useWorkerFetch: false,
    // The font names tell bold and italic apart.
    fontExtraProperties: true,
    enableXfa: false,
    verbosity: lib.VerbosityLevel.ERRORS,
  });
  try {
    return { doc: await task.promise, close: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    if (error instanceof lib.PasswordException) {
      throw new PdfPasswordError(error.code === lib.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw error;
  }
}

/** Reads a PDF into page content. */
export async function readPdf(
  bytes: Uint8Array,
  options: { mode: PdfMode; password?: string; name: string },
  hooks: PdfHooks,
): Promise<PdfResult> {
  const lib = await pdfjs();
  const { doc, close } = await open(lib, bytes, options.password);
  try {
    const total = doc.numPages;
    const pages: PdfPage[] = [];
    const addresses: string[] = [];
    const store = async (
      blob: Blob | Promise<Blob>,
      label: string,
    ): Promise<{ index: number; key: string }> => {
      const stored = await hooks.storeImage(await blob, label);
      addresses.push(stored.address);
      return { index: addresses.length - 1, key: stored.key };
    };
    for (let number = 1; number <= total; number++) {
      hooks.signal?.throwIfAborted();
      const page = await doc.getPage(number);
      try {
        const label = `${options.name}-${number}`;
        if (options.mode === "pages") {
          pages.push(await pictureOfPage(page, () => store(renderPage(page), `${label}.png`)));
        } else {
          const read = await readPage(lib, page, (blob, k) => store(blob, `${label}-${k}.png`));
          // A page without text is a scan: the whole page becomes one picture.
          pages.push(
            read.items.length > 0
              ? read
              : await pictureOfPage(page, () => store(renderPage(page), `${label}.png`)),
          );
        }
      } finally {
        page.cleanup();
      }
      hooks.progress?.(number, total);
    }
    const layout = layoutPdf(pages);
    const html = layout.html.replace(
      /pdf-image:(\d+)/g,
      (_, index: string) => addresses[Number(index)] ?? "",
    );
    return {
      html,
      pages: total,
      pagesWithoutText: options.mode === "pages" ? [] : layout.pagesWithoutText,
    };
  } finally {
    await close();
  }
}

/** A page that is one picture, drawn over its whole width. */
async function pictureOfPage(
  page: PdfPageProxy,
  draw: () => Promise<{ index: number; key: string }>,
): Promise<PdfPage> {
  const { width, height } = page.getViewport({ scale: 1 });
  const { index, key } = await draw();
  return {
    width,
    height,
    items: [],
    images: [{ index, key, x0: 0, y0: 0, x1: width, y1: height }],
  };
}

/** The page drawn as a picture, about {@link PAGE_PICTURE_WIDTH} pixels wide. */
async function renderPage(page: PdfPageProxy): Promise<Blob> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2.5, PAGE_PICTURE_WIDTH / base.width) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    return await encode(canvas, false);
  } finally {
    // Gives the memory back at once instead of whenever the canvas is collected.
    canvas.width = 0;
    canvas.height = 0;
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("image could not be encoded"))),
      type,
      quality,
    ),
  );
}

/** PNG keeps text and lines sharp; large pictures without transparency (photos) become JPEG. */
async function encode(canvas: HTMLCanvasElement, transparent: boolean): Promise<Blob> {
  const png = await toBlob(canvas, "image/png");
  if (transparent || png.size <= PNG_LIMIT) return png;
  const jpeg = await toBlob(canvas, "image/jpeg", 0.92);
  return jpeg.size < png.size ? jpeg : png;
}

function fontOf(
  page: PdfPageProxy,
  styles: Record<string, { fontFamily?: string }>,
  name: string,
): PdfFont {
  let face: Record<string, unknown> = {};
  try {
    if (page.commonObjs.has(name))
      face = (page.commonObjs.get(name) ?? {}) as Record<string, unknown>;
  } catch {
    // Not loaded: the style's family is all there is.
  }
  const fontName = typeof face.name === "string" ? face.name : "";
  const family = styles[name]?.fontFamily ?? "";
  return {
    bold:
      face.bold === true ||
      face.black === true ||
      /bold|black|heavy|semi|demi|[-,]bd$/i.test(fontName),
    italic: face.italic === true || /italic|oblique|kursiv|[-,]it$/i.test(fontName),
    mono:
      face.isMonospace === true ||
      family === "monospace" ||
      /mono|courier|consol|menlo|code/i.test(fontName),
  };
}

/** Only web and mail addresses become links. */
function safeLink(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  return /^(https?:|mailto:)/i.test(url) ? url : undefined;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function normalized([a, b, c, d]: number[]): Rect {
  return {
    x0: Math.min(a ?? 0, c ?? 0),
    y0: Math.min(b ?? 0, d ?? 0),
    x1: Math.max(a ?? 0, c ?? 0),
    y1: Math.max(b ?? 0, d ?? 0),
  };
}

/** Text, links and images of one page, in the coordinates of the shown page. */
async function readPage(
  lib: PdfJs,
  page: PdfPageProxy,
  storeImage: (blob: Blob, number: number) => Promise<{ index: number; key: string }>,
): Promise<PdfPage> {
  const viewport = page.getViewport({ scale: 1 });
  const [content, ops, annotations] = await Promise.all([
    page.getTextContent(),
    page.getOperatorList(),
    page.getAnnotations(),
  ]);
  const links: (Rect & { href: string })[] = [];
  for (const annotation of annotations as { subtype?: string; url?: unknown; rect?: number[] }[]) {
    const href = safeLink(annotation.url);
    if (annotation.subtype !== "Link" || !href || !annotation.rect) continue;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = annotation.rect;
    const corners = [
      ...viewport.convertToViewportPoint(x0, y0),
      ...viewport.convertToViewportPoint(x1, y1),
    ];
    links.push({ ...normalized(corners), href });
  }
  const fonts = new Map<string, PdfFont>();
  const items: PdfTextItem[] = [];
  for (const raw of content.items) {
    if (!("str" in raw)) continue;
    const tx = lib.Util.transform(viewport.transform, raw.transform) as Matrix;
    // Only text that runs from left to right: turned text (side labels) would break the lines.
    if (Math.abs(tx[1]) > Math.abs(tx[0]) * 0.2 || Math.abs(tx[2]) > Math.abs(tx[3]) * 0.2)
      continue;
    const size = Math.hypot(tx[2], tx[3]);
    if (size < 1) continue;
    let font = fonts.get(raw.fontName);
    if (!font) {
      font = fontOf(page, content.styles, raw.fontName);
      fonts.set(raw.fontName, font);
    }
    const item: PdfTextItem = { text: raw.str, x: tx[4], y: tx[5], width: raw.width, size, font };
    const cx = item.x + item.width / 2;
    const cy = item.y - size * 0.3;
    const link = links.find(
      (one) => cx >= one.x0 - 1 && cx <= one.x1 + 1 && cy >= one.y0 - 1 && cy <= one.y1 + 1,
    );
    if (link) item.href = link.href;
    items.push(item);
  }
  const images = await readImages(lib, page, ops, viewport, storeImage);
  return { width: viewport.width, height: viewport.height, items, images };
}

interface ImageData32 {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8ClampedArray | Uint8Array;
  bitmap?: ImageBitmap;
}

function objectOf(page: PdfPageProxy, id: string): Promise<ImageData32 | null> {
  const objs = id.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS);
    try {
      objs.get(id, (value: unknown) => {
        clearTimeout(timer);
        resolve((value as ImageData32 | null) ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/** Draws pdf.js's decoded image onto a canvas and encodes it. */
async function imageBlob(lib: PdfJs, image: ImageData32): Promise<Blob | null> {
  if (!image.width || !image.height) return null;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  let transparent = false;
  try {
    if (image.bitmap) {
      context.drawImage(image.bitmap, 0, 0);
      transparent = true;
    } else if (image.data) {
      const rgba = toRgba(lib, image);
      if (!rgba) return null;
      transparent = image.kind === lib.ImageKind.RGBA_32BPP;
      context.putImageData(new ImageData(rgba, image.width, image.height), 0, 0);
    } else {
      return null;
    }
    return await encode(canvas, transparent);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function toRgba(lib: PdfJs, image: ImageData32): Uint8ClampedArray<ArrayBuffer> | null {
  const { width, height, data, kind } = image;
  if (!data) return null;
  const out = new Uint8ClampedArray(width * height * 4);
  if (kind === lib.ImageKind.RGBA_32BPP) {
    out.set(data.subarray(0, out.length));
  } else if (kind === lib.ImageKind.RGB_24BPP) {
    for (let source = 0, target = 0; target < out.length; source += 3, target += 4) {
      out[target] = data[source] ?? 0;
      out[target + 1] = data[source + 1] ?? 0;
      out[target + 2] = data[source + 2] ?? 0;
      out[target + 3] = 255;
    }
  } else if (kind === lib.ImageKind.GRAYSCALE_1BPP) {
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = ((data[y * rowBytes + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
        const value = bit ? 255 : 0;
        const target = (y * width + x) * 4;
        out[target] = value;
        out[target + 1] = value;
        out[target + 2] = value;
        out[target + 3] = 255;
      }
    }
  } else {
    return null;
  }
  return out;
}

/**
 * The pictures of a page with the place they are drawn at, found by following the drawing
 * commands and their coordinate changes. Masks and tiny pictures (lines, dots) are skipped.
 */
async function readImages(
  lib: PdfJs,
  page: PdfPageProxy,
  ops: { fnArray: number[]; argsArray: unknown[] },
  viewport: {
    width: number;
    height: number;
    convertToViewportPoint(x: number, y: number): number[];
  },
  storeImage: (blob: Blob, number: number) => Promise<{ index: number; key: string }>,
): Promise<PdfImage[]> {
  const { OPS, Util } = lib;
  const images: PdfImage[] = [];
  const done = new Map<string, { index: number; key: string } | null>();
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform && args) ctm = Util.transform(ctm, args as Matrix) as Matrix;
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      const matrix = args?.[0];
      if (Array.isArray(matrix) && matrix.length === 6)
        ctm = Util.transform(ctm, matrix as Matrix) as Matrix;
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if ((fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) && args) {
      const corners = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].map(([x, y]) => {
        const point = [x ?? 0, y ?? 0];
        Util.applyTransform(point, ctm);
        return viewport.convertToViewportPoint(point[0] ?? 0, point[1] ?? 0);
      });
      const xs = corners.map((point) => point[0] ?? 0);
      const ys = corners.map((point) => point[1] ?? 0);
      const box = {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      };
      if (box.x1 - box.x0 < viewport.width * 0.03 || box.y1 - box.y0 < viewport.height * 0.02)
        continue;
      const id = args[0];
      const cacheKey = typeof id === "string" ? id : `inline-${i}`;
      let stored = done.get(cacheKey);
      if (stored === undefined) {
        const data = typeof id === "string" ? await objectOf(page, id) : (id as ImageData32 | null);
        const blob = data ? await imageBlob(lib, data).catch(() => null) : null;
        stored = blob ? await storeImage(blob, images.length + 1) : null;
        done.set(cacheKey, stored);
      }
      if (stored) images.push({ ...stored, ...box });
    }
  }
  return images;
}
