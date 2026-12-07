// Spelling is never checked inside code (ED-36): code is full of words no dictionary knows. A node
// decoration puts the attribute on each code block, so the rest of the page follows the setting of
// this device (D-134) and the document itself stays untouched.
import { createExtension } from "@blocknote/core";
import type { Node as ProseMirrorNode } from "prosemirror-model";
import { Plugin, PluginKey, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

const CODE_BLOCK = "codeBlock";
const NO_SPELLCHECK = { spellcheck: "false" };
const codeSpellcheckKey = new PluginKey<DecorationSet>("codeSpellcheck");

function codeBlocksBetween(doc: ProseMirrorNode, from: number, to: number): Decoration[] {
  const found: Decoration[] = [];
  doc.nodesBetween(from, to, (node, position) => {
    if (node.type.name !== CODE_BLOCK) return true;
    found.push(Decoration.node(position, position + node.nodeSize, NO_SPELLCHECK));
    return false;
  });
  return found;
}

/** The decorations for a whole document, e.g. when it is loaded. */
export function codeSpellcheckDecorations(doc: ProseMirrorNode): DecorationSet {
  return DecorationSet.create(doc, codeBlocksBetween(doc, 0, doc.content.size));
}

/** Where a transaction changed the document, in positions of the new document. */
function changedRanges(tr: Transaction): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  tr.mapping.maps.forEach((stepMap, index) => {
    const rest = tr.mapping.slice(index + 1);
    stepMap.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      ranges.push([rest.map(newStart, -1), rest.map(newEnd, 1)]);
    });
  });
  return ranges;
}

/**
 * Only the stretches a change touched are looked at again, so typing on a long page stays fast. The
 * decorations that touch a stretch go, and the code blocks that touch it get theirs anew: `find`
 * counts what starts or ends right at the edges, so the search for blocks reaches one position past
 * each edge to cover exactly the same blocks.
 */
export function updateCodeSpellcheck(previous: DecorationSet, tr: Transaction): DecorationSet {
  if (!tr.docChanged) return previous;
  const doc = tr.doc;
  let next = previous.map(tr.mapping, doc);
  for (const [start, end] of changedRanges(tr)) {
    const from = Math.max(0, start - 1);
    const to = Math.min(doc.content.size, end + 1);
    next = next.remove(next.find(start, end)).add(doc, codeBlocksBetween(doc, from, to));
  }
  return next;
}

export const CodeSpellcheckExtension = createExtension(() => ({
  key: "codeSpellcheck",
  prosemirrorPlugins: [
    new Plugin({
      key: codeSpellcheckKey,
      state: {
        init: (_config, state) => codeSpellcheckDecorations(state.doc),
        apply: (tr, previous) => updateCodeSpellcheck(previous, tr),
      },
      props: {
        decorations: (state) => codeSpellcheckKey.getState(state) ?? DecorationSet.empty,
      },
    }),
  ],
}));
