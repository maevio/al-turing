// Time limits in unit tests (docs/TESTING.md §3): strict on the development machine, generous on shared
// CI runners, where the same test took more than four times as long (the macOS runner on Intel).
const SHARED_RUNNER = Boolean(process.env.CI);

/** A time limit in milliseconds: as given locally, ten times as much on a CI runner. */
export function timeLimit(ms: number): number {
  return SHARED_RUNNER ? ms * 10 : ms;
}
