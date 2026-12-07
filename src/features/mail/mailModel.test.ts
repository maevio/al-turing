import { describe, expect, it } from "vitest";
import type { MailAccountView, MailFolder, MailMessage } from "../../core/ipc";
import {
  addressOf,
  EMPTY_DRAFT,
  forwardDraft,
  hasContent,
  linkMismatch,
  linkParts,
  listDate,
  looksLikeAddress,
  mailErrorKey,
  mailtoAddress,
  misleadingName,
  otherReplyTo,
  replyDraft,
  shownLink,
  sortedFolders,
  splitAddresses,
} from "./mailModel";

const account: MailAccountView = {
  id: "a1",
  name: "Privat",
  displayName: "Ada",
  address: "ada@example.org",
  username: "ada@example.org",
  imap: { host: "imap.example.org", port: 993, security: "tls" },
  smtp: { host: "smtp.example.org", port: 465, security: "tls" },
  signature: "Ada Lovelace",
};

const message: MailMessage = {
  summary: {
    subject: "Treffen",
    from: { name: "Anna", address: "anna@example.org" },
    to: [
      { name: "Ada", address: "ADA@example.org" },
      { name: "Bert", address: "bert@example.org" },
    ],
    cc: [{ name: "", address: "carla@example.org" }],
    replyTo: [],
    date: 0,
    messageId: "m2@example.org",
    inReplyTo: "",
    references: ["m1@example.org"],
    attachments: false,
  },
  text: "Hallo,\n> alt\nbis dann\n",
  html: null,
  blockedImages: 0,
  attachments: [],
};

describe("mail addresses", () => {
  it("splits at commas but not inside quotes or angle brackets", () => {
    expect(
      splitAddresses('"Muster, Anna" <anna@example.org>, bert@example.org;\ncarla@x.de'),
    ).toEqual(['"Muster, Anna" <anna@example.org>', "bert@example.org", "carla@x.de"]);
    expect(splitAddresses(" , ")).toEqual([]);
  });

  it("finds the bare address and rough mistakes", () => {
    expect(addressOf("Anna <Anna@Example.org>")).toBe("anna@example.org");
    expect(looksLikeAddress("Anna <anna@example.org>")).toBe(true);
    expect(looksLikeAddress("anna@")).toBe(false);
    expect(looksLikeAddress("kein Adresse")).toBe(false);
  });

  it("notices a name that pretends to be another address", () => {
    expect(misleadingName({ name: "service@bank.example", address: "x@fremd.example" })).toBe(true);
    expect(misleadingName({ name: "anna@example.org", address: "Anna@example.org" })).toBe(false);
    expect(misleadingName({ name: "Anna Beispiel", address: "x@fremd.example" })).toBe(false);
    expect(misleadingName(null)).toBe(false);
  });

  it("shows a reply-to only where it differs from the sender", () => {
    expect(otherReplyTo(message)).toEqual([]);
    const other = {
      ...message,
      summary: { ...message.summary, replyTo: [{ name: "", address: "x@y.de" }] },
    };
    expect(otherReplyTo(other)).toHaveLength(1);
  });
});

describe("replies and forwards", () => {
  it("answers the sender with a quote, the signature and the thread", () => {
    const draft = replyDraft(message, account, false, "Anna schrieb:");
    expect(draft.to).toEqual(["Anna <anna@example.org>"]);
    expect(draft.cc).toEqual([]);
    expect(draft.subject).toBe("Re: Treffen");
    expect(draft.text).toBe("\n\nAnna schrieb:\n> Hallo,\n>> alt\n> bis dann\n\n-- \nAda Lovelace");
    expect(draft.inReplyTo).toBe("m2@example.org");
    expect(draft.references).toEqual(["m1@example.org", "m2@example.org"]);
  });

  it("answers all without the own address and without doubles", () => {
    const draft = replyDraft(message, account, true, "");
    expect(draft.cc).toEqual(["Bert <bert@example.org>", "carla@example.org"]);
    const answered = { ...message, summary: { ...message.summary, subject: "AW: Treffen" } };
    expect(replyDraft(answered, account, false, "").subject).toBe("AW: Treffen");
  });

  it("forwards with a new subject and no recipients", () => {
    const draft = forwardDraft(message, account, "Weitergeleitete Mail");
    expect(draft.to).toEqual([]);
    expect(draft.subject).toBe("Fwd: Treffen");
    expect(draft.text.startsWith("\n\nWeitergeleitete Mail\n\nHallo,")).toBe(true);
    expect(hasContent(EMPTY_DRAFT)).toBe(false);
    expect(hasContent(draft)).toBe(true);
  });
});

