import { describe, expect, it } from "vitest";
import {
  binaryOf,
  classOf,
  contains,
  formatIpv4,
  hexOf,
  kindOf,
  MAX_LISTED,
  maskOf,
  parseIpv4,
  parseNeeds,
  parseNetwork,
  prefixOfMask,
  prefixTable,
  reverseName,
  splitByHosts,
  splitBySubnets,
  splitInto,
  subnetOf,
  summarize,
  vlsm,
} from "./ipv4";

const ip = (text: string) => parseIpv4(text) as number;
const net = (text: string) => {
  const network = parseNetwork(text);
  if (!network) throw new Error(text);
  return network;
};

describe("IPv4 addresses and masks", () => {
  it("reads and writes dotted addresses", () => {
    expect(ip("192.168.1.10")).toBe(0xc0a8010a);
    expect(formatIpv4(0xc0a8010a)).toBe("192.168.1.10");
    expect(formatIpv4(0xffffffff)).toBe("255.255.255.255");
    expect(parseIpv4("256.1.1.1")).toBeNull();
    expect(parseIpv4("1.2.3")).toBeNull();
    expect(parseIpv4("1.2.3.4.5")).toBeNull();
    expect(parseIpv4("1.2.3.x")).toBeNull();
  });

  it("turns prefixes into masks and back, refusing masks with gaps", () => {
    expect(formatIpv4(maskOf(0))).toBe("0.0.0.0");
    expect(formatIpv4(maskOf(26))).toBe("255.255.255.192");
    expect(formatIpv4(maskOf(32))).toBe("255.255.255.255");
    expect(prefixOfMask(ip("255.255.240.0"))).toBe(20);
    expect(prefixOfMask(ip("0.0.0.0"))).toBe(0);
    expect(prefixOfMask(ip("255.255.255.255"))).toBe(32);
    expect(prefixOfMask(ip("255.0.255.0"))).toBeNull();
  });

  it("reads networks with prefix, with mask, or alone", () => {
    expect(parseNetwork("10.0.0.1/8")).toEqual({ address: ip("10.0.0.1"), prefix: 8 });
    expect(parseNetwork("10.0.0.1 / 8")).toEqual({ address: ip("10.0.0.1"), prefix: 8 });
    expect(parseNetwork("10.0.0.1 255.255.0.0")).toEqual({ address: ip("10.0.0.1"), prefix: 16 });
    expect(parseNetwork("10.0.0.1/255.255.255.0")).toEqual({ address: ip("10.0.0.1"), prefix: 24 });
    expect(parseNetwork("10.0.0.1")).toEqual({ address: ip("10.0.0.1"), prefix: 32 });
    expect(parseNetwork("10.0.0.1/33")).toBeNull();
    expect(parseNetwork("10.0.0.1/255.0.255.0")).toBeNull();
    expect(parseNetwork("10.0.0.1/24 extra")).toBeNull();
  });
});

describe("IPv4 networks", () => {
  it("computes network, broadcast and hosts", () => {
    const subnet = subnetOf(net("192.168.10.37/26"));
    expect(formatIpv4(subnet.network)).toBe("192.168.10.0");
    expect(formatIpv4(subnet.broadcast as number)).toBe("192.168.10.63");
    expect(formatIpv4(subnet.firstHost)).toBe("192.168.10.1");
    expect(formatIpv4(subnet.lastHost)).toBe("192.168.10.62");
    expect(subnet.hosts).toBe(62);
    expect(subnet.total).toBe(64);
  });

  it("handles /31 point-to-point links, single hosts and the whole space", () => {
    const link = subnetOf(net("10.0.0.5/31"));
    expect(link.broadcast).toBeNull();
    expect(link.hosts).toBe(2);
    expect(formatIpv4(link.firstHost)).toBe("10.0.0.4");
    expect(formatIpv4(link.lastHost)).toBe("10.0.0.5");
    const host = subnetOf(net("10.0.0.5/32"));
    expect(host.hosts).toBe(1);
    expect(host.firstHost).toBe(host.lastHost);
    const all = subnetOf(net("1.2.3.4/0"));
    expect(all.network).toBe(0);
    expect(all.broadcast).toBe(0xffffffff);
    expect(all.hosts).toBe(2 ** 32 - 2);
  });

  it("names class and kind", () => {
    expect(classOf(ip("10.1.1.1"))).toBe("A");
    expect(classOf(ip("172.16.0.1"))).toBe("B");
    expect(classOf(ip("192.168.0.1"))).toBe("C");
    expect(classOf(ip("224.0.0.5"))).toBe("D");
    expect(classOf(ip("250.0.0.1"))).toBe("E");
    expect(kindOf(ip("10.20.30.40"))).toBe("private");
    expect(kindOf(ip("172.31.255.255"))).toBe("private");
    expect(kindOf(ip("172.32.0.1"))).toBe("public");
    expect(kindOf(ip("192.168.178.1"))).toBe("private");
    expect(kindOf(ip("100.64.1.1"))).toBe("sharedCgnat");
    expect(kindOf(ip("127.0.0.1"))).toBe("loopback");
    expect(kindOf(ip("169.254.10.1"))).toBe("linkLocal");
    expect(kindOf(ip("203.0.113.9"))).toBe("documentation");
    expect(kindOf(ip("224.0.0.251"))).toBe("multicast");
    expect(kindOf(ip("255.255.255.255"))).toBe("broadcast");
    expect(kindOf(ip("0.1.2.3"))).toBe("thisNetwork");
    expect(kindOf(ip("8.8.8.8"))).toBe("public");
  });

  it("writes binary, hex and the reverse name", () => {
    expect(binaryOf(ip("192.168.1.10"))).toBe("11000000.10101000.00000001.00001010");
    expect(hexOf(ip("10.0.0.1"))).toBe("0x0A000001");
    expect(reverseName(ip("192.168.1.10"))).toBe("10.1.168.192.in-addr.arpa");
  });

  it("tells whether an address lies in a network", () => {
    expect(contains(net("192.168.10.0/26"), ip("192.168.10.63"))).toBe(true);
    expect(contains(net("192.168.10.0/26"), ip("192.168.10.64"))).toBe(false);
    expect(contains(net("0.0.0.0/0"), ip("8.8.8.8"))).toBe(true);
  });
});

