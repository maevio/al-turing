// A choice of the calculator remembered on this device (the open tab, degrees or radians, the
// register width). Without storage it is simply not remembered.
import { useState } from "react";

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Not remembered; the choice still holds until the app closes.
  }
}

export function useStoredChoice<T extends string>(
  key: string,
  choices: readonly T[],
  fallback: T,
): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const stored = read(key);
    return choices.includes(stored as T) ? (stored as T) : fallback;
  });
  const choose = (next: T) => {
    setValue(next);
    write(key, next);
  };
  return [value, choose];
}
