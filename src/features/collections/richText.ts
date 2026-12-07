// Formatted text between the page and the core: what a field shows from the text and its stretches of
// each style, and what comes back out of it. Nodes are built one by one, never from HTML strings.
import type { TextMark } from "../../core/ipc";

type Style = TextMark["style"];

const STYLES: readonly Style[] = ["bold", "italic", "strike"];
const TAGS: Record<Style, string> = { bold: "STRONG", italic: "EM", strike: "S" };

/** Which styles an element gives its text; browsers write bold in more than one way. */
function stylesOf(element: HTMLElement): Style[] {
  const found: Style[] = [];
  const { fontWeight, fontStyle, textDecorationLine, textDecoration } = element.style;
  const line = `${textDecorationLine} ${textDecoration}`;
  if (
    ["B", "STRONG"].includes(element.tagName) ||
    fontWeight === "bold" ||
    Number(fontWeight) >= 600
  ) {
    found.push("bold");
  }
  if (["I", "EM"].includes(element.tagName) || fontStyle === "italic") found.push("italic");
  if (["S", "STRIKE", "DEL"].includes(element.tagName) || line.includes("line-through")) {
    found.push("strike");
  }
  return found;
}

/** In order, for each style: stretches that do not touch. */
export function normalizeMarks(marks: TextMark[]): TextMark[] {
  const merged: TextMark[] = [];
  for (const style of STYLES) {
    const own = marks
      .filter((mark) => mark.style === style && mark.end > mark.start)
      .sort((a, b) => a.start - b.start);
    for (const mark of own) {
      const last = merged.at(-1);
      if (last && last.style === style && last.end >= mark.start) {
        last.end = Math.max(last.end, mark.end);
      } else {
        merged.push({ ...mark });
      }
    }
  }
  return merged;
}

export function sameMarks(a: TextMark[], b: TextMark[]): boolean {
  return JSON.stringify(normalizeMarks(a)) === JSON.stringify(normalizeMarks(b));
}

/** The text and its stretches, as they are in a field now. */
export function fromElement(root: HTMLElement): { text: string; marks: TextMark[] } {
  let text = "";
  const marks: TextMark[] = [];
  const walk = (node: Node, active: Style[]) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const part = (node.textContent ?? "").replace(/\u00a0/g, " ");
      for (const style of active) {
        marks.push({ style, start: text.length, end: text.length + part.length });
      }
      text += part;
      return;
    }
    if (!(node instanceof HTMLElement) || node.tagName === "BR") return;
    const styles = node === root ? active : [...new Set([...active, ...stylesOf(node)])];
    for (const child of node.childNodes) walk(child, styles);
  };
  walk(root, []);
  return { text, marks: normalizeMarks(marks) };
}

/** Shows a text with its stretches in a field. */
export function renderInto(root: HTMLElement, text: string, marks: TextMark[]): void {
  const cuts = new Set([0, text.length]);
  for (const mark of marks) {
    cuts.add(Math.min(mark.start, text.length));
    cuts.add(Math.min(mark.end, text.length));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const parts: Node[] = [];
  for (const [at, start] of points.entries()) {
    const end = points[at + 1];
    if (end === undefined || end <= start) continue;
    let node: Node = document.createTextNode(text.slice(start, end));
    for (const style of STYLES) {
      if (marks.some((mark) => mark.style === style && mark.start <= start && mark.end >= end)) {
        const wrapper = document.createElement(TAGS[style]);
        wrapper.append(node);
        node = wrapper;
      }
    }
    parts.push(node);
  }
  root.replaceChildren(...parts);
}
