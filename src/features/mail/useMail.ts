// The state of the mail area (M26-4): accounts, the chosen folder with its list, the opened mail,
// fetching. Lives only while the vault is unlocked: when it locks, the screen and with it
// everything shown here is dropped.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MAIL_FLAG,
  type MailAccountView,
  type MailDraftItem,
  type MailFlagName,
  type MailFolder,
  type MailItem,
  type MailMessage,
  mailAccounts,
  mailDelete,
  mailDeleteForever,
  mailDrafts,
  mailFolders,
  mailList,
  mailLoadOlder,
  mailMessage,
  mailMove,
  mailSearch,
  mailSetFlag,
  mailSync,
} from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";
import type { Vault } from "../enigma/useVault";
import { mailErrorKey, mailKey, sortedFolders } from "./mailModel";

/** Fetching while the area is unlocked, as docs/MAIL.md §1 says. */
const SYNC_MS = 5 * 60 * 1000;
const PAGE = 200;
const SEARCH_DELAY_MS = 250;
/** Remembers the chosen account on this device; only its id. */
const ACCOUNT_KEY = "mail.account";

/** A folder of the server, or the mails begun in the app and not sent yet. */
export type FolderChoice = number | "unsent";

function storedAccount(): string | null {
  try {
    return globalThis.localStorage?.getItem(ACCOUNT_KEY) ?? null;
  } catch {
    return null;
  }
}

function storeAccount(id: string): void {
  try {
    globalThis.localStorage?.setItem(ACCOUNT_KEY, id);
  } catch {
    // Only a convenience.
  }
}

const bitOf: Record<MailFlagName, number> = {
  seen: MAIL_FLAG.seen,
  flagged: MAIL_FLAG.flagged,
  answered: MAIL_FLAG.answered,
};

