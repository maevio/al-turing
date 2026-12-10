// @vitest-environment happy-dom
import { act, useRef } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEscapeInTopDialog } from "./useEscapeInTopDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Settings({ onClose, child }: { onClose: () => void; child: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEscapeInTopDialog(true, onClose, root);
  return (
    <>
      <div ref={root}>
        <section role="dialog" aria-modal="true">
          <button type="button">Einstellung</button>
          <input aria-label="Auswahl" />
        </section>
      </div>
      {child &&
        createPortal(
          <section role="dialog" aria-modal="true">
            <input aria-label="Kürzel" />
          </section>,
          document.body,
        )}
    </>
  );
}

const press = (target: EventTarget, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, ...init }));

describe("useEscapeInTopDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = vi.fn();
  const show = (child: boolean) =>
    act(() => root.render(<Settings onClose={onClose} child={child} />));
  const get = (selector: string) => document.querySelector(selector) as HTMLElement;
  beforeEach(() => {
    onClose.mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("closes the dialog the key was pressed in", () => {
    show(false);
    press(get("button"));
    expect(onClose).toHaveBeenCalledTimes(1);
    press(get("button"), { key: "Enter" });
    press(get("button"), { isComposing: true });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves it open for a dialog opened from it", () => {
    show(true);
    press(get('[aria-label="Kürzel"]'));
    // Without focus anywhere, the dialog on top is the one Escape is for.
    press(document.body);
    expect(onClose).not.toHaveBeenCalled();
    show(false);
    press(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("also when the dialog on top has closed on the key already", () => {
    // Registered before the hook's listener, this one runs first, as a dialog's own handling may.
    const closeFirst = () => act(() => root.render(<Settings onClose={onClose} child={false} />));
    window.addEventListener("keydown", closeFirst, true);
    try {
      show(true);
      press(get('[aria-label="Kürzel"]'));
    } finally {
      window.removeEventListener("keydown", closeFirst, true);
    }
    expect(document.querySelector('[aria-label="Kürzel"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves Escape to an open list of a select field", () => {
    show(false);
    const select = get('[aria-label="Auswahl"]');
    select.setAttribute("data-mantine-stop-propagation", "true");
    press(select);
    expect(onClose).not.toHaveBeenCalled();
  });
});
