// The library's formatting toolbar with superscript and subscript after its text styles (ED-19).
// Text is either raised or lowered, so turning one on takes the other away.
import {
  FormattingToolbar,
  type FormattingToolbarProps,
  getFormattingToolbarItems,
  useBlockNoteEditor,
  useComponentsContext,
  useEditorState,
} from "@blocknote/react";
import { Subscript, Superscript } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;
type Script = "superscript" | "subscript";

const OTHER: Record<Script, Script> = { superscript: "subscript", subscript: "superscript" };
const ICONS = { superscript: Superscript, subscript: Subscript } as const;

/** Raises or lowers the selected text, or the text typed next. */
export function toggleScript(
  editor: Pick<Editor, "addStyles" | "removeStyles">,
  script: Script,
  active: boolean,
) {
  if (active) {
    editor.removeStyles({ [script]: true });
    return;
  }
  editor.removeStyles({ [OTHER[script]]: true });
  editor.addStyles({ [script]: true });
}

function ScriptButton({ script }: { script: Script }) {
  const { t } = useI18n();
  const Components = useComponentsContext();
  const editor = useBlockNoteEditor() as Editor;
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      // Like the library's own style buttons: not on a protected page, only where there is text.
      const blocks = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
      if (!editor.isEditable || !blocks.some((block) => block.content !== undefined)) {
        return undefined;
      }
      return { active: script in editor.getActiveStyles() };
    },
  });
  if (!Components || state === undefined) return null;
  const label = t(`editor.${script}`);
  const Icon = ICONS[script];
  return (
    <Components.FormattingToolbar.Button
      className="bn-button"
      data-test={script}
      onClick={() => {
        editor.focus();
        toggleScript(editor, script, state.active);
      }}
      isSelected={state.active}
      label={label}
      mainTooltip={label}
      icon={<Icon size={16} />}
    />
  );
}

export function OwnFormattingToolbar(props: FormattingToolbarProps) {
  const items = getFormattingToolbarItems(props.blockTypeSelectItems);
  const strike = items.findIndex((item) => item.key === "strikeStyleButton");
  items.splice(
    strike >= 0 ? strike + 1 : items.length,
    0,
    <ScriptButton key="superscriptButton" script="superscript" />,
    <ScriptButton key="subscriptButton" script="subscript" />,
  );
  return <FormattingToolbar {...props}>{items}</FormattingToolbar>;
}