export function useMail(vault: Vault) {
  const [accounts, setAccounts] = useState<MailAccountView[] | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [folder, setFolder] = useState<FolderChoice | null>(null);
  const [items, setItems] = useState<MailItem[]>([]);
  const [localEnd, setLocalEnd] = useState(true);
  const [listBusy, setListBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<MailDraftItem[]>([]);
  const [selected, setSelected] = useState<MailItem | null>(null);
  const [message, setMessage] = useState<MailMessage | null>(null);
  const [messageBusy, setMessageBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [syncProblem, setSyncProblem] = useState<MessageKey | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  // Answers that arrive after the user moved on are dropped.
  const listRequest = useRef(0);
  const messageRequest = useRef(0);

  const { commandFailed } = vault;
  const failed = useCallback(
    (error: unknown) => {
      commandFailed(error);
      setProblem(mailErrorKey(error));
    },
    [commandFailed],
  );
  // Fetching in the background reads what is shown at the moment it ends.
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const queryRef = useRef(query);
  queryRef.current = query;
  const countRef = useRef(items.length);
  countRef.current = items.length;

  const account = useMemo(
    () => accounts?.find((known) => known.id === accountId) ?? null,
    [accounts, accountId],
  );
  const shownFolder = typeof folder === "number" ? folders.find((f) => f.id === folder) : undefined;

  const reloadAccounts = useCallback(
    async (select?: string) => {
      try {
        const list = await mailAccounts();
        setAccounts(list);
        setAccountId((current) => {
          const wanted = select ?? current ?? storedAccount();
          return list.find((known) => known.id === wanted)?.id ?? list[0]?.id ?? null;
        });
      } catch (error) {
        failed(error);
      }
    },
    [failed],
  );

  useEffect(() => {
    void reloadAccounts();
  }, [reloadAccounts]);

  const loadList = useCallback(
    async (choice: FolderChoice | null, search: string, offset = 0, limit = PAGE) => {
      const request = ++listRequest.current;
      if (choice === null || choice === "unsent" || !accountId) {
        setItems([]);
        setLocalEnd(true);
        return;
      }
      setListBusy(true);
      try {
        const words = search.trim();
        const next = words
          ? await mailSearch(accountId, words)
          : await mailList(choice, offset, limit);
        if (request !== listRequest.current) return;
        setItems((known) => (offset > 0 ? [...known, ...next] : next));
        setLocalEnd(words !== "" || next.length < limit);
      } catch (error) {
        if (request === listRequest.current) failed(error);
      } finally {
        if (request === listRequest.current) setListBusy(false);
      }
    },
    [accountId, failed],
  );

  const loadDrafts = useCallback(async () => {
    if (!accountId) return;
    try {
      setDrafts(await mailDrafts(accountId));
    } catch (error) {
      failed(error);
    }
  }, [accountId, failed]);

  const takeFolders = useCallback((next: MailFolder[]) => {
    setFolders(sortedFolders(next));
    // A folder that is gone on the server: back to the inbox.
    setFolder((current) => {
      if (current === "unsent" || (current !== null && next.some((f) => f.id === current))) {
        return current;
      }
      return next.find((f) => f.role === "inbox")?.id ?? next[0]?.id ?? null;
    });
  }, []);

  const sync = useCallback(
    async (background: boolean) => {
      if (!accountId) return;
      setSyncing(true);
      try {
        const before = folderRef.current;
        takeFolders(
          await mailSync(accountId, typeof before === "number" ? [before] : [], background),
        );
        setLastSync(Date.now());
        setSyncProblem(null);
        const shown = folderRef.current;
        if (!queryRef.current.trim() && typeof shown === "number") {
          // As many as were shown, so the list does not jump back to its first page.
          await loadList(shown, "", 0, Math.min(500, Math.max(PAGE, countRef.current)));
        }
      } catch (error) {
        commandFailed(error);
        setSyncProblem(mailErrorKey(error));
      } finally {
        setSyncing(false);
      }
    },
    [accountId, takeFolders, loadList, commandFailed],
  );

  // A new account: what the app keeps right away, then what the server has.
  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    setFolders([]);
    setFolder(null);
    setItems([]);
    setSelected(null);
    setMessage(null);
    setQuery("");
    setLastSync(null);
    setSyncProblem(null);
    if (!accountId) return;
    storeAccount(accountId);
    let live = true;
    mailFolders(accountId).then(
      (known) => {
        if (!live) return;
        takeFolders(known);
        void syncRef.current(false);
      },
      (error) => live && failed(error),
    );
    void loadDrafts();
    return () => {
      live = false;
    };
  }, [accountId, takeFolders, failed, loadDrafts]);

  // The list follows the folder and the search, the search a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(() => void loadList(folder, query), query ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [folder, query, loadList]);

  useEffect(() => {
    if (!accountId) return;
    const timer = setInterval(() => void syncRef.current(true), SYNC_MS);
    return () => clearInterval(timer);
  }, [accountId]);

  const selectFolder = useCallback((choice: FolderChoice) => {
    setFolder(choice);
    setQuery("");
    setSelected(null);
    setMessage(null);
  }, []);

  const changeItem = useCallback((item: MailItem, change: (flags: number) => number) => {
    const key = mailKey(item);
    const before = item.flags;
    const after = change(before);
    setItems((list) => list.map((m) => (mailKey(m) === key ? { ...m, flags: after } : m)));
    setSelected((current) =>
      current && mailKey(current) === key ? { ...current, flags: after } : current,
    );
    const unread = (flags: number) => ((flags & MAIL_FLAG.seen) === 0 ? 1 : 0);
    const delta = unread(after) - unread(before);
    if (delta !== 0) {
      setFolders((list) =>
        list.map((f) =>
          f.id === item.folder ? { ...f, unread: Math.max(0, f.unread + delta) } : f,
        ),
      );
    }
  }, []);

  const open = useCallback(
    async (item: MailItem) => {
      const request = ++messageRequest.current;
      setSelected(item);
      setMessage(null);
      setMessageBusy(true);
      try {
        const next = await mailMessage(item.folder, item.uid, true);
        if (request !== messageRequest.current) return;
        setMessage(next);
        changeItem(item, (flags) => flags | MAIL_FLAG.seen);
      } catch (error) {
        if (request === messageRequest.current) failed(error);
      } finally {
        if (request === messageRequest.current) setMessageBusy(false);
      }
    },
    [changeItem, failed],
  );

  const setFlag = useCallback(
    async (item: MailItem, flag: MailFlagName, on: boolean) => {
      try {
        await mailSetFlag(item.folder, [item.uid], flag, on);
        changeItem(item, (flags) => (on ? flags | bitOf[flag] : flags & ~bitOf[flag]));
      } catch (error) {
        failed(error);
      }
    },
    [changeItem, failed],
  );

  /** Takes a mail out of the list and opens the one after it. */
  const drop = useCallback(
    (item: MailItem) => {
      const key = mailKey(item);
      const index = items.findIndex((m) => mailKey(m) === key);
      const rest = items.filter((m) => mailKey(m) !== key);
      setItems(rest);
      setFolders((list) =>
        list.map((f) =>
          f.id === item.folder
            ? {
                ...f,
                total: Math.max(0, f.total - 1),
                unread: Math.max(0, f.unread - ((item.flags & MAIL_FLAG.seen) === 0 ? 1 : 0)),
              }
            : f,
        ),
      );
      if (selected && mailKey(selected) === key) {
        const next = rest[Math.min(index, rest.length - 1)];
        if (next) void open(next);
        else {
          setSelected(null);
          setMessage(null);
        }
      }
    },
    [items, selected, open],
  );

  const inTrash = useCallback(
    (item: MailItem) => folders.find((f) => f.id === item.folder)?.role === "trash",
    [folders],
  );

  /** Into the trash; in the trash itself for good (the caller asks before). */
  const remove = useCallback(
    async (item: MailItem) => {
      try {
        if (inTrash(item)) await mailDeleteForever(item.folder, [item.uid]);
        else await mailDelete(item.folder, [item.uid]);
        drop(item);
        if (accountId) setFolders(sortedFolders(await mailFolders(accountId)));
      } catch (error) {
        failed(error);
      }
    },
    [inTrash, drop, accountId, failed],
  );

  const move = useCallback(
    async (item: MailItem, target: number) => {
      try {
        await mailMove(item.folder, [item.uid], target);
        drop(item);
        if (accountId) setFolders(sortedFolders(await mailFolders(accountId)));
      } catch (error) {
        failed(error);
      }
    },
    [drop, accountId, failed],
  );

  const canLoadMore =
    typeof folder === "number" &&
    !query.trim() &&
    (!localEnd || (shownFolder !== undefined && items.length < shownFolder.total));

  const loadMore = useCallback(async () => {
    if (typeof folder !== "number") return;
    if (!localEnd) {
      await loadList(folder, "", items.length);
      return;
    }
    setListBusy(true);
    try {
      takeFolders(await mailLoadOlder(folder));
      await loadList(folder, "", items.length);
    } catch (error) {
      failed(error);
      setListBusy(false);
    }
  }, [folder, localEnd, items.length, loadList, takeFolders, failed]);

  return {
    accounts,
    account,
    selectAccount: setAccountId,
    reloadAccounts,
    folders,
    folder,
    shownFolder,
    selectFolder,
    items,
    listBusy,
    canLoadMore,
    loadMore,
    query,
    setQuery,
    drafts,
    loadDrafts,
    selected,
    open,
    message,
    messageBusy,
    syncing,
    lastSync,
    syncProblem,
    sync,
    setFlag,
    remove,
    move,
    inTrash,
    problem,
    setProblem,
    failed,
  };
}

export type MailUi = ReturnType<typeof useMail>;
