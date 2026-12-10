// Code blocks (ED-12, D-134): the language a block stores colors its code (codeHighlighter.ts), and a
// picker at the block's top left changes it. The library's own picker stops working at a language it
// does not offer, while a block may hold any (typed after ```, or from an import); this one shows such
// a block as the entry its name belongs to, or as plain text, and keeps the stored name until another
// is picked.
import { createCodeBlockSpec } from "@blocknote/core";
import { type Language, translate } from "../../i18n/messages";
import "./CodeBlock.css";
import {
  CODE_LANGUAGES,
  type CodeLanguage,
  codeGrammar,
  codeLanguageKey,
  PLAIN_TEXT,
} from "./codeLanguages";
import { watchEditable } from "./pageLock";

/** The picker's texts, which the library's dictionary lacks; editorDictionary adds them (slashMenu.ts). */
export interface CodePickerTexts {
  label: string;
  plainText: string;
}

export const CODE_PICKER_TEXTS = "codeLanguagePicker";

export function codePickerTexts(language: Language): CodePickerTexts {
  return {
    label: translate(language, "codeBlock.language"),
    plainText: translate(language, "codeBlock.plainText"),
  };
}

function pickerTexts(dictionary: Record<string, unknown>): CodePickerTexts {
  const texts: unknown = dictionary[CODE_PICKER_TEXTS];
  if (typeof texts === "object" && texts !== null && "label" in texts && "plainText" in texts) {
    const { label, plainText } = texts;
    if (typeof label === "string" && typeof plainText === "string") return { label, plainText };
  }
  return codePickerTexts("de");
}

const choices = (plainText: string): [string, string][] => [
  [PLAIN_TEXT, plainText],
  ...Object.entries(CODE_LANGUAGES).map(
    ([key, language]: [string, CodeLanguage]): [string, string] => [key, language.name],
  ),
];

const base = createCodeBlockSpec({ defaultLanguage: PLAIN_TEXT });
const baseRender = base.implementation.render;
if (baseRender === undefined) throw new Error("The library's code block draws nothing.");

type Render = typeof baseRender;

const render: Render = function (block, editor) {
  const view = baseRender.call(this, block, editor);
  // Only a block on screen gets the picker; the same drawing serves copying and the read view.
  if (!("renderType" in this) || this.renderType !== "nodeView") return view;
  const texts = pickerTexts(editor.dictionary);
  const select = document.createElement("select");
  select.setAttribute("aria-label", texts.label);
  for (const [value, name] of choices(texts.plainText)) {
    const option = document.createElement("option");
    option.value = value;
    option.text = name;
    select.append(option);
  }
  select.value = codeLanguageKey(block.props.language);
  const choose = () => {
    if (!editor.isEditable || !editor.getBlock(block.id)) return;
    editor.updateBlock(block.id, { props: { language: select.value } });
    // The block is drawn anew with its new language; the caret goes back to the page.
    editor.focus();
  };
  select.addEventListener("change", choose);
  // Follows a page's protection being switched (ED-40) without the block being drawn anew.
  const stopWatching = watchEditable(editor, (editable) => {
    select.disabled = !editable;
  });
  const picker = document.createElement("div");
  picker.contentEditable = "false";
  picker.append(select);
  view.dom.prepend(picker);
  return {
    ...view,
    destroy: () => {
      select.removeEventListener("change", choose);
      stopWatching();
      view.destroy?.();
    },
  };
};

export const codeBlock: typeof base = {
  ...base,
  implementation: {
    ...base.implementation,
    meta: {
      ...base.implementation.meta,
      highlight: (block) => codeGrammar(block.props.language),
    },
    render,
  },
};
