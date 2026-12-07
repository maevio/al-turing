// Display helpers shared by several features.

/** A file size in the user's language: bytes, kilobytes, megabytes or gigabytes. */
export function formatSize(bytes: number, language: string): string {
  const kilo = 1024;
  const [value, unit, digits] =
    bytes < kilo
      ? [bytes, "byte", 0]
      : bytes < kilo ** 2
        ? [bytes / kilo, "kilobyte", 0]
        : bytes < kilo ** 3
          ? [bytes / kilo ** 2, "megabyte", 1]
          : [bytes / kilo ** 3, "gigabyte", 1];
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: digits,
  }).format(value);
}
