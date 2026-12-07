// The state of the vault as the ENIGMA area sees it (M23-3): whether one exists, whether it is
// unlocked and when it locks. The lock itself is kept by the Rust side; this only follows it,
// tells it about activity and locks when the area is left (docs/ENIGMA.md §6).
import { useCallback, useEffect, useRef, useState } from "react";
import { enigmaLock, enigmaStatus, enigmaTouch, type VaultStatus } from "../../core/ipc";

/** How often the lock state is asked for while the vault is open. */
const POLL_MS = 5000;
/** Activity is passed on at most this often. */
const TOUCH_MS = 5000;

export interface Vault {
  /** null until the first answer. */
  status: VaultStatus | null;
  /** Why the state could not be read, if so. */
  failure: unknown;
  /** When the vault locks itself if nothing happens (ms since 1970); null while locked. */
  lockAt: number | null;
  refresh: () => Promise<void>;
  /** Takes over a state a command returned. */
  setStatus: (status: VaultStatus) => void;
  lock: () => Promise<void>;
  /** The user did something in the area: the idle time starts again. */
  touch: () => void;
  /** A command failed: if the vault locked meanwhile, the area follows. */
  commandFailed: (error: unknown) => void;
  /**
   * An entry is being edited: leaving the area then does not lock, so typed changes (a new
   * password not saved yet) are not thrown away. The idle lock still applies.
   */
  holdOnLeave: (editing: boolean) => void;
}

export interface VaultOptions {
  /**
   * Whether leaving the area may lock the vault (its setting "lock on leave"). The mail area
   * (M26) says no: it only uses the vault for its keys, and the setting is about the entries.
   */
  lockOnLeave?: boolean;
}

export function useVault(active: boolean, options: VaultOptions = {}): Vault {
  const [status, setState] = useState<VaultStatus | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [lockAt, setLockAt] = useState<number | null>(null);
  const touched = useRef(0);
  const editing = useRef(false);

  const setStatus = useCallback((next: VaultStatus) => {
    setState(next);
    setFailure(null);
    setLockAt(next.locksInSeconds === null ? null : Date.now() + next.locksInSeconds * 1000);
  }, []);
  const refresh = useCallback(() => enigmaStatus().then(setStatus, setFailure), [setStatus]);

  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  const unlocked = status?.unlocked ?? false;
  useEffect(() => {
    if (!unlocked) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [unlocked, refresh]);

  const lock = useCallback(() => enigmaLock().then(refresh, setFailure), [refresh]);

  // Leaving the area locks, if the vault says so.
  const lockOnLeave = (options.lockOnLeave ?? true) && (status?.settings?.lockOnLeave ?? false);
  const wasActive = useRef(active);
  useEffect(() => {
    if (wasActive.current && !active && unlocked && lockOnLeave && !editing.current) void lock();
    wasActive.current = active;
  }, [active, unlocked, lockOnLeave, lock]);

  const touch = useCallback(() => {
    if (!unlocked || Date.now() - touched.current < TOUCH_MS) return;
    touched.current = Date.now();
    void enigmaTouch().then(refresh, setFailure);
  }, [unlocked, refresh]);

  const commandFailed = useCallback(
    (error: unknown) => {
      if ((error as { kind?: unknown } | null)?.kind === "vaultLocked") void refresh();
    },
    [refresh],
  );

  const holdOnLeave = useCallback((value: boolean) => {
    editing.current = value;
  }, []);

  return { status, failure, lockAt, refresh, setStatus, lock, touch, commandFailed, holdOnLeave };
}
