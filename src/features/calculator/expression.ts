// The arithmetic of the calculator (M24, D-113): an own small parser for what one types in, never
// `eval`. Numbers may use a comma or a point as the decimal sign and come in hex (0x1F), binary
// (0b1010) or octal (0o17). Beside + − × ÷ and powers it knows the bit operations an IT specialist
// needs (and, or, xor, not, shifts), a remainder, factorials, roots, logarithms and angles.

export type Angle = "deg" | "rad";

export type CalcErrorCode =
  | "empty"
  | "syntax"
  | "unknownName"
  | "divisionByZero"
  | "notInteger"
  | "undefined"
  | "tooLarge";

export class CalcError extends Error {
  constructor(
    readonly code: CalcErrorCode,
    readonly detail = "",
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

type Token =
  | { kind: "number"; value: number }
  | { kind: "name"; value: string }
  | { kind: "op"; value: string };

// Symbols as they come from keyboards and from the keypad, mapped to the operator they mean. Names
// get spaces around them, so "√9" does not become the unknown name "sqrt9".
const SYMBOLS = new Map([
  ["×", "*"],
  ["·", "*"],
  ["÷", "/"],
  [":", "/"],
  ["−", "-"],
  ["√", " sqrt "],
  ["π", " pi "],
  ["²", "^2"],
  ["³", "^3"],
]);

// Longest first, so "<<" is not read as "<".
const OPERATORS = ["**", "<<", ">>", "+", "-", "*", "/", "%", "^", "(", ")", "!", "&", "|", "~"];

const DIGITS: Record<number, RegExp> = { 16: /[0-9a-f]/i, 2: /[01]/, 8: /[0-7]/ };

function readNumber(text: string, start: number): { value: number; end: number } {
  const prefix = text.slice(start, start + 2).toLowerCase();
  const base = prefix === "0x" ? 16 : prefix === "0b" ? 2 : prefix === "0o" ? 8 : 10;
  if (base !== 10) {
    let end = start + 2;
    const digit = DIGITS[base] as RegExp;
    while (end < text.length && (digit.test(text[end] as string) || text[end] === "_")) end++;
    const digits = text.slice(start + 2, end).replaceAll("_", "");
    if (!digits) throw new CalcError("syntax", text.slice(start, end));
    return { value: Number(BigInt(`${prefix}${digits}`)), end };
  }
  const match = /^(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?/i.exec(text.slice(start));
  if (!match) throw new CalcError("syntax", text[start]);
  return { value: Number(match[0].replace(",", ".")), end: start + match[0].length };
}

export function tokenize(input: string): Token[] {
  const text = [...input].map((char) => SYMBOLS.get(char) ?? char).join("");
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index] as string;
    if (/\s/.test(char)) {
      index++;
    } else if (/[\d.,]/.test(char)) {
      const { value, end } = readNumber(text, index);
      tokens.push({ kind: "number", value });
      index = end;
    } else if (/[a-z_]/i.test(char)) {
      const match = /^[a-z_][a-z0-9_]*/i.exec(text.slice(index)) as RegExpExecArray;
      tokens.push({ kind: "name", value: match[0].toLowerCase() });
      index += match[0].length;
    } else {
      const op = OPERATORS.find((candidate) => text.startsWith(candidate, index));
      if (!op) throw new CalcError("syntax", char);
      tokens.push({ kind: "op", value: op === "**" ? "^" : op });
      index += op.length;
    }
  }
  return tokens;
}

// Maps, not plain objects: a name such as "constructor" must not find what every object has.
const CONSTANTS = new Map([
  ["pi", Math.PI],
  ["e", Math.E],
  ["tau", 2 * Math.PI],
]);

// Operators written as words, with the symbol they stand for.
const WORDS = new Map([
  ["mod", "%"],
  ["and", "&"],
  ["or", "|"],
  ["xor", "xor"],
  ["not", "~"],
  ["shl", "<<"],
  ["shr", ">>"],
]);

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function integer(value: number): bigint {
  if (!Number.isInteger(value)) throw new CalcError("notInteger");
  const big = BigInt(value);
  if (big > MAX_SAFE || big < -MAX_SAFE) throw new CalcError("tooLarge");
  return big;
}

function bitwise(op: string, left: number, right: number): number {
  const a = integer(left);
  const b = integer(right);
  let result: bigint;
  switch (op) {
    case "&":
      result = a & b;
      break;
    case "|":
      result = a | b;
      break;
    case "xor":
      result = a ^ b;
      break;
    case "<<":
      if (b < 0n || b > 64n) throw new CalcError("undefined");
      result = a << b;
      break;
    default:
      if (b < 0n || b > 64n) throw new CalcError("undefined");
      result = a >> b;
  }
  if (result > MAX_SAFE || result < -MAX_SAFE) throw new CalcError("tooLarge");
  return Number(result);
}

function factorial(value: number): number {
  if (!Number.isInteger(value) || value < 0) throw new CalcError("undefined");
  if (value > 170) throw new CalcError("tooLarge");
  let result = 1;
  for (let step = 2; step <= value; step++) result *= step;
  return result;
}

type Fn = (value: number, angle: Angle) => number;

const toRadians = (value: number, angle: Angle) =>
  angle === "deg" ? (value * Math.PI) / 180 : value;
const fromRadians = (value: number, angle: Angle) =>
  angle === "deg" ? (value * 180) / Math.PI : value;
// sin(180°) is 0, not 1.2e-16: results this close to a whole number are rounded to it.
const tidy = (value: number) =>
  Math.abs(value - Math.round(value)) < 1e-12 ? Math.round(value) : value;
// A logarithm of zero is not "too large" but not defined at all.
const logarithm = (fn: (x: number) => number) => (x: number) => {
  if (x <= 0) throw new CalcError("undefined");
  return fn(x);
};

const FUNCTION_TABLE: Record<string, Fn> = {
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  abs: (x) => Math.abs(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  trunc: (x) => Math.trunc(x),
  ln: logarithm(Math.log),
  log: logarithm(Math.log10),
  lg: logarithm(Math.log10),
  log2: logarithm(Math.log2),
  ld: logarithm(Math.log2),
  exp: (x) => Math.exp(x),
  sin: (x, angle) => tidy(Math.sin(toRadians(x, angle))),
  cos: (x, angle) => tidy(Math.cos(toRadians(x, angle))),
  tan: (x, angle) => {
    const radians = toRadians(x, angle);
    if (Math.abs(Math.cos(radians)) < 1e-15) throw new CalcError("undefined");
    return tidy(Math.tan(radians));
  },
  asin: (x, angle) => fromRadians(Math.asin(x), angle),
  acos: (x, angle) => fromRadians(Math.acos(x), angle),
  atan: (x, angle) => fromRadians(Math.atan(x), angle),
};
const FUNCTIONS = new Map(Object.entries(FUNCTION_TABLE));

interface Options {
  angle?: Angle;
  /** The last result, used for `ans`. */
  ans?: number | null;
}

class Parser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly options: Required<Options>,
  ) {}

