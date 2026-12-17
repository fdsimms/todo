import type { Task } from '../types';
import { getLogicalDayKey } from './dateUtils';
import type { FrankiWaniKani } from './frankiTasks';
import { generatedSourceOf } from './generatedTasks';
import {
  REVIEW_WAVE_INITIAL_STATE,
  decideReviewWave,
  hourKeyOf,
  parseReviewWaveState,
  reviewHeldUntil,
  reviewHoldFields,
  reviewQueueAt,
  reviewQueueDueAt,
  type ReviewWaveDecision,
  type ReviewWaveState,
} from './reviewQueue';

/**
 * The `wanikani` generator: "WaniKani: 42 reviews" when the person's WaniKani
 * review queue reaches a number, and "WaniKani: 5 lessons" once a day. See the
 * `wanikani` section of `docs/arch/generated-tasks.md`.
 *
 * Everything here is pure. `useWaniKaniStore` holds the last report of the
 * person's queue (Franki counts it and sends it, `snapshotFromFranki`) and
 * `checkWaniKaniTasks` in `useTaskStore` is the plumbing. The reviews task's
 * four rules moved to `reviewQueue.ts` when Franki's task needed them too, and
 * the names below are kept for WaniKani's callers. As written for WaniKani:
 *
 * - **A forecast places the task, not a poll.** WaniKani's summary says how
 *   many reviews arrive in each of the next 24 hours, and the app can't fetch
 *   while it is closed. So a task wanted later today is written now, held
 *   until the hour the forecast says the queue reaches the number
 *   (`dueDate` + `windowStart`, since a same-day `deferUntil` holds nothing,
 *   see `deferBlocksNow`). It surfaces on Today on its own at that hour.
 * - **A wave is measured from the last task's close.** Reviews arrive every
 *   hour, so "a task whenever the queue is over N" would put a fresh task
 *   back the moment one was checked off with reviews left. The next task
 *   waits until N more have arrived than the lowest the queue has been since
 *   the last one closed (`WaniKaniReviewState.baseline`). Clearing the queue
 *   brings that down to zero; ticking with thirty left asks for thirty plus N.
 * - **Nothing here completes a task.** A queue read as empty makes the row
 *   *ready* (`isWaniKaniTaskReady`) and drops the count from its title. The
 *   tap stays a person's, the rule `healthTarget.ts` opens with.
 * - **A held task can move or go; a surfaced one changes its count, and goes
 *   once the queue is under the number.** The hold follows the forecast until
 *   it arrives (reviews done on the website in the meantime push it later or
 *   take it away). Once on Today its count follows the queue, and it is taken
 *   away if reviews done elsewhere leave fewer than the number.
 */

/** The hour-by-hour shape of one report from Franki (`snapshotFromFranki` builds it). */
export interface WaniKaniSnapshot {
  /** When the read landed (ISO). */
  fetchedAt: string;
  /** Reviews available when the read landed: the summary's first hour. */
  reviewsNow: number;
  /** Reviews arriving in each later hour of the next 24, only the hours that add any, in order. */
  upcoming: { at: string; count: number }[];
  /** Lessons available when the read landed. */
  lessonsNow: number;
  /** The logical day `lessonsDone` counts, as a day key. */
  dayKey: string;
  /** Lessons finished since that day started, or null when not known. */
  lessonsDone: number | null;
  /** Items in Apprentice (SRS stages 1 to 4), or null when not known. */
  apprentice: number | null;
}

/** Where the next reviews task stands, kept per device (`reviewQueue.ts`). */
export type WaniKaniReviewState = ReviewWaveState;

export const WANIKANI_INITIAL_REVIEW_STATE: WaniKaniReviewState = REVIEW_WAVE_INITIAL_STATE;

export const WANIKANI_REVIEW_THRESHOLD_DEFAULT = 10;
export const WANIKANI_REVIEW_THRESHOLD_MIN = 1;
export const WANIKANI_REVIEW_THRESHOLD_MAX = 500;

export const WANIKANI_LESSONS_PER_DAY_MIN = 1;
export const WANIKANI_LESSONS_PER_DAY_MAX = 100;
/**
 * `wanikaniLessonsPerDay` holding this means "every lesson that's available",
 * with no daily number. A stored number rather than a second setting so the
 * sync, the backup and the MCP carry it as they already carry the count, and
 * `wanikaniLessonsLeft` is the only reader that has to know what it means.
 */
export const WANIKANI_LESSONS_ALL = 0;

export const WANIKANI_APPRENTICE_CAP_DEFAULT = 100;
export const WANIKANI_APPRENTICE_CAP_MIN = 10;
export const WANIKANI_APPRENTICE_CAP_MAX = 500;
export const WANIKANI_APPRENTICE_CAP_STEP = 10;

