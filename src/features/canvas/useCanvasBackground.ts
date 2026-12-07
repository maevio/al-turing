// Paints the background of a canvas (D-110) on the element behind Excalidraw's scene and keeps it
// in step with the document and with scrolling and zooming.
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import { type Background, patternStyle, type View, watchBackground } from "./canvasBackground";

export function useCanvasBackground(doc: Y.Doc, target: RefObject<HTMLElement | null>) {
  const [background, setBackground] = useState<Background | null>(null);
  const view = useRef<View>({ scrollX: 0, scrollY: 0, zoom: 1 });
  // Called on every scroll and zoom: it sets the style directly instead of rendering again.
  const paint = useCallback(() => {
    const element = target.current;
    if (!element || !background) return;
    Object.assign(element.style, patternStyle(background, view.current));
    element.dataset.background = background.pattern;
  }, [background, target]);
  useEffect(() => watchBackground(doc, setBackground), [doc]);
  useEffect(paint, [paint]);
  const noticeView = useCallback(
    (scrollX: number, scrollY: number, zoom: number) => {
      view.current = { scrollX, scrollY, zoom };
      paint();
    },
    [paint],
  );
  return { background, noticeView };
}
