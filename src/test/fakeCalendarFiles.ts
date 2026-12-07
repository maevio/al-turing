// Calendars from outside in web mode (fake backend): a file dialog cannot exist here, so the test
// puts the "chosen file" into localStorage ("fake.calendarFile": {"name", "text"}). A tiny reader for
// single events with days or UTC times; repeats and time zones are the core's business (tests in Rust).
import type { CalendarSource, ExternalEvent } from "../core/ipc";

const FILE_KEY = "fake.calendarFile";
const sources: CalendarSource[] = [];
const texts = new Map<string, string>();
let counter = 0;

function chosenFile(): { name: string; text: string } | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FILE_KEY) ?? "null");
    const file = value as { name?: unknown; text?: unknown } | null;
    return typeof file?.name === "string" && typeof file.text === "string"
      ? { name: file.name, text: file.text }
      : null;
  } catch {
    return null;
  }
}

function when(value: string): string | null {
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (day) return `${day[1]}-${day[2]}-${day[3]}`;
  const at = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  return at ? `${at[1]}-${at[2]}-${at[3]}T${at[4]}:${at[5]}:${at[6]}Z` : null;
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function parse(text: string): Omit<ExternalEvent, "sourceId" | "sourceName">[] {
  return text
    .split("BEGIN:VEVENT")
    .slice(1)
    .flatMap((block) => {
      const field = (name: string) =>
        new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, "m").exec(block)?.[1]?.trim() ?? null;
      const start = when(field("DTSTART") ?? "");
      if (!start) return [];
      const end = when(field("DTEND") ?? "") ?? (start.length === 10 ? nextDay(start) : start);
      return [
        {
          uid: field("UID") ?? "",
          title: field("SUMMARY") ?? "",
          start,
          end,
          location: field("LOCATION"),
        },
      ];
    });
}

const ms = (text: string) => Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text);

export const fakeCalendarFiles = {
  sources: (): CalendarSource[] => sources.map((source) => ({ ...source })),
  add: (): CalendarSource | null => {
    const file = chosenFile();
    if (!file) return null;
    if (!file.text.trimStart().startsWith("BEGIN:VCALENDAR")) {
      throw new Error(`${file.name} is not a calendar file`);
    }
    counter += 1;
    const name =
      /X-WR-CALNAME:(.*)/.exec(file.text)?.[1]?.trim() || file.name.replace(/\.ics$/i, "");
    const source = {
      id: `fake-calendar-${counter}`,
      name,
      original: file.name,
      readAt: Date.now(),
    };
    sources.push(source);
    texts.set(source.id, file.text);
    return { ...source };
  },
  readAgain: (id: string): CalendarSource => {
    const source = sources.find((one) => one.id === id);
    const file = chosenFile();
    if (!source || !file) throw new Error("the original file is gone");
    texts.set(id, file.text);
    source.readAt = Date.now();
    return { ...source };
  },
  remove: (id: string): void => {
    const at = sources.findIndex((one) => one.id === id);
    if (at >= 0) sources.splice(at, 1);
    texts.delete(id);
  },
  events: (fromMs: number, toMs: number): ExternalEvent[] =>
    sources
      .flatMap((source) =>
        parse(texts.get(source.id) ?? "").map((event) => ({
          ...event,
          sourceId: source.id,
          sourceName: source.name,
        })),
      )
      .filter((event) => {
        const start = ms(event.start) - (event.start.length === 10 ? 14 * 3_600_000 : 0);
        const end = ms(event.end) + (event.end.length === 10 ? 12 * 3_600_000 : 0);
        return start < toMs && (end > fromMs || (event.start === event.end && start >= fromMs));
      })
      .sort((a, b) => a.start.localeCompare(b.start)),
};
