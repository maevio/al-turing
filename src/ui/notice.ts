// Short notices at the bottom of the window ("Link kopiert", a link that leads nowhere): shown a
// few seconds, read out by screen readers. Any part of the app may show one.
import { useEffect, useState } from "react";

export interface Notice {
  id: number;
  text: string;
}

type Listener = (notice: Notice) => void;

const listeners = new Set<Listener>();
let nextId = 1;

export function showNotice(text: string): void {
  const notice = { id: nextId++, text };
  for (const listener of listeners) listener(notice);
}

/** The notice to show now, or null; each disappears after `ms`. */
export function useNotice(ms = 4000): Notice | null {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    const listener: Listener = (next) => setNotice(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), ms);
    return () => clearTimeout(timer);
  }, [notice, ms]);
  return notice;
}
