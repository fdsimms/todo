/**
 * The evening heads-up about tomorrow's subway work: the one setting's shape.
 *
 * Kept apart from `transitHeadsUpNotice.ts` (what the notice says) because the
 * settings store imports this, and the notice reads the travel rules, which
 * must not be reachable from the store.
 */

/** When the notice is sent unless the person picks another time. */
export const TRANSIT_HEADS_UP_TIME_DEFAULT = '21:00';

/**
 * `transitHeadsUpTime` off settings, defensively: anything that isn't an
 * "HH:MM" clock time (a missing row, a hand-edited value) reads as the default,
 * so a bad value can't schedule a notification for `NaN`.
 */
export function parseHeadsUpTime(raw: unknown): string {
  if (typeof raw !== 'string') return TRANSIT_HEADS_UP_TIME_DEFAULT;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return TRANSIT_HEADS_UP_TIME_DEFAULT;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return TRANSIT_HEADS_UP_TIME_DEFAULT;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
