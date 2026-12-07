import { describe, expect, it } from "vitest";
import { CalcError, evaluate, formatResult } from "./expression";

function errorOf(input: string, options?: Parameters<typeof evaluate>[1]): string {
  try {
    evaluate(input, options);
  } catch (error) {
    if (error instanceof CalcError) return error.code;
    throw error;
  }
  throw new Error(`no error for ${input}`);
}

describe("evaluate", () => {
  it("follows the order of operations", () => {
    expect(evaluate("2 + 3 * 4")).toBe(14);
    expect(evaluate("(2 + 3) * 4")).toBe(20);
    expect(evaluate("10 - 4 - 3")).toBe(3);
    expect(evaluate("100 / 10 / 5")).toBe(2);
  });

  it("reads the symbols of keypads and keyboards", () => {
    expect(evaluate("6 × 7")).toBe(42);
    expect(evaluate("84 ÷ 2")).toBe(42);
    expect(evaluate("50 − 8")).toBe(42);
    expect(evaluate("√9")).toBe(3);
    expect(evaluate("2π")).toBeCloseTo(2 * Math.PI);
    expect(evaluate("5²")).toBe(25);
  });

  it("takes a comma or a point as decimal sign and exponents", () => {
    expect(evaluate("1,5 + 1.5")).toBe(3);
    expect(evaluate("1,5e3")).toBe(1500);
    expect(evaluate(".5 * 4")).toBe(2);
  });

  it("raises powers from the right and binds the sign below the power", () => {
    expect(evaluate("2^3^2")).toBe(512);
    expect(evaluate("2**10")).toBe(1024);
    expect(evaluate("-2^2")).toBe(-4);
    expect(evaluate("2^-1")).toBe(0.5);
  });

  it("knows remainders, factorials and implicit multiplication", () => {
    expect(evaluate("17 mod 5")).toBe(2);
    expect(evaluate("17 % 5")).toBe(2);
    expect(evaluate("5!")).toBe(120);
    expect(evaluate("3(4 + 5)")).toBe(27);
    expect(evaluate("2 sqrt(16)")).toBe(8);
  });

  it("reads hex, binary and octal and does bit operations", () => {
    expect(evaluate("0xFF")).toBe(255);
    expect(evaluate("0b1010")).toBe(10);
    expect(evaluate("0o17")).toBe(15);
    expect(evaluate("0xF0 and 0x3C")).toBe(0x30);
    expect(evaluate("0xF0 | 0x0F")).toBe(255);
    expect(evaluate("6 xor 3")).toBe(5);
    expect(evaluate("not 0")).toBe(-1);
    expect(evaluate("1 << 8")).toBe(256);
    expect(evaluate("256 shr 4")).toBe(16);
    // Bit operations bind weaker than arithmetic, as in C.
    expect(evaluate("1 << 2 + 1")).toBe(8);
  });

  it("computes functions in degrees or radians", () => {
    expect(evaluate("sin(30)")).toBeCloseTo(0.5);
    expect(evaluate("sin(180)")).toBe(0);
    expect(evaluate("cos(pi)", { angle: "rad" })).toBe(-1);
    expect(evaluate("atan(1)")).toBeCloseTo(45);
    expect(evaluate("log(1000)")).toBe(3);
    expect(evaluate("log2(1024)")).toBe(10);
    expect(evaluate("ln(e)")).toBe(1);
  });

  it("forgives a missing bracket at the end", () => {
    expect(evaluate("sqrt(16")).toBe(4);
    expect(evaluate("2 * (3 + 4")).toBe(14);
  });

  it("uses the last result for ans", () => {
    expect(evaluate("ans * 2", { ans: 21 })).toBe(42);
    expect(errorOf("ans")).toBe("unknownName");
  });

  it("says what is wrong", () => {
    expect(errorOf("")).toBe("empty");
    expect(errorOf("2 +")).toBe("syntax");
    expect(errorOf("2 3")).toBe("syntax");
    expect(errorOf("(2))")).toBe("syntax");
    expect(errorOf("foo(2)")).toBe("unknownName");
    expect(errorOf("1 / 0")).toBe("divisionByZero");
    expect(errorOf("5 mod 0")).toBe("divisionByZero");
    expect(errorOf("1.5 and 1")).toBe("notInteger");
    expect(errorOf("sqrt(-1)")).toBe("undefined");
    expect(errorOf("log(0)")).toBe("undefined");
    expect(errorOf("tan(90)")).toBe("undefined");
    expect(errorOf("(-1)!")).toBe("undefined");
    expect(errorOf("10^400")).toBe("tooLarge");
    expect(errorOf("0x")).toBe("syntax");
    expect(errorOf("2 $ 3")).toBe("syntax");
  });

  it("never runs what it is given as code", () => {
    expect(errorOf("alert(1)")).toBe("unknownName");
    expect(errorOf("constructor")).toBe("unknownName");
    expect(errorOf("__proto__")).toBe("unknownName");
  });
});

describe("formatResult", () => {
  it("rounds away the noise of binary fractions", () => {
    expect(formatResult(0.1 + 0.2, "en")).toBe("0.3");
    expect(formatResult(1 / 3, "de")).toBe("0,333333333333");
  });

  it("shows whole numbers exactly and grouped, plain without grouping", () => {
    expect(formatResult(123456789012345, "de")).toBe("123.456.789.012.345");
    expect(formatResult(1234567.5, "de", true)).toBe("1234567,5");
    expect(formatResult(-0, "en")).toBe("0");
  });

  it("writes very large and small numbers in powers of ten", () => {
    expect(formatResult(2 ** 64, "en")).toBe("1.84467440737 × 10^19");
    expect(formatResult(2 ** 64, "en", true)).toBe("1.84467440737e19");
    expect(formatResult(1.5e-12, "de")).toBe("1,5 × 10^-12");
  });
});
