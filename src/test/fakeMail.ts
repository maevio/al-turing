// Mail for web mode (fake backend): the behaviour of the Rust commands in simple form, so the
// interface can be shown and tested in the browser. No server, nothing encrypted: accounts,
// folders and mails are JSON in localStorage. Like the app, everything needs the unlocked vault.
import type {
  MailAccountDraft,
  MailAccountView,
  MailDraft,
  MailDraftItem,
  MailFolder,
  MailItem,
  MailMessage,
  MailPickedFile,
  MailRole,
} from "../core/ipc";
import { fakeVaultUnlocked } from "./fakeEnigma";

const STORE_KEY = "fake.mail";
/** Test switches: a failure ("mailAuth", "mailTls", "mailConnect") for checking and fetching,
 * files the picker "returns" (JSON list of {name, size}). */
const FAIL_KEY = "fake.mailFail";
const PICK_KEY = "fake.mailPick";
/** What a test can read back: sent mails, opened and saved attachments. */
const SENT_KEY = "fake.mailSent";
const OPENED_KEY = "fake.mailOpened";

interface StoredMail extends MailItem {
  text: string;
  html: string | null;
  blockedImages: number;
  attachments: { name: string; mime: string; size: number }[];
}

interface StoredAccount extends MailAccountView {
  password: string;
}

interface Store {
  accounts: StoredAccount[];
  folders: MailFolder[];
  mails: StoredMail[];
  drafts: MailDraftItem[];
  nextId: number;
}

const RISKY = /\.(exe|bat|cmd|msi|scr|sh|js|jar|app|pkg|dmg|ps1|vbs)$/i;

function fail(kind: string, message: string): never {
  throw { kind, message };
}

function read(): Store {
  const text = globalThis.localStorage?.getItem(STORE_KEY);
  return text
    ? (JSON.parse(text) as Store)
    : { accounts: [], folders: [], mails: [], drafts: [], nextId: 1 };
}

function write(store: Store): void {
  globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(store));
}

function failSwitch(): void {
  const kind = globalThis.localStorage?.getItem(FAIL_KEY);
  if (kind) fail(kind, `mail: simulated ${kind}`);
}

function view(account: StoredAccount): MailAccountView {
  const { password: _password, ...rest } = account;
  return rest;
}

/** The cleaned document as the core makes it (sanitize.rs), in short. */
function htmlDocument(body: string): string {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'\">" +
    '<meta name="referrer" content="no-referrer">' +
    "<style>html{background:#fff;color:#1f2328}body{margin:0;padding:16px;font:14px/1.5 system-ui,sans-serif}</style>" +
    `</head><body>${body}</body></html>`
  );
}

const FOLDERS: [string, MailRole | null][] = [
  ["Posteingang", "inbox"],
  ["Entwürfe", "drafts"],
  ["Gesendet", "sent"],
  ["Archiv", "archive"],
  ["Spam", "junk"],
  ["Papierkorb", "trash"],
];

