// Per-document write queue with group commit (ARCHITECTURE §4.1, D-09).
//
// Updates are sent at once when nothing is in flight; while a write is in flight, new updates are
// collected and sent merged after the confirmation. A failed batch stays at the front and is retried
// with growing delays; nothing is ever dropped (DS-T13).
import * as Y from "yjs";
import type { SaveResult } from "../ipc";
import type { SaveState } from "./saveStatus";

export type Send = (docId: string, update: Uint8Array) => Promise<SaveResult>;

export interface QueueOptions {
  /** Delays between retries in ms; the last value repeats. */
  retryDelays?: readonly number[];
  /** Injected for tests; defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
  onState?: (state: SaveState) => void;
}

const DEFAULT_DELAYS = [100, 250, 500, 1000, 2000, 5000] as const;

function errorParts(error: unknown): { errorKind: string; message: string } {
  if (error && typeof error === "object" && "kind" in error && "message" in error) {
    return { errorKind: String(error.kind), message: String(error.message) };
  }
  return { errorKind: "other", message: String(error) };
}

export class DocumentQueue {
  private pending: Uint8Array[] = [];
  private running: Promise<void> | null = null;
  private idleWaiters: Array<() => void> = [];
  private readonly delays: readonly number[];
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly docId: string,
    private readonly send: Send,
    private readonly options: QueueOptions = {},
  ) {
    this.delays = options.retryDelays ?? DEFAULT_DELAYS;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** True while updates wait or are being written. */
  get busy(): boolean {
    return this.running !== null || this.pending.length > 0;
  }

  enqueue(update: Uint8Array): void {
    this.pending.push(update);
    this.running ??= this.drain();
  }

  /** Resolves once every update enqueued so far is confirmed (saved or journaled). */
  flush(): Promise<void> {
    if (!this.busy) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private async drain(): Promise<void> {
    let attempt = 0;
    while (this.pending.length > 0) {
      // Everything waiting goes out as one merged update (group commit).
      const batch =
        this.pending.length === 1 ? (this.pending[0] as Uint8Array) : Y.mergeUpdates(this.pending);
      const count = this.pending.length;
      this.options.onState?.({ kind: "saving" });
      try {
        const result = await this.send(this.docId, batch);
        this.pending.splice(0, count);
        attempt = 0;
        if (this.pending.length === 0) {
          this.options.onState?.(
            result.status === "saved"
              ? { kind: "saved" }
              : { kind: "journaled", errorKind: result.kind, message: result.message },
          );
        }
      } catch (error) {
        // Keep the batch; newer updates are merged behind it on the next try.
        const delay = this.delays[Math.min(attempt, this.delays.length - 1)] ?? 5000;
        attempt++;
        this.options.onState?.({ kind: "error", ...errorParts(error), retryInMs: delay });
        await this.sleep(delay);
      }
    }
    this.running = null;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}
