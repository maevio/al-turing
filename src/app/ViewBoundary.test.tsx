// @vitest-environment happy-dom
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n/I18nProvider";
import { ViewBoundary } from "./ViewBoundary";

// React reports caught render errors on the console; the boundary logs once more on purpose.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let broken = true;
function Flaky() {
  if (broken) throw new Error("kaputt");
  return <p>Ansicht da</p>;
}

describe("ViewBoundary", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("keeps a failing view to itself and lets it try again", () => {
    broken = true;
    act(() =>
      root.render(
        <MantineProvider>
          <I18nProvider initial="de">
            <p>Seitenleiste</p>
            <ViewBoundary>
              <Flaky />
            </ViewBoundary>
          </I18nProvider>
        </MantineProvider>,
      ),
    );
    expect(container.textContent).toContain("Seitenleiste");
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Diese Ansicht konnte nicht angezeigt werden");
    expect(alert?.textContent).toContain("Fehler: kaputt");
    expect(console.error).toHaveBeenCalledWith("view failed", expect.any(Error), expect.anything());

    broken = false;
    const retry = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Erneut versuchen",
    );
    act(() => retry?.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Ansicht da");
  });
});