function seed(store: Store, account: StoredAccount): void {
  const ids = FOLDERS.map(([label, role]) => {
    const id = store.nextId++;
    store.folders.push({
      id,
      account: account.id,
      label,
      delimiter: "/",
      role,
      selectable: true,
      total: 0,
      unread: 0,
    });
    return id;
  });
  const inbox = ids[0] as number;
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const mail = (
    uid: number,
    subject: string,
    from: { name: string; address: string },
    age: number,
    extra: Partial<StoredMail>,
  ): StoredMail => ({
    folder: inbox,
    uid,
    flags: 0,
    received: now - age,
    size: 2048,
    summary: {
      subject,
      from,
      to: [{ name: account.displayName, address: account.address }],
      cc: [],
      replyTo: [],
      date: now - age,
      messageId: `${uid}.${account.id}@example.org`,
      inReplyTo: "",
      references: [],
      attachments: false,
    },
    text: "",
    html: null,
    blockedImages: 0,
    attachments: [],
    ...extra,
  });
  store.mails.push(
    mail(1, "Willkommen", { name: "Team Beispiel", address: "team@example.org" }, 3 * day, {
      flags: 1,
      text: "Hallo,\n\nschön, dass du da bist.\n\nViele Grüße",
    }),
    mail(2, "Programm für Freitag", { name: "Anna Beispiel", address: "anna@example.org" }, day, {
      text: "Hallo,\n\nanbei das Programm. Mehr unter https://example.org/programm\n\nAnna",
      html: htmlDocument(
        '<p>Hallo,</p><p>anbei das <b>Programm</b>. Mehr unter <a href="https://example.org/programm" rel="noopener noreferrer">example.org/programm</a>.</p><p>Anmeldung: <a href="https://anmeldung.example.net/login">www.example.org/anmelden</a></p><p>Anna</p>',
      ),
      blockedImages: 2,
      summary: {
        subject: "Programm für Freitag",
        from: { name: "Anna Beispiel", address: "anna@example.org" },
        to: [{ name: account.displayName, address: account.address }],
        cc: [{ name: "Bert", address: "bert@example.org" }],
        replyTo: [],
        date: now - day,
        messageId: `2.${account.id}@example.org`,
        inReplyTo: "",
        references: [],
        attachments: true,
      },
      attachments: [
        { name: "Programm.pdf", mime: "application/pdf", size: 48_213 },
        { name: "einrichten.exe", mime: "application/octet-stream", size: 1_048_576 },
      ],
    }),
    mail(
      3,
      "Ihr Konto wurde gesperrt",
      { name: "kundendienst@bank.example", address: "x9@fremd.example" },
      60 * 60 * 1000,
      {
        text: "Bitte bestätigen Sie Ihre Daten.",
        summary: {
          subject: "Ihr Konto wurde gesperrt",
          from: { name: "kundendienst@bank.example", address: "x9@fremd.example" },
          to: [{ name: account.displayName, address: account.address }],
          cc: [],
          replyTo: [{ name: "", address: "antwort@fremd.example" }],
          date: now - 60 * 60 * 1000,
          messageId: `3.${account.id}@example.org`,
          inReplyTo: "",
          references: [],
          attachments: false,
        },
      },
    ),
  );
}

function counted(store: Store, account: string): MailFolder[] {
  return store.folders
    .filter((folder) => folder.account === account)
    .map((folder) => {
      const mails = store.mails.filter((mail) => mail.folder === folder.id);
      return {
        ...folder,
        total: mails.length,
        unread: mails.filter((mail) => (mail.flags & 1) === 0).length,
      };
    });
}

function folderOf(store: Store, id: number): MailFolder {
  return store.folders.find((folder) => folder.id === id) ?? fail("other", "mail: unknown folder");
}

function mailOf(store: Store, folder: number, uid: number): StoredMail {
  return (
    store.mails.find((mail) => mail.folder === folder && mail.uid === uid) ??
    fail("other", "mail: unknown mail")
  );
}

function item(mail: StoredMail): MailItem {
  const { text: _text, html: _html, blockedImages: _blocked, attachments: _files, ...rest } = mail;
  return rest;
}

function newest(a: MailItem, b: MailItem): number {
  return b.received - a.received || b.uid - a.uid;
}

function moveMails(store: Store, folder: number, uids: number[], target: number): void {
  let next = Math.max(0, ...store.mails.filter((m) => m.folder === target).map((m) => m.uid)) + 1;
  for (const mail of store.mails) {
    if (mail.folder === folder && uids.includes(mail.uid)) {
      mail.folder = target;
      mail.uid = next++;
    }
  }
}

function roleFolder(store: Store, account: string, role: MailRole): MailFolder | undefined {
  return store.folders.find((folder) => folder.account === account && folder.role === role);
}

type Handler = (payload: unknown) => unknown;

