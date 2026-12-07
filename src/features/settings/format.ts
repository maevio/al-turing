// Small display helpers for file names.

/** The local date as YYYY-MM-DD, e.g. for file names (sorts by date). */
export function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
