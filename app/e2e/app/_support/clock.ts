/**
 * The instant a run is played at: `E2E_NOW` (an ISO instant), or none. `app-test`
 * fixes the time of every page at it.
 */
export function e2eNowInstant(): Date | undefined {
  const raw = process.env.E2E_NOW;
  if (!raw) return undefined;
  const instant = new Date(raw);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`E2E_NOW must be an ISO instant, got "${raw}"`);
  }

  return instant;
}

/**
 * What "now" is for a date a spec or a scenario computes before the page loads
 * ("20 days from now", "half an hour ago"): the instant of `E2E_NOW` when the
 * run is played at one, so that the page and the data it reads agree on today,
 * and the real clock otherwise. A spec that freezes the clock of the page itself
 * computes from the instant it froze, not from this.
 */
export function e2eNow(): number {
  return e2eNowInstant()?.getTime() ?? Date.now();
}
