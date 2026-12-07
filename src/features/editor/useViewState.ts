// Restores cursor and scroll position when a page opens and keeps them up to date (BH-FOC-07).
import { type RefObject, useEffect, useRef } from "react";
import type { schema } from "./schema";
import { cursorOf, loadViewState, restoreCursor, saveViewState } from "./viewState";

type Editor = typeof schema.BlockNoteEditor;

const SAVE_DELAY_MS = 300;

/** A place in the page to start at: a block, a position in its text, and where it stood on screen. */
export interface StartAt {
  blockId: string;
  offset: number;
  /** Distance of the block's top from the window's top, in pixels. */
  top: number;
}

export function useViewState(
  editor: Editor,
  pageId: string,
  area: RefObject<HTMLElement | null>,
  active: boolean,
  startAt?: StartAt,
): void {
  // Taken once, when the editor first shows: later visits restore the remembered place as usual.
  const start = useRef(startAt);
  useEffect(() => {
    // A hidden page keeps its state; it is restored when the page becomes visible again. A start
    // point asked for before the page was hidden is out of date by then.
    if (!active) {
      start.current = undefined;
      return;
    }
    const scroller = area.current?.closest<HTMLElement>("[data-scroll-container]") ?? null;
    const asked = start.current;
    start.current = undefined;
    const saved = asked ? null : loadViewState(pageId);
    // Read from scroll events, not when the page closes: by then its content is already gone
    // and the browser has reset the position.
    let scrollTop = saved?.scrollTop ?? 0;
    const cursor = asked ?? saved;
    if (cursor) restoreCursor(editor, cursor);
    // Wait for the page to be laid out before scrolling; a page seen for the first time opens at
    // the top.
    requestAnimationFrame(() => {
      if (!scroller) return;
      if (!asked) {
        scroller.scrollTop = scrollTop;
        return;
      }
      // The clicked block stays where it was on screen, and typing goes on from the click.
      const block = area.current?.querySelector(
        `.bn-block-outer[data-id="${CSS.escape(asked.blockId)}"]`,
      );
      if (block) scroller.scrollTop += block.getBoundingClientRect().top - asked.top;
      scrollTop = scroller.scrollTop;
      editor.focus();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      const cursor = cursorOf(editor);
      if (cursor) saveViewState(pageId, { ...cursor, scrollTop });
    };
    const saveSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_DELAY_MS);
    };
    const onScroll = () => {
      scrollTop = scroller?.scrollTop ?? 0;
      saveSoon();
    };
    const stopSelection = editor.onSelectionChange(saveSoon);
    scroller?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      save();
      stopSelection();
      scroller?.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
    };
  }, [editor, pageId, area, active]);
}
