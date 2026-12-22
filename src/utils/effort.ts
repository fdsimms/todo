import type { Effort } from '../types';
import { activeChainStep, isChainFinish, type ChainCarrier, type ChainCompletionCarrier } from './chain';

/**
 * Field updates to apply when a task's duration is measured by the stopwatch.
 *
 * **The measurement becomes the estimate, always.** That's the whole point of
 * timing something: next time this task comes round, the number attached to it
 * should be what it actually took rather than what someone once guessed. It
 * used to backfill the estimate only when there wasn't one, on the reasoning
 * that a typed estimate shouldn't be silently overwritten — which sounds
 * careful and means a task you estimated once keeps that guess for ever, no
 * matter how many times you time it. A measurement is better evidence than an
 * estimate by definition; there is nothing to protect it from.
 *
 * `actualMinutes` is kept, and after this it is always equal to the estimate.
 * All it does now is let the expanded task row and the Logbook say "Timed"
 * next to the number, i.e. that it was measured rather than guessed. Nothing
 * shows it as a second number.
 *
 * What the overwrite costs is the comparison itself, which is destroyed at the
 * moment it is made — so `estimateBeforeTiming` keeps the guess that stood
 * (#2681). Per task that changes nothing; it exists only to be read in
 * aggregate by `estimateCalibration.ts`.
 */
export interface MeasuredTimeUpdate {
  actualMinutes: number;
  estimatedMinutes: number;
  effort: Effort;
  /**
   * Present only when there is a guess worth keeping. Absent means *leave the
   * stored value alone*, which is why this is an optional key on a patch
   * rather than a nullable field always written: a second measurement must not
   * blank the estimate the first one was compared against.
   */
  estimateBeforeTiming?: number | null;
}

export function applyMeasuredTime(
  minutes: number,
  /**
   * What stood before the stopwatch was stopped. Omitted by callers that have
   * nothing to say about it, which keeps the old one-argument behaviour.
   */
  before?: EstimateSource & { actualMinutes: number | null },
): MeasuredTimeUpdate {
  const rounded = Math.max(1, Math.round(minutes));
  const update: MeasuredTimeUpdate = {
    actualMinutes: rounded,
    estimatedMinutes: rounded,
    effort: minutesToEffort(rounded),
  };
  if (!before) return update;

  // Only the first timing says anything about estimating. Time a task twice
  // and the "estimate" standing the second time is the first measurement, so
  // recording it would compare a clock against a clock and file the result as
  // evidence about somebody's guessing.
  if (before.actualMinutes !== null) return update;

  // A task with neither an estimate nor an effort has no guess to keep. Absent
  // is the honest record, and writing null would be indistinguishable from it
  // while still counting as having been written.
  const guess = estimatedMinutesFor(before);
  if (guess === null) return update;

  return { ...update, estimateBeforeTiming: guess };
}

