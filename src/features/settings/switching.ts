// Changing the workspace or the profile (NAV-25, D-136): everything typed is written first, then Rust
// closes the open workspace and opens the other one, and the app reloads into it.
import type { SwitchResult } from "../../core/ipc";
import { documents } from "../../core/ydoc";

export type SwitchStatus = { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

/** Writes everything typed, runs the switch and reloads; `null` from `run` means cancelled. */
export async function switchAndReload(
  run: () => Promise<SwitchResult | null>,
  onStatus: (status: SwitchStatus) => void,
): Promise<void> {
  onStatus({ kind: "busy" });
  try {
    await documents.flushAll();
    const result = await run();
    if (!result) return onStatus({ kind: "idle" });
    window.location.reload();
  } catch (error) {
    onStatus({ kind: "error", message: messageOf(error) });
  }
}
