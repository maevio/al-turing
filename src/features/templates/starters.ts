// Starter templates (TPL-07, docs/TEMPLATES.md §8): examples that come with the app – task list, daily
// note, meeting, reading list. Added on request in the overview, they become ordinary templates in
// the language of the interface, to be changed like any other. Their blocks are written the way the
// editor stores them (block group, block containers with ids), without an editor.
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import type { MessageKey } from "../../i18n/messages";

export type StarterBlockType =
  | "heading"
  | "paragraph"
  | "checkListItem"
  | "bulletListItem"
  | "numberedListItem";

interface StarterBlock {
  type: StarterBlockType;
  /** The text of the block; null for an empty one to be filled in. */
  text: MessageKey | null;
}

export interface Starter {
  id: "tasks" | "daily" | "meeting" | "reading";
  /** The name in the menu. */
  name: MessageKey;
  /** The title of the template (may hold placeholders). */
  title: MessageKey;
  blocks: StarterBlock[];
}

const heading = (text: MessageKey): StarterBlock => ({ type: "heading", text });
const paragraph = (text: MessageKey | null = null): StarterBlock => ({ type: "paragraph", text });
const task = (text: MessageKey | null = null): StarterBlock => ({ type: "checkListItem", text });
const bullet = (text: MessageKey | null = null): StarterBlock => ({ type: "bulletListItem", text });
const numbered = (): StarterBlock => ({ type: "numberedListItem", text: null });

export const STARTERS: Starter[] = [
  {
    id: "tasks",
    name: "starters.tasks",
    title: "starters.tasks.title",
    blocks: [
      heading("starters.tasks.today"),
      task("starters.tasks.first"),
      task(),
      heading("starters.tasks.week"),
      task(),
      heading("starters.tasks.someday"),
      bullet(),
    ],
  },
  {
    id: "daily",
    name: "starters.daily",
    title: "daily.defaultTitle",
    blocks: [
      heading("starters.daily.focus"),
      task("starters.daily.first"),
      heading("starters.notes"),
      paragraph(),
      heading("starters.daily.review"),
      bullet("starters.daily.good"),
      bullet("starters.daily.learned"),
    ],
  },
  {
    id: "meeting",
    name: "starters.meeting",
    title: "starters.meeting.title",
    blocks: [
      paragraph("starters.meeting.when"),
      heading("starters.meeting.people"),
      bullet(),
      heading("starters.meeting.agenda"),
      numbered(),
      heading("starters.notes"),
      paragraph(),
      heading("starters.meeting.decisions"),
      bullet(),
      heading("starters.meeting.tasks"),
      task(),
    ],
  },
  {
    id: "reading",
    name: "starters.reading",
    title: "starters.reading.title",
    blocks: [
      paragraph("starters.reading.intro"),
      heading("starters.reading.now"),
      bullet(),
      heading("starters.reading.next"),
      task(),
      heading("starters.reading.done"),
      bullet(),
    ],
  },
];

/** A block with its text in the language of the interface. */
export interface WrittenBlock {
  type: StarterBlockType;
  text: string;
}

/** Title and blocks of a starter in the language of the interface; placeholders stay as they are. */
export function starterContent(
  starter: Starter,
  text: (key: MessageKey) => string,
): { title: string; blocks: WrittenBlock[] } {
  return {
    title: text(starter.title),
    blocks: starter.blocks.map((block) => ({
      type: block.type,
      text: block.text ? text(block.text) : "",
    })),
  };
}

/** Writes blocks into an empty page document, each with a new id. */
export function writeBlocks(doc: Y.Doc, blocks: WrittenBlock[]): void {
  doc.transact(() => {
    const group = new Y.XmlElement("blockGroup");
    group.insert(
      0,
      blocks.map((block) => {
        const container = new Y.XmlElement("blockContainer");
        container.setAttribute("id", crypto.randomUUID());
        // Attributes as the editor keeps them: the level as a number, the check mark as a boolean.
        const content = new Y.XmlElement<{ level: number; checked: boolean }>(block.type);
        if (block.type === "heading") content.setAttribute("level", 2);
        if (block.type === "checkListItem") content.setAttribute("checked", false);
        if (block.text) content.insert(0, [new Y.XmlText(block.text)]);
        // The types of yjs expect children with text attributes only; the values above are what is stored.
        container.insert(0, [content as unknown as Y.XmlElement]);
        return container;
      }),
    );
    doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group]);
  });
}
