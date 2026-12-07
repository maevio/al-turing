// The profiles of this device (D-136), read once and read again after each change, so the menu at the
// top of the sidebar, the settings and the greeting on the start page show the same list.
import { useEffect, useSyncExternalStore } from "react";
import { listProfiles, type ProfileEntry } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";

let profiles: ProfileEntry[] | null = null;
let loading: Promise<void> | null = null;
// A list that could not be read is read again the next time something shows profiles.
let failed = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reads the list again. Without it (the settings cannot be read) no profile is offered. */
export function refreshProfiles(): Promise<void> {
  loading = listProfiles().then(
    (list) => {
      profiles = list;
      failed = false;
    },
    () => {
      profiles = [];
      failed = true;
    },
  );
  return loading.then(() => {
    loading = null;
    for (const listener of listeners) listener();
  });
}

/** The profiles, or null until they are read. */
export function useProfiles(): ProfileEntry[] | null {
  // Rendered without a window (tests), nothing is read yet.
  const list = useSyncExternalStore(
    subscribe,
    () => profiles,
    () => null,
  );
  useEffect(() => {
    if ((profiles === null || failed) && loading === null) void refreshProfiles();
  }, []);
  return list;
}

export const activeProfile = (list: ProfileEntry[] | null): ProfileEntry | null =>
  list?.find((profile) => profile.active) ?? null;

/** The name to show: the first profile starts without one. */
export function profileName(
  profile: Pick<ProfileEntry, "name">,
  t: (key: MessageKey) => string,
): string {
  return profile.name.trim() || t("profiles.unnamed");
}