/** Clock-style label for a live timer: `m:ss` under an hour, else `h:mm:ss`. */
export function formatStopwatch(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${minutes}:${pad(seconds)}`;
}

// Canonical minutes per effort bucket. Index = Effort value; 0 = unknown (null).
// These are the times shown on the preset chips and used as the fallback when a
// task has no precise estimate.
export const EFFORT_MINUTES: readonly (number | null)[] = [null, 1, 15, 30, 90, 240, 480];

/** The canonical minute value for an effort bucket (null for "unknown"). */
export function effortToMinutes(e: Effort): number | null {
  return EFFORT_MINUTES[e] ?? null;
}

/**
 * Derive the coarse effort bucket from a precise minute estimate. Thresholds are
 * centered on the canonical values so a preset round-trips to itself. null → 0.
 */
export function minutesToEffort(min: number | null): Effort {
  if (min == null || min <= 0) return 0;
  const i = EFFORT_MAX_MINUTES.findIndex(max => min <= max);
  return (i === -1 ? 6 : i + 1) as Effort;
}

/** The longest estimate each bucket 1 to 5 takes in; anything past the last is bucket 6. */
const EFFORT_MAX_MINUTES: readonly number[] = [5, 20, 45, 150, 330];

/**
 * What a bucket covers, in time, for the places that filter by bucket rather
 * than pick a time ("5m or less", "5 to 20m", "Over 5.5h"). The buckets have no
 * names of their own: the old size letters meant nothing until you looked up
 * which duration they stood for.
 */
export function effortRangeLabel(e: Effort): string {
  if (e <= 0) return 'None';
  const hi = EFFORT_MAX_MINUTES[e - 1];
  if (e === 1) return `${formatDuration(hi)} or less`;
  const lo = EFFORT_MAX_MINUTES[e - 2];
  if (hi === undefined) return `Over ${formatDuration(lo)}`;
  const from = formatDuration(lo);
  const to = formatDuration(hi);
  // "5 to 20m" rather than "5m to 20m" when both ends share a unit.
  return from.slice(-1) === to.slice(-1) ? `${from.slice(0, -1)} to ${to}` : `${from} to ${to}`;
}

/**
 * The durations the estimate pickers offer, in the order they render. These are
 * what people actually say ("five minutes", "an hour"), so a pill writes that
 * exact figure as `estimatedMinutes` and the coarse bucket is derived from it
 * (`minutesToEffort`). They are deliberately not `EFFORT_MINUTES`: changing the
 * buckets' own minutes would silently re-size every task that only has a
 * bucket, so those stay as they are and only the pickers moved.
 */
export const ESTIMATE_PRESET_MINUTES: readonly number[] = [5, 15, 30, 60, 120, 240, 480];

/** The `effort`/`estimatedMinutes` pair a picker writes for a chosen duration. */
export function estimatePatchForMinutes(min: number): { effort: Effort; estimatedMinutes: number } {
  return { effort: minutesToEffort(min), estimatedMinutes: min };
}

/** The picker duration closest to `min`, for speaking in the pickers' own values. */
export function nearestPresetMinutes(min: number): number {
  return ESTIMATE_PRESET_MINUTES.reduce((best, p) => (Math.abs(p - min) < Math.abs(best - min) ? p : best));
}

/**
 * The duration a picker should show as chosen: the exact estimate if there is
 * one, else the bucket's own minutes, and null when neither is set. A value that
 * isn't one of the presets is the "Custom" case.
 */
export function chosenEstimateMinutes(task: { estimatedMinutes: number | null; effort: Effort }): number | null {
  if (task.effort === 0 && task.estimatedMinutes == null) return null;
  return task.estimatedMinutes ?? effortToMinutes(task.effort);
}

/** What estimatedMinutesFor needs: the task's own estimate, plus its chain position. */
export type EstimateSource = ChainCarrier & {
  estimatedMinutes: number | null;
  effort: Effort;
  /** A target's count, its per-unit countdown and what's logged, for `countdownEstimate`. Omitted reads as not a countdown target. */
  targetCount?: number | null;
  timedMinutes?: number | null;
  progressCount?: number;
};

/**
 * What a target with a countdown per unit costs: the units still to log times
 * one unit's countdown (3 wall stands of 45s is 2m 15s). Null for anything
 * else. Only reached when the task has no estimate of its own, so typing one
 * (the editor's Estimate) still wins; the effort bucket doesn't, since it is a
 * coarse default and 15m for a two-minute task is the thing this replaces.
 * A met target counts the whole set, since nothing remaining has no cost to plan.
 */
function countdownEstimate(task: EstimateSource): number | null {
  const count = task.targetCount;
  const unit = task.timedMinutes;
  if (count == null || count <= 1 || unit == null || unit <= 0) return null;
  const left = count - (task.progressCount ?? 0);
  return (left > 0 ? left : count) * unit;
}

/**
 * What a task is expected to cost *right now* — the single read every workload
 * surface should route through (today's "planned" total, the deload sheet, the
 * snooze engine's day scoring), the way displayTitleFor is the single read for
 * a task's name.
 *
 * Mid-chain it's the active step's own estimate when that step has one. Only
 * one step of a chain is ever on the day at a time, but the task-level estimate
 * covers the whole chain — so charging it per step both overstates the day and,
 * because completing a step spawns the next onto the same day, never lets the
 * total fall as the chain is worked. Falls back to the task's estimate, then
 * its coarse effort bucket; null when nothing is set at all.
 */
export function estimatedMinutesFor(task: EstimateSource): number | null {
  const step = activeChainStep(task);
  if (step?.estimatedMinutes != null) return step.estimatedMinutes;
  return task.estimatedMinutes ?? countdownEstimate(task) ?? effortToMinutes(task.effort);
}

/**
 * Whether `applyMeasuredTime` would actually change what `estimatedMinutesFor`
 * reads back for this task. False mid-chain when the active step carries its
 * own estimate — that one always wins over the task-level fields
 * `applyMeasuredTime` writes, so applying it would be a silent no-op.
 */
export function measuredTimeAppliesTo(task: EstimateSource): boolean {
  return activeChainStep(task)?.estimatedMinutes == null;
}

/**
 * The minutes a focus session's "Save as new time estimate" button offers, or
 * null when there is nothing to offer: the task's estimate lives on a chain
 * step (so a patch to the task would never read back), or it already says
 * exactly this. Unlike the Done alert this skips `measuredTimeWorthSuggesting`
 * and `measuredTimeDiffersEnough`, which exist to avoid interrupting someone;
 * a button they chose to press is not an interruption.
 */
export function measuredEstimateOffer(task: EstimateSource, measured: number | null): number | null {
  if (measured == null || !measuredTimeAppliesTo(task)) return null;
  return estimatedMinutesFor(task) === measured ? null : measured;
}

/** What measuredTimeWorthSuggesting needs on top of EstimateSource. */
export type SuggestionCarrier = ChainCompletionCarrier & {
  seriesId?: string | null;
  generatedKind?: string | null;
  followUpTaskSourceTitle?: string | null;
};

/**
 * Whether this task's estimate has anywhere to go besides this one
 * completion. A recurring task's estimate seeds every future occurrence, and
 * a task mid-chain with more steps ahead still reads the task-level estimate
 * for those steps — either way, correcting it now pays off later. A genuine
 * one-off (`recurrenceType: 'none'`, not mid-chain) is completed once and
 * never scheduled again, so there's no future reader for the correction —
 * the interrupt would be pure friction for zero payoff. A series date is the
 * same story from a different angle: each date is its own row, and a plain
 * estimate patch doesn't fan out to the set's other dates (that needs
 * `updateTask(..., {scope: 'series'})`), so the sibling rows never see it.
 */
export function measuredTimeWorthSuggesting(task: SuggestionCarrier): boolean {
  if ((task.recurrenceType ?? 'none') !== 'none') return true;
  // A one-off the app wrote (a generated task, a follow-up) comes round again
  // as a fresh row, which starts from the estimate its generator keeps, and a
  // correction here is written back there (ruleEstimate.ts). So it does have a
  // future reader, which is the whole test.
  if (task.generatedKind || task.followUpTaskSourceTitle) return true;
  if (task.seriesId) return false;
  return task.chainEnabled === true && !isChainFinish(task);
}

/** Whether a draft already says how long it takes, so nothing should be filled in. */
export function draftHasEstimate(draft: { estimatedMinutes?: number | null; effort?: Effort }): boolean {
  return draft.estimatedMinutes != null || !!draft.effort;
}

// The floor a diff has to clear before a session's clock reading is worth
// asking about, and the fraction of the estimate it has to clear on top of
// that — whichever asks for more. A short task needs the bigger multiple: 5
// vs 6 minutes is only a one-minute miss, but it's also 20%, which is why the
// floor exists at all. A long one needs the bigger minute count: 8% over a
// four-hour estimate is a real number of minutes that isn't worth a prompt.
const ESTIMATE_CORRECTION_MIN_DIFF_MINUTES = 5;
const ESTIMATE_CORRECTION_MIN_DIFF_RATIO = 0.25;

/**
 * Whether a measured duration is off from an existing estimate by enough to
 * be worth interrupting the Done tap about. A task with no estimate at all is
 * always worth offering — there's nothing to weigh the reading against. One
 * that already has an estimate needs a real miss, not the ordinary slop of
 * "took a bit longer than planned": see the constants above for what counts.
 */
export function measuredTimeDiffersEnough(estimate: number | null, measured: number): boolean {
  if (estimate == null) return true;
  const diff = Math.abs(measured - estimate);
  return diff >= Math.max(ESTIMATE_CORRECTION_MIN_DIFF_MINUTES, estimate * ESTIMATE_CORRECTION_MIN_DIFF_RATIO);
}

/**
 * Total estimated minutes across a set of tasks, falling back to each task's
 * coarse effort bucket when it has no precise estimate. Powers the "how full
 * is today" workload readout.
 */
export function sumEstimatedMinutes(tasks: readonly EstimateSource[]): number {
  return tasks.reduce((sum, t) => sum + (estimatedMinutesFor(t) ?? 0), 0);
}

/**
 * A duration read off a clock, e.g. 15m, 45m, 1h, 1h 20m, 8h.
 *
 * The other half of the pair below, and the split is what each number *is*.
 * `formatDuration` is for an estimate, where 1.3h is a perfectly good way to
 * say "about an hour and a bit" and the decimal keeps a column of them
 * scannable. This one is for a quantity that came from the clock — the time
 * until your next meeting, a window you set in fifteen-minute steps — where
 * "1.3h" invites the reader to do the arithmetic back to 2:30 themselves.
 *
 * Two older private copies of this shape exist (`activeTrip.ts`,
 * `dateUtils.ts`) and are deliberately left alone: each bakes in its own
 * trailing word and its own rounding rules for its one caller, so folding them
 * in would mean parameterising this for two cases that never grow a third.
 * A *fourth* copy is what this exists to stop.
 */
export function formatClockDuration(min: number): string {
  const whole = Math.max(0, Math.round(min));
  const hours = Math.floor(whole / 60);
  const minutes = whole % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** A duration with its units spelled, for a line read as a sentence: "45 min", "2 hr", "1 hr 30 min". */
export function formatSpelledDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest} min`;
  if (rest === 0) return `${hours} hr`;
  return `${hours} hr ${rest} min`;
}

