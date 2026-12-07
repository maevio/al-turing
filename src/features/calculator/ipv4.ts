// IPv4 for the calculator (M24): an address with prefix or mask gives its network, broadcast, hosts,
// class and kind; networks split into subnets (by count, by hosts, or VLSM for named needs), sum up
// to one route, and the table of all prefixes. Addresses are unsigned 32-bit numbers.

export interface Network {
  /** The address as typed; the network address is `networkOf(...)`. */
  address: number;
  prefix: number;
}

export interface Subnet {
  network: number;
  prefix: number;
  /** Null for /31 and /32, which have no broadcast (RFC 3021). */
  broadcast: number | null;
  firstHost: number;
  lastHost: number;
  /** Addresses for hosts: all but network and broadcast, except for /31 (2) and /32 (1). */
  hosts: number;
  total: number;
}

export type AddressClass = "A" | "B" | "C" | "D" | "E";

export type Ipv4Kind =
  | "thisNetwork"
  | "private"
  | "sharedCgnat"
  | "loopback"
  | "linkLocal"
  | "documentation"
  | "benchmark"
  | "multicast"
  | "broadcast"
  | "reserved"
  | "public";

const FULL = 0xffffffff;

export function parseIpv4(text: string): number | null {
  const parts = text.trim().split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

export function formatIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join(".");
}

export function maskOf(prefix: number): number {
  // A shift by 32 is a shift by 0 in JavaScript.
  return prefix === 0 ? 0 : (FULL << (32 - prefix)) >>> 0;
}

/** The prefix length of a dotted mask, or null when its ones are not contiguous from the left. */
export function prefixOfMask(mask: number): number | null {
  const hostBits = ~mask >>> 0;
  // The host part must be a run of ones: then adding one carries through all of them.
  if ((hostBits & (hostBits + 1)) !== 0) return null;
  return 32 - hostBits.toString(2).replace(/0/g, "").length;
}

/**
 * Reads "192.168.1.10/24", "192.168.1.10/255.255.255.0" or "192.168.1.10 255.255.255.0". Without a
 * prefix the address stands alone (/32).
 */
export function parseNetwork(text: string): Network | null {
  const [addressText = "", maskText, ...rest] = text.trim().split(/\s*\/\s*|\s+/);
  if (rest.length > 0) return null;
  const address = parseIpv4(addressText);
  if (address === null) return null;
  if (maskText === undefined) return { address, prefix: 32 };
  if (/^\d{1,2}$/.test(maskText)) {
    const prefix = Number(maskText);
    return prefix <= 32 ? { address, prefix } : null;
  }
  const mask = parseIpv4(maskText);
  const prefix = mask === null ? null : prefixOfMask(mask);
  return prefix === null ? null : { address, prefix };
}

export function networkOf({ address, prefix }: Network): number {
  return (address & maskOf(prefix)) >>> 0;
}

export function subnetOf(network: Network): Subnet {
  const start = networkOf(network);
  const total = 2 ** (32 - network.prefix);
  const end = start + total - 1;
  if (network.prefix >= 31) {
    return {
      network: start,
      prefix: network.prefix,
      broadcast: null,
      firstHost: start,
      lastHost: end,
      hosts: total,
      total,
    };
  }
  return {
    network: start,
    prefix: network.prefix,
    broadcast: end,
    firstHost: start + 1,
    lastHost: end - 1,
    hosts: total - 2,
    total,
  };
}

/** The historic class by the first bits; still asked in exams. */
export function classOf(address: number): AddressClass {
  const first = address >>> 24;
  if (first < 128) return "A";
  if (first < 192) return "B";
  if (first < 224) return "C";
  if (first < 240) return "D";
  return "E";
}

// The special address blocks (RFC 6890 and the IANA registry); the first that matches wins.
const SPECIAL: [string, number, Ipv4Kind][] = [
  ["255.255.255.255", 32, "broadcast"],
  ["0.0.0.0", 8, "thisNetwork"],
  ["10.0.0.0", 8, "private"],
  ["100.64.0.0", 10, "sharedCgnat"],
  ["127.0.0.0", 8, "loopback"],
  ["169.254.0.0", 16, "linkLocal"],
  ["172.16.0.0", 12, "private"],
  ["192.0.0.0", 24, "reserved"],
  ["192.0.2.0", 24, "documentation"],
  ["192.168.0.0", 16, "private"],
  ["198.18.0.0", 15, "benchmark"],
  ["198.51.100.0", 24, "documentation"],
  ["203.0.113.0", 24, "documentation"],
  ["224.0.0.0", 4, "multicast"],
  ["240.0.0.0", 4, "reserved"],
];
const SPECIAL_BLOCKS = SPECIAL.map(([block, prefix, kind]) => ({
  network: parseIpv4(block) as number,
  prefix,
  kind,
}));

export function kindOf(address: number): Ipv4Kind {
  const block = SPECIAL_BLOCKS.find(
    ({ network, prefix }) => networkOf({ address, prefix }) === network,
  );
  return block?.kind ?? "public";
}

export function contains(network: Network, address: number): boolean {
  return networkOf({ address, prefix: network.prefix }) === networkOf(network);
}

/** Dotted binary, e.g. 11000000.10101000.00000001.00001010. */
export function binaryOf(value: number): string {
  return formatIpv4(value)
    .split(".")
    .map((octet) => Number(octet).toString(2).padStart(8, "0"))
    .join(".");
}