/**
 * The snapshot the tasks read, from Franki's last WaniKani report. `fetchedAt` is when Franki reported, so the
 * age of the numbers is honest; `dayKey` is the logical day that report falls in, so a report from an earlier
 * day counts no lessons toward today (`lessonsDone` is Franki's count since its own study day began).
 */
export function snapshotFromFranki(report: FrankiWaniKani, dayResetTime: string): WaniKaniSnapshot {
  return {
    fetchedAt: report.reportedAt,
    reviewsNow: report.reviewsNow,
    upcoming: report.upcoming,
    lessonsNow: report.lessonsNow,
    dayKey: getLogicalDayKey(new Date(report.reportedAt), dayResetTime),
    lessonsDone: report.lessonsDone,
    apprentice: report.apprentice,
  };
}

/** The pages a task's link opens. The person can point a task elsewhere (another app) and it stays. */
export const WANIKANI_REVIEW_URL = 'https://www.wanikani.com/subjects/review';
export const WANIKANI_LESSON_URL = 'https://www.wanikani.com/subjects/lesson';

/**
 * Where a WaniKani task opens: the link typed in Settings for a third-party
 * client when there is one, else the website's own page. One link serves both
 * tasks, since a client has one front door. An app scheme ("tsurukame://") is
 * kept as typed and a bare address gets its https://, the way a link typed
 * into a task does. This is the only reader of the setting, so the task
 * writer and Settings can't disagree on what a blank one means.
 */
export function wanikaniLinkFor(custom: string | null | undefined, fallback: string): string {
  const typed = (custom ?? '').trim();
  if (!typed) return fallback;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
}
/**
 * A held reviews task's note, written with its reminder: a task's notes are
 * its notification's body, and without one it reads "You have a task coming up".
 */
export const WANIKANI_REVIEW_NOTES = 'Reviews are up on WaniKani.';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** `wanikaniReviewThreshold` clamped to what the stepper offers, defaulting anything unusable. */
export function clampWaniKaniReviewThreshold(value: unknown): number {
  return clampInt(value, WANIKANI_REVIEW_THRESHOLD_MIN, WANIKANI_REVIEW_THRESHOLD_MAX,
    WANIKANI_REVIEW_THRESHOLD_DEFAULT);
}

/**
 * `wanikaniLessonsPerDay` clamped, with null (no lessons task) kept as null and
 * `WANIKANI_LESSONS_ALL` kept as it is (a negative number is not "all").
 */
export function clampWaniKaniLessonsPerDay(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value === WANIKANI_LESSONS_ALL) return WANIKANI_LESSONS_ALL;
  return clampInt(value, WANIKANI_LESSONS_PER_DAY_MIN, WANIKANI_LESSONS_PER_DAY_MAX, WANIKANI_LESSONS_PER_DAY_MIN);
}

/** `wanikaniApprenticeCap` clamped, with null (no cap) kept as null. */
export function clampWaniKaniApprenticeCap(value: unknown): number | null {
  if (value === null) return null;
  return clampInt(value, WANIKANI_APPRENTICE_CAP_MIN, WANIKANI_APPRENTICE_CAP_MAX,
    WANIKANI_APPRENTICE_CAP_DEFAULT);
}

/** A stored review state back into its shape, or the initial one when it doesn't parse. */
export const parseWaniKaniReviewState = parseReviewWaveState;

// ==== source ids ====

const REVIEWS_PREFIX = 'reviews:';
const LESSONS_PREFIX = 'lessons:';

/** A wave of reviews is named by the hour its task was placed at. */
export function wanikaniReviewSourceId(at: Date): string {
  return `${REVIEWS_PREFIX}${hourKeyOf(at)}`;
}

/** A day's lessons task is named by the logical day. */
export function wanikaniLessonsSourceId(dayKey: string): string {
  return `${LESSONS_PREFIX}${dayKey}`;
}

/** Which of the two tasks a row is, or null when it isn't one of this generator's. */
export function wanikaniTaskKind(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>): 'reviews' | 'lessons' | null {
  const sourceId = generatedSourceOf(task, 'wanikani');
  if (sourceId?.startsWith(REVIEWS_PREFIX)) return 'reviews';
  if (sourceId?.startsWith(LESSONS_PREFIX)) return 'lessons';
  return null;
}

/** The day a lessons task is for, or null for anything else. */
export function wanikaniLessonsDayKey(task: Pick<Task, 'generatedKind' | 'generatedSourceId'>): string | null {
  const sourceId = generatedSourceOf(task, 'wanikani');
  return sourceId?.startsWith(LESSONS_PREFIX) ? sourceId.slice(LESSONS_PREFIX.length) : null;
}

// ==== titles ====