  parse(): number {
    const value = this.or();
    const rest = this.tokens[this.index];
    if (rest) throw new CalcError("syntax", String(rest.value));
    return value;
  }

  private peekOp(): string | null {
    const token = this.tokens[this.index];
    if (!token) return null;
    if (token.kind === "op") return token.value;
    if (token.kind === "name") return WORDS.get(token.value) ?? null;
    return null;
  }

  private take(ops: string[]): string | null {
    const op = this.peekOp();
    if (op && ops.includes(op)) {
      this.index++;
      return op;
    }
    return null;
  }

  private binary(
    next: () => number,
    ops: string[],
    apply: (op: string, a: number, b: number) => number,
  ) {
    let value = next();
    for (let op = this.take(ops); op; op = this.take(ops)) value = apply(op, value, next());
    return value;
  }

  private or(): number {
    return this.binary(
      () => this.xor(),
      ["|"],
      (op, a, b) => bitwise(op, a, b),
    );
  }

  private xor(): number {
    return this.binary(
      () => this.and(),
      ["xor"],
      (op, a, b) => bitwise(op, a, b),
    );
  }

  private and(): number {
    return this.binary(
      () => this.shift(),
      ["&"],
      (op, a, b) => bitwise(op, a, b),
    );
  }

  private shift(): number {
    return this.binary(
      () => this.sum(),
      ["<<", ">>"],
      (op, a, b) => bitwise(op, a, b),
    );
  }

