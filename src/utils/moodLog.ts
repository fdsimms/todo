import type { LoggedSymptom, MoodChange, MoodLevel, MoodLog, SymptomSeverity } from '../types';

/**
 * The mood/symptom log: the scale, the vocabulary, and the day reads.
 *
 * The pure half of the feature — no store, no SQLite — so every rule here is
 * exercisable without standing either up. `moodInsights.ts` beside it holds
 * the part that reads a pile of these *against your tasks*, and is separate
 * for the reason `stats.ts` is separate from the stores it reads: what an
 * entry is and what a month of entries means are two different questions, and
 * the second one is where all the arithmetic that can lie lives.
 *
 * The scope decision issue #1223 left open is settled in two halves, and the
 * split is the design rather than a compromise (see `MoodLevel` in
 * `types/index.ts`):
 *
 * - **The scale is fixed.** 1..5, the app's, not configurable. Its whole value
 *   is comparability — against your own other days, and against what you got
 *   done on them — and a per-user scale makes every number in `moodInsights`
 *   incomparable along the one axis the feature exists to read.
 * - **The vocabulary is yours.** A symptom is whatever you call it. No fixed
 *   list could have guessed "brain fog", and the freeform half costs a
 *   `trim()` and a case-insensitive match rather than the define-your-own-
 *   tracker UI that made the issue size this as `effort:high`.
 */

