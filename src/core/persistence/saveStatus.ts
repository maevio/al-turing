// Global save status for the status bar (OFF-12, BH-SAVE-04/05). "saved" is only shown after Rust
// has confirmed a durable write; journal-only and failed saves stay visible until resolved.

export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  | { kind: "journaled"; errorKind: string; message: string }
  | { kind: "error"; errorKind: string; message: string; retryInMs: number };

type Listener = () => void;

/** Small observable store, usable with React's useSyncExternalStore. */
export class SaveStatusStore {
  private readonly perDocument = new Map<string, SaveState>();
  private listeners = new Set<Listener>();
  private snapshot: SaveState = { kind: "saved" };

  set(docId: string, state: SaveState): void {
    this.perDocument.set(docId, state);
    this.update();
  }

  remove(docId: string): void {
    this.perDocument.delete(docId);
    this.update();
  }

  /** The most serious state of all documents: error > journaled > saving > saved. */
  get = (): SaveState => this.snapshot;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(): void {
    const rank = { saved: 0, saving: 1, journaled: 2, error: 3 } as const;
    let worst: SaveState = { kind: "saved" };
    for (const state of this.perDocument.values()) {
      if (rank[state.kind] > rank[worst.kind]) worst = state;
    }
    if (JSON.stringify(worst) !== JSON.stringify(this.snapshot)) {
      this.snapshot = worst;
      for (const listener of this.listeners) listener();
    }
  }
}
