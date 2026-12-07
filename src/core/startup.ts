// Points in time of the app start (OFF-14, PF-01: the last page editable within 1 s of a cold
// start). Each point is marked once per start; the self-test "startup" reads them.

export type StartupPoint = "workspace-ready" | "page-ready";

const markName = (point: StartupPoint) => `bw:${point}`;

export function markStartup(point: StartupPoint): void {
  if (typeof performance === "undefined") return;
  if (performance.getEntriesByName(markName(point)).length > 0) return;
  performance.mark(markName(point));
}

/** Milliseconds from the page's start (`performance.timeOrigin`) to the point, or null. */
export function startupTime(point: StartupPoint): number | null {
  if (typeof performance === "undefined") return null;
  const [entry] = performance.getEntriesByName(markName(point));
  return entry ? entry.startTime : null;
}
