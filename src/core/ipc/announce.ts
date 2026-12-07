// Writes that other views must hear about: after success they fire "changed" on an event target.

/**
 * Fires "changed" after the core changed records (created, renamed, values, trash), so that what shows
 * records elsewhere ("Anstehend" in the sidebar) can ask again.
 */
export const recordWrites = new EventTarget();

/** Fires "changed" after calendars from outside were added, read again or removed (M19-5). */
export const calendarSourceWrites = new EventTarget();

export function announced<T>(write: Promise<T>, target: EventTarget = recordWrites): Promise<T> {
  return write.then((result) => {
    target.dispatchEvent(new Event("changed"));
    return result;
  });
}