export function wanikaniReviewTitle(count: number): string {
  if (count <= 0) return 'WaniKani reviews';
  return `WaniKani: ${count} ${count === 1 ? 'review' : 'reviews'}`;
}

export function wanikaniLessonTitle(count: number): string {
  if (count <= 0) return 'WaniKani lessons';
  return `WaniKani: ${count} ${count === 1 ? 'lesson' : 'lessons'}`;
}

// ==== the queue, the hold and the wave (reviewQueue.ts) ====

/** How many reviews the read says are waiting at `at`. */
export const wanikaniQueueAt = reviewQueueAt;

/** The first moment from `now` on at which the queue stands `threshold` above `baseline`, or null. */
export const wanikaniReviewsDueAt = reviewQueueDueAt;

/** The fields that hold a task until `at`. */
export const wanikaniHoldFields = reviewHoldFields;

/** When a task is held until, or null when it is already on Today. */
export const wanikaniHeldUntil = reviewHeldUntil;

/** The reviews task's whole rule, with WaniKani's source ids. */
export function decideWaniKaniReviews(input: {
  snapshot: WaniKaniSnapshot;
  now: Date;
  threshold: number;
  live: { sourceId: string; heldUntil: Date | null } | null;
  state: WaniKaniReviewState;
}): ReviewWaveDecision {
  return decideReviewWave({ ...input, queue: input.snapshot, sourceIdFor: wanikaniReviewSourceId });
}

/**
 * How many of today's lessons are left: the day's number less those done, never
 * more than are available. With `WANIKANI_LESSONS_ALL` there is no day's number,
 * so it is every lesson available. Null when lessons weren't read at all.
 */
export function wanikaniLessonsLeft(snapshot: WaniKaniSnapshot, perDay: number): number | null {
  if (snapshot.lessonsDone === null) return null;
  if (perDay === WANIKANI_LESSONS_ALL) return Math.max(0, snapshot.lessonsNow);
  return Math.max(0, Math.min(perDay - snapshot.lessonsDone, snapshot.lessonsNow));
}

/**
 * Whether today's lessons task should be written now. Once a day, and only
 * while there are lessons to do, fewer than the day's number are done, and
 * Apprentice is under the cap. A day that doesn't qualify yet can later (a
 * level-up unlocks lessons, reviews bring Apprentice down), so the day is
 * spent only by writing the task, never by declining to.
 */
export function wantsWaniKaniLessonsTask(input: {
  snapshot: WaniKaniSnapshot;
  todayKey: string;
  perDay: number | null;
  apprenticeCap: number | null;
  lastDayKey: string | null;
}): boolean {
  const { snapshot, todayKey, perDay, apprenticeCap, lastDayKey } = input;
  if (perDay === null) return false;
  if (lastDayKey === todayKey) return false;
  if (snapshot.dayKey !== todayKey) return false;
  const left = wanikaniLessonsLeft(snapshot, perDay);
  if (left === null || left <= 0) return false;
  if (apprenticeCap !== null) {
    // Unread is not under the cap: wait for a read that says.
    if (snapshot.apprentice === null || snapshot.apprentice >= apprenticeCap) return false;
  }
  return true;
}

/**
 * Whether a live lessons task no longer qualifies: Apprentice has reached the
 * cap. Unread (null) is not over it, so a task stays until a read says so.
 */
export function isWaniKaniLessonsOverCap(snapshot: WaniKaniSnapshot, apprenticeCap: number | null): boolean {
  return apprenticeCap !== null && snapshot.apprentice !== null && snapshot.apprentice >= apprenticeCap;
}

/**
 * Whether a WaniKani row reads as ready to check off: its queue is empty, or
 * its day's lessons are done. Derived only, from the latest read. A task still
 * held for the forecast is never ready: the queue is empty *because* the
 * reviews haven't arrived yet, and the row isn't on Today to be checked off.
 */
export function isWaniKaniTaskReady(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'> & Partial<Pick<Task, 'dueDate' | 'windowStart'>>,
  snapshot: WaniKaniSnapshot | null,
  perDay: number | null,
  now: Date,
  dayResetTime = '00:00',
): boolean {
  if (!snapshot) return false;
  const heldUntil = wanikaniHeldUntil({ dueDate: task.dueDate ?? null, windowStart: task.windowStart ?? null }, dayResetTime);
  if (heldUntil && heldUntil.getTime() > now.getTime()) return false;
  const kind = wanikaniTaskKind(task);
  if (kind === 'reviews') return wanikaniQueueAt(snapshot, now) === 0;
  if (kind === 'lessons') {
    if (perDay === null || wanikaniLessonsDayKey(task) !== snapshot.dayKey) return false;
    return wanikaniLessonsLeft(snapshot, perDay) === 0;
  }
  return false;
}
