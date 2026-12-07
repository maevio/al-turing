// ENIGMA for web mode (fake backend): the behaviour of the Rust commands in simple form, so the
// interface can be shown and tested in the browser. Nothing here is encrypted – the "file" is JSON
// in localStorage (it survives a reload, the unlocked state does not, as in the app).
import type {
  GeneratedPassword,
  GeneratorOptions,
  TotpCode,
  VaultEntry,
  VaultEntryDetail,
  VaultEntryDraft,
  VaultMergeCount,
  VaultSettings,
  VaultStatus,
} from "../core/ipc";

const FILE_KEY = "fake.enigma";
/** Test switches: a shorter idle time and clipboard time in seconds, files a dialog "returns". */
const IDLE_KEY = "fake.enigmaIdleSeconds";
const CLIPBOARD_KEY = "fake.enigmaClipboardSeconds";
const CSV_KEY = "fake.enigmaCsv";
const OTHER_VAULT_KEY = "fake.enigmaOtherVault";
/** What a test can read back: the copied text and the last export. */
const COPIED_KEY = "fake.enigmaCopied";
const EXPORT_KEY = "fake.enigmaExport";

interface StoredEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  totp: string;
  tags: string[];
  favorite: boolean;
  createdAt: number;
  modifiedAt: number;
  passwordChangedAt: number;
  history: { password: string; replacedAt: number }[];
  deletedAt: number | null;
}

interface StoredVault {
  password: string;
  entries: StoredEntry[];
  settings: VaultSettings;
}

const DEFAULT_SETTINGS: VaultSettings = {
  autoLockMinutes: 5,
  lockOnLeave: true,
  clipboardSeconds: 30,
};

const COMMON = [
  "password",
  "passwort",
  "123456",
  "12345678",
  "qwertz",
  "qwerty",
  "hallo",
  "geheim",
];

let unlocked = false;
let lastUsed = 0;
let failed = 0;
let blockedUntil = 0;
let copies = 0;
let pendingImport: StoredVault | null = null;

function fail(kind: string, message: string): never {
  throw { kind, message };
}

function read(): StoredVault | null {
  const text = globalThis.localStorage?.getItem(FILE_KEY);
  return text ? (JSON.parse(text) as StoredVault) : null;
}

function write(vault: StoredVault): void {
  globalThis.localStorage?.setItem(FILE_KEY, JSON.stringify(vault));
}

function switchValue(key: string): number | null {
  const text = globalThis.localStorage?.getItem(key);
  return text ? Number(text) : null;
}

function idleSeconds(vault: StoredVault): number {
  return switchValue(IDLE_KEY) ?? vault.settings.autoLockMinutes * 60;
}

/** The unlocked vault; locks first if it was idle for too long. Counts as use. */
function open(): StoredVault {
  const vault = read();
  if (vault && unlocked && Date.now() - lastUsed >= idleSeconds(vault) * 1000) unlocked = false;
  if (!vault || !unlocked) fail("vaultLocked", "the vault is locked");
  lastUsed = Date.now();
  return vault;
}

/**
 * For fake mail (fakeMail.ts): fails with "vaultLocked" unless the vault is unlocked, as the
 * mail commands do; counts as use only with `touch` (background fetching does not).
 */
export function fakeVaultUnlocked(touch: boolean): void {
  const vault = read();
  if (vault && unlocked && Date.now() - lastUsed >= idleSeconds(vault) * 1000) unlocked = false;
  if (!vault || !unlocked) fail("vaultLocked", "the vault is locked");
  if (touch) lastUsed = Date.now();
}

function status(): VaultStatus {
  const vault = read();
  if (vault && unlocked && Date.now() - lastUsed >= idleSeconds(vault) * 1000) unlocked = false;
  const open = vault !== null && unlocked;
  return {
    exists: vault !== null,
    unlocked: open,
    settings: open ? vault.settings : null,
    locksInSeconds: open
      ? Math.max(0, Math.ceil(idleSeconds(vault) - (Date.now() - lastUsed) / 1000))
      : null,
    waitSeconds: Math.max(0, Math.ceil((blockedUntil - Date.now()) / 1000)),
  };
}

/** A rough stand-in for the estimate in the core (strength.rs): same scale, simpler rules. */
export function fakeStrength(password: string): number {
  const lower = password.toLowerCase();
  const base = lower.replace(/[^a-zäöüß]+$/u, "");
  if (!password || COMMON.includes(lower) || COMMON.includes(base)) return 0;
  if (/^[A-Za-zÄÖÜäöüß]{1,12}\d{0,4}[^A-Za-z0-9]{0,2}$/u.test(password)) return 1;
  const pool =
    (/[a-z]/.test(password) ? 26 : 0) +
    (/[A-Z]/.test(password) ? 26 : 0) +
    (/\d/.test(password) ? 10 : 0) +
    (/[^A-Za-z0-9]/.test(password) ? 33 : 0);
  const distinct = new Set(password).size;
  const bits = Math.min(password.length, distinct * 2) * Math.log2(Math.max(pool, 2));
  return bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
}