  private sum(): number {
    return this.binary(
      () => this.product(),
      ["+", "-"],
      (op, a, b) => (op === "+" ? a + b : a - b),
    );
  }

  private product(): number {
    let value = this.unary();
    for (;;) {
      const op = this.take(["*", "/", "%"]);
      if (op) {
        const right = this.unary();
        if ((op === "/" || op === "%") && right === 0) throw new CalcError("divisionByZero");
        value = op === "*" ? value * right : op === "/" ? value / right : value % right;
        continue;
      }
      // Written without a sign: 2pi, 3(4+5), 2sqrt(9).
      const token = this.tokens[this.index];
      const implicit =
        (token?.kind === "op" && token.value === "(") ||
        (token?.kind === "name" && !WORDS.has(token.value));
      if (!implicit) return value;
      value *= this.unary();
    }
  }

  private unary(): number {
    const op = this.take(["-", "+", "~"]);
    if (op === "-") return -this.unary();
    if (op === "+") return this.unary();
    if (op === "~") return Number(-integer(this.unary()) - 1n);
    return this.power();
  }

  private power(): number {
    const base = this.postfix();
    if (this.take(["^"])) {
      // Right to left: 2^3^2 is 2^9; -2 as exponent is allowed.
      const exponent = this.unary();
      return base ** exponent;
    }
    return base;
  }

  private postfix(): number {
    let value = this.primary();
    while (this.take(["!"])) value = factorial(value);
    return value;
  }

  private primary(): number {
    const token = this.tokens[this.index++];
    if (!token) throw new CalcError("syntax");
    if (token.kind === "number") return token.value;
    if (token.kind === "op") {
      if (token.value !== "(") throw new CalcError("syntax", token.value);
      const value = this.or();
      // A missing closing bracket at the very end is forgiven, as on most calculators.
      if (!this.take([")"]) && this.index < this.tokens.length) throw new CalcError("syntax");
      return value;
    }
    const name = token.value;
    if (name === "ans") {
      if (this.options.ans === null) throw new CalcError("unknownName", name);
      return this.options.ans;
    }
    const constant = CONSTANTS.get(name);
    if (constant !== undefined) return constant;
    const fn = FUNCTIONS.get(name);
    if (!fn) throw new CalcError("unknownName", name);
    // sqrt 9 works like sqrt(9); the argument binds like a power.
    return fn(this.power(), this.options.angle);
  }
}

/** Calculates what was typed; throws a CalcError that says what is wrong. */
export function evaluate(input: string, options: Options = {}): number {
  const tokens = tokenize(input);
  if (tokens.length === 0) throw new CalcError("empty");
  const value = new Parser(tokens, {
    angle: options.angle ?? "deg",
    ans: options.ans ?? null,
  }).parse();
  if (Number.isNaN(value)) throw new CalcError("undefined");
  if (!Number.isFinite(value)) throw new CalcError("tooLarge");
  // No "-0" in a result.
  return value === 0 ? 0 : value;
}

/**
 * A result as people read it: whole numbers exactly, others with at most 12 significant digits
 * (0.1 + 0.2 shows as 0.3), with the decimal sign of the language; very large or small numbers in
 * powers of ten. `plain` leaves out the grouping and writes powers as "e", so the text can be typed
 * in again.
 */
export function formatResult(value: number, locale: string, plain = false): string {
  const grouping = !plain;
  if (Number.isSafeInteger(value)) {
    // No "-0".
    return new Intl.NumberFormat(locale, {
      useGrouping: grouping,
      maximumFractionDigits: 0,
    }).format(value === 0 ? 0 : value);
  }
  const abs = Math.abs(value);
  if (abs >= 1e15 || (abs !== 0 && abs < 1e-9)) {
    const [mantissa = "", exponent = ""] = value.toExponential(11).split("e");
    const shown = new Intl.NumberFormat(locale, { maximumFractionDigits: 11 }).format(
      Number(mantissa),
    );
    return plain ? `${shown}e${Number(exponent)}` : `${shown} × 10^${Number(exponent)}`;
  }
  return new Intl.NumberFormat(locale, {
    maximumSignificantDigits: 12,
    useGrouping: grouping,
  }).format(value);
}
