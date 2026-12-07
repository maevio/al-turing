// Server settings of common mail providers (M26, docs/MAIL.md §1). The provider names are only
// used to pick the right servers. "oauthOnly" providers no longer accept a password for IMAP
// and SMTP; the app does not support their sign-in yet (docs/MAIL.md §6).
import type { MailServer } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";

export interface MailPreset {
  id: string;
  /** The provider's own name. */
  label: string;
  /** Domains of addresses at this provider, to suggest it while typing. */
  domains: string[];
  imap: MailServer;
  smtp: MailServer;
  /** What the provider wants before a mail program may sign in. */
  hint: MessageKey | null;
  oauthOnly?: boolean;
}

const tls = (host: string, port = 993): MailServer => ({ host, port, security: "tls" });
const startTls = (host: string): MailServer => ({ host, port: 587, security: "startTls" });

export const PRESETS: MailPreset[] = [
  {
    id: "gmail",
    label: "Gmail",
    domains: ["gmail.com", "googlemail.com"],
    imap: tls("imap.gmail.com"),
    smtp: tls("smtp.gmail.com", 465),
    hint: "mail.preset.appPassword",
  },
  {
    id: "icloud",
    label: "iCloud",
    domains: ["icloud.com", "me.com", "mac.com"],
    imap: tls("imap.mail.me.com"),
    smtp: startTls("smtp.mail.me.com"),
    hint: "mail.preset.appPassword",
  },
  {
    id: "gmx",
    label: "GMX",
    domains: ["gmx.de", "gmx.net", "gmx.at", "gmx.ch"],
    imap: tls("imap.gmx.net"),
    smtp: startTls("mail.gmx.net"),
    hint: "mail.preset.enableImap",
  },
  {
    id: "webde",
    label: "WEB.DE",
    domains: ["web.de"],
    imap: tls("imap.web.de"),
    smtp: startTls("smtp.web.de"),
    hint: "mail.preset.enableImap",
  },
  {
    id: "tonline",
    label: "T-Online",
    domains: ["t-online.de", "magenta.de"],
    imap: tls("secureimap.t-online.de"),
    smtp: tls("securesmtp.t-online.de", 465),
    hint: "mail.preset.mailPassword",
  },
  {
    id: "posteo",
    label: "Posteo",
    domains: ["posteo.de", "posteo.net"],
    imap: tls("posteo.de"),
    smtp: tls("posteo.de", 465),
    hint: null,
  },
  {
    id: "mailboxorg",
    label: "mailbox.org",
    domains: ["mailbox.org"],
    imap: tls("imap.mailbox.org"),
    smtp: tls("smtp.mailbox.org", 465),
    hint: null,
  },
  {
    id: "ionos",
    label: "IONOS",
    domains: ["ionos.de"],
    imap: tls("imap.ionos.de"),
    smtp: tls("smtp.ionos.de", 465),
    hint: null,
  },
  {
    id: "yahoo",
    label: "Yahoo",
    domains: ["yahoo.com", "yahoo.de", "ymail.com"],
    imap: tls("imap.mail.yahoo.com"),
    smtp: tls("smtp.mail.yahoo.com", 465),
    hint: "mail.preset.appPassword",
  },
  {
    id: "microsoft",
    label: "Outlook.com / Hotmail",
    domains: [
      "outlook.com",
      "outlook.de",
      "hotmail.com",
      "hotmail.de",
      "live.com",
      "live.de",
      "msn.com",
    ],
    imap: tls("outlook.office365.com"),
    smtp: startTls("smtp-mail.outlook.com"),
    hint: null,
    oauthOnly: true,
  },
];

export const OTHER_PRESET = "other";

/** The provider of an address, if it is a known one. */
export function presetForAddress(address: string): MailPreset | undefined {
  const domain = address.split("@")[1]?.trim().toLowerCase();
  return domain ? PRESETS.find((preset) => preset.domains.includes(domain)) : undefined;
}

/** A first guess for unknown providers: the usual names and the ports with TLS from the start. */
export function guessedServers(address: string): { imap: MailServer; smtp: MailServer } {
  const domain = address.split("@")[1]?.trim().toLowerCase() ?? "";
  return {
    imap: tls(domain ? `imap.${domain}` : ""),
    smtp: tls(domain ? `smtp.${domain}` : "", 465),
  };
}
