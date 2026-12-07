import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { SaveResult } from "../ipc";
import { DocumentQueue } from "./DocumentQueue";
import type { SaveState } from "./saveStatus";

/** Backend stand-in that stores updates and can fail a given number of times. */
function backend(failures = 0) {
  const stored: Uint8Array[] = [];
  const calls: number[] = [];
  let remainingFailures = failures;
  let release: (() => void) | null = null;
  let hold = false;
  const send = async (_docId: string, update: Uint8Array): Promise<SaveResult> => {
    calls.push(update.length);
    if (hold) await new Promise<void>((resolve) => (release = resolve));
    if (remainingFailures > 0) {
      remainingFailures--;
      throw { kind: "diskFull", message: "no space" };
    }
    stored.push(update);
    return { status: "saved", lastSeq: stored.length };
  };
  return {
    send,
    stored,
    calls,
    holdNext: () => {
      hold = true;
    },
    releaseHeld: () => {
      hold = false;
      release?.();
    },
    text: () => {
      const doc = new Y.Doc();
      for (const update of stored) Y.applyUpdate(doc, update);
      return doc.getText("t").toString();
    },
  };
}

function editor() {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  return { doc, updates, text: doc.getText("t") };
}

const instantSleep = () => Promise.resolve();

describe("DocumentQueue", () => {
  it("sends at once and reports saved after confirmation", async () => {
    const server = backend();
    const states: SaveState[] = [];
    const queue = new DocumentQueue("d", server.send, { onState: (state) => states.push(state) });
    const { text, updates } = editor();
    text.insert(0, "a");
    queue.enqueue(updates[0] as Uint8Array);
    await queue.flush();
    expect(server.text()).toBe("a");
    expect(states.map((state) => state.kind)).toEqual(["saving", "saved"]);
  });

  it("groups updates that arrive while a write is in flight", async () => {
    const server = backend();
    const queue = new DocumentQueue("d", server.send);
    const { text, updates } = editor();
    server.holdNext();
    text.insert(0, "x");
    queue.enqueue(updates[0] as Uint8Array);
    for (let index = 0; index < 10; index++) {
      text.insert(text.length, String(index));
      queue.enqueue(updates.at(-1) as Uint8Array);
    }
    server.releaseHeld();
    await queue.flush();
    expect(server.calls.length).toBe(2);
    expect(server.text()).toBe("x0123456789");
  });

  // DS-T13: five failed writes, then success: nothing lost, order kept, status error → saved.
  it("retries failed writes without losing or reordering anything", async () => {
    const server = backend(5);
    const states: SaveState[] = [];
    const delays: number[] = [];
    const queue = new DocumentQueue("d", server.send, {
      sleep: async (ms) => {
        delays.push(ms);
      },
      onState: (state) => states.push(state),
    });
    const { text, updates } = editor();
    for (const word of ["Hallo", " ", "Welt", "!"]) {
      text.insert(text.length, word);
      queue.enqueue(updates.at(-1) as Uint8Array);
    }
    await queue.flush();
    expect(server.text()).toBe("Hallo Welt!");
    expect(delays).toEqual([100, 250, 500, 1000, 2000]);
    expect(states.filter((state) => state.kind === "error")).toHaveLength(5);
    expect(states.at(-1)).toEqual({ kind: "saved" });
  });

  it("keeps 500 rapid edits complete", async () => {
    const server = backend(3);
    const queue = new DocumentQueue("d", server.send, { sleep: instantSleep });
    const { text, updates } = editor();
    for (let index = 0; index < 500; index++) {
      text.insert(text.length, String(index % 10));
      queue.enqueue(updates.at(-1) as Uint8Array);
    }
    await queue.flush();
    expect(server.text()).toBe(text.toString());
    expect(server.text()).toHaveLength(500);
  });

  it("reports journal-only saves as a warning, not as saved", async () => {
    const states: SaveState[] = [];
    const queue = new DocumentQueue(
      "d",
      async () => ({ status: "journaled", kind: "diskFull", message: "full" }),
      { onState: (state) => states.push(state) },
    );
    const { text, updates } = editor();
    text.insert(0, "a");
    queue.enqueue(updates[0] as Uint8Array);
    await queue.flush();
    expect(states.at(-1)).toEqual({ kind: "journaled", errorKind: "diskFull", message: "full" });
  });

  it("flush on an idle queue resolves immediately", async () => {
    const queue = new DocumentQueue("d", backend().send);
    await expect(queue.flush()).resolves.toBeUndefined();
    expect(queue.busy).toBe(false);
  });
});
