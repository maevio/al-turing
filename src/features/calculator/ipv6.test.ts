import { describe, expect, it } from "vitest";
import {
  compress,
  eui64,
  expand,
  kindOf,
  MAX_LISTED,
  parseIpv6,
  parseIpv6Network,
  parseMac,
  rangeOf,
  reverseName,
  splitInto,
} from "./ipv6";

const value = (text: string) => {
  const address = parseIpv6(text);
  if (!address) throw new Error(text);
  return address.value;
};

describe("IPv6 addresses", () => {
  it("reads every written form", () => {
    expect(value("2001:0db8:0000:0000:0000:ff00:0042:8329")).toBe(value("2001:db8::ff00:42:8329"));
    expect(value("::1")).toBe(1n);
    expect(value("::")).toBe(0n);
    expect(value("fe80::")).toBe(0xfe80n << 112n);
    expect(value("::ffff:192.0.2.1")).toBe((0xffffn << 32n) | 0xc0000201n);
    expect(value("[2001:db8::1]")).toBe(value("2001:db8::1"));
    expect(parseIpv6("fe80::1%eth0")).toEqual({ value: value("fe80::1"), zone: "eth0" });
  });

  it("refuses what is no address", () => {
    expect(parseIpv6("2001:db8::1::2")).toBeNull();
    expect(parseIpv6("2001:db8:1:2:3:4:5")).toBeNull();
    expect(parseIpv6("1:2:3:4:5:6:7:8:9")).toBeNull();
    expect(parseIpv6("1:2:3:4::5:6:7:8")).toBeNull();
    expect(parseIpv6("2001:db8::12345")).toBeNull();
    expect(parseIpv6("2001:db8::g")).toBeNull();
    expect(parseIpv6("1.2.3.4::")).toBeNull();
    expect(parseIpv6("::1%")).toBeNull();
    expect(parseIpv6("")).toBeNull();
  });

  it("reads a prefix", () => {
    expect(parseIpv6Network("2001:db8::1/64")?.prefix).toBe(64);
    expect(parseIpv6Network("2001:db8::1")?.prefix).toBe(128);
    expect(parseIpv6Network("fe80::1%en0/64")).toEqual({
      value: value("fe80::1"),
      zone: "en0",
      prefix: 64,
    });
    expect(parseIpv6Network("2001:db8::1/129")).toBeNull();
    expect(parseIpv6Network("2001:db8::1/x")).toBeNull();
  });

  it("writes the full form and the short form of RFC 5952", () => {
    expect(expand(value("2001:db8::1"))).toBe("2001:0db8:0000:0000:0000:0000:0000:0001");
    expect(compress(value("2001:0DB8:0000:0000:0000:0000:0000:0001"))).toBe("2001:db8::1");
    // The longest run of zeros, the first one on a tie, never a single group.
    expect(compress(value("2001:db8:0:0:1:0:0:1"))).toBe("2001:db8::1:0:0:1");
    expect(compress(value("2001:0:0:1:0:0:0:1"))).toBe("2001:0:0:1::1");
    expect(compress(value("2001:db8:0:1:1:1:1:1"))).toBe("2001:db8:0:1:1:1:1:1");
    expect(compress(0n)).toBe("::");
    expect(compress(1n)).toBe("::1");
    expect(compress(value("fe80::"))).toBe("fe80::");
    expect(compress(value("::ffff:c000:201"))).toBe("::ffff:192.0.2.1");
  });

  it("computes the range of a prefix", () => {
    const range = rangeOf({ value: value("2001:db8:abcd:12::1"), prefix: 64 });
    expect(compress(range.network)).toBe("2001:db8:abcd:12::");
    expect(compress(range.last)).toBe("2001:db8:abcd:12:ffff:ffff:ffff:ffff");
    expect(range.total).toBe(2n ** 64n);
    expect(rangeOf({ value: 5n, prefix: 0 }).total).toBe(2n ** 128n);
    expect(rangeOf({ value: 5n, prefix: 128 }).total).toBe(1n);
  });

  it("names the kind of address", () => {
    expect(kindOf(value("::"))).toBe("unspecified");
    expect(kindOf(value("::1"))).toBe("loopback");
    expect(kindOf(value("::ffff:10.0.0.1"))).toBe("ipv4Mapped");
    expect(kindOf(value("2001:db8::1"))).toBe("documentation");
    expect(kindOf(value("2001:0:4136:e378::1"))).toBe("teredo");
    expect(kindOf(value("2002:c000:204::1"))).toBe("sixToFour");
    expect(kindOf(value("fd12:3456:789a::1"))).toBe("uniqueLocal");
    expect(kindOf(value("fe80::1"))).toBe("linkLocal");
    expect(kindOf(value("ff02::1"))).toBe("multicast");
    expect(kindOf(value("2a00:1450:4001::1"))).toBe("globalUnicast");
    expect(kindOf(value("64:ff9b::1"))).toBe("nat64");
    expect(kindOf(value("4000::1"))).toBe("reserved");
  });

  it("writes the reverse name", () => {
    expect(reverseName(value("2001:db8::567:89ab"))).toBe(
      "b.a.9.8.7.6.5.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa",
    );
  });

  it("makes the interface ID from a MAC (modified EUI-64)", () => {
    const mac = parseMac("00:1A:2B:3C:4D:5E");
    expect(mac).toBe(0x001a2b3c4d5en);
    expect(parseMac("00-1a-2b-3c-4d-5e")).toBe(mac);
    expect(parseMac("001a.2b3c.4d5e")).toBe(mac);
    expect(parseMac("001A2B3C4D5E")).toBe(mac);
    expect(parseMac("00:1A:2B:3C:4D")).toBeNull();
    expect(parseMac("00:1A:2B:3C:4D:5G")).toBeNull();
    expect(eui64(mac as bigint)).toBe(0x021a2bfffe3c4d5en);
    // A locally administered MAC loses the bit again.
    expect(eui64(0x021a2b3c4d5en)).toBe(0x001a2bfffe3c4d5en);
  });

  it("splits a prefix into smaller networks and cuts long lists", () => {
    const network = parseIpv6Network("2001:db8:abcd::/48");
    if (!network) throw new Error("no network");
    const split = splitInto(network, 64);
    expect(split?.count).toBe(65536n);
    expect(split?.networks).toHaveLength(MAX_LISTED);
    expect(compress(split?.networks[1] as bigint)).toBe("2001:db8:abcd:1::");
    expect(splitInto(network, 50)?.networks.map(compress)).toEqual([
      "2001:db8:abcd::",
      "2001:db8:abcd:4000::",
      "2001:db8:abcd:8000::",
      "2001:db8:abcd:c000::",
    ]);
    expect(splitInto(network, 40)).toBeNull();
  });
});
