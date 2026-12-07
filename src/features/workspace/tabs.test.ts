import { describe, expect, it } from "vitest";
import {
  activeTab,
  clearPage,
  closeTab,
  cycleTab,
  fromStored,
  initialTabs,
  moveTab,
  openInActive,
  openInNew,
  selectTab,
  stepActive,
  toStored,
} from "./tabs";

function ids() {
  let next = 0;
  return () => `t${++next}`;
}

const pages = (tabs: ReturnType<typeof initialTabs>) => tabs.list.map((tab) => tab.pageId);

describe("tabs (M21-1)", () => {
  it("opens pages in the active tab or in a new one after it, each with its own history", () => {
    const make = ids();
    let tabs = initialTabs(make);
    tabs = openInActive(tabs, "a");
    tabs = openInActive(tabs, "b");
    tabs = openInNew(tabs, "c", make);
    expect(pages(tabs)).toEqual(["b", "c"]);
    expect(activeTab(tabs).pageId).toBe("c");
    // The new tab has nothing to go back to; the first one goes back to "a".
    expect(stepActive(tabs, -1, () => true)).toBeNull();
    tabs = selectTab(tabs, "t1");
    const back = stepActive(tabs, -1, () => true);
    expect(back?.pageId).toBe("a");
    expect(back && pages(back.tabs)).toEqual(["a", "c"]);
    // A new tab opens right after the active one.
    tabs = openInNew(tabs, null, make);
    expect(pages(tabs)).toEqual(["b", null, "c"]);
  });

  it("closes tabs: the neighbour takes over, the last one becomes empty", () => {
    const make = ids();
    let tabs = openInActive(initialTabs(make), "a");
    tabs = openInNew(tabs, "b", make);
    tabs = openInNew(tabs, "c", make);
    tabs = selectTab(tabs, "t2");
    tabs = closeTab(tabs, "t2", make);
    expect(pages(tabs)).toEqual(["a", "c"]);
    expect(activeTab(tabs).pageId).toBe("c");
    tabs = closeTab(tabs, "t3", make);
    expect(activeTab(tabs).pageId).toBe("a");
    tabs = closeTab(tabs, "t1", make);
    expect(pages(tabs)).toEqual([null]);
    expect(closeTab(tabs, "unbekannt", make)).toBe(tabs);
  });

  it("cycles, moves, and clears a page that went to the trash", () => {
    const make = ids();
    let tabs = openInActive(initialTabs(make), "a");
    tabs = openInNew(tabs, "b", make);
    tabs = openInNew(tabs, "a", make);
    expect(activeTab(cycleTab(tabs, 1)).pageId).toBe("a");
    expect(cycleTab(tabs, 1).active).toBe("t1");
    expect(cycleTab(tabs, -1).active).toBe("t2");
    expect(moveTab(tabs, "t3", 0).list.map((tab) => tab.id)).toEqual(["t3", "t1", "t2"]);
    expect(moveTab(tabs, "t1", 9).list.map((tab) => tab.id)).toEqual(["t2", "t3", "t1"]);
    expect(pages(clearPage(tabs, "a"))).toEqual([null, "b", null]);
  });

  it("is remembered across restarts without pages that are gone", () => {
    const make = ids();
    let tabs = openInActive(initialTabs(make), "a");
    tabs = openInNew(tabs, "gone", make);
    tabs = openInNew(tabs, "c", make);
    const stored = JSON.parse(JSON.stringify(toStored(tabs)));
    const restored = fromStored(stored, (id) => id !== "gone");
    expect(restored && pages(restored)).toEqual(["a", null, "c"]);
    expect(restored?.active).toBe("t3");
    expect(fromStored(null, () => true)).toBeNull();
    expect(fromStored({ tabs: [], active: "x" }, () => true)).toBeNull();
    expect(fromStored({ tabs: [{ id: "q", pageId: 3 }], active: "nope" }, () => true)?.active).toBe(
      "q",
    );
  });
});
