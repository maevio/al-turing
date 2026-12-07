// A text container on the canvas (CV-02, D-77, D-81): the editor only while one works in it, otherwise
// its text. It keeps keys and the wheel to itself, and its element grows with what is in it.
import { Loader } from "@mantine/core";
import { lazy, Suspense, useEffect, useRef } from "react";
import type * as Y from "yjs";
import classes from "./canvas.module.css";
import { containerFragment } from "./containerContent";
import { StaticContainer } from "./StaticContainer";

const BlockEditor = lazy(() =>
  import("../editor/BlockEditor").then((module) => ({ default: module.BlockEditor })),
);

/** The editor's menu for inserting blocks and links. */
const MENU = ".bn-suggestion-menu";

interface Props {
  doc: Y.Doc;
  pageId: string;
  elementId: string;
  width: number;
  height: number;
  /** One works in this container. */
  active: boolean;
  /** The canvas page is on screen; a hidden page stays mounted (BH-UR-06). */
  pageActive: boolean;
  /** The height of its content, when it changed by working in it or by a new size. */
  onHeight: (height: number) => void;
  onLeave: () => void;
}

export function TextContainer({
  doc,
  pageId,
  elementId,
  width,
  height,
  active,
  pageActive,
  onHeight,
  onLeave,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onHeight, onLeave, active, width });
  handlers.current = { onHeight, onLeave, active, width };
  const measuredWidth = useRef(width);

  // Otherwise the canvas takes the space bar and its shortcuts, and scrolls instead of the container.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const stop = (event: Event) => event.stopPropagation();
    // Before the editor, which takes every Escape: an open menu closes first, then the container.
    const leave = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector(MENU)) handlers.current.onLeave();
    };
    element.addEventListener("keydown", leave, true);
    for (const name of ["keydown", "keyup", "wheel"]) element.addEventListener(name, stop);
    return () => {
      element.removeEventListener("keydown", leave, true);
      for (const name of ["keydown", "keyup", "wheel"]) element.removeEventListener(name, stop);
    };
  }, []);

  useEffect(() => {
    const element = content.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const height = Math.ceil(entry?.contentRect.height ?? 0);
      // Not while hidden, and not just for being looked at: opening a page writes nothing.
      const resized = handlers.current.width !== measuredWidth.current;
      if (height > 0 && (handlers.current.active || resized)) {
        measuredWidth.current = handlers.current.width;
        handlers.current.onHeight(height);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Dragged shorter than its text, it would hide the rest: the height belongs to the content (BH-CV-02).
  const knownHeight = useRef(height);
  useEffect(() => {
    if (height === knownHeight.current) return;
    knownHeight.current = height;
    const measured = content.current?.offsetHeight ?? 0;
    if (measured > 0 && Math.abs(measured - height) >= 1) handlers.current.onHeight(measured);
  }, [height]);

  const fragment = containerFragment(doc, elementId);
  const shown = <StaticContainer fragment={fragment} />;
  return (
    <div ref={box} className={classes.container} data-text-container>
      <div ref={content}>
        {active ? (
          <Suspense
            fallback={
              <>
                {shown}
                <Loader size="xs" />
              </>
            }
          >
            <BlockEditor doc={doc} pageId={pageId} active={pageActive} embedded={{ fragment }} />
          </Suspense>
        ) : (
          shown
        )}
      </div>
    </div>
  );
}
