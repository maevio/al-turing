import { describe, expect, it } from "vitest";
import {
  emojiPicture,
  initialOf,
  LETTER_PICTURE,
  MAX_IMAGE_VALUE_CHARS,
  pictureOf,
} from "./picture";
import { MAX_PICTURE_FILE_BYTES, middleSquare, PictureError, shrinkImage } from "./shrinkImage";

const hash = "ab".repeat(32);
const png = "data:image/png;base64,iVBORw0KGgo=";

describe("pictures of workspaces and profiles (D-129, D-136)", () => {
  it("reads every kind of value", () => {
    expect(pictureOf(null)).toEqual({ kind: "letter" });
    expect(pictureOf("")).toEqual({ kind: "letter" });
    expect(pictureOf("rocket")).toMatchObject({ kind: "symbol", icon: { id: "rocket" } });
    expect(pictureOf(emojiPicture("🚀"))).toEqual({ kind: "emoji", emoji: "🚀" });
    expect(pictureOf(emojiPicture("👨‍👩‍👧‍👦"))).toEqual({ kind: "emoji", emoji: "👨‍👩‍👧‍👦" });
    expect(pictureOf(`attachment:${hash}`)).toEqual({ kind: "image", url: `attachment:${hash}` });
    expect(pictureOf(png)).toEqual({ kind: "image", url: png });
    expect(pictureOf("data:image/jpeg;base64,/9j/4AAQ")).toMatchObject({ kind: "image" });
  });

  it("shows the letter for anything it cannot read safely", () => {
    for (const value of [
      "from-a-later-version",
      "emoji:",
      emojiPicture("x".repeat(40)),
      "attachment:not-a-hash",
      `attachment:${"AB".repeat(32)}`,
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:text/html;base64,PGI+",
      "data:image/png;base64,abc def",
      `data:image/png;base64,${"A".repeat(MAX_IMAGE_VALUE_CHARS)}`,
    ]) {
      expect(pictureOf(value), value).toEqual({ kind: "letter" });
    }
  });

  // A workspace without a picture shows the logo (D-141); the letter is then a choice of its own,
  // which versions before it read as the letter too.
  it("keeps the chosen letter apart from no picture at all", () => {
    expect(LETTER_PICTURE).not.toBe("");
    expect(pictureOf(LETTER_PICTURE)).toEqual({ kind: "letter" });
  });

  it("takes a whole character as the letter", () => {
    expect(initialOf("  beruf")).toBe("B");
    expect(initialOf("🌱 Garten")).toBe("🌱");
    expect(initialOf("")).toBe("?");
  });
});

describe("a picture of one's own (D-136)", () => {
  it("is cut to the square in its middle", () => {
    expect(middleSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(middleSquare(300, 401)).toEqual({ x: 0, y: 50, side: 300 });
    expect(middleSquare(256, 256)).toEqual({ x: 0, y: 0, side: 256 });
  });

  it("refuses a file that is too large before reading it", async () => {
    const huge = { size: MAX_PICTURE_FILE_BYTES + 1 } as Blob;
    await expect(shrinkImage(huge)).rejects.toEqual(new PictureError("tooLarge"));
  });
});