function checkNewPassword(password: string): void {
  if ([...password].length < 10) fail("other", "vault: the master password is too short");
  if (fakeStrength(password) < 2) fail("other", "vault: the master password is too easy to guess");
}

function summary(entry: StoredEntry, vault: StoredVault): VaultEntry {
  const uses = vault.entries.filter(
    (other) =>
      other.deletedAt === null && other.password !== "" && other.password === entry.password,
  ).length;
  return {
    id: entry.id,
    title: entry.title,
    username: entry.username,
    url: entry.url,
    tags: entry.tags,
    favorite: entry.favorite,
    modifiedAt: entry.modifiedAt,
    passwordChangedAt: entry.passwordChangedAt,
    deletedAt: entry.deletedAt,
    hasTotp: entry.totp !== "",
    hasNotes: entry.notes !== "",
    strength: entry.password === "" ? null : fakeStrength(entry.password),
    reused: entry.deletedAt === null && uses > 1,
  };
}

function entryOf(vault: StoredVault, id: string): StoredEntry {
  return vault.entries.find((entry) => entry.id === id) ?? fail("other", "vault: unknown entry");
}

function base32(text: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text.toUpperCase().replace(/[\s=-]/g, "")) {
    const value = alphabet.indexOf(char);
    if (value < 0) fail("other", "vault: one-time code: the secret is not Base32");
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  if (bytes.length === 0) fail("other", "vault: one-time code: the secret is empty");
  return Uint8Array.from(bytes);
}

/** The secret of an `otpauth://` address or the text itself. */
function totpSecret(input: string): Uint8Array {
  const match = /^otpauth:\/\/totp\/[^?]*\?(?:.*&)?secret=([^&]+)/i.exec(input.trim());
  return base32(match?.[1] ? decodeURIComponent(match[1]) : input);
}

/** RFC 6238 with SHA-1, six digits, 30 seconds – what plain secrets use. */
async function totp(secret: string): Promise<TotpCode> {
  const period = 30;
  const seconds = Math.floor(Date.now() / 1000);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setUint32(4, Math.floor(seconds / period));
  const key = await crypto.subtle.importKey(
    "raw",
    totpSecret(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const hash = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter.buffer));
  const at = (index: number) => hash[index] ?? 0;
  const offset = at(hash.length - 1) & 0x0f;
  const number =
    ((at(offset) & 0x7f) << 24) | (at(offset + 1) << 16) | (at(offset + 2) << 8) | at(offset + 3);
  return {
    code: String(number % 1_000_000).padStart(6, "0"),
    secondsLeft: period - (seconds % period),
    period,
  };
}

function randomBelow(bound: number): number {
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % bound);
  const value = new Uint32Array(1);
  let drawn = limit;
  while (drawn >= limit) {
    crypto.getRandomValues(value);
    drawn = value[0] ?? limit;
  }
  return drawn % bound;
}

function generate(options: GeneratorOptions): GeneratedPassword {
  const ambiguous = "Il1O0o|";
  const classes = [
    options.lower ? "abcdefghijklmnopqrstuvwxyz" : "",
    options.upper ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "",
    options.digits ? "0123456789" : "",
    options.symbols ? "!#$%&()*+,-./:;<=>?@[]^_{|}~" : "",
  ]
    .map((characters) =>
      [...characters].filter((c) => !(options.avoidAmbiguous && ambiguous.includes(c))),
    )
    .filter((characters) => characters.length > 0);
  if (classes.length === 0) fail("other", "vault: choose at least one kind of character");
  const alphabet = classes.flat();
  const length = Math.min(128, Math.max(4, Math.round(options.length)));
  for (;;) {
    const password = Array.from({ length }, () => alphabet[randomBelow(alphabet.length)]).join("");
    if (classes.every((characters) => characters.some((c) => password.includes(c)))) {
      return { password, strength: fakeStrength(password) };
    }
  }
}

function newId(): string {
  return crypto.randomUUID();
}