/** Compact human label for a duration in minutes, e.g. 15m, 45m, 1h, 1.5h, 8h. */
/**
 * What a picker calls an effort bucket: its time (`15m`, `1.5h`) rather than its
 * size letter. The letters are only names for EFFORT_MINUTES, and a control that
 * shows just "XS" makes you remember which duration that is. `fallback` is for
 * bucket 0, which has no time.
 */
export function effortTimeLabel(e: Effort, fallback: string): string {
  const mins = EFFORT_MINUTES[e];
  return mins != null ? formatDuration(mins) : fallback;
}

export function formatDuration(min: number): string {
  // A countdown can be set in seconds (`timedMinutes` 0.75 is 45s), so a
  // fractional minute reads as "1m 30s" rather than "1.5m".
  if (min < 60 && !Number.isInteger(min)) {
    const total = Math.round(min * 60);
    const m = Math.floor(total / 60);
    const s = total % 60;
    if (m === 0) return `${s}s`;
    return s === 0 ? `${m}m` : `${m}m ${s}s`;
  }
  if (min < 60) return `${min}m`;
  const hours = min / 60;
  // Drop a trailing ".0" (2h, not 2.0h); keep one decimal otherwise (1.5h).
  // Tested on the rounded text, not on `hours`: 119 minutes is not a whole
  // number of hours but still rounds to "2.0".
  const fixed = hours.toFixed(1);
  const label = fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
  return `${label}h`;
}
