import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sidebarWidthPx } from "../../ui/tokens";
import { onSidebarCommand, runSidebarCommand, type SidebarCommand } from "./sidebarCommands";
import {
  clampSidebarWidth,
  resetSidebarLayout,
  setSidebarHidden,
  setSidebarWidth,
  toggleSidebar,
} from "./sidebarLayout";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("sidebar layout", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSidebarLayout();
  });

  it("keeps the width between its limits", () => {
    expect(clampSidebarWidth(10)).toBe(sidebarWidthPx.min);
    expect(clampSidebarWidth(9999)).toBe(sidebarWidthPx.max);
    expect(clampSidebarWidth(300.4)).toBe(300);
  });

  it("remembers hiding and width on this device", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    toggleSidebar();
    setSidebarWidth(5000);
    expect(storage.values.get("ui.sidebar.hidden")).toBe("1");
    expect(storage.values.get("ui.sidebar.width")).toBe(String(sidebarWidthPx.max));
    setSidebarHidden(false);
    expect(storage.values.get("ui.sidebar.hidden")).toBe("0");
  });

  it("reads a broken stored width as the usual one", () => {
    const storage = memoryStorage({ "ui.sidebar.width": "abc", "ui.sidebar.hidden": "1" });
    vi.stubGlobal("localStorage", storage);
    // Hiding again changes nothing: the stored state is already hidden.
    setSidebarHidden(true);
    expect(storage.values.get("ui.sidebar.width")).toBe("abc");
    setSidebarHidden(false);
    expect(storage.values.get("ui.sidebar.width")).toBe(String(sidebarWidthPx.initial));
  });
});

describe("sidebar commands", () => {
  beforeEach(() => vi.stubGlobal("window", new EventTarget()));
  afterEach(() => vi.unstubAllGlobals());

  it("delivers commands until the listener stops", () => {
    const heard: SidebarCommand[] = [];
    const stop = onSidebarCommand((command) => heard.push(command));
    runSidebarCommand("newPage");
    runSidebarCommand("trash");
    stop();
    runSidebarCommand("newCanvas");
    expect(heard).toEqual(["newPage", "trash"]);
  });

  it("ignores events that carry no known command", () => {
    const heard: SidebarCommand[] = [];
    const stop = onSidebarCommand((command) => heard.push(command));
    window.dispatchEvent(new CustomEvent("notiz:sidebar-command", { detail: "format-disk" }));
    window.dispatchEvent(new Event("notiz:sidebar-command"));
    stop();
    expect(heard).toEqual([]);
  });
});
