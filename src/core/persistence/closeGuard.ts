// What happens when the user closes the window or quits (BH-SAVE-06, DS-T14): first write every
// pending change; if that does not finish in time, ask the user instead of quitting silently.

export type CloseDecision = "wait" | "quit-anyway" | "cancel";

export interface CloseDeps {
  /** Resolves when all pending changes are confirmed by Rust. */
  flush: () => Promise<void>;
  /** Lets the app quit. */
  confirmClose: () => Promise<void>;
  /** Asks the user what to do when flushing takes too long or fails. */
  askUser: () => Promise<CloseDecision>;
  timeoutMs: number;
}

/** Resolves true if `promise` settles successfully within `ms`. */
async function within(promise: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([promise.then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function handleCloseRequest(deps: CloseDeps): Promise<"closed" | "cancelled"> {
  // Each round waits for the same flush; "wait" just gives it more time.
  const flushing = deps.flush();
  for (;;) {
    if (await within(flushing, deps.timeoutMs)) {
      await deps.confirmClose();
      return "closed";
    }
    const decision = await deps.askUser();
    if (decision === "quit-anyway") {
      await deps.confirmClose();
      return "closed";
    }
    if (decision === "cancel") return "cancelled";
  }
}
