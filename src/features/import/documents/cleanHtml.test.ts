// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { cleanHtml, dataUrlBlob, safeHref } from "./cleanHtml";

const keepNoPictures = { image: async () => null };

describe("cleanHtml", () => {
  it("keeps the page's structure and formatting and drops what could run or load", async () => {
    const html = [
      "<html><head><title>T</title><style>p{color:red}</style><script>x()</script></head><body>",
      '<h1 onclick="x()">Titel</h1><h5>Klein</h5>',
      '<p>Ein <b>fetter</b>, <i>kursiver</i>, <u>unterstrichener</u> und <del>gestrichener</del> Text mit <a href="javascript:x()">Trick</a> und <a href="https://example.org" target="_blank">Link</a>.</p>',
      "<iframe src='https://example.org'></iframe><form><button>Senden</button><textarea>x</textarea></form>",
      '<ol start="4"><li>Vier</li></ol><blockquote>Zitat</blockquote><pre><code>let a = 1;</code></pre>',
      "</body></html>",
    ].join("");
    expect(await cleanHtml(html, keepNoPictures)).toBe(
      [
        "<h1>Titel</h1><h3>Klein</h3>",
        "<p>Ein <strong>fetter</strong>, <em>kursiver</em>, <u>unterstrichener</u> und <s>gestrichener</s> Text mit Trick und " +
          '<a href="https://example.org">Link</a>.</p>',
        '<ol start="4"><li>Vier</li></ol><blockquote>Zitat</blockquote><pre><code>let a = 1;</code></pre>',
      ].join(""),
    );
  });

  it("turns CSS formatting and alignment into markup and containers into paragraphs", async () => {
    const html = [
      '<div style="text-align: center">Mitte</div>',
      '<div><div>Innen</div><p align="right">Rechts</p></div>',
      '<p><span style="font-weight: 700">fett</span> <span style="font-style: italic; text-decoration: underline">beides</span></p>',
    ].join("");
    expect(await cleanHtml(html, keepNoPictures)).toBe(
      [
        '<p style="text-align: center">Mitte</p>',
        "<p>Innen</p>",
        '<p style="text-align: right">Rechts</p>',
        "<p><strong>fett</strong> <em><u>beides</u></em></p>",
      ].join(""),
    );
  });

  it("keeps superscript and subscript, also when written as CSS (ED-19)", async () => {
    const html =
      '<p>x<sup>2</sup>, H<sub>2</sub>O, 10<span style="vertical-align: super">3</span> und ' +
      'CO<span style="vertical-align: sub">2</span></p>';
    expect(await cleanHtml(html, keepNoPictures)).toBe(
      "<p>x<sup>2</sup>, H<sub>2</sub>O, 10<sup>3</sup> und CO<sub>2</sub></p>",
    );
  });

  it("keeps tables with merged cells and task boxes", async () => {
    const html =
      '<table><thead><tr><th colspan="2">Kopf</th></tr></thead><tbody><tr><td>a</td><td></td></tr></tbody></table>' +
      '<ul><li><input type="checkbox" checked>Erledigt</li><li><input type="text">Offen</li></ul>';
    expect(await cleanHtml(html, keepNoPictures)).toBe(
      '<table><thead><tr><th colspan="2">Kopf</th></tr></thead><tbody><tr><td>a</td><td></td></tr></tbody></table>' +
        '<ul><li><input type="checkbox" checked>Erledigt</li><li>Offen</li></ul>',
    );
  });

  it("asks once per picture address and leaves out pictures it cannot keep", async () => {
    const asked: string[] = [];
    const html =
      '<p><img src="eins.png" width="320.4" alt="Eins &quot;A&quot;"><img src="eins.png"><img src="zwei.png"></p>';
    const result = await cleanHtml(html, {
      image: async (src) => {
        asked.push(src);
        return src === "eins.png" ? "attachment:abc" : null;
      },
    });
    expect(asked).toEqual(["eins.png", "zwei.png"]);
    expect(result).toBe(
      '<p><img src="attachment:abc" alt="Eins &quot;A&quot;" width="320"><img src="attachment:abc" alt=""></p>',
    );
  });

  it("passes on a failure to keep a picture instead of losing it quietly", async () => {
    const failure = new Error("disk full");
    await expect(
      cleanHtml('<img src="a.png">', {
        image: async () => {
          throw failure;
        },
      }),
    ).rejects.toBe(failure);
  });

  it("reads HTML from word processors like a paste from them", async () => {
    const html =
      '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">' +
      '<body><p class="MsoNormal">Absatz<o:p></o:p></p></body></html>';
    expect(await cleanHtml(html, keepNoPictures)).toContain("Absatz");
    expect(await cleanHtml(html, keepNoPictures)).not.toContain("o:p");
  });

  it("escapes text that looks like markup", async () => {
    expect(await cleanHtml("<p>a &lt;b&gt; &amp; c</p>", keepNoPictures)).toBe(
      "<p>a &lt;b&gt; &amp; c</p>",
    );
  });
});

describe("safeHref", () => {
  it("lets only web and mail addresses through", () => {
    expect(safeHref(" https://example.org ")).toBe("https://example.org");
    expect(safeHref("mailto:a@example.org")).toBe("mailto:a@example.org");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("file:///etc/passwd")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref(null)).toBeNull();
  });
});

describe("dataUrlBlob", () => {
  it("reads base64 and plain data addresses", async () => {
    const png = dataUrlBlob("data:image/png;base64,iVBO\nRw==");
    expect(png?.type).toBe("image/png");
    expect([...new Uint8Array((await png?.arrayBuffer()) ?? new ArrayBuffer(0))]).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
    expect(await dataUrlBlob("data:,Hallo%20Welt")?.text()).toBe("Hallo Welt");
    expect(dataUrlBlob("data:image/png;base64,***")).toBeNull();
    expect(dataUrlBlob("https://example.org/a.png")).toBeNull();
  });
});
