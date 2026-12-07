import { type Node as ProseMirrorNode, Schema } from "prosemirror-model";
import { EditorState, type Transaction } from "prosemirror-state";
import type { DecorationSet } from "prosemirror-view";
import { describe, expect, it } from "vitest";
import { codeSpellcheckDecorations, updateCodeSpellcheck } from "./codeSpellcheck";

// A small schema with the same node name as the editor's code block; the rest does not matter here.
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    codeBlock: { group: "block", content: "text*", code: true },
    text: {},
  },
});

const paragraph = (text: string) => schema.node("paragraph", null, text ? schema.text(text) : []);
const code = (text: string) => schema.node("codeBlock", null, text ? schema.text(text) : []);

const spans = (set: DecorationSet) =>
  set
    .find()
    .map((decoration) => `${decoration.from}-${decoration.to}`)
    .sort();

/** Code blocks of a document as from-to, the way a full look at the document finds them. */
const expected = (doc: ProseMirrorNode) => spans(codeSpellcheckDecorations(doc));

function seeded(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % below;
  };
}

/** One change somewhere: typing, deleting, turning blocks into code and back, inserting blocks. */
function randomChange(state: EditorState, next: (below: number) => number): Transaction {
  const tr = state.tr;
  const blocks: Array<{ node: ProseMirrorNode; position: number }> = [];
  state.doc.forEach((node, position) => {
    blocks.push({ node, position });
  });
  const pick = blocks[next(blocks.length)];
  if (!pick) return tr;
  const inside = pick.position + 1 + next(pick.node.content.size + 1);
  switch (next(6)) {
    case 0:
      return tr.insertText("ab", inside);
    case 1:
      return pick.node.content.size > 0
        ? tr.delete(pick.position + 1, pick.position + 1 + Math.min(2, pick.node.content.size))
        : tr.insertText("x", inside);
    case 2:
      return tr.setNodeMarkup(
        pick.position,
        pick.node.type === schema.nodes.codeBlock ? schema.nodes.paragraph : schema.nodes.codeBlock,
      );
    case 3:
      return tr.insert(pick.position + pick.node.nodeSize, next(2) ? code("c") : paragraph("p"));
    case 4:
      return blocks.length > 1 ? tr.delete(pick.position, pick.position + pick.node.nodeSize) : tr;
    default:
      return tr.split(inside);
  }
}

describe("code blocks never check spelling (ED-36)", () => {
  it("marks every code block of a loaded page and nothing else", () => {
    const doc = schema.node("doc", null, [paragraph("Text"), code("let a = 1;"), code("")]);
    const found = codeSpellcheckDecorations(doc).find();
    expect(found).toHaveLength(2);
    for (const decoration of found) {
      expect(doc.nodeAt(decoration.from)?.type.name).toBe("codeBlock");
    }
  });

  it("keeps the marks right through many small changes, as a full look would find them", () => {
    const next = seeded(7);
    let state = EditorState.create({
      doc: schema.node("doc", null, [paragraph("Eins"), code("x = 1"), paragraph("Zwei")]),
    });
    let set = codeSpellcheckDecorations(state.doc);
    for (let step = 0; step < 400; step++) {
      const tr = randomChange(state, next);
      set = updateCodeSpellcheck(set, tr);
      state = state.apply(tr);
      expect(spans(set), `after change ${step}`).toEqual(expected(state.doc));
    }
  });

  it("leaves the marks alone when only the selection moves", () => {
    const state = EditorState.create({
      doc: schema.node("doc", null, [paragraph("Eins"), code("x")]),
    });
    const set = codeSpellcheckDecorations(state.doc);
    expect(updateCodeSpellcheck(set, state.tr.setMeta("any", true))).toBe(set);
  });
});
