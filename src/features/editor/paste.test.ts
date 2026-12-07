// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { isWordHtml, looksLikeMarkdown, normalizeWordHtml, tableFromTsv } from "./paste";

describe("paste helpers", () => {
  it("reads tab-separated cells only when every line has the same columns", () => {
    expect(tableFromTsv("a\tb\nc\td\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(tableFromTsv("a\tb\r\nc\td")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(tableFromTsv("a\tb\nc")).toBeNull();
    expect(tableFromTsv("nur Text")).toBeNull();
  });

  it("treats only clear block syntax on several lines as Markdown", () => {
    expect(looksLikeMarkdown("# Titel\nText")).toBe(true);
    expect(looksLikeMarkdown("- eins\n- zwei")).toBe(true);
    expect(looksLikeMarkdown("```\ncode\n```")).toBe(true);
    expect(looksLikeMarkdown("- nur eine Zeile")).toBe(false);
    expect(looksLikeMarkdown("Preis: 5 - 10 Euro\nDanke")).toBe(false);
    expect(looksLikeMarkdown("#hashtag\nText")).toBe(false);
  });

  it("recognises word processor HTML", () => {
    expect(isWordHtml("<p class=MsoNormal>x</p>")).toBe(true);
    expect(isWordHtml('<html xmlns:o="urn:schemas-microsoft-com:office:office">')).toBe(true);
    expect(isWordHtml("<p>Browser</p>")).toBe(false);
  });

  it("turns word processor list paragraphs into nested lists without typed bullets", () => {
    const html = `
      <p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·&nbsp;</span>A</p>
      <p class=MsoListParagraph style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>o&nbsp;</span>A1</p>
      <p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·&nbsp;</span>B</p>
      <p class=MsoNormal>Zwischen</p>
      <p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.&nbsp;</span>Eins</p>`;
    const result = new DOMParser().parseFromString(normalizeWordHtml(html), "text/html").body;
    const outline = (element: Element): string =>
      [...element.children]
        .map((child) =>
          child.tagName === "LI"
            ? `li(${child.firstChild?.textContent?.trim()}${child.querySelector("ul, ol") ? `:${outline(child.querySelector("ul, ol") as Element)}` : ""})`
            : child.tagName === "UL" || child.tagName === "OL"
              ? `${child.tagName.toLowerCase()}[${outline(child)}]`
              : `${child.tagName.toLowerCase()}(${child.textContent?.trim()})`,
        )
        .join(" ");
    expect(outline(result)).toBe("ul[li(A:li(A1)) li(B)] p(Zwischen) ol[li(Eins)]");
    expect(result.textContent).not.toContain("·");
  });
});
