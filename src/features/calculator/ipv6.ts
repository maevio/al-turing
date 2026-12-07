// IPv6 for the calculator (M24): addresses read in every written form (with "::", an IPv4 part at
// the end, a zone), written out in full and shortened by RFC 5952; with a prefix the network, its
// range and size; the kind of address, the reverse name, the interface ID from a MAC (EUI-64) and
// smaller prefixes. Addresses are 128-bit BigInts.

import { formatIpv4, parseIpv4 } from "./ipv4";

export interface Ipv6 {
  value: bigint;
  /** The zone after "%" (e.g. "eth0" for link-local addresses), or null. */
  zone: string | null;
}

export interface Ipv6Network extends Ipv6 {
  prefix: number;
}

export type Ipv6Kind =
  | "unspecified"
  | "loopback"
  | "ipv4Mapped"
  | "nat64"
  | "teredo"
  | "documentation"
  | "sixToFour"
  | "uniqueLocal"
  | "linkLocal"
  | "multicast"
  | "globalUnicast"
  | "reserved";

const ALL = (1n << 128n) - 1n;

/** The groups of one side of "::"; an IPv4 part is allowed only at the very end. */
function groupsOf(text: string, ipv4AtEnd: boolean): number[] | null {
  if (text === "") return [];
  const parts = text.split(":");
  const groups: number[] = [];
  for (const [index, part] of parts.entries()) {
    if (ipv4AtEnd && index === parts.length - 1 && part.includes(".")) {
      const ipv4 = parseIpv4(part);
      if (ipv4 === null) return null;
      groups.push(ipv4 >>> 16, ipv4 & 0xffff);
    } else if (/^[0-9a-f]{1,4}$/i.test(part)) {
      groups.push(Number.parseInt(part, 16));
    } else {
      return null;
    }
  }
  return groups;
}

function fromGroups(groups: number[]): bigint {
  return groups.reduce((value, group) => (value << 16n) | BigInt(group), 0n);
}

export function groupsOfValue(value: bigint): number[] {
  return Array.from({ length: 8 }, (_, index) =>
    Number((value >> BigInt(112 - index * 16)) & 0xffffn),
  );
}

