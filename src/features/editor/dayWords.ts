// Days from words (ED-25): what a person types for a day – "heute", "morgen", "nächsten Freitag",
// "in 3 Tagen", "24.12." – in German or English, as a local calendar day. Anything else is no day,
// so a slip of the keyboard never inserts a wrong one; the menu shows the day before it is taken.
// How a day is stored and shown: ui/dateFormat.ts.

const RELATIVE: Record<string, number> = {
  heute: 0,
  today: 0,
  morgen: 1,
  tomorrow: 1,
  übermorgen: 2,
  uebermorgen: 2,
  "day after tomorrow": 2,
  gestern: -1,
  yesterday: -1,
  vorgestern: -2,
  "day before yesterday": -2,
};

const WEEKDAYS: Record<string, number> = {
  sonntag: 0,
  sunday: 0,
  montag: 1,
  monday: 1,
  dienstag: 2,
  tuesday: 2,
  mittwoch: 3,
  wednesday: 3,
  donnerstag: 4,
  thursday: 4,
  freitag: 5,
  friday: 5,
  samstag: 6,
  sonnabend: 6,
  saturday: 6,
};

/** Months by name and common short form; 1 is January. */
const MONTHS: Record<string, number> = {
  januar: 1,
  jänner: 1,
  january: 1,
  jan: 1,
  februar: 2,
  february: 2,
  feb: 2,
  märz: 3,
  maerz: 3,
  march: 3,
  mär: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mai: 5,
  may: 5,
  juni: 6,
  june: 6,
  jun: 6,
  juli: 7,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  oktober: 10,
  october: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nov: 11,
  dezember: 12,
  december: 12,
  dez: 12,
  dec: 12,
};

const NEXT = ["nächsten", "nächster", "nächste", "naechsten", "naechster", "kommenden", "next"];
const LAST = ["letzten", "letzter", "vergangenen", "last"];
const THIS = ["am", "diesen", "on", "this"];
const ONE = ["einem", "einer", "einen", "one", "a"];
const UNITS: Record<string, "day" | "week" | "month" | "year"> = {
  tag: "day",
  tage: "day",
  tagen: "day",
  day: "day",
  days: "day",
  woche: "week",
  wochen: "week",
  week: "week",
  weeks: "week",
  monat: "month",
  monate: "month",
  monaten: "month",
  month: "month",
  months: "month",
  jahr: "year",
  jahre: "year",
  jahren: "year",
  year: "year",
  years: "year",
};
/** More would only be a typing slip; it also keeps years at four digits. */
const MAX_AMOUNT = 999;

const day = (year: number, month: number, date: number): Date => new Date(year, month - 1, date);

/** The day only if it exists ("30.2." does not) and its year has four digits. */
function existing(year: number, month: number, date: number): Date | null {
  const found = day(year, month, date);
  return year >= 1000 &&
    year <= 9999 &&
    found.getFullYear() === year &&
    found.getMonth() === month - 1 &&
    found.getDate() === date
    ? found
    : null;
}

const addDays = (from: Date, days: number) =>
  day(from.getFullYear(), from.getMonth() + 1, from.getDate() + days);

/** Months later or earlier; the 31st becomes the last day of a shorter month. */
function addMonths(from: Date, months: number): Date {
  const first = day(from.getFullYear(), from.getMonth() + 1 + months, 1);
  const last = day(first.getFullYear(), first.getMonth() + 2, 0).getDate();
  return day(first.getFullYear(), first.getMonth() + 1, Math.min(from.getDate(), last));
}

function shifted(from: Date, amount: number, unit: "day" | "week" | "month" | "year"): Date {
  if (unit === "day") return addDays(from, amount);
  if (unit === "week") return addDays(from, amount * 7);
  return addMonths(from, unit === "month" ? amount : amount * 12);
}

function amountOf(word: string): number | null {
  if (ONE.includes(word)) return 1;
  if (!/^\d{1,3}$/.test(word)) return null;
  const amount = Number(word);
  return amount > 0 && amount <= MAX_AMOUNT ? amount : null;
}

