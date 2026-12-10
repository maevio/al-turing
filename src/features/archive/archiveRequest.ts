// Asks the archive list (NAV-27) to open, from the sidebar and from the command palette.
type Listener = () => void;

const listeners = new Set<Listener>();

export function openArchive(): void {
  for (const listener of listeners) listener();
}

export function onOpenArchive(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