function save(draft: VaultEntryDraft): string {
  const vault = open();
  const now = Date.now();
  const tags = draft.tags
    .map((tag) => tag.trim())
    .filter(
      (tag, index, all) =>
        tag && all.findIndex((t) => t.toLowerCase() === tag.toLowerCase()) === index,
    );
  if (draft.totp?.trim()) totpSecret(draft.totp);
  let entry: StoredEntry;
  if (draft.id === null) {
    entry = {
      id: newId(),
      title: "",
      username: "",
      password: "",
      url: "",
      notes: "",
      totp: "",
      tags: [],
      favorite: false,
      createdAt: now,
      modifiedAt: now,
      passwordChangedAt: now,
      history: [],
      deletedAt: null,
    };
    vault.entries.push(entry);
  } else {
    entry = entryOf(vault, draft.id);
  }
  Object.assign(entry, {
    title: draft.title.trim(),
    username: draft.username,
    url: draft.url.trim(),
    notes: draft.notes,
    tags,
    favorite: draft.favorite,
    modifiedAt: now,
  });
  if (draft.password !== null && draft.password !== entry.password) {
    if (entry.password) {
      entry.history = [{ password: entry.password, replacedAt: now }, ...entry.history].slice(
        0,
        10,
      );
    }
    entry.password = draft.password;
    entry.passwordChangedAt = now;
  }
  if (draft.totp !== null) entry.totp = draft.totp.trim();
  write(vault);
  return entry.id;
}

function merge(incoming: StoredEntry[]): VaultMergeCount {
  const vault = open();
  const count = { added: 0, updated: 0, unchanged: 0 };
  for (const entry of incoming) {
    const index = vault.entries.findIndex((candidate) => candidate.id === entry.id);
    const own = vault.entries[index];
    if (!own) {
      vault.entries.push(entry);
      count.added++;
    } else if (entry.modifiedAt > own.modifiedAt) {
      vault.entries[index] = entry;
      count.updated++;
    } else {
      count.unchanged++;
    }
  }
  write(vault);
  return count;
}

/** "name,url,username,password" with a header row; quotes are not needed in the tests. */
function importCsv(text: string): VaultMergeCount {
  const vault = open();
  const [header = "", ...rows] = text.trim().split("\n");
  const columns = header.split(",").map((name) => name.trim().toLowerCase());
  if (!columns.includes("password")) fail("other", "vault: the file has no password column");
  const count = { added: 0, updated: 0, unchanged: 0 };
  const now = Date.now();
  for (const row of rows) {
    const cells = row.split(",");
    const cell = (name: string) => cells[columns.indexOf(name)]?.trim() ?? "";
    const [title, url, username, password] = [
      cell("name"),
      cell("url"),
      cell("username"),
      cell("password"),
    ];
    const known = vault.entries.some(
      (entry) =>
        entry.deletedAt === null &&
        entry.title === title &&
        entry.username === username &&
        entry.url === url &&
        entry.password === password,
    );
    if (known) {
      count.unchanged++;
      continue;
    }
    vault.entries.push({
      id: newId(),
      title,
      username,
      password,
      url,
      notes: "",
      totp: "",
      tags: [],
      favorite: false,
      createdAt: now,
      modifiedAt: now,
      passwordChangedAt: now,
      history: [],
      deletedAt: null,
    });
    count.added++;
  }
  write(vault);
  return count;
}

function copy(text: string, secret: boolean): number | null {
  const vault = open();
  globalThis.localStorage?.setItem(COPIED_KEY, text);
  void globalThis.navigator?.clipboard?.writeText(text).catch(() => {});
  if (!secret) return null;
  const seconds = switchValue(CLIPBOARD_KEY) ?? vault.settings.clipboardSeconds;
  const mine = ++copies;
  setTimeout(() => {
    if (copies !== mine || globalThis.localStorage?.getItem(COPIED_KEY) !== text) return;
    globalThis.localStorage?.removeItem(COPIED_KEY);
    void globalThis.navigator?.clipboard?.writeText("").catch(() => {});
  }, seconds * 1000);
  return vault.settings.clipboardSeconds;
}

type Handler = (payload: unknown) => unknown;

