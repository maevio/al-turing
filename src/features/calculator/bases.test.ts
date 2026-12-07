import { describe, expect, it } from "vitest";
import {
  asSigned,
  bitPattern,
  bitsNeeded,
  characterOf,
  detectBase,
  formatInBase,
  formatPattern,
  parseInBase,
} from "./bases";

describe("number systems", () => {
  it("reads numbers in every base, with prefix, grouping and sign", () => {
    expect(parseInBase("255", 10)).toBe(255n);
    expect(parseInBase("ff", 16)).toBe(255n);
    expect(parseInBase("0xFF", 16)).toBe(255n);
    expect(parseInBase("1111 1111", 2)).toBe(255n);
    expect(parseInBase("0b1111_1111", 2)).toBe(255n);
    expect(parseInBase("377", 8)).toBe(255n);
    expect(parseInBase("-42", 10)).toBe(-42n);
    expect(parseInBase("18446744073709551615", 10)).toBe(2n ** 64n - 1n);
  });

  it("refuses digits the base does not have", () => {
    expect(parseInBase("102", 2)).toBeNull();
    expect(parseInBase("8", 8)).toBeNull();
    expect(parseInBase("12g", 16)).toBeNull();
    expect(parseInBase("1.5", 10)).toBeNull();
    expect(parseInBase("", 10)).toBeNull();
    expect(parseInBase("1".repeat(600), 2)).toBeNull();
  });

  it("detects the base from a prefix", () => {
    expect(detectBase("0x1F")).toBe(16);
    expect(detectBase(" -0b101")).toBe(2);
    expect(detectBase("0o7")).toBe(8);
    expect(detectBase("123")).toBeNull();
  });

  it("writes numbers grouped, binary filled to whole nibbles", () => {
    expect(formatInBase(255n, 2)).toBe("1111 1111");
    expect(formatInBase(5n, 2)).toBe("0101");
    expect(formatInBase(0xdeadbeefn, 16)).toBe("DEAD BEEF");
    expect(formatInBase(1234567n, 10)).toBe("1 234 567");
    expect(formatInBase(255n, 8)).toBe("377");
    expect(formatInBase(-10n, 16, false)).toBe("-A");
  });

  it("counts the bits a number needs", () => {
    expect(bitsNeeded(0n)).toBe(1);
    expect(bitsNeeded(255n)).toBe(8);
    expect(bitsNeeded(256n)).toBe(9);
    expect(bitsNeeded(-128n)).toBe(8);
  });

  it("shows negative numbers in two's complement and reads patterns back", () => {
    expect(bitPattern(-1n, 8)).toBe(255n);
    expect(bitPattern(-128n, 8)).toBe(128n);
    expect(bitPattern(200n, 8)).toBe(200n);
    expect(bitPattern(256n, 8)).toBeNull();
    expect(bitPattern(-129n, 8)).toBeNull();
    expect(asSigned(200n, 8)).toBe(-56n);
    expect(asSigned(127n, 8)).toBe(127n);
    expect(asSigned(2n ** 64n - 1n, 64)).toBe(-1n);
    expect(formatPattern(bitPattern(-2n, 16) as bigint, 16, 2)).toBe("1111 1111 1111 1110");
    expect(formatPattern(10n, 32, 16)).toBe("0000 000A");
  });

  it("names the character of a number", () => {
    expect(characterOf(65n)).toEqual({ shown: "A", control: false, codePoint: "U+0041" });
    expect(characterOf(10n)).toEqual({ shown: "LF", control: true, codePoint: "U+000A" });
    expect(characterOf(127n)?.shown).toBe("DEL");
    expect(characterOf(0x20acn)?.shown).toBe("€");
    expect(characterOf(0xd800n)).toBeNull();
    expect(characterOf(0x110000n)).toBeNull();
    expect(characterOf(-1n)).toBeNull();
  });
});