describe("subnetting", () => {
  it("splits by number of subnets", () => {
    const split = splitBySubnets(net("192.168.1.0/24"), 5);
    expect(split?.prefix).toBe(27);
    expect(split?.count).toBe(8);
    expect(split?.subnets.map((subnet) => formatIpv4(subnet.network)).slice(0, 3)).toEqual([
      "192.168.1.0",
      "192.168.1.32",
      "192.168.1.64",
    ]);
    expect(split?.subnets[7]?.broadcast).toBe(ip("192.168.1.255"));
  });

  it("splits by hosts per subnet", () => {
    expect(splitByHosts(net("10.0.0.0/24"), 50)?.prefix).toBe(26);
    expect(splitByHosts(net("10.0.0.0/24"), 62)?.prefix).toBe(26);
    expect(splitByHosts(net("10.0.0.0/24"), 63)?.prefix).toBe(25);
    expect(splitByHosts(net("10.0.0.0/24"), 300)).toBeNull();
  });

  it("splits by prefix and cuts long lists", () => {
    const split = splitInto(net("10.0.0.0/8"), 24);
    expect(split?.count).toBe(65536);
    expect(split?.subnets).toHaveLength(MAX_LISTED);
    expect(splitInto(net("10.0.0.0/24"), 23)).toBeNull();
    expect(splitInto(net("10.0.0.0/24"), 33)).toBeNull();
  });

  it("allocates VLSM subnets largest first, each on its border", () => {
    const needs = parseNeeds("WAN 2\nSales 50\nOffice: 10\nEngineering 25");
    expect(needs).toEqual([
      { name: "WAN", hosts: 2 },
      { name: "Sales", hosts: 50 },
      { name: "Office", hosts: 10 },
      { name: "Engineering", hosts: 25 },
    ]);
    const result = vlsm(net("192.168.0.0/24"), needs ?? []);
    if (result.kind !== "ok") throw new Error("no room");
    expect(
      result.allocations.map(
        ({ name, subnet }) => `${name} ${formatIpv4(subnet.network)}/${subnet.prefix}`,
      ),
    ).toEqual([
      "Sales 192.168.0.0/26",
      "Engineering 192.168.0.64/27",
      "Office 192.168.0.96/28",
      "WAN 192.168.0.112/30",
    ]);
    expect(result.free).toBe(256 - 116);
  });

  it("says which need has no room left", () => {
    expect(
      vlsm(net("192.168.0.0/26"), [
        { name: "A", hosts: 30 },
        { name: "B", hosts: 30 },
        { name: "C", hosts: 2 },
      ]),
    ).toEqual({
      kind: "tooSmall",
      name: "C",
    });
    expect(parseNeeds("Sales")).toBeNull();
    expect(parseNeeds("Sales 0")).toBeNull();
    expect(parseNeeds("\n  \n")).toBeNull();
    expect(parseNeeds("42")).toEqual([{ name: "#1", hosts: 42 }]);
  });

  it("summarizes networks and says whether the summary is exact", () => {
    const exact = summarize(
      ["172.16.4.0/24", "172.16.5.0/24", "172.16.6.0/24", "172.16.7.0/24"].map(net),
    );
    expect(exact?.network).toEqual({ address: ip("172.16.4.0"), prefix: 22 });
    expect(exact?.exact).toBe(true);
    const wider = summarize(["10.0.1.0/24", "10.0.2.0/24"].map(net));
    expect(wider?.network).toEqual({ address: ip("10.0.0.0"), prefix: 22 });
    expect(wider?.exact).toBe(false);
    const overlapping = summarize(["10.0.0.0/24", "10.0.0.0/25", "10.0.1.0/24"].map(net));
    expect(overlapping?.network.prefix).toBe(23);
    expect(overlapping?.exact).toBe(true);
    expect(summarize([])).toBeNull();
  });

  it("lists all prefixes", () => {
    const table = prefixTable();
    expect(table).toHaveLength(33);
    expect(table[24]).toEqual({
      prefix: 24,
      mask: ip("255.255.255.0"),
      wildcard: ip("0.0.0.255"),
      total: 256,
      hosts: 254,
    });
    expect(table[31]?.hosts).toBe(2);
    expect(table[32]?.hosts).toBe(1);
  });
});