describe("folders and links", () => {
  const folder = (label: string, role: MailFolder["role"]): MailFolder => ({
    id: label.length,
    account: "a1",
    label,
    delimiter: "/",
    role,
    selectable: true,
    total: 0,
    unread: 0,
  });

  it("puts the usual folders first", () => {
    const sorted = sortedFolders([
      folder("Zeug", null),
      folder("Papierkorb", "trash"),
      folder("Arbeit", null),
      folder("INBOX", "inbox"),
      folder("Gesendet", "sent"),
    ]);
    expect(sorted.map((f) => f.label)).toEqual([
      "INBOX",
      "Gesendet",
      "Papierkorb",
      "Arbeit",
      "Zeug",
    ]);
  });

  it("finds web and mail addresses in text, without the sentence's punctuation", () => {
    const parts = linkParts("Siehe https://example.org/a?b=1. Oder anna@example.org!");
    expect(parts).toEqual([
      { kind: "text", text: "Siehe " },
      { kind: "link", text: "https://example.org/a?b=1", href: "https://example.org/a?b=1" },
      { kind: "text", text: ". Oder " },
      { kind: "link", text: "anna@example.org", href: "mailto:anna@example.org" },
      { kind: "text", text: "!" },
    ]);
    expect(mailtoAddress("mailto:anna%40example.org?subject=x")).toBe("anna@example.org");
    expect(mailtoAddress("https://example.org")).toBeNull();
  });
});

describe("mail errors", () => {
  it("names what went wrong", () => {
    expect(mailErrorKey({ kind: "mailAuth", message: "" })).toBe("mail.error.auth");
    expect(mailErrorKey({ kind: "mailTls", message: "" })).toBe("mail.error.tls");
    expect(mailErrorKey({ kind: "unsafeType", message: "" })).toBe("mail.error.unsafeType");
    expect(mailErrorKey({ kind: "other", message: "mail: the mail has no recipient" })).toBe(
      "mail.error.noRecipient",
    );
    expect(
      mailErrorKey({
        kind: "other",
        message: "mail: the attachments are larger than 25 MB together",
      }),
    ).toBe("mail.error.tooLarge");
    expect(mailErrorKey({ kind: "other", message: "mail: the mail is too large (9 bytes)" })).toBe(
      "mail.error.tooLarge",
    );
    expect(mailErrorKey(new Error("boom"))).toBe("mail.error.other");
  });
});

describe("links in HTML mails", () => {
  it("notices text that shows another address than the link opens", () => {
    expect(linkMismatch("www.bank.de", "https://bank-login.example.net/")).toBe(true);
    expect(linkMismatch("https://paypal.com", "https://paypal.com.example.io/x")).toBe(true);
    expect(linkMismatch("bank.de/konto", "https://www.bank.de/konto")).toBe(false);
    expect(linkMismatch("bank.de", "https://login.bank.de/")).toBe(false);
    expect(linkMismatch("Hier klicken", "https://example.net/")).toBe(false);
    expect(linkMismatch("ada@example.org", "mailto:ada@example.org")).toBe(false);
    expect(linkMismatch("www.bank.de", "mailto:x@example.net")).toBe(false);
  });

  it("shows look-alike names in their xn-- form", () => {
    expect(shownLink("https://pаypal.com/login")).toBe("https://xn--pypal-4ve.com/login");
    expect(shownLink("https://example.org/a b")).toBe("https://example.org/a%20b");
    expect(shownLink("mailto:ada@example.org")).toBe("mailto:ada@example.org");
  });
});

describe("dates in the mail list (SET-12)", () => {
  // Friday, 4 December 2026, 15:00.
  const now = new Date(2026, 11, 4, 15).getTime();
  const auto = { date: "auto", time: "auto" } as const;

  it("shows the time today, day and month this year, else the full date", () => {
    expect(listDate(0, now, "de", auto)).toBe("");
    expect(listDate(new Date(2026, 11, 4, 8, 5).getTime(), now, "de", auto)).toBe("08:05");
    expect(listDate(new Date(2026, 4, 3).getTime(), now, "de", auto)).toBe("3. Mai");
    expect(listDate(new Date(2025, 4, 3).getTime(), now, "de", auto)).toBe("03.05.2025");
    expect(listDate(new Date(2025, 4, 3).getTime(), now, "en", auto)).toBe("05/03/2025");
  });

  it("follows the chosen formats for the time and the full date", () => {
    const chosen = { date: "ymd", time: "12h" } as const;
    expect(listDate(new Date(2026, 11, 4, 8, 5).getTime(), now, "de", chosen)).toMatch(
      /^8:05\sAM$/,
    );
    expect(listDate(new Date(2026, 4, 3).getTime(), now, "de", chosen)).toBe("3. Mai");
    expect(listDate(new Date(2025, 4, 3).getTime(), now, "de", chosen)).toBe("2025-05-03");
  });
});
