// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readEnex } from "./enex";
import { md5Hex } from "./md5";

// The test DOM's XML parser does not know CDATA sections (browsers do, see the e2e test): it gets
// the section's content escaped, which is what the section stands for.
beforeAll(() => {
  const Native = DOMParser;
  const escaped = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  vi.stubGlobal(
    "DOMParser",
    class extends Native {
      override parseFromString(source: string, type: DOMParserSupportedType): Document {
        const plain =
          type === "application/xml"
            ? source.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, content: string) =>
                escaped(content),
              )
            : source;
        return super.parseFromString(plain, type);
      }
    },
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const PICTURE = new Uint8Array([1, 2, 3, 4]);
const PICTURE_BASE64 = btoa(String.fromCharCode(...PICTURE));
const PICTURE_HASH = md5Hex(PICTURE);
const OTHER = new TextEncoder().encode("Rechnung");

function note(content: string, extra = ""): string {
  return `<note><title>Notiz</title><content><![CDATA[<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-note SYSTEM "enml2.dtd">
<en-note>${content}</en-note>]]></content>${extra}</note>`;
}

function exportOf(...notes: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><en-export>${notes.join("")}</en-export>`;
}

describe("readEnex", () => {
  it("reads title, tags, tasks and pictures in their place", () => {
    const notes = readEnex(
      exportOf(
        note(
          `<div><en-todo checked="true"/>Milch</div><div><en-todo/>Brot&nbsp;holen</div><div>Text <en-media hash="${PICTURE_HASH}" type="image/png" width="120"/></div>`,
          `<tag>Haushalt</tag><tag>Wochenende</tag><resource><data encoding="base64">${PICTURE_BASE64}</data><mime>image/png</mime></resource>`,
        ),
      ),
    );
    expect(notes).toHaveLength(1);
    const [only] = notes ?? [];
    expect(only?.title).toBe("Notiz");
    expect(only?.tags).toEqual(["Haushalt", "Wochenende"]);
    expect(only?.encrypted).toBe(false);
    expect(only?.files).toEqual([]);
    expect(only?.pictures.get(PICTURE_HASH)?.blob.type).toBe("image/png");
    expect(only?.html).toBe(
      '<ul><li><input type="checkbox" checked="">Milch</li></ul>' +
        '<ul><li><input type="checkbox">Brot&nbsp;holen</li></ul>' +
        `<div>Text <img src="enex:${PICTURE_HASH}" width="120"></div>`,
    );
  });

  it("attaches files that are not pictures and reports encrypted passages", () => {
    const [only] =
      readEnex(
        exportOf(
          note(
            `<div>Vor</div><en-crypt cipher="AES" length="128">AAAA</en-crypt><en-media hash="${md5Hex(OTHER)}" type="application/pdf"/>`,
            `<resource><data encoding="base64">${btoa("Rechnung")}</data><mime>application/pdf</mime><resource-attributes><file-name>rechnung.pdf</file-name></resource-attributes></resource>`,
          ),
        ),
      ) ?? [];
    expect(only?.encrypted).toBe(true);
    expect(only?.html).toBe("<div>Vor</div>");
    expect(only?.files.map((file) => file.name)).toEqual(["rechnung.pdf"]);
  });

  it("keeps a task inside a list item where it is", () => {
    const [only] = readEnex(exportOf(note("<ul><li><en-todo/>Offen</li></ul>"))) ?? [];
    expect(only?.html).toBe('<ul><li><input type="checkbox">Offen</li></ul>');
  });

  it("is null for other XML and for broken files", () => {
    expect(readEnex("<rss><channel/></rss>")).toBeNull();
    expect(readEnex("<en-export><note>")).toBeNull();
  });
});