export function parseIpv6(text: string): Ipv6 | null {
  const trimmed = text.trim().replace(/^\[(.*)\]$/, "$1");
  const [address = "", zone, ...rest] = trimmed.split("%");
  if (rest.length > 0 || zone === "" || (zone !== undefined && !/^[\w.-]+$/.test(zone)))
    return null;
  const halves = address.split("::");
  if (halves.length > 2) return null;
  let groups: number[] | null;
  if (halves.length === 2) {
    const head = groupsOf(halves[0] as string, false);
    const tail = groupsOf(halves[1] as string, true);
    // "::" stands for at least one group of zeros.
    if (!head || !tail || head.length + tail.length > 7) return null;
    groups = [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
  } else {
    groups = groupsOf(address, true);
    if (groups?.length !== 8) return null;
  }
  return { value: fromGroups(groups), zone: zone ?? null };
}

/** Reads an address with or without "/prefix"; without one it stands alone (/128). */
export function parseIpv6Network(text: string): Ipv6Network | null {
  const [addressText = "", prefixText, ...rest] = text.trim().split("/");
  if (rest.length > 0) return null;
  const address = parseIpv6(addressText);
  if (!address) return null;
  if (prefixText === undefined) return { ...address, prefix: 128 };
  if (!/^\d{1,3}$/.test(prefixText.trim())) return null;
  const prefix = Number(prefixText);
  return prefix <= 128 ? { ...address, prefix } : null;
}

/** All eight groups with four digits each. */
export function expand(value: bigint): string {
  return groupsOfValue(value)
    .map((group) => group.toString(16).padStart(4, "0"))
    .join(":");
}

const MAPPED_PREFIX = 0xffffn << 32n;

/**
 * The short form of RFC 5952: small letters, no leading zeros, the longest run of at least two zero
 * groups as "::" (the first on a tie), IPv4-mapped addresses with their IPv4 part.
 */
export function compress(value: bigint): string {
  if (value >> 32n === 0xffffn) return `::ffff:${formatIpv4(Number(value - MAPPED_PREFIX))}`;
  const groups = groupsOfValue(value);
  let bestStart = -1;
  let bestLength = 1;
  for (let start = 0; start < 8; start++) {
    let length = 0;
    while (start + length < 8 && groups[start + length] === 0) length++;
    if (length > bestLength) {
      bestStart = start;
      bestLength = length;
    }
  }
  const text = groups.map((group) => group.toString(16));
  if (bestStart < 0) return text.join(":");
  return `${text.slice(0, bestStart).join(":")}::${text.slice(bestStart + bestLength).join(":")}`;
}

export function maskOf(prefix: number): bigint {
  return (ALL << BigInt(128 - prefix)) & ALL;
}

export interface Ipv6Range {
  network: bigint;
  last: bigint;
  /** How many addresses, as a BigInt: a /64 alone holds 2^64. */
  total: bigint;
}

export function rangeOf({ value, prefix }: { value: bigint; prefix: number }): Ipv6Range {
  const network = value & maskOf(prefix);
  const total = 1n << BigInt(128 - prefix);
  return { network, last: network + total - 1n, total };
}

// The special blocks (RFC 6890 and the IANA registry); the first that matches wins.
const SPECIAL: [string, number, Ipv6Kind][] = [
  ["::", 128, "unspecified"],
  ["::1", 128, "loopback"],
  ["::ffff:0:0", 96, "ipv4Mapped"],
  ["64:ff9b::", 96, "nat64"],
  ["2001::", 32, "teredo"],
  ["2001:db8::", 32, "documentation"],
  ["2002::", 16, "sixToFour"],
  ["fc00::", 7, "uniqueLocal"],
  ["fe80::", 10, "linkLocal"],
  ["ff00::", 8, "multicast"],
  ["2000::", 3, "globalUnicast"],
];
const SPECIAL_BLOCKS = SPECIAL.map(([block, prefix, kind]) => ({
  network: (parseIpv6(block) as Ipv6).value,
  prefix,
  kind,
}));

export function kindOf(value: bigint): Ipv6Kind {
  const block = SPECIAL_BLOCKS.find(({ network, prefix }) => (value & maskOf(prefix)) === network);
  return block?.kind ?? "reserved";
}

/** The name for reverse lookups: all 32 hex digits backwards, then ip6.arpa. */
export function reverseName(value: bigint): string {
  return `${[...value.toString(16).padStart(32, "0")].reverse().join(".")}.ip6.arpa`;
}

/** Reads a MAC address as 00:1A:2B:3C:4D:5E, 00-1A-2B-3C-4D-5E, 001a.2b3c.4d5e or twelve digits. */
export function parseMac(text: string): bigint | null {
  const trimmed = text.trim();
  const ok =
    /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(trimmed) ||
    /^([0-9a-f]{4}\.){2}[0-9a-f]{4}$/i.test(trimmed) ||
    /^[0-9a-f]{12}$/i.test(trimmed);
  if (!ok) return null;
  return BigInt(`0x${trimmed.replace(/[:.-]/g, "")}`);
}

/**
 * The 64-bit interface ID made from a MAC (modified EUI-64, RFC 4291): FFFE in the middle and the
 * universal/local bit of the first byte flipped.
 */
export function eui64(mac: bigint): bigint {
  const upper = mac >> 24n;
  const lower = mac & 0xffffffn;
  return ((upper << 40n) | (0xfffen << 24n) | lower) ^ (0x02n << 56n);
}

/** Lists are cut here; the count still says how many there are. */
export const MAX_LISTED = 256;

export interface Ipv6Split {
  prefix: number;
  count: bigint;
  networks: bigint[];
}

/** The first smaller networks with the longer prefix `prefix` inside `network`. */
export function splitInto(network: Ipv6Network, prefix: number): Ipv6Split | null {
  if (prefix < network.prefix || prefix > 128) return null;
  const { network: start } = rangeOf(network);
  const size = 1n << BigInt(128 - prefix);
  const count = 1n << BigInt(prefix - network.prefix);
  const listed = count < BigInt(MAX_LISTED) ? Number(count) : MAX_LISTED;
  const networks = Array.from({ length: listed }, (_, index) => start + BigInt(index) * size);
  return { prefix, count, networks };
}