/** The scale, low to high. Storage values — reword the labels, never renumber. */
export const MOOD_LEVELS: readonly { value: MoodLevel; label: string }[] = [
  { value: 1, label: 'Very low' },
  { value: 2, label: 'Low' },
  { value: 3, label: 'OK' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Very good' },
];

/**
 * The line below which a day counts as a low one, for the nudge in
 * `moodTasks.ts` and the "low days" count on the Mood screen.
 *
 * 2, not 3: "OK" is not a bad day, and a threshold that catches it would have
 * the app offering to cheer up somebody who said they were fine. The one rule
 * this feature cannot break is telling a person how they feel.
 */
export const LOW_MOOD_AT_OR_BELOW = 2;

/**
 * A handful of starter suggestions for context tags, shown alongside whatever
 * has actually been logged.
 *
 * The vocabulary itself stays derived (see `contextTagVocabulary` below) —
 * this is not a registry and nothing here is ever stored. It exists only
 * because a brand-new log has no history to derive suggestions from, so the
 * grid would otherwise open empty on day one with nothing to tap. Kept short
 * and generic; the freeform field is the real answer to "my own reasons".
 */
export const DEFAULT_CONTEXT_TAGS: readonly string[] = [
  'Vacation', 'Travel', 'Sick', 'Poor sleep', 'Big deadline', 'Social event',
];

export const SYMPTOM_SEVERITIES: readonly { value: SymptomSeverity; label: string }[] = [
  { value: 1, label: 'Mild' },
  { value: 2, label: 'Moderate' },
  { value: 3, label: 'Severe' },
];

/** The top of the optional per-symptom rating. 0 is "none right now" and is never stored. */
export const RATING_MAX = 10;

/**
 * The Mild/Moderate/Severe level a 1..10 rating falls in: 1-3 Mild, 4-6
 * Moderate, 7-10 Severe. A rated symptom is always stored with this severity
 * as well, so every read built on the three levels keeps working unchanged.
 */
export function severityForRating(rating: number): SymptomSeverity {
  if (rating >= 7) return 3;
  if (rating >= 4) return 2;
  return 1;
}

/** A stored rating as a whole number 1..10, or null when the entry has none (or holds something unusable). */
export function ratingOf(symptom: Pick<LoggedSymptom, 'rating'>): number | null {
  const r = symptom.rating;
  if (typeof r !== 'number' || !Number.isFinite(r)) return null;
  const whole = Math.round(r);
  return whole >= 1 && whole <= RATING_MAX ? whole : null;
}

/** The three answers to "since your last entry", worst to best. Storage values: reword the labels, never rename. */
export const MOOD_CHANGES: readonly { value: MoodChange; label: string }[] = [
  { value: 'worse', label: 'Worse' },
  { value: 'same', label: 'Same' },
  { value: 'better', label: 'Better' },
];

export function moodChangeLabel(change: MoodChange): string {
  return MOOD_CHANGES.find(c => c.value === change)?.label ?? 'Same';
}

/**
 * The entry a new answer is measured against: the most recent one *with a mood*
 * before `at` and on or after `dayStart`, or null (and then the question is not
 * asked at all). "Better than last time" means something within the same day
 * and nothing on a new one, so an entry from an earlier day is no anchor.
 * `dayStart` is the start of the logical day `at` falls in
 * (`getDayStart(at)`, so it follows `dayResetTime`, never midnight); it is
 * required so no caller can fall back to a wall-clock window. An entry with no
 * mood is not an anchor, since there is no level to be better or worse than.
 * `excludeId` is the entry being edited, so it never anchors itself.
 */
export function changeAnchorFor(
  logs: readonly MoodLog[],
  at: Date,
  dayStart: Date,
  excludeId?: string,
): MoodLog | null {
  const atMs = at.getTime();
  const startMs = dayStart.getTime();
  let best: MoodLog | null = null;
  let bestMs = -Infinity;
  for (const log of logs) {
    if (log.id === excludeId || log.mood === null) continue;
    const ms = new Date(log.loggedAt).getTime();
    if (ms >= atMs || ms < startMs) continue;
    if (ms > bestMs) { best = log; bestMs = ms; }
  }
  return best;
}

/**
 * Whether "since your last entry" is worth asking: only when the new mood is
 * the same level as the anchor's. A different level already says which way it
 * moved, so the question adds nothing; with the same level it is the one thing
 * the number can't say.
 */
export function asksChange(anchor: MoodLog | null, mood: MoodLevel | null): boolean {
  return anchor !== null && mood !== null && anchor.mood === mood;
}

/**
 * How many entries since `fromDayKey` carry each answer. A tally of one thing,
 * so it has no minimum (see mood-log.md, "counting one thing has no minimum,
 * comparing two does"), and it counts only what was said: an entry with no
 * answer is not a "same".
 */
export function changeTally(logs: readonly MoodLog[], fromDayKey: string): Record<MoodChange, number> {
  const tally: Record<MoodChange, number> = { worse: 0, same: 0, better: 0 };
  for (const log of logs) {
    if (log.change !== null && log.dayKey >= fromDayKey) tally[log.change] += 1;
  }
  return tally;
}

/** "Low, 3 hours ago": what the answer is measured against, said where it is asked. */
export function describeChangeAnchor(anchor: MoodLog, at: Date): string {
  const minutes = Math.max(0, Math.round((at.getTime() - new Date(anchor.loggedAt).getTime()) / 60000));
  const ago = minutes < 60
    ? 'less than an hour ago'
    : `${Math.round(minutes / 60)} ${Math.round(minutes / 60) === 1 ? 'hour' : 'hours'} ago`;
  return `${anchor.mood === null ? 'Logged' : moodLabel(anchor.mood)}, ${ago}`;
}

export function moodLabel(mood: MoodLevel): string {
  return MOOD_LEVELS.find(m => m.value === mood)?.label ?? 'OK';
}

export function severityLabel(severity: SymptomSeverity): string {
  return SYMPTOM_SEVERITIES.find(s => s.value === severity)?.label ?? 'Mild';
}

/**
 * "Headache (severe)", or "Brain fog (moderate, 5 of 10)" for a symptom that
 * was rated on the slider. The one place the pair is written out, so a list
 * row, a day page and the CSV can't word it three ways.
 */
export function symptomWithSeverity(symptom: LoggedSymptom): string {
  const rating = ratingOf(symptom);
  const level = severityLabel(symptom.severity).toLowerCase();
  return `${symptom.name} (${rating === null ? level : `${level}, ${rating} of ${RATING_MAX}`})`;
}

/**
 * The key two spellings of one symptom agree on.
 *
 * Case and surrounding space only. Deliberately not stemming, de-pluralising
 * or fuzzy-matching: `groceryPlural.ts` does that for a catalog the app is
 * trying to *merge*, and being wrong there costs a duplicate row on a shopping
 * list. Being wrong here would silently fold "headache" and "head aches" into
 * one series in a chart somebody may be about to show a doctor, and the app
 * has no business deciding two symptoms are the same complaint.
 */
export function symptomKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Add a symptom to a set, or replace the severity if it's already there.
 *
 * One entry cannot carry "headache: mild" and "headache: severe" at once —
 * that is one symptom you changed your mind about while filling the sheet in,
 * not two. Keeps the *existing* row's name, so re-picking a remembered
 * symptom with different capitalisation doesn't rewrite what you first called
 * it.
 */
export function withSymptom(
  symptoms: readonly LoggedSymptom[],
  name: string,
  severity: SymptomSeverity,
): LoggedSymptom[] {
  const trimmed = name.trim();
  if (!trimmed) return [...symptoms];
  const key = symptomKey(trimmed);
  const existing = symptoms.find(s => symptomKey(s.name) === key);
  if (existing) {
    // A tap on the three levels replaces any finer rating: the two would
    // otherwise disagree about how bad it was.
    return symptoms.map(s => (symptomKey(s.name) === key ? { name: s.name, severity } : s));
  }
  return [...symptoms, { name: trimmed, severity }];
}

/**
 * Set a symptom's 1..10 rating, adding it if it isn't there, or take it off
 * the entry at 0. The severity follows the rating (`severityForRating`).
 * Keeps an existing row's name, for the reason `withSymptom` does.
 */
export function withRating(
  symptoms: readonly LoggedSymptom[],
  name: string,
  rating: number,
): LoggedSymptom[] {
  const whole = Math.round(rating);
  if (!Number.isFinite(whole) || whole <= 0) return withoutSymptom(symptoms, name);
  const clamped = Math.min(RATING_MAX, whole);
  const trimmed = name.trim();
  if (!trimmed) return [...symptoms];
  const key = symptomKey(trimmed);
  const next: LoggedSymptom = { name: trimmed, severity: severityForRating(clamped), rating: clamped };
  const existing = symptoms.find(s => symptomKey(s.name) === key);
  if (existing) {
    return symptoms.map(s => (symptomKey(s.name) === key ? { ...next, name: s.name } : s));
  }
  return [...symptoms, next];
}

/**
 * What tapping a symptom's pill does: off to Mild, then up a step at a time,
 * and off again after Severe. Mild comes first for the reason `toggleSymptom`
 * always gave: an untouched severity should never overstate a symptom.
 */
export function cycleSymptom(
  symptoms: readonly LoggedSymptom[],
  name: string,
): LoggedSymptom[] {
  const key = symptomKey(name);
  const existing = symptoms.find(s => symptomKey(s.name) === key);
  if (!existing) return withSymptom(symptoms, name, 1);
  const highest = SYMPTOM_SEVERITIES[SYMPTOM_SEVERITIES.length - 1].value;
  if (existing.severity >= highest) return withoutSymptom(symptoms, name);
  return withSymptom(symptoms, name, (existing.severity + 1) as SymptomSeverity);
}

export function withoutSymptom(
  symptoms: readonly LoggedSymptom[],
  name: string,
): LoggedSymptom[] {
  const key = symptomKey(name);
  return symptoms.filter(s => symptomKey(s.name) !== key);
}

/** The key two spellings of one context tag agree on. Same rule as `symptomKey`. */
export const contextTagKey = symptomKey;

/** Add a context tag to a set, or leave it alone if it's already there. */
export function withContextTag(tags: readonly string[], name: string): string[] {
  const trimmed = name.trim();
  if (!trimmed) return [...tags];
  const key = contextTagKey(trimmed);
  if (tags.some(t => contextTagKey(t) === key)) return [...tags];
  return [...tags, trimmed];
}

export function withoutContextTag(tags: readonly string[], name: string): string[] {
  const key = contextTagKey(name);
  return tags.filter(t => contextTagKey(t) !== key);
}

/**
 * Replace one context tag's text with another, within a single entry's set.
 *
 * Renaming onto a name the entry already carries under a different spelling
 * merges the two rather than leaving a duplicate — the same rule
 * `withContextTag` already applies to an ordinary add. Leaves the set alone
 * if it doesn't carry `oldName` at all, so a caller can run this over every
 * entry without checking first.
 */
export function renamedContextTags(
  tags: readonly string[],
  oldName: string,
  newName: string,
): string[] {
  const oldKey = contextTagKey(oldName);
  if (!tags.some(t => contextTagKey(t) === oldKey)) return [...tags];
  return withContextTag(tags.filter(t => contextTagKey(t) !== oldKey), newName);
}

/**
 * Every symptom name you have ever logged, most-used first, then alphabetical.
 *
 * **Derived on read rather than stored**, which is the one place this feature
 * deliberately departs from `tag_registry`. A tag registry exists so a tag
 * that is currently on no task doesn't disappear — the user *named* it as a
 * thing that exists. A symptom is named by having happened, so the honest
 * vocabulary is exactly the set of things that have happened: nothing to
 * migrate, nothing to prune, and a symptom logged once three years ago drops
 * off the suggestions by itself instead of sitting in a registry forever.
 *
 * The display name is whichever casing you used most recently, since the
 * entries arrive newest-first and the first spelling seen for a key wins.
 */
export function symptomVocabulary(logs: readonly MoodLog[]): string[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const log of logs) {
    for (const symptom of log.symptoms) {
      const key = symptomKey(symptom.name);
      if (!key) continue;
      const seen = counts.get(key);
      if (seen) seen.count++;
      else counts.set(key, { name: symptom.name.trim(), count: 1 });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(e => e.name);
}

/**
 * Every context tag you have ever logged, most-used first, then alphabetical.
 *
 * Derived on read, exactly like `symptomVocabulary` and for the same reason:
 * a tag is named by having happened, so the honest vocabulary is the set of
 * things that have happened, nothing to migrate and nothing to prune.
 */
export function contextTagVocabulary(logs: readonly MoodLog[]): string[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const log of logs) {
    for (const tag of log.contextTags) {
      const key = contextTagKey(tag);
      if (!key) continue;
      const seen = counts.get(key);
      if (seen) seen.count++;
      else counts.set(key, { name: tag.trim(), count: 1 });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(e => e.name);
}

/** Every entry on one logical day, oldest first — the order a day reads in. */
export function logsOnDay(logs: readonly MoodLog[], dayKey: string): MoodLog[] {
  return logs
    .filter(l => l.dayKey === dayKey)
    .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
}

/**
 * The day's mood, averaged over the entries that stated one.
 *
 * Null for a day with entries that were all symptoms-only, which is different
 * from a day with no entries at all and must stay different: the first is "you
 * logged, and said nothing about your mood", the second is "you didn't log".
 * Collapsing them would have a day you deliberately recorded a headache on
 * counting as a day you skipped.
 *
 * Not rounded. Every caller either formats it to one decimal or feeds it
 * straight into arithmetic, and rounding here would quantise a 12-day average
 * to the 5 points of the scale before any of them saw it.
 */
export function dayMoodAverage(logs: readonly MoodLog[], dayKey: string): number | null {
  const moods = logs.filter(l => l.dayKey === dayKey && l.mood !== null).map(l => l.mood as number);
  if (moods.length === 0) return null;
  return moods.reduce((sum, m) => sum + m, 0) / moods.length;
}

/** Every symptom logged on one day, de-duplicated by name at its worst severity. */
export function daySymptoms(logs: readonly MoodLog[], dayKey: string): LoggedSymptom[] {
  const worst = new Map<string, LoggedSymptom>();
  const topRating = new Map<string, number>();
  for (const log of logs) {
    if (log.dayKey !== dayKey) continue;
    for (const symptom of log.symptoms) {
      const key = symptomKey(symptom.name);
      if (!key) continue;
      const seen = worst.get(key);
      // The worst it got is the honest summary of a day: a headache that
      // started mild and ended severe was a severe-headache day, and averaging
      // the two would report a day nobody had.
      if (!seen || symptom.severity > seen.severity) worst.set(key, symptom);
      // The highest rating that day rides along on the row that won, whichever
      // entry it came from, since a symptom is only ever summarized once a day.
      const rating = ratingOf(symptom);
      if (rating !== null && rating > (topRating.get(key) ?? 0)) topRating.set(key, rating);
    }
  }
  for (const [key, symptom] of worst) {
    const rating = topRating.get(key);
    if (rating !== undefined) worst.set(key, { ...symptom, rating });
    else if (symptom.rating !== undefined) worst.set(key, { name: symptom.name, severity: symptom.severity });
  }
  return [...worst.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Each day's earliest entry that has a mood, and nothing else from that day.
 * For reading a stretch of days from the same moment of the day, so a morning
 * that runs worse than the evening isn't averaged against a stretch whose
 * check-ins happened to fall later. A symptom-only entry (a quick "lightheaded
 * on standing") is skipped rather than counted as the day's first, and a day
 * with no entry that has a mood is absent from the result, never a zero.
 * Ordered by `loggedAt`, so an entry backdated to a day (stamped at noon) can
 * be that day's first when nothing earlier was logged. See
 * `docs/arch/mood-log.md`, "Reading from each day's first check-in".
 */
export function firstMoodEntries(logs: readonly MoodLog[]): MoodLog[] {
  const first = new Map<string, MoodLog>();
  for (const log of logs) {
    if (log.mood === null) continue;
    const seen = first.get(log.dayKey);
    if (!seen || log.loggedAt < seen.loggedAt) first.set(log.dayKey, log);
  }
  return [...first.values()];
}

/** Every context tag logged on one day, de-duplicated, alphabetical. */
export function dayContextTags(logs: readonly MoodLog[], dayKey: string): string[] {
  const seen = new Map<string, string>();
  for (const log of logs) {
    if (log.dayKey !== dayKey) continue;
    for (const tag of log.contextTags) {
      const key = contextTagKey(tag);
      if (!key || seen.has(key)) continue;
      seen.set(key, tag);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/**
 * The context tags a fresh entry for `dayKey` opens with: "Vacation" while
 * vacation mode is on, "Travel" on a day a trip's away span covers, whatever
 * the person's enabled day facts offer (`offered`), the place the phone is at
 * (`placeTag`), plus whatever an earlier entry that same day
 * already said. All are offers the user can tap off.
 *
 * Vacation mode and the place are facts about now, so they seed only an entry
 * for today. The sheet re-seeds through this when the Day row moves, which is
 * what stops a backdated entry inheriting today's circumstances. A trip's span
 * is dated, so "Travel" is answerable for any day it covers.
 */
export function seededContextTags(
  logs: readonly MoodLog[],
  dayKey: string,
  opts: {
    isToday: boolean; vacationMode: boolean; away?: boolean; placeTag?: string | null;
    /** Tags the enabled day-fact sources offer (`moodDayContext.ts`), in order. */
    offered?: readonly string[];
  },
): string[] {
  let tags: string[] = opts.isToday && opts.vacationMode ? ['Vacation'] : [];
  if (opts.away) tags = withContextTag(tags, 'Travel');
  for (const tag of opts.offered ?? []) tags = withContextTag(tags, tag);
  if (opts.isToday && opts.placeTag) tags = withContextTag(tags, opts.placeTag);
  for (const tag of dayContextTags(logs, dayKey)) tags = withContextTag(tags, tag);
  return tags;
}

/** Whether anything at all was recorded on a day — the "did you log" read. */
export function hasLogOnDay(logs: readonly Pick<MoodLog, 'dayKey'>[], dayKey: string): boolean {
  return logs.some(l => l.dayKey === dayKey);
}

/**
 * Whether anything was recorded at or after a given instant — the "did you
 * log this slot" read a day with several check-ins needs, where hasLogOnDay
 * only answers for the whole day. `since` is an ISO instant (a segment's
 * threshold), compared lexically against `loggedAt` the same way both are
 * ever compared: both are `toISOString()` output, so string order is time
 * order.
 */
export function hasLoggedSince(logs: readonly Pick<MoodLog, 'loggedAt'>[], since: string): boolean {
  return logs.some(l => l.loggedAt >= since);
}

/**
 * The entries that answer a "Log how you're feeling" check-in: the ones with a
 * mood rating. A symptom-only entry (a quick "lightheaded on standing") says
 * nothing about how you're feeling overall, and counting it marked the check-in
 * ready, and stopped it being raised at all, with no mood ever recorded.
 */
export function ratedLogs<T extends Pick<MoodLog, 'mood'>>(logs: readonly T[]): T[] {
  return logs.filter(l => l.mood !== null && l.mood !== undefined);
}

/**
 * A one-line summary of an entry, for a list row.
 *
 * Mood first because it is the thing on a fixed scale, then the symptoms by
 * name. An entry with neither can still exist (a bare note), and reads as its
 * note rather than as an empty row.
 */
export function moodLogSummary(log: MoodLog): string {
  const parts: string[] = [];
  if (log.mood !== null) parts.push(moodLabel(log.mood));
  if (log.symptoms.length > 0) parts.push(log.symptoms.map(s => s.name).join(', '));
  if (log.contextTags.length > 0) parts.push(log.contextTags.join(', '));
  if (parts.length === 0 && log.note) return log.note;
  return parts.join(' · ');
}
