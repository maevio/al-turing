// A short text with formatting (DB-04): Cmd/Ctrl+B, +I and +Shift+X (or +Shift+S), like in the editor.
// One line, plain when pasting; what it stores are the text and the stretches of each style (D-75).
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { TextMark } from "../../core/ipc";
import { historyAction } from "../editor/historyKeys";
import classes from "./collections.module.css";
import { fromElement, renderInto, sameMarks } from "./richText";

// The keys of the editor (src/ui/shortcutCatalog.ts); strikethrough is the one with Shift.
const COMMANDS: Record<string, { command: string; shift: boolean }> = {
  b: { command: "bold", shift: false },
  i: { command: "italic", shift: false },
  x: { command: "strikeThrough", shift: true },
  s: { command: "strikeThrough", shift: true },
};

interface Props {
  text: string;
  marks: TextMark[];
  label: string;
  onCommit: (text: string, marks: TextMark[]) => Promise<void>;
}

export function RichTextField({ text, marks, label, onCommit }: Props) {
  const field = useRef<HTMLSpanElement>(null);
  const [dirty, setDirty] = useState(false);

  // What is stored shows, unless someone is typing here. If it shows already, the field is left
  // alone: writing it anew would throw the caret to the start.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `marks` compares by content below.
  useEffect(() => {
    if (!field.current || dirty) return;
    const shown = fromElement(field.current);
    if (shown.text !== text || !sameMarks(shown.marks, marks)) {
      renderInto(field.current, text, marks);
    }
  }, [text, JSON.stringify(marks), dirty]);

  const changed = () => {
    if (!field.current) return false;
    const current = fromElement(field.current);
    return current.text !== text || !sameMarks(current.marks, marks);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    if (historyAction(event.nativeEvent) === "undo" && dirty) {
      // Back to what is stored; WebKit's own undo reverts more than the typing (historyKeys.ts).
      event.preventDefault();
      setDirty(false);
      if (field.current) renderInto(field.current, text, marks);
      return;
    }
    const wanted = COMMANDS[event.key.toLowerCase()];
    if (wanted?.shift === event.shiftKey && (event.metaKey || event.ctrlKey) && !event.altKey) {
      event.preventDefault();
      document.execCommand(wanted.command);
      setDirty(changed());
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLSpanElement>) => {
    event.preventDefault();
    const plain = event.clipboardData.getData("text/plain").replace(/\s*\n\s*/g, " ");
    document.execCommand("insertText", false, plain);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: an input cannot hold formatted text.
    <span
      ref={field}
      role="textbox"
      tabIndex={0}
      contentEditable
      suppressContentEditableWarning
      aria-label={label}
      aria-multiline={false}
      data-dirty={dirty}
      className={`${classes.cellInput} ${classes.richText}`}
      onInput={() => setDirty(changed())}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onBlur={() => {
        if (!field.current || !changed()) {
          setDirty(false);
          return;
        }
        const current = fromElement(field.current);
        void onCommit(current.text, current.marks).finally(() => setDirty(false));
      }}
    />
  );
}
