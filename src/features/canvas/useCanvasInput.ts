// What the page does before Excalidraw sees an input (D-81): clicking and typing makes a text
// container (BH-CV-01), double-clicking free space or a container opens one, files and text arrive
// as our own elements. Listening in the capture phase is the only way to come first.
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type RefObject, useEffect, useRef } from "react";
import type * as Y from "yjs";
import {
  activate,
  addContainer,
  elementAt,
  insertFiles,
  type Point,
  sceneCoords,
  viewCenter,
} from "./sceneActions";

/** A pointer moving less than this between press and release has clicked. */
const CLICK_DISTANCE = 4;

const isWritable = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, [contenteditable='true']") !== null;

const isSurface = (target: EventTarget | null) =>
  target instanceof HTMLCanvasElement && target.classList.contains("interactive");

const inContainer = (target: EventTarget | null) =>
  target instanceof Element && target.closest("[data-text-container]") !== null;

interface Options {
  surface: RefObject<HTMLElement | null>;
  api: RefObject<ExcalidrawImperativeAPI | null>;
  doc: Y.Doc;
  /** A protected page (ED-40): nothing is added, opened or dropped. */
  locked: boolean;
  /** Whether the container tool waits for a place. */
  placing: boolean;
  setPlacing: (placing: boolean) => void;
  startPlacing: () => void;
  onError: (error: unknown) => void;
}

export function useCanvasInput(options: Options): void {
  const current = useRef(options);
  current.current = options;

  useEffect(() => {
    const element = current.current.surface.current;
    if (!element) return;
    let pressed: { x: number; y: number } | null = null;
    let freeClick: Point | null = null;
    let pointer: Point | null = null;

    const pointerDown = (event: PointerEvent) => {
      pressed = isSurface(event.target) ? { x: event.clientX, y: event.clientY } : null;
      freeClick = null;
    };
    const pointerMove = (event: PointerEvent) => {
      const { api } = current.current;
      if (api.current) pointer = sceneCoords(api.current, event);
    };
    const pointerUp = (event: PointerEvent) => {
      const { api, doc, locked, placing, setPlacing } = current.current;
      if (!pressed || !api.current || locked) return;
      const moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y);
      pressed = null;
      if (moved >= CLICK_DISTANCE) return;
      const at = sceneCoords(api.current, event);
      if (placing) {
        setPlacing(false);
        addContainer(api.current, doc, at);
        return;
      }
      const free = api.current.getAppState().activeTool.type === "selection";
      if (free && !elementAt(api.current, at)) freeClick = at;
    };
    const doubleClick = (event: MouseEvent) => {
      const { api, doc, locked } = current.current;
      if (!api.current || !isSurface(event.target) || locked) return;
      if (api.current.getAppState().activeTool.type !== "selection") return;
      const at = sceneCoords(api.current, event);
      const hit = elementAt(api.current, at);
      // On a shape, Excalidraw's own double click stays: it writes on the shape.
      if (hit && hit.type !== "embeddable") return;
      event.stopPropagation();
      freeClick = null;
      if (hit) activate(api.current, hit);
      else addContainer(api.current, doc, at);
    };
    const keyDown = (event: KeyboardEvent) => {
      const { api, doc, locked, placing, setPlacing, startPlacing } = current.current;
      if (!api.current || locked || isWritable(event.target) || inContainer(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape" && placing) {
        setPlacing(false);
        return;
      }
      const [selected, ...others] = api.current
        .getSceneElements()
        .filter((one) => api.current?.getAppState().selectedElementIds[one.id]);
      if (event.key === "Enter" && selected?.type === "embeddable" && others.length === 0) {
        event.preventDefault();
        event.stopPropagation();
        activate(api.current, selected);
        return;
      }
      if (event.key.length !== 1 || event.key === " ") return;
      if (freeClick && !selected) {
        // The character goes into the new container, not into a shortcut of the canvas.
        event.preventDefault();
        event.stopPropagation();
        addContainer(api.current, doc, freeClick, event.key);
        freeClick = null;
      } else if (event.key === "t" || event.key === "T" || event.key === "8") {
        // Excalidraw's own text tool is replaced by the container.
        event.preventDefault();
        event.stopPropagation();
        startPlacing();
      }
    };
    const dragOver = (event: DragEvent) => {
      if (current.current.locked) return;
      if (event.dataTransfer?.types.includes("Files") && !inContainer(event.target)) {
        event.preventDefault();
      }
    };
    const drop = (event: DragEvent) => {
      const { api, doc, locked, onError } = current.current;
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!api.current || locked || files.length === 0 || inContainer(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      insertFiles(api.current, doc, files, sceneCoords(api.current, event)).catch(onError);
    };
    const paste = (event: ClipboardEvent) => {
      const { api, doc, locked, onError } = current.current;
      if (!api.current || locked || isWritable(event.target) || inContainer(event.target)) return;
      const place = pointer ?? viewCenter(api.current);
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        insertFiles(api.current, doc, files, place).catch(onError);
        return;
      }
      const text = event.clipboardData?.getData("text/plain");
      // Elements copied on a canvas stay Excalidraw's business.
      if (text?.trim() && !text.includes('"excalidraw/clipboard"')) {
        event.preventDefault();
        event.stopPropagation();
        addContainer(api.current, doc, place, text);
      }
    };

    const listeners: [string, EventListener][] = [
      ["pointerdown", pointerDown as EventListener],
      ["pointermove", pointerMove as EventListener],
      ["pointerup", pointerUp as EventListener],
      ["dblclick", doubleClick as EventListener],
      ["keydown", keyDown as EventListener],
      ["dragover", dragOver as EventListener],
      ["drop", drop as EventListener],
      ["paste", paste as EventListener],
    ];
    for (const [name, listener] of listeners) element.addEventListener(name, listener, true);
    return () => {
      for (const [name, listener] of listeners) element.removeEventListener(name, listener, true);
    };
  }, []);
}
