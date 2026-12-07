// Trash retention (OFF-04, D-36): nothing is deleted automatically; after the retention period the
// UI offers to delete expired pages, again only with an explicit confirmation.
import type { PageRecord } from "../workspace/tree";

export const DEFAULT_RETENTION_DAYS = 30;
export const MIN_RETENTION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Retention in days, never below the minimum (settings come with M5-4). */
export function retentionDays(configured: number | undefined): number {
  return Math.max(MIN_RETENTION_DAYS, Math.round(configured ?? DEFAULT_RETENTION_DAYS));
}

export function isExpired(page: PageRecord, now: number, days: number): boolean {
  return page.trashedAt !== null && now - page.trashedAt > days * DAY_MS;
}

export function expiredPages(trash: PageRecord[], now: number, days: number): PageRecord[] {
  return trash.filter((page) => isExpired(page, now, days));
}
