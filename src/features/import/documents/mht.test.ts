import { describe, expect, it } from "vitest";
import { archivePart, readWebArchive } from "./mht";

const encoder = new TextEncoder();

function archive(lines: string[]): Uint8Array {
  return encoder.encode(lines.join("\r\n"));
}

const SAMPLE = archive([
  "MIME-Version: 1.0",
  'Content-Type: multipart/related; boundary="----=_Teil"; type="text/html"',
  "",
  "------=_Teil",
  'Content-Type: text/html; charset="utf-8"',
  "Content-Transfer-Encoding: quoted-printable",
  "Content-Location: file:///C:/Export/seite.htm",
  "",
  '<p>Gr=C3=BC=C3=9Fe <img src=3D"seite_files/bild.png"> und ein sehr langer Sa=',
  'tz.<img src=3D"cid:logo@export"></p>',
  "------=_Teil",
  "Content-Type: image/png",
  "Content-Transfer-Encoding: base64",
  "Content-Location: file:///C:/Export/seite_files/bild.png",
  "",
  "iVBO",
  "Rw==",
  "------=_Teil",
  "Content-Type: image/gif",
  "Content-Transfer-Encoding: base64",
  "Content-ID: <logo@export>",
  "",
  "R0lGODlh",
  "------=_Teil--",
  "",
]);

describe("readWebArchive", () => {
  it("decodes the HTML part and finds the pictures by location and by content id", async () => {
    const read = readWebArchive(SAMPLE);
    expect(read?.html).toBe(
      '<p>Grüße <img src="seite_files/bild.png"> und ein sehr langer Satz.<img src="cid:logo@export"></p>',
    );
    expect(read?.base).toBe("file:///C:/Export/seite.htm");
    if (!read) return;
    const picture = archivePart(read, "seite_files/bild.png");
    expect(picture?.type).toBe("image/png");
    expect([...new Uint8Array((await picture?.arrayBuffer()) ?? new ArrayBuffer(0))]).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
    expect((await archivePart(read, "cid:logo@export")?.text())?.startsWith("GIF89a")).toBe(true);
  });

  it("finds a part by its file name when the address does not resolve", () => {
    const read = readWebArchive(SAMPLE);
    expect(read && archivePart(read, "anderer\\ordner\\bild.png?v=2")?.type).toBe("image/png");
    expect(read && archivePart(read, "fehlt.png")).toBeNull();
  });

  it("reads a single HTML part in its own character set", () => {
    const read = readWebArchive(
      new Uint8Array([
        ...encoder.encode("Content-Type: text/html; charset=windows-1252\r\n\r\n<p>"),
        0xe4,
        ...encoder.encode("</p>"),
      ]),
    );
    expect(read?.html).toBe("<p>ä</p>");
  });

  it("is null for files that are not web archives", () => {
    expect(readWebArchive(encoder.encode("Hallo"))).toBeNull();
    expect(
      readWebArchive(
        archive([
          'Content-Type: multipart/related; boundary="b"',
          "",
          "--b",
          "Content-Type: image/png",
          "",
          "x",
          "--b--",
        ]),
      ),
    ).toBeNull();
  });
});
