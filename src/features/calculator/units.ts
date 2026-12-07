// Data units for the calculator (M24): sizes in bits and bytes with decimal (SI: kB = 1000 B) and
// binary prefixes (IEC: KiB = 1024 B), and how long a transfer takes at a given rate. The unit
// symbols are international and need no translation.

export interface Unit {
  symbol: string;
  /** How many bits one of this unit holds. */
  bits: number;
}

export const SIZE_UNITS: readonly Unit[] = [
  { symbol: "bit", bits: 1 },
  { symbol: "kbit", bits: 1e3 },
  { symbol: "Mbit", bits: 1e6 },
  { symbol: "Gbit", bits: 1e9 },
  { symbol: "Tbit", bits: 1e12 },
  { symbol: "B", bits: 8 },
  { symbol: "kB", bits: 8e3 },
  { symbol: "MB", bits: 8e6 },
  { symbol: "GB", bits: 8e9 },
  { symbol: "TB", bits: 8e12 },
  { symbol: "PB", bits: 8e15 },
  { symbol: "KiB", bits: 8 * 2 ** 10 },
  { symbol: "MiB", bits: 8 * 2 ** 20 },
  { symbol: "GiB", bits: 8 * 2 ** 30 },
  { symbol: "TiB", bits: 8 * 2 ** 40 },
  { symbol: "PiB", bits: 8 * 2 ** 50 },
];

export const RATE_UNITS: readonly Unit[] = [
  { symbol: "bit/s", bits: 1 },
  { symbol: "kbit/s", bits: 1e3 },
  { symbol: "Mbit/s", bits: 1e6 },
  { symbol: "Gbit/s", bits: 1e9 },
  { symbol: "B/s", bits: 8 },
  { symbol: "kB/s", bits: 8e3 },
  { symbol: "MB/s", bits: 8e6 },
  { symbol: "GB/s", bits: 8e9 },
];

export function unitOf(units: readonly Unit[], symbol: string): Unit | null {
  return units.find((unit) => unit.symbol === symbol) ?? null;
}

/** `value` of unit `from` expressed in unit `to`. */
export function convert(value: number, from: Unit, to: Unit): number {
  return (value * from.bits) / to.bits;
}

/** Seconds to move `size` bits at `rate` bits per second, or null for a rate of zero. */
export function transferSeconds(sizeBits: number, rateBitsPerSecond: number): number | null {
  if (rateBitsPerSecond <= 0) return null;
  return sizeBits / rateBitsPerSecond;
}

export interface Duration {
  days: number;
  hours: number;
  minutes: number;
  /** With fractions below one minute. */
  seconds: number;
}

export function splitDuration(totalSeconds: number): Duration {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  return { days, hours, minutes, seconds: totalSeconds % 60 };
}