export const mailHandlers: Record<string, Handler> = {
  mail_accounts: (): MailAccountView[] => {
    fakeVaultUnlocked(true);
    return read().accounts.map(view);
  },
  mail_save_account: (payload): MailAccountView => {
    fakeVaultUnlocked(true);
    const { draft } = payload as { draft: MailAccountDraft };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.address)) {
      fail("other", "mail: the address is not valid");
    }
    if (!draft.imap.host || !draft.smtp.host) fail("other", "mail: the server name is not valid");
    failSwitch();
    const store = read();
    const existing = store.accounts.find((account) => account.id === draft.id);
    if (draft.id && !existing) fail("other", "mail: unknown mail account");
    const password = draft.password ?? existing?.password ?? "";
    if (!password) fail("other", "mail: the password is empty");
    const account: StoredAccount = {
      id: existing?.id ?? `account-${store.nextId++}`,
      name: draft.name || draft.address,
      displayName: draft.displayName,
      address: draft.address,
      username: draft.username || draft.address,
      imap: draft.imap,
      smtp: draft.smtp,
      signature: draft.signature,
      password,
    };
    if (existing) {
      store.accounts = store.accounts.map((known) => (known.id === account.id ? account : known));
    } else {
      store.accounts.push(account);
      seed(store, account);
    }
    write(store);
    return view(account);
  },
  mail_remove_account: (payload) => {
    fakeVaultUnlocked(true);
    const { id } = payload as { id: string };
    const store = read();
    const folders = new Set(store.folders.filter((f) => f.account === id).map((f) => f.id));
    store.accounts = store.accounts.filter((account) => account.id !== id);
    store.folders = store.folders.filter((folder) => !folders.has(folder.id));
    store.mails = store.mails.filter((mail) => !folders.has(mail.folder));
    store.drafts = store.drafts.filter((draft) => draft.account !== id);
    write(store);
  },
  mail_folders: (payload): MailFolder[] => {
    fakeVaultUnlocked(true);
    return counted(read(), (payload as { account: string }).account);
  },
  mail_sync: (payload): MailFolder[] => {
    const { account, background } = payload as { account: string; background: boolean };
    fakeVaultUnlocked(!background);
    failSwitch();
    return counted(read(), account);
  },
  mail_list: (payload): MailItem[] => {
    fakeVaultUnlocked(true);
    const { folder, offset, limit } = payload as { folder: number; offset: number; limit: number };
    return read()
      .mails.filter((mail) => mail.folder === folder)
      .map(item)
      .sort(newest)
      .slice(offset, offset + limit);
  },
  mail_search: (payload): MailItem[] => {
    fakeVaultUnlocked(true);
    const { account, query } = payload as { account: string; query: string };
    const store = read();
    const folders = new Set(store.folders.filter((f) => f.account === account).map((f) => f.id));
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return store.mails
      .filter((mail) => folders.has(mail.folder))
      .filter((mail) => {
        const people = [mail.summary.from, ...mail.summary.to, ...mail.summary.cc]
          .filter((person) => person !== null)
          .map((person) => `${person.name} ${person.address}`);
        const text = [mail.summary.subject, ...people].join("\n").toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map(item)
      .sort(newest);
  },
  mail_message: (payload): MailMessage => {
    fakeVaultUnlocked(true);
    const { folder, uid, markSeen } = payload as { folder: number; uid: number; markSeen: boolean };
    const store = read();
    const mail = mailOf(store, folder, uid);
    if (markSeen) {
      mail.flags |= 1;
      write(store);
    }
    return {
      summary: mail.summary,
      text: mail.text,
      html: mail.html,
      blockedImages: mail.blockedImages,
      attachments: mail.attachments.map((file, index) => ({
        index,
        ...file,
        risky: RISKY.test(file.name),
      })),
    };
  },
  mail_set_flag: (payload) => {
    fakeVaultUnlocked(true);
    const { folder, uids, flag, on } = payload as {
      folder: number;
      uids: number[];
      flag: "seen" | "flagged" | "answered";
      on: boolean;
    };
    const bit = { seen: 1, answered: 2, flagged: 4 }[flag];
    const store = read();
    for (const uid of uids) {
      const mail = mailOf(store, folder, uid);
      mail.flags = on ? mail.flags | bit : mail.flags & ~bit;
    }
    write(store);
  },
  mail_move: (payload) => {
    fakeVaultUnlocked(true);
    const { folder, uids, target } = payload as { folder: number; uids: number[]; target: number };
    const store = read();
    if (folderOf(store, target).account !== folderOf(store, folder).account) {
      fail("invalidRequest", "mails can only move to another folder of the same account");
    }
    moveMails(store, folder, uids, target);
    write(store);
  },
  mail_delete: (payload) => {
    fakeVaultUnlocked(true);
    const { folder, uids } = payload as { folder: number; uids: number[] };
    const store = read();
    const source = folderOf(store, folder);
    if (source.role === "trash")
      fail("invalidRequest", "mails in the trash are only deleted for good");
    const trash = roleFolder(store, source.account, "trash");
    if (!trash) fail("mailNoTrash", "the account has no trash folder");
    moveMails(store, folder, uids, trash.id);
    write(store);
  },
  mail_delete_forever: (payload) => {
    fakeVaultUnlocked(true);
    const { folder, uids } = payload as { folder: number; uids: number[] };
    const store = read();
    if (folderOf(store, folder).role !== "trash") {
      fail("invalidRequest", "only mails in the trash are deleted for good");
    }
    store.mails = store.mails.filter(
      (mail) => !(mail.folder === folder && uids.includes(mail.uid)),
    );
    write(store);
  },
  mail_load_older: (payload): MailFolder[] => {
    fakeVaultUnlocked(true);
    const store = read();
    return counted(store, folderOf(store, (payload as { folder: number }).folder).account);
  },
  mail_save_attachment: (payload): string | null => {
    fakeVaultUnlocked(true);
    const { folder, uid, index } = payload as { folder: number; uid: number; index: number };
    const file =
      mailOf(read(), folder, uid).attachments[index] ?? fail("other", "mail: no such attachment");
    return `/Downloads/${file.name}`;
  },
  mail_open_attachment: (payload) => {
    fakeVaultUnlocked(true);
    const { folder, uid, index } = payload as { folder: number; uid: number; index: number };
    const file =
      mailOf(read(), folder, uid).attachments[index] ?? fail("other", "mail: no such attachment");
    if (RISKY.test(file.name)) fail("unsafeType", "files of this type can run programs");
    globalThis.localStorage?.setItem(OPENED_KEY, file.name);
  },
  mail_pick_files: (): MailPickedFile[] => {
    const text = globalThis.localStorage?.getItem(PICK_KEY);
    const files = text ? (JSON.parse(text) as { name: string; size: number }[]) : [];
    return files.map((file, index) => ({ token: `file-${index}-${file.name}`, ...file }));
  },
  mail_send: (payload) => {
    fakeVaultUnlocked(true);
    const { account, draft, files, draftId } = payload as {
      account: string;
      draft: MailDraft;
      files: string[];
      draftId: string | null;
    };
    const store = read();
    const sender =
      store.accounts.find((known) => known.id === account) ??
      fail("other", "mail: unknown mail account");
    if (draft.to.length + draft.cc.length + draft.bcc.length === 0) {
      fail("other", "mail: the mail has no recipient");
    }
    for (const address of [...draft.to, ...draft.cc, ...draft.bcc]) {
      if (!address.includes("@")) fail("other", `mail: not a valid address: ${address}`);
    }
    failSwitch();
    const sent = JSON.parse(globalThis.localStorage?.getItem(SENT_KEY) ?? "[]") as unknown[];
    sent.push({ account, draft, files });
    globalThis.localStorage?.setItem(SENT_KEY, JSON.stringify(sent));
    const folder = roleFolder(store, account, "sent");
    if (folder) {
      const uid =
        Math.max(0, ...store.mails.filter((m) => m.folder === folder.id).map((m) => m.uid)) + 1;
      store.mails.push({
        folder: folder.id,
        uid,
        flags: 1,
        received: Date.now(),
        size: draft.text.length,
        summary: {
          subject: draft.subject,
          from: { name: sender.displayName, address: sender.address },
          to: draft.to.map((address) => ({ name: "", address })),
          cc: draft.cc.map((address) => ({ name: "", address })),
          replyTo: [],
          date: Date.now(),
          messageId: `sent-${uid}@example.org`,
          inReplyTo: draft.inReplyTo,
          references: draft.references,
          attachments: files.length > 0,
        },
        text: draft.text,
        html: null,
        blockedImages: 0,
        attachments: [],
      });
    }
    if (draftId) store.drafts = store.drafts.filter((known) => known.id !== draftId);
    write(store);
    return { savedCopy: folder !== undefined };
  },
  mail_save_draft: (payload): string => {
    fakeVaultUnlocked(true);
    const { id, account, draft } = payload as {
      id: string | null;
      account: string;
      draft: MailDraft;
    };
    const store = read();
    const known = store.drafts.find((item) => item.id === id);
    const saved: MailDraftItem = {
      id: known?.id ?? `draft-${store.nextId++}`,
      account,
      modified: Date.now(),
      draft,
    };
    store.drafts = known
      ? store.drafts.map((item) => (item.id === saved.id ? saved : item))
      : [...store.drafts, saved];
    write(store);
    return saved.id;
  },
  mail_drafts: (payload): MailDraftItem[] => {
    fakeVaultUnlocked(true);
    const { account } = payload as { account: string };
    return read()
      .drafts.filter((draft) => draft.account === account)
      .sort((a, b) => b.modified - a.modified);
  },
  mail_delete_draft: (payload) => {
    fakeVaultUnlocked(true);
    const { id } = payload as { id: string };
    const store = read();
    store.drafts = store.drafts.filter((draft) => draft.id !== id);
    write(store);
  },
};

/** Back to "no accounts" – between tests. */
export function resetFakeMail(): void {
  for (const key of [STORE_KEY, FAIL_KEY, PICK_KEY, SENT_KEY, OPENED_KEY]) {
    globalThis.localStorage?.removeItem(key);
  }
}
