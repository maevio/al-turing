// Web addresses, e-mail addresses and phone numbers in collections (DB-11, D-137): when a text looks
// like one (the same rules as `plausible_url`, `plausible_email` and `plausible_phone` in
// crates/notiz-core/src/collection/values.rs) and which link opens it.
import { isOpenableUrl } from "../editor/links";

export const LINK_KINDS = ["url", "email", "phone"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const isLinkKind = (type: string): type is LinkKind =>
  (LINK_KINDS as readonly string[]).includes(type);

/** "https://…" and the like, or "mailto:" and "tel:" with something after them. */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\/.|^(mailto|tel):./i;

const withoutPrefix = (text: string, prefix: string): string | null =>
  text.slice(0, prefix.length).toLowerCase() === prefix ? text.slice(prefix.length) : null;

/** A domain like "example.com"; the last name has at least two letters, so "12.5" is none. */
function plausibleDomain(domain: string): boolean {
  const names = domain.split(".");
  const last = names.at(-1) ?? "";
  return (
    names.length >= 2 &&
    names.every((name) => /^[\p{Alphabetic}\p{N}-]+$/u.test(name)) &&
    [...last].length >= 2 &&
    /^\p{Alphabetic}+$/u.test(last)
  );
}

/** A web address with a scheme ("https://…", "mailto:", "tel:") or a domain with port and path. */
export function plausibleUrl(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "" || /\s/.test(trimmed)) return null;
  if (SCHEME.test(trimmed)) return trimmed;
  const host = trimmed.split(/[/?#]/)[0] ?? "";
  const colon = host.lastIndexOf(":");
  const name = colon !== -1 && /^\d+$/.test(host.slice(colon + 1)) ? host.slice(0, colon) : host;
  return plausibleDomain(name) ? trimmed : null;
}

/** An e-mail address, also with "mailto:" in front; it comes back without it. */
export function plausibleEmail(text: string): string | null {
  const trimmed = text.trim();
  const address = withoutPrefix(trimmed, "mailto:") ?? trimmed;
  const at = address.indexOf("@");
  if (at <= 0) return null;
  const local = address.slice(0, at);
  return /^[\p{Alphabetic}\p{N}._%+'-]+$/u.test(local) && plausibleDomain(address.slice(at + 1))
    ? address
    : null;
}

/**
 * A phone number: digits with spaces and - / . ( ), "+" only in front (also inside a bracket), at
 * least three digits; "tel:" in front is left out.
 */
export function plausiblePhone(text: string): string | null {
  const trimmed = text.trim();
  const number = (withoutPrefix(trimmed, "tel:") ?? trimmed).trim();
  let before = "";
  let digits = 0;
  for (const char of number) {
    if (/\d/.test(char)) digits++;
    else if (char === "+" ? before !== "" && before !== "(" : !" -/.()".includes(char)) return null;
    before = char;
  }
  return digits >= 3 ? number : null;
}

function targetOf(kind: LinkKind, text: string): string | null {
  switch (kind) {
    case "url": {
      const url = plausibleUrl(text);
      if (url === null) return null;
      return SCHEME.test(url) ? url : `https://${url}`;
    }
    case "email": {
      const address = plausibleEmail(text);
      return address === null ? null : `mailto:${address}`;
    }
    case "phone": {
      const number = plausiblePhone(text);
      if (number === null) return null;
      // "+49 (0)30 …": the zero in brackets is only dialled from within the country.
      const dialled = number.includes("+") ? number.replace("(0)", "") : number;
      return `tel:${dialled.includes("+") ? "+" : ""}${dialled.replace(/\D/g, "")}`;
    }
  }
}

/**
 * The link that opens a value, or null if it does not look like what its property holds: a web
 * address without a scheme opens with "https://", an e-mail address as "mailto:", a phone number as
 * "tel:" with its digits. Only links the app may hand to the system come back (ED-22).
 */
export function linkTarget(kind: LinkKind, text: string): string | null {
  const target = targetOf(kind, text);
  return target !== null && isOpenableUrl(target) ? target : null;
}