export function hexOf(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(8, "0")}`;
}

/** The name for reverse lookups, e.g. 10.1.168.192.in-addr.arpa. */
export function reverseName(address: number): string {
  return `${formatIpv4(address).split(".").reverse().join(".")}.in-addr.arpa`;
}

/** Lists are cut here; the count still says how many there are. */
export const MAX_LISTED = 256;

export interface Split {
  prefix: number;
  /** How many subnets there are in all. */
  count: number;
  /** The first MAX_LISTED of them. */
  subnets: Subnet[];
}

function bitsFor(count: number): number {
  return Math.ceil(Math.log2(count));
}

/** All subnets of `network` with the longer prefix `prefix`. */
export function splitInto(network: Network, prefix: number): Split | null {
  if (prefix < network.prefix || prefix > 32) return null;
  const start = networkOf(network);
  const size = 2 ** (32 - prefix);
  const count = 2 ** (prefix - network.prefix);
  const subnets: Subnet[] = [];
  for (let index = 0; index < Math.min(count, MAX_LISTED); index++) {
    subnets.push(subnetOf({ address: start + index * size, prefix }));
  }
  return { prefix, count, subnets };
}

/** Into at least `count` subnets of equal size. */
export function splitBySubnets(network: Network, count: number): Split | null {
  if (!Number.isInteger(count) || count < 1) return null;
  return splitInto(network, network.prefix + bitsFor(count));
}

/** Into subnets of equal size with room for at least `hosts` hosts each (plus network and broadcast). */
export function splitByHosts(network: Network, hosts: number): Split | null {
  if (!Number.isInteger(hosts) || hosts < 1) return null;
  return splitInto(network, 32 - bitsFor(hosts + 2));
}

export interface Need {
  name: string;
  hosts: number;
}

export interface Allocation {
  name: string;
  hosts: number;
  subnet: Subnet;
}

/** "Sales 50" or "Sales: 50" per line: the name, then how many hosts. */
export function parseNeeds(text: string): Need[] | null {
  const needs: Need[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const match = /^(.*?)[\s:;=]*(\d{1,9})\s*$/.exec(line.trim());
    if (!match || Number(match[2]) < 1) return null;
    needs.push({ name: match[1]?.trim() || `#${needs.length + 1}`, hosts: Number(match[2]) });
  }
  return needs.length > 0 ? needs : null;
}

export type VlsmResult =
  | { kind: "ok"; allocations: Allocation[]; free: number }
  | { kind: "tooSmall"; name: string };

/**
 * VLSM: each need gets the smallest subnet that holds its hosts, the largest first, one after the
 * other from the start of the network. Taken in falling size, every block starts on its own border.
 */
export function vlsm(network: Network, needs: Need[]): VlsmResult {
  const start = networkOf(network);
  const end = start + 2 ** (32 - network.prefix);
  const sorted = [...needs].sort((a, b) => b.hosts - a.hosts);
  const allocations: Allocation[] = [];
  let next = start;
  for (const need of sorted) {
    const prefix = 32 - bitsFor(need.hosts + 2);
    const size = 2 ** (32 - prefix);
    if (prefix < network.prefix || next + size > end) return { kind: "tooSmall", name: need.name };
    allocations.push({
      name: need.name,
      hosts: need.hosts,
      subnet: subnetOf({ address: next, prefix }),
    });
    next += size;
  }
  return { kind: "ok", allocations, free: end - next };
}

export interface Summary {
  network: Network;
  /** True when the summary holds exactly the given networks and no other addresses. */
  exact: boolean;
}

/** The smallest network that holds all given networks (route summarization). */
export function summarize(networks: Network[]): Summary | null {
  if (networks.length === 0) return null;
  const ranges = networks
    .map((network) => {
      const start = networkOf(network);
      return [start, start + 2 ** (32 - network.prefix) - 1] as const;
    })
    .sort((a, b) => a[0] - b[0]);
  const low = Math.min(...ranges.map(([start]) => start));
  const high = Math.max(...ranges.map(([, end]) => end));
  let prefix = 0;
  while (
    prefix < 32 &&
    networkOf({ address: low, prefix: prefix + 1 }) ===
      networkOf({ address: high, prefix: prefix + 1 })
  ) {
    prefix++;
  }
  // Overlapping networks count once.
  let covered = 0;
  let reach = -1;
  for (const [start, end] of ranges) {
    if (end <= reach) continue;
    covered += end - Math.max(start, reach + 1) + 1;
    reach = end;
  }
  return {
    network: { address: networkOf({ address: low, prefix }), prefix },
    exact: covered === 2 ** (32 - prefix),
  };
}

export interface PrefixRow {
  prefix: number;
  mask: number;
  wildcard: number;
  total: number;
  hosts: number;
}

/** All prefixes /0 to /32 with mask, wildcard and sizes, as in every subnetting table. */
export function prefixTable(): PrefixRow[] {
  return Array.from({ length: 33 }, (_, prefix) => {
    const subnet = subnetOf({ address: 0, prefix });
    const mask = maskOf(prefix);
    return { prefix, mask, wildcard: ~mask >>> 0, total: subnet.total, hosts: subnet.hosts };
  });
}