export const enigmaHandlers: Record<string, Handler> = {
  enigma_status: () => status(),
  enigma_touch: () => {
    if (status().unlocked) lastUsed = Date.now();
  },
  enigma_create: (payload) => {
    const { password } = payload as { password: string };
    if (read()) fail("other", "vault: a vault exists already");
    checkNewPassword(password);
    write({ password, entries: [], settings: { ...DEFAULT_SETTINGS } });
    unlocked = true;
    lastUsed = Date.now();
    return status();
  },
  enigma_unlock: (payload) => {
    const { password } = payload as { password: string };
    const vault = read() ?? fail("other", "vault: there is no vault yet");
    if (Date.now() < blockedUntil) fail("vaultWait", "wait before the next try");
    if (vault.password !== password) {
      failed++;
      if (failed > 2) blockedUntil = Date.now() + Math.min(60, 2 ** (failed - 2)) * 1000;
      fail("wrongPassword", "wrong master password");
    }
    failed = 0;
    blockedUntil = 0;
    unlocked = true;
    lastUsed = Date.now();
    return status();
  },
  enigma_lock: () => {
    unlocked = false;
    pendingImport = null;
  },
  enigma_entries: (): VaultEntry[] => {
    const vault = open();
    return vault.entries.map((entry) => summary(entry, vault));
  },
  enigma_entry: (payload): VaultEntryDetail => {
    const vault = open();
    const entry = entryOf(vault, (payload as { id: string }).id);
    return {
      ...summary(entry, vault),
      notes: entry.notes,
      createdAt: entry.createdAt,
      history: entry.history.map((old) => old.replacedAt),
    };
  },
  enigma_reveal: (payload) => {
    const { id, old } = payload as { id: string; old: number | null };
    const entry = entryOf(open(), id);
    if (old === null || old === undefined) return entry.password;
    return entry.history[old]?.password ?? fail("other", "vault: unknown earlier password");
  },
  enigma_save_entry: (payload) => save((payload as { draft: VaultEntryDraft }).draft),
  enigma_trash: (payload) => {
    const { ids, trashed } = payload as { ids: string[]; trashed: boolean };
    const vault = open();
    for (const id of ids) {
      const entry = entryOf(vault, id);
      entry.deletedAt = trashed ? Date.now() : null;
      entry.modifiedAt = Date.now();
    }
    write(vault);
  },
  enigma_purge: (payload) => {
    const { ids } = payload as { ids: string[] };
    const vault = open();
    for (const id of ids) {
      if (entryOf(vault, id).deletedAt === null) {
        fail("other", "vault: only entries in the trash can be removed for good");
      }
    }
    vault.entries = vault.entries.filter((entry) => !ids.includes(entry.id));
    write(vault);
    return ids.length;
  },
  enigma_totp: (payload) => {
    const entry = entryOf(open(), (payload as { id: string }).id);
    if (!entry.totp) fail("other", "vault: the entry has no one-time code");
    return totp(entry.totp);
  },
  enigma_copy: async (payload) => {
    const { id, field } = payload as { id: string; field: string };
    const entry = entryOf(open(), id);
    if (field === "username") return { clearsInSeconds: copy(entry.username, false) };
    const text = field === "totp" ? (await totp(entry.totp)).code : entry.password;
    return { clearsInSeconds: copy(text, true) };
  },
  enigma_generate: (payload) => generate((payload as { options: GeneratorOptions }).options),
  enigma_strength: (payload) => fakeStrength((payload as { password: string }).password),
  enigma_set_settings: (payload) => {
    const { settings } = payload as { settings: VaultSettings };
    const vault = open();
    vault.settings = {
      autoLockMinutes: Math.min(240, Math.max(1, settings.autoLockMinutes)),
      lockOnLeave: settings.lockOnLeave,
      clipboardSeconds: Math.min(600, Math.max(5, settings.clipboardSeconds)),
    };
    write(vault);
    return status();
  },
  enigma_change_password: (payload) => {
    const request = payload as { current: string; new: string; removeBackups: boolean };
    const vault = open();
    if (vault.password !== request.current) fail("wrongPassword", "wrong master password");
    checkNewPassword(request.new);
    vault.password = request.new;
    write(vault);
    return { removedBackups: request.removeBackups ? 1 : 0, oldCopiesLeft: false };
  },
  enigma_export: () => {
    const vault = open();
    globalThis.localStorage?.setItem(EXPORT_KEY, JSON.stringify(vault));
    return "alturing-enigma.enigma";
  },
  enigma_import_csv: () => {
    open();
    const text = globalThis.localStorage?.getItem(CSV_KEY);
    return text ? importCsv(text) : null;
  },
  enigma_pick_vault: () => {
    open();
    const text = globalThis.localStorage?.getItem(OTHER_VAULT_KEY);
    pendingImport = text ? (JSON.parse(text) as StoredVault) : null;
    return pendingImport ? "anderer-tresor.enigma" : null;
  },
  enigma_import_vault: (payload) => {
    const { password } = payload as { password: string };
    if (!pendingImport) fail("invalidRequest", "no vault file was picked");
    if (pendingImport.password !== password) fail("wrongPassword", "wrong master password");
    const count = merge(pendingImport.entries);
    pendingImport = null;
    return count;
  },
};

/** Back to "no vault, locked" – between tests. */
export function resetFakeEnigma(): void {
  unlocked = false;
  lastUsed = 0;
  failed = 0;
  blockedUntil = 0;
  pendingImport = null;
  globalThis.localStorage?.removeItem(FILE_KEY);
}
