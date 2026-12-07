import { describe, expect, it } from "vitest";
import { DOCUMENT_ACCEPT, documentKind, titleOf } from "./kinds";
import { md5Hex } from "./md5";
import { textToHtml } from "./readDocument";

describe("documentKind", () => {
  it("knows the file types by their extension, whatever the case", () => {
    expect(documentKind("Bericht.PDF")).toBe("pdf");
    expect(documentKind("a.b.docx")).toBe("docx");
    expect(documentKind("seite.htm")).toBe("html");
    expect(documentKind("seite.mhtml")).toBe("mht");
    expect(documentKind("notizen.enex")).toBe("enex");
    expect(documentKind("liesmich.md")).toBe("markdown");
    expect(documentKind("tabelle.xlsx")).toBeNull();
    expect(documentKind("ohne-endung")).toBeNull();
    expect(DOCUMENT_ACCEPT.split(",")).toContain(".pdf");
  });

  it("names the content after the file without its extension", () => {
    expect(titleOf("Quartalsbericht 2026.pdf")).toBe("Quartalsbericht 2026");
    expect(titleOf("ohne-endung")).toBe("ohne-endung");
  });
});

describe("md5Hex", () => {
  it("matches the test values of RFC 1321", () => {
    const md5 = (text: string) => md5Hex(new TextEncoder().encode(text));
    expect(md5("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5("message digest")).toBe("f96b697d7cb7938d525a2f31aaf161d0");
    expect(md5("abcdefghijklmnopqrstuvwxyz")).toBe("c3fcd3d76192e4007dfb496cca67e13b");
    expect(md5("1234567890".repeat(8))).toBe("57edf4a22be3c955ac49da2e2107b67a");
  });
});

describe("textToHtml", () => {
  it("makes paragraphs at blank lines and keeps single line breaks", () => {
    expect(textToHtml("Eins\r\nzwei\n\n\nDrei <b>\n\n  ")).toBe(
      "<p>Eins<br>zwei</p>\n<p>Drei &lt;b&gt;</p>",
    );
  });
});
