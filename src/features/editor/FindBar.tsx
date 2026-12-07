// Search in the page (SR-02, KB-04): a small bar at the top of the page. Typing marks every hit and
// shows the first one after the cursor; Enter or Cmd/Ctrl+G go on, with Shift back. Escape closes
// it and leaves the current hit selected in the text (BH-FOC-10).
import { ActionIcon, TextInput } from "@mantine/core";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useReducer, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { fold } from "../search/fold";
import classes from "./findInPage.module.css";
import { findAction } from "./findKeys";
import { findState, revealCurrent, selectCurrent, setFind } from "./findPlugin";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;

export function FindBar({
  editor,
  active,
  openAtStart = false,
}: {
  editor: Editor;
  active: boolean;
  /** Open from the start: Cmd/Ctrl+F was pressed before the editor was there (read view, D-88). */
  openAtStart?: boolean;
}) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(openAtStart);
  const [query, setQuery] = useState("");
  // The hits live in the editor; this re-reads them after a change.
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const input = useRef<HTMLInputElement>(null);
  // Where the focus was before the bar opened.
  const from = useRef<Element | null>(null);

  const search = (text: string) => {
    setFind(editor, { query: fold(text) });
    revealCurrent(editor);
    refresh();
  };

  const open = () => {
    if (opened) {
      input.current?.focus();
      input.current?.select();
      return;
    }
    from.current = document.activeElement;
    setOpened(true);
    // Coming back shows the last query's hits again.
    search(query);
  };

  const step = (by: number) => {
    const { matches, current } = findState(editor);
    if (matches.length === 0) return;
    setFind(editor, { current: current + by });
    revealCurrent(editor);
    refresh();
  };

  const close = (moveFocus: boolean) => {
    setOpened(false);
    if (moveFocus) {
      const back = from.current;
      if (selectCurrent(editor)) editor.focus();
      else if (back instanceof HTMLElement && back.isConnected && back !== document.body) {
        back.focus();
      } else editor.focus();
    }
    setFind(editor, { query: "" });
  };

  // The handler changes with every render; the listener stays and calls the newest one.
  const onShortcut = useRef<(event: globalThis.KeyboardEvent) => void>(() => {});
  onShortcut.current = (event) => {
    const action = findAction(event);
    // A dialog (like the global search) has the keyboard to itself.
    if (!action || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    event.preventDefault();
    if (action === "open" || !opened) open();
    else step(action === "next" ? 1 : -1);
  };
  useEffect(() => {
    // Hidden pages stay mounted (BH-UR-06); only the visible one may react.
    if (!active) return;
    const listener = (event: globalThis.KeyboardEvent) => onShortcut.current(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [active]);

  // Leaving the page closes the bar without moving the focus.
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!active) closeRef.current(false);
  }, [active]);

  // Typing in the page moves and adds hits.
  useEffect(() => (opened ? editor.onChange(refresh) : undefined), [opened, editor]);

  if (!opened) return null;
  const { matches, current } = findState(editor);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };
  return (
    <div className={classes.bar}>
      <div className={classes.panel}>
        <TextInput
          ref={input}
          // Focused as it appears, so no key typed right after Cmd/Ctrl+F lands in the page.
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          size="xs"
          aria-label={t("findInPage.label")}
          placeholder={t("findInPage.placeholder")}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            search(event.currentTarget.value);
          }}
          onKeyDown={onKeyDown}
        />
        <span className={classes.count} role="status">
          {query.trim() &&
            (matches.length > 0
              ? t("findInPage.count", { current: current + 1, total: matches.length })
              : t("findInPage.none"))}
        </span>
        <ActionIcon
          variant="subtle"
          aria-label={t("findInPage.previous")}
          disabled={matches.length === 0}
          onClick={() => step(-1)}
        >
          <ChevronUp size={16} />
        </ActionIcon>
        <ActionIcon
          variant="subtle"
          aria-label={t("findInPage.next")}
          disabled={matches.length === 0}
          onClick={() => step(1)}
        >
          <ChevronDown size={16} />
        </ActionIcon>
        <ActionIcon variant="subtle" aria-label={t("findInPage.close")} onClick={() => close(true)}>
          <X size={16} />
        </ActionIcon>
      </div>
    </div>
  );
}
