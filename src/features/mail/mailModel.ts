// What the mail area shows and writes (M26): addresses, replies and forwards, the order of
// folders, links in plain text. Pure functions; the texts that need translating come in as
// arguments.
import type {
  MailAccountView,
  MailDraft,
  MailFolder,
  MailMessage,
  MailPerson,
  MailRole,
} from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";
import { type DateFormats, formatDay, formatTime } from "../../ui/dateFormat";

export const EMPTY_DRAFT: MailDraft = {
  to: [],
  cc: [],
  bcc: [],
  subject: "",
  text: "",
  inReplyTo: "",
  references: [],
};

/** "Name <address>", or the address alone. */
export function personText(person: MailPerson): string {
  return person.name && person.name !== person.address
    ? `${person.name} <${person.address}>`
    : person.address;
}

/**
 * A name that itself looks like an address other than the real one – a common trick to pass off
 * a mail as coming from someone else (docs/MAIL.md §2).
 */
export function misleadingName(person: MailPerson | null): boolean {
  if (!person) return false;
  const shown = person.name.match(/[^\s<>"'()]+@[^\s<>"'()]+\.[a-z]{2,}/i)?.[0];
  return shown !== undefined && shown.toLowerCase() !== person.address.toLowerCase();
}

/** The reply-to addresses if they differ from the sender: worth showing. */
export function otherReplyTo(message: Pick<MailMessage, "summary">): MailPerson[] {
  const from = message.summary.from?.address.toLowerCase();
  return message.summary.replyTo.filter((person) => person.address.toLowerCase() !== from);
}

/**
 * Splits what was typed into an address field into single addresses: at commas, semicolons and
 * line breaks, but not inside quotes or angle brackets ("Muster, Anna" <anna@example.org>).
 */
export function splitAddresses(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let angled = false;
  for (const char of text) {
    if (char === '"' && !angled) quoted = !quoted;
    else if (char === "<" && !quoted) angled = true;
    else if (char === ">" && !quoted) angled = false;
    if (!quoted && !angled && (char === "," || char === ";" || char === "\n")) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** The bare address of an entry like `Anna <anna@example.org>`. */
export function addressOf(entry: string): string {
  return (entry.match(/<([^<>]+)>\s*$/)?.[1] ?? entry).trim().toLowerCase();
}

/** Addresses that are not obviously wrong; the core checks them properly when sending. */
export function looksLikeAddress(entry: string): boolean {
  return /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(addressOf(entry));
}

/** The signature below a text, after the usual "-- " line. */
export function withSignature(text: string, signature: string): string {
  const trimmed = signature.trim();
  return trimmed ? `${text}\n\n-- \n${trimmed}` : text;
}

function prefixed(prefix: string, subject: string, known: RegExp): string {
  const text = subject.trim();
  return known.test(text) ? text : `${prefix} ${text}`.trim();
}

function quoted(text: string): string {
  return text
    .replace(/\s+$/, "")
    .split("\n")
    .map((line) => (line.startsWith(">") ? `>${line}` : `> ${line}`))
    .join("\n");
}

/**
 * A reply to `message` from `account`. With `all`, the other recipients go into Cc (without the
 * own address). `header` introduces the quote, e.g. "On … Anna wrote:".
 */
export function replyDraft(
  message: MailMessage,
  account: MailAccountView,
  all: boolean,
  header: string,
): MailDraft {
  const own = account.address.toLowerCase();
  const summary = message.summary;
  const to = (
    summary.replyTo.length > 0 ? summary.replyTo : summary.from ? [summary.from] : []
  ).map(personText);
  const taken = new Set(to.map(addressOf));
  taken.add(own);
  const cc = all
    ? [...summary.to, ...summary.cc].map(personText).filter((entry) => {
        const address = addressOf(entry);
        if (taken.has(address)) return false;
        taken.add(address);
        return true;
      })
    : [];
  const references = [...summary.references, summary.messageId].filter(Boolean).slice(-50);
  return {
    ...EMPTY_DRAFT,
    to,
    cc,
    subject: prefixed("Re:", summary.subject, /^(re|aw|antw|sv):/i),
    text: withSignature(`\n\n${header}\n${quoted(message.text)}`, account.signature),
    inReplyTo: summary.messageId,
    references,
  };
}

/** A forward of `message`; `header` lists sender, date, subject and recipients of the original. */
export function forwardDraft(
  message: MailMessage,
  account: MailAccountView,
  header: string,
): MailDraft {
  return {
    ...EMPTY_DRAFT,
    subject: prefixed("Fwd:", message.summary.subject, /^(fwd?|wg):/i),
    text: withSignature(`\n\n${header}\n\n${message.text.replace(/\s+$/, "")}`, account.signature),
  };
}

/** Whether a draft holds anything worth keeping. */
export function hasContent(draft: MailDraft): boolean {
  return (
    draft.to.length + draft.cc.length + draft.bcc.length > 0 ||
    draft.subject.trim() !== "" ||
    draft.text.trim() !== ""
  );
}

const ROLE_ORDER: MailRole[] = ["inbox", "drafts", "sent", "archive", "junk", "trash"];

/** Folders in a fixed order: the usual ones first, then the others by name. */
export function sortedFolders(folders: MailFolder[], locale?: string): MailFolder[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const rank = (folder: MailFolder) => {
    const index = folder.role ? ROLE_ORDER.indexOf(folder.role) : -1;
    return index < 0 ? ROLE_ORDER.length : index;
  };
  return [...folders].sort((a, b) => rank(a) - rank(b) || collator.compare(a.label, b.label));
}

export type TextPart =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string };

/** Plain text cut into text and links (web addresses and mail addresses). */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const pattern = /\bhttps?:\/\/[^\s<>"]+|[^\s<>"()@]+@[^\s<>"()@]+\.[a-z]{2,}/gi;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    // Punctuation at the end belongs to the sentence, not the address.
    const found = match[0].replace(/[.,;:!?)\]]+$/, "");
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    parts.push({
      kind: "link",
      text: found,
      href: found.includes("://") ? found : `mailto:${found}`,
    });
    last = start + found.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** The address of a `mailto:` link, if it is one. */
export function mailtoAddress(href: string): string | null {
  if (!href.toLowerCase().startsWith("mailto:")) return null;
  const address = decodeURIComponent(href.slice(7).split("?")[0] ?? "").trim();
  return address || null;
}

/** Links that may leave the app (after asking): web and mail addresses only. */
export function isOpenableLink(href: string): boolean {
  return /^(https?:|mailto:)/i.test(href);
}

const WEB_NAME = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#]\S*)?$/i;

/**
 * True when the text of a link shows a web address other than the one the link opens – a common
 * trick in fake mails ("www.bank.de" that leads somewhere else). Subdomains of the shown name count
 * as the same address.
 */
export function linkMismatch(label: string, href: string): boolean {
  const shown = WEB_NAME.exec(label.trim())?.[1];
  if (!shown) return false;
  let target: string;
  try {
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    target = url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  const name = new URL(`https://${shown}`).hostname.replace(/^www\./, "");
  return target !== name && !target.endsWith(`.${name}`);
}

/**
 * A web address as the browser would load it: names with letters from other alphabets appear in
 * their xn-- form, so a look-alike address can't pass as the real one.
 */
export function shownLink(href: string): string {
  if (!/^https?:/i.test(href)) return href;
  try {
    return new URL(href).href;
  } catch {
    return href;
  }
}

/**
 * A short date for the list: the time today, day and month this year, else the full date. Time and
 * full date follow the formats of this device (SET-12); day and month stay short words ("5. Dez.").
 */
export function listDate(ms: number, now: number, language: string, formats: DateFormats): string {
  if (!ms) return "";
  const date = new Date(ms);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) {
    return formatTime(date, language, formats.time, { hour: "2-digit", minute: "2-digit" });
  }
  if (date.getFullYear() === today.getFullYear()) {
    return date.toLocaleDateString(language, { day: "numeric", month: "short" });
  }
  if (formats.date !== "auto") return formatDay(date, language, formats.date);
  return date.toLocaleDateString(language, { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** The text for a failed mail command (src-tauri/src/commands/mail.rs). */
export function mailErrorKey(error: unknown): MessageKey {
  const kind = (error as { kind?: unknown } | null)?.kind;
  const message = String((error as { message?: unknown } | null)?.message ?? "");
  switch (kind) {
    case "mailAuth":
      return "mail.error.auth";
    case "mailTls":
      return "mail.error.tls";
    case "mailConnect":
      return "mail.error.connect";
    case "mailServer":
      return "mail.error.server";
    case "mailNoTrash":
      return "mail.error.noTrash";
    case "unsafeType":
      return "mail.error.unsafeType";
    case "vaultLocked":
      return "mail.error.locked";
    case "diskFull":
      return "mail.error.diskFull";
    case "permissionDenied":
      return "mail.error.permissionDenied";
    default:
      if (/too large|larger than/.test(message)) return "mail.error.tooLarge";
      if (message.includes("no recipient")) return "mail.error.noRecipient";
      if (message.includes("address")) return "mail.error.address";
      return "mail.error.other";
  }
}

/** Mails are told apart by folder and UID. */
export function mailKey(item: { folder: number; uid: number }): string {
  return `${item.folder}:${item.uid}`;
}