/** "in 3 Tagen", "vor 2 Wochen", "in a week", "3 days ago". */
function offset(words: string[], today: Date): Date | null {
  const [first, second, third] = words;
  if (words.length === 3 && (first === "in" || first === "vor")) {
    const amount = amountOf(second ?? "");
    const unit = UNITS[third ?? ""];
    if (amount === null || !unit) return null;
    return shifted(today, first === "in" ? amount : -amount, unit);
  }
  if (words.length === 3 && third === "ago") {
    const amount = amountOf(first ?? "");
    const unit = UNITS[second ?? ""];
    return amount === null || !unit ? null : shifted(today, -amount, unit);
  }
  return null;
}

/** "Freitag", "nächsten Freitag", "letzten Freitag", "am Freitag", "next friday". */
function weekday(words: string[], today: Date): Date | null {
  const name = words.at(-1) ?? "";
  const wanted = WEEKDAYS[name];
  if (wanted === undefined || words.length > 2) return null;
  const word = words.length === 2 ? (words[0] ?? "") : "";
  const ahead = (wanted - today.getDay() + 7) % 7;
  if (word === "" || THIS.includes(word)) return addDays(today, ahead);
  if (NEXT.includes(word)) return addDays(today, ahead === 0 ? 7 : ahead);
  if (LAST.includes(word)) return addDays(today, -((today.getDay() - wanted + 7) % 7 || 7));
  return null;
}

const fullYear = (text: string): number => (text.length === 2 ? 2000 + Number(text) : Number(text));

/** "24.12.", "24.12.2026", "1.2.27", "2026-12-24", "24. Dezember 2026", "Dec 24, 2026". */
function explicit(text: string, today: Date): Date | null {
  const thisYear = today.getFullYear();
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(text);
  if (dotted) {
    const [, date, month, year] = dotted;
    return existing(year ? fullYear(year) : thisYear, Number(month), Number(date));
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return existing(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dayFirst = /^(\d{1,2})\.? ([\p{L}]+)\.?(?: (\d{4}))?$/u.exec(text);
  if (dayFirst) {
    const month = MONTHS[dayFirst[2] ?? ""];
    const year = dayFirst[3] ? Number(dayFirst[3]) : thisYear;
    return month === undefined ? null : existing(year, month, Number(dayFirst[1]));
  }
  const monthFirst = /^([\p{L}]+)\.? (\d{1,2})(?:,? (\d{4}))?$/u.exec(text);
  if (monthFirst) {
    const month = MONTHS[monthFirst[1] ?? ""];
    const year = monthFirst[3] ? Number(monthFirst[3]) : thisYear;
    return month === undefined ? null : existing(year, month, Number(monthFirst[2]));
  }
  return null;
}

/**
 * The day the words stand for, at midnight local time, or null if they stand for none. A weekday
 * alone is the next such day from today on; "nächsten" / "next" the next one after today, "letzten"
 * / "last" the last one before today. A date without a year is in this year.
 */
export function dayFromWords(text: string, today: Date = new Date()): Date | null {
  const plain = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (plain === "") return null;
  const start = day(today.getFullYear(), today.getMonth() + 1, today.getDate());
  const relative = RELATIVE[plain];
  if (relative !== undefined) return addDays(start, relative);
  const words = plain.split(" ");
  return offset(words, start) ?? weekday(words, start) ?? explicit(plain, start);
}

/** First words of all the ways of naming a day above. */
const STARTERS = new Set([
  ...Object.keys(RELATIVE).map((phrase) => phrase.split(" ")[0] ?? ""),
  ...Object.keys(WEEKDAYS),
  ...Object.keys(MONTHS),
  ...NEXT,
  ...LAST,
  ...THIS,
  "in",
  "vor",
]);

/**
 * Whether more typing could still make a day of the words ("nä", "nächsten Fr", "24."): the insert
 * menu stays open meanwhile instead of closing after a few letters without a match.
 */
export function startsLikeDay(text: string): boolean {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return false;
  if (/^\d/.test(first)) return true;
  if (words.length > 1) return STARTERS.has(first);
  return first.length >= 2 && [...STARTERS].some((word) => word.startsWith(first));
}
