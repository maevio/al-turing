// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { TextMark } from "../../core/ipc";
import { fromElement, normalizeMarks, renderInto, sameMarks } from "./richText";

const mark = (style: TextMark["style"], start: number, end: number): TextMark => ({
  style,
  start,
  end,
});

describe("formatted text (DB-04)", () => {
  it("comes back out of a field the way it went in", () => {
    const field = document.createElement("span");
    const marks = [mark("bold", 0, 3), mark("italic", 2, 6), mark("strike", 8, 10)];
    renderInto(field, "Ein 🍎 ist süß", marks);
    expect(field.textContent).toBe("Ein 🍎 ist süß");
    const back = fromElement(field);
    expect(back.text).toBe("Ein 🍎 ist süß");
    expect(sameMarks(back.marks, marks)).toBe(true);
  });

  it("reads the ways browsers write formatting", () => {
    const field = document.createElement("span");
    const bold = document.createElement("b");
    bold.textContent = "fett";
    const styled = document.createElement("span");
    styled.style.fontStyle = "italic";
    styled.textContent = "schräg";
    const word = document.createElement("span");
    word.style.textDecorationLine = "line-through";
    word.textContent = "weg";
    field.append(bold, " ", styled, word, document.createElement("br"));
    expect(fromElement(field)).toEqual({
      text: "fett schrägweg",
      marks: [mark("bold", 0, 4), mark("italic", 5, 11), mark("strike", 11, 14)],
    });
  });

  it("joins stretches that touch and drops empty ones", () => {
    expect(normalizeMarks([mark("bold", 3, 5), mark("bold", 0, 3), mark("italic", 2, 2)])).toEqual([
      mark("bold", 0, 5),
    ]);
    expect(sameMarks([mark("bold", 0, 2), mark("bold", 2, 4)], [mark("bold", 0, 4)])).toBe(true);
    expect(sameMarks([mark("bold", 0, 2)], [mark("italic", 0, 2)])).toBe(false);
  });

  it("builds no markup from what the text says", () => {
    const field = document.createElement("span");
    renderInto(field, "<img src=x onerror=alert(1)>", [mark("bold", 0, 4)]);
    expect(field.querySelector("img")).toBeNull();
    expect(field.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});
