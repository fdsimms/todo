import type { FoodLogEntry } from '../types';
import { LOW_MOOD_AT_OR_BELOW } from './moodLog';

/** Hours since the last logged food before the mood sheet asks about eating. */
export const FOOD_REMINDER_AFTER_HOURS = 5;

/**
 * How far back an entry has to be to say the person uses the food log at all.
 * With nothing logged in this long the app cannot tell "hasn't eaten" from
 * "doesn't log", so it stays quiet rather than asking everybody.
 */
export const FOOD_LOG_IN_USE_DAYS = 7;

const HOUR_MS = 3_600_000;

/**
 * Whether the sheet is recording something worth asking about food for: a mood
 * at or below `LOW_MOOD_AT_OR_BELOW`, or any symptom. A bare note or a context
 * tag is neither.
 */
export function asksAboutFood(mood: number | null, symptomCount: number): boolean {
  return symptomCount > 0 || (mood !== null && mood <= LOW_MOOD_AT_OR_BELOW);
}

/**
 * Whole hours since food was last logged, when that is long enough to ask about
 * and the question makes sense; null otherwise.
 *
 * Null while a fast runs (not eating is the plan), when nothing at all was
 * logged in the last `FOOD_LOG_IN_USE_DAYS` days, or when the last food is
 * under `FOOD_REMINDER_AFTER_HOURS` ago. Water doesn't count as food, the same
 * rule `lastMealLoggedAt` uses for a fast's start. An entry stamped after `now`
 * is a meal planned for later, not one eaten.
 *
 * `entries` is every entry of the window, in any order. Takes `now` rather than
 * reading the clock so a test can pin it.
 */
export function hoursSinceLastFood<E extends Pick<FoodLogEntry, 'atISO'>>(
  entries: readonly E[],
  now: Date,
  isWater: (entry: E) => boolean,
  fastRunning: boolean
): number | null {
  if (fastRunning) return null;
  const nowMs = now.getTime();
  const floor = nowMs - FOOD_LOG_IN_USE_DAYS * 24 * HOUR_MS;
  let latest: number | null = null;
  for (const entry of entries) {
    if (isWater(entry)) continue;
    const at = new Date(entry.atISO).getTime();
    if (!Number.isFinite(at) || at > nowMs || at < floor) continue;
    if (latest === null || at > latest) latest = at;
  }
  if (latest === null) return null;
  const hours = Math.floor((nowMs - latest) / HOUR_MS);
  return hours >= FOOD_REMINDER_AFTER_HOURS ? hours : null;
}

/** The reminder's sentence. Asks; never says what the mood or symptom means. */
export function foodReminderText(hours: number): string {
  return `You last logged food ${hours} hours ago. Have you eaten since?`;
}
