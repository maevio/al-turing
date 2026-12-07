// Insert menu (ED-26). The library's German texts put the toggle headings into two differently
// named groups, listed after everything else; we file them under the headings and keep every
// group in one piece, so the menu reads as one tidy list. The editor's texts also carry those of
// the code block's language picker, which the library's dictionary lacks (CodeBlock.ts).
import type { BlockNoteEditor } from "@blocknote/core";
import { de, en } from "@blocknote/core/locales";
import type { Language } from "../../i18n/messages";
import { CODE_PICKER_TEXTS, codePickerTexts } from "./CodeBlock";

type Dictionary = BlockNoteEditor["dictionary"];

export function editorDictionary(language: Language): Dictionary {
  const base = language === "de" ? de : en;
  const menu = base.slash_menu;
  const group = menu.heading.group;
  return {
    ...base,
    slash_menu: {
      ...menu,
      toggle_heading: { ...menu.toggle_heading, group },
      toggle_heading_2: { ...menu.toggle_heading_2, group },
      toggle_heading_3: { ...menu.toggle_heading_3, group },
    },
    [CODE_PICKER_TEXTS]: codePickerTexts(language),
  };
}

/** Stable regrouping: each group stays where it first appears and collects all of its items. */
export function groupedItems<T extends { group?: string }>(items: readonly T[]): T[] {
  const groups = [...new Set(items.map((item) => item.group))];
  return groups.flatMap((group) => items.filter((item) => item.group === group));
}
