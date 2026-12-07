// Which collections the calendar leaves out (per device, UI state): the calendar's legend sets it,
// and "Anstehend" in the sidebar follows it at once.
import { useEffect, useState } from "react";

const HIDDEN_KEY = "ui.calendar.hidden";
const changed = new EventTarget();

export function hiddenCalendars(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
  } catch {
    return [];
  }
}

function setHiddenCalendars(ids: string[]): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(ids));
  } catch {
    // Without storage the choice lasts until the app closes.
  }
  changed.dispatchEvent(new CustomEvent("changed", { detail: ids }));
}

/** The left-out collections, and a way to change them everywhere. */
export function useHiddenCalendars(): [string[], (ids: string[]) => void] {
  const [hidden, setHidden] = useState(hiddenCalendars);
  useEffect(() => {
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      setHidden(Array.isArray(detail) ? detail.filter((one) => typeof one === "string") : []);
    };
    changed.addEventListener("changed", follow);
    return () => changed.removeEventListener("changed", follow);
  }, []);
  return [hidden, setHiddenCalendars];
}
