// The undo history of a collection view (BH-UR-01, BH-UR-03, BH-UR-05; docs/DATABASES.md §8): values
// and records are written by the core, so a step knows how to go back through the same commands.
// Everything runs one after the other, so that a quick "undo" cannot overtake the change it undoes.

export interface Step {
  undo: () => Promise<unknown> | unknown;
  redo: () => Promise<unknown> | unknown;
  /** After undo or redo and after the view shows it, e.g. to bring the place into sight. */
  reveal?: () => void;
}

const LIMIT = 200;

export class ActionHistory {
  private done: Step[] = [];
  private undone: Step[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private views = new Set<() => Promise<unknown>>();

  /**
   * The view that shows the page now follows undo and redo. Steps can outlive the view that made
   * them (switching from the table to the board), so they cannot refresh it themselves.
   */
  subscribe(view: () => Promise<unknown>): () => void {
    this.views.add(view);
    return () => this.views.delete(view);
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Records a change that has already happened. A new change ends what could be redone. */
  add(step: Step): void {
    this.done.push(step);
    if (this.done.length > LIMIT) this.done.shift();
    this.undone = [];
  }

  /** Runs a change; only if it succeeded can it be undone. `step` gets its result. */
  perform<T>(action: () => Promise<T>, step: (result: T) => Step): Promise<T> {
    return this.enqueue(async () => {
      const result = await action();
      this.add(step(result));
      return result;
    });
  }

  private move(from: Step[], to: Step[], run: (step: Step) => unknown): Promise<boolean> {
    return this.enqueue(async () => {
      const step = from.pop();
      if (!step) return false;
      try {
        await run(step);
      } catch (error) {
        from.push(step);
        throw error;
      }
      to.push(step);
      await Promise.all([...this.views].map((view) => view()));
      step.reveal?.();
      return true;
    });
  }

  /** Resolves to whether there was anything to undo. */
  undo(): Promise<boolean> {
    return this.move(this.done, this.undone, (step) => step.undo());
  }

  redo(): Promise<boolean> {
    return this.move(this.undone, this.done, (step) => step.redo());
  }
}

const histories = new Map<string, ActionHistory>();

/** The history of a collection for this session: its views and its record pages share it. */
export function historyOf(collectionId: string): ActionHistory {
  let history = histories.get(collectionId);
  if (!history) {
    history = new ActionHistory();
    histories.set(collectionId, history);
  }
  return history;
}
