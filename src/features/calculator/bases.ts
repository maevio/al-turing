// Number systems for the calculator (M24): whole numbers of any size (BigInt) read and written in
// binary, octal, decimal and hexadecimal, their bit pattern in a register of 8 to 64 bits (two's
// complement) and the character a number stands for.

export type Base = 2 | 8 | 10 | 16;
export const BASES: readonly Base[] = [2, 8, 10, 16];

export type Width = 8 | 16 | 32 | 64;
export const WIDTHS: readonly Width[] = [8, 16, 32, 64];

const PREFIX: Record<Base, string> = { 2: "0b", 8: "0o", 10: "", 16: "0x" };
const VALID: Record<Base, RegExp> = {
  2: /^[01]+$/,
  8: /^[0-7]+$/,
  10: /^\d+$/,
  16: /^[0-9a-f]+$/i,
};
// Digits per group when written out: nibbles for binary and hex, thousands for decimal.
const GROUP: Record<Base, number> = { 2: 4, 8: 3, 10: 3, 16: 4 };
// Far more than any register; keeps a pasted novel from freezing the view.
const MAX_DIGITS = 512;

/** The base a prefix names (0x, 0b, 0o), or null without one. */
export function detectBase(text: string): Base | null {
  const start = text.trim().replace(/^-/, "").slice(0, 2).toLowerCase();
  if (start === "0x") return 16;
  if (start === "0b") return 2;
  if (start === "0o") return 8;
  return null;
}

/**
 * Reads a whole number written in `base`. Spaces, underscores and apostrophes between the digits
 * are allowed (as the grouping of `formatInBase`), so are a minus sign and the prefix of the base.
 */
export function parseInBase(text: string, base: Base): bigint | null {
  let digits = text.replace(/[\s_']/g, "");
  const negative = digits.startsWith("-");
  if (negative) digits = digits.slice(1);
  const prefix = PREFIX[base];
  if (prefix && digits.toLowerCase().startsWith(prefix)) digits = digits.slice(2);
  if (digits.length > MAX_DIGITS || !VALID[base].test(digits)) return null;
  const magnitude = BigInt(`${prefix}${digits}`);
  return negative ? -magnitude : magnitude;
}

function group(digits: string, size: number): string {
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= size) {
    groups.unshift(digits.slice(Math.max(0, end - size), end));
  }
  return groups.join(" ");
}

/** A whole number in `base`; grouped, binary is filled up to whole nibbles. Hex in capitals. */
export function formatInBase(value: bigint, base: Base, grouped = true): string {
  const negative = value < 0n;
  let digits = (negative ? -value : value).toString(base);
  if (base === 16) digits = digits.toUpperCase();
  if (grouped) {
    const size = GROUP[base];
    if (base === 2) digits = digits.padStart(Math.ceil(digits.length / size) * size, "0");
    digits = group(digits, size);
  }
  return negative ? `-${digits}` : digits;
}

/** The bit pattern of `value` in `width` bits written out in `base`, all positions shown. */
export function formatPattern(pattern: bigint, width: Width, base: 2 | 16): string {
  const length = base === 2 ? width : width / 4;
  const digits = pattern.toString(base).toUpperCase().padStart(length, "0");
  return group(digits, 4);
}

/** How many bits the amount of a number needs (at least one). */
export function bitsNeeded(value: bigint): number {
  const magnitude = value < 0n ? -value : value;
  return magnitude === 0n ? 1 : magnitude.toString(2).length;
}

/**
 * The bit pattern of a whole number in a register of `width` bits: negative numbers in two's
 * complement. Null when it fits neither as a signed nor as an unsigned number.
 */
export function bitPattern(value: bigint, width: Width): bigint | null {
  const size = 1n << BigInt(width);
  if (value >= size || value < -(size >> 1n)) return null;
  return value < 0n ? size + value : value;
}

/** A bit pattern read as a signed number (two's complement). */
export function asSigned(pattern: bigint, width: Width): bigint {
  const size = 1n << BigInt(width);
  return pattern >= size >> 1n ? pattern - size : pattern;
}

// The short names of the ASCII control characters, as in every ASCII table.
const CONTROL = [
  "NUL",
  "SOH",
  "STX",
  "ETX",
  "EOT",
  "ENQ",
  "ACK",
  "BEL",
  "BS",
  "HT",
  "LF",
  "VT",
  "FF",
  "CR",
  "SO",
  "SI",
  "DLE",
  "DC1",
  "DC2",
  "DC3",
  "DC4",
  "NAK",
  "SYN",
  "ETB",
  "CAN",
  "EM",
  "SUB",
  "ESC",
  "FS",
  "GS",
  "RS",
  "US",
];

export interface Character {
  /** The character itself, or the short name of a control character. */
  shown: string;
  control: boolean;
  /** As Unicode writes it, e.g. U+0041. */
  codePoint: string;
}

/** The character a number stands for in ASCII and Unicode, or null when it stands for none. */
export function characterOf(value: bigint): Character | null {
  if (value < 0n || value > 0x10ffffn) return null;
  const code = Number(value);
  // Halves of UTF-16 pairs are no characters of their own.
  if (code >= 0xd800 && code <= 0xdfff) return null;
  const codePoint = `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
  if (code < 32) return { shown: CONTROL[code] as string, control: true, codePoint };
  if (code === 127) return { shown: "DEL", control: true, codePoint };
  if (code === 32) return { shown: "SP", control: true, codePoint };
  if (code > 127 && code < 160) return null;
  return { shown: String.fromCodePoint(code), control: false, codePoint };
}
