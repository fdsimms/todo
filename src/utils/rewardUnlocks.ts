import type { CoinEntry, RewardUnlock, Task, UnlockIgnoreList, UnlockPendingChange } from '../types';
import { addDays } from 'date-fns/addDays';
import { baseCoinsFor, bountyCoinsFor, cleanRewardGlyph, isBalanceReset } from './rewards';
import { isNegativeTask } from './negativeHabits';
import { occurrenceFamilyKey } from './searchCollapse';
import { onLogicalDay } from './clockTime';
import { isQuotaTask, windowBoundsFor } from './visibilityUtils';
import { factLines } from './factLines';

/**
 * Unlocks: a treat opened by doing a share of the day's work, rather than
 * bought with coins ("Switch, once 60% of today's work is done").
 *
 * They exist beside coin rewards for the tension between the two: saving
 * coins for something big made every small, daily treat a setback. An unlock
 * costs nothing, so it never touches the balance or the savings for a goal.
 *
 * The rules, each for a reason:
 *
 * - **Today's work is counted in coins.** The coins earned today over that
 *   plus what today's open tasks would still pay. Coins already weigh what
 *   counts: a hard task counts double, an easy one half, and a trivial one
 *   (or ten of them) nothing. A share rather than a fixed number, so a light
 *   Sunday asks for less than a packed Tuesday. Deferring tasks lowers the
 *   bar too; that is accepted, since someone gaming it would play anyway.
 *
 * - **A day with nothing on it is open.** No work scheduled is no work owed.
 *
 * - **Required tasks count on the days they are due.** "Also needs the
 *   workout" means today's workout, so a task not due today asks nothing.
 *   Stored as one occurrence's id and resolved to its family
 *   (`occurrenceFamilyKey`), so a repeating task's later rows still match.
 *
 * - **Once play starts, it stays open for the day.** Adding tasks after
 *   starting doesn't lock it mid-game. Before then it follows the work:
 *   unticking a task can close it again, the way undo takes back what an
 *   action gave everywhere else.
 *
 * - **Weekends and vacation can open it all day**, per unlock.
 *
 * - **A cutoff time leaves late tasks out of the count.** A task whose window
 *   starts at or after `ignoreAfter` is neither work done nor work owed for
 *   that unlock (`isAfterCutoff`), so a bedtime routine doesn't hold the share
 *   down until bedtime. Only the window's start counts; it changes nothing
 *   about the task or its coins.
 *
 * - **A target task is left out of the count.** "Drink 15 cups" is paced
 *   across the day, so what is left of it at 3pm isn't work that is late, and
 *   counting it kept the unlock shut until the last cup. Neither its coins
 *   still open nor the coins it earns count (`workCoinsToday`). Name it as a
 *   required task to make an unlock wait for it.
 *
 * - **A leave-out list names places instead of a time.** Tasks in a category,
 *   stack or project the unlock lists are neither work done nor work owed
 *   (`isIgnoredByList`), for the cases a clock can't say: an evening stack, a
 *   hobby category. Like the cutoff it hides nothing and changes no coins, and
 *   adding to it is a loosening (`unlockLooseningsOf`).
 *
 * - **The play time is a daily allowance, not per stretch.** Stopping and
 *   starting again carries on from what's left. "+15 min" adds to today only.
 *   Nothing enforces it on the console; it is a timer and a notification.
 *
 * - **It moves no coins and writes nothing to the ledger.**
 */

export const DEFAULT_UNLOCK_SHARE = 60;
export const MIN_UNLOCK_SHARE = 5;
export const MAX_UNLOCK_SHARE = 100;
/** How far one press of the share stepper moves it. */
export const UNLOCK_SHARE_STEP = 5;
/** The most play time a day can be set to, in hours. */
export const MAX_PLAY_HOURS = 12;
/** What "+15 min" adds. */
export const PLAY_EXTRA_MINUTES = 15;

export function cleanUnlockSharePct(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return DEFAULT_UNLOCK_SHARE;
  return Math.min(MAX_UNLOCK_SHARE, Math.max(MIN_UNLOCK_SHARE, Math.round(value)));
}

/** A play time as stored: whole minutes up to the ceiling, or null for none. */
export function cleanPlayMinutes(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value <= 0) return null;
  return Math.min(MAX_PLAY_HOURS * 60, Math.round(value));
}

/** A cutoff as stored: a valid "HH:MM", or null. */
export function cleanIgnoreAfter(value: string | null | undefined): string | null {
  const m = typeof value === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(value.trim()) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** A leave-out list as stored: strings only, no repeats, and null when nothing is in it. */
export function cleanIgnoreList(value: Partial<UnlockIgnoreList> | null | undefined): UnlockIgnoreList | null {
  const clean = (v: readonly string[] | undefined): string[] => Array.from(new Set((v ?? []).filter(x => typeof x === 'string' && x.length > 0)));
  const list = { categories: clean(value?.categories), stackIds: clean(value?.stackIds), projectIds: clean(value?.projectIds) };
  return list.categories.length + list.stackIds.length + list.projectIds.length > 0 ? list : null;
}

/** The list after a category rename, or the same object when it names no such category. */
export function renameInIgnoreList<T extends UnlockIgnoreList | null | undefined>(list: T, from: string, to: string): T {
  if (!list || !list.categories.includes(from)) return list;
  return { ...list, categories: Array.from(new Set(list.categories.map(c => (c === from ? to : c)))) } as T;
}

/**
 * The unlock after a category rename: the leave-out list and a held change's
 * list both follow it. The same object when neither names the category.
 */
export function renameCategoryInUnlock<T extends RewardUnlock>(unlock: T, from: string, to: string): T {
  const ignoreList = renameInIgnoreList(unlock.ignoreList, from, to);
  const held = unlock.pendingChange;
  const heldList = renameInIgnoreList(held?.fields.ignoreList, from, to);
  if (ignoreList === unlock.ignoreList && heldList === held?.fields.ignoreList) return unlock;
  return {
    ...unlock,
    ignoreList,
    ...(held ? { pendingChange: { ...held, fields: { ...held.fields, ...(held.fields.ignoreList !== undefined ? { ignoreList: heldList } : {}) } } } : {}),
  };
}

/** Whether the unlock's leave-out list names where `task` is filed. */
export function isIgnoredByList(task: Pick<Task, 'category' | 'groupId' | 'projectId'>, list: UnlockIgnoreList | null | undefined): boolean {
  if (!list) return false;
  return (
    (!!task.category && list.categories.includes(task.category)) ||
    (!!task.groupId && list.stackIds.includes(task.groupId)) ||
    (!!task.projectId && list.projectIds.includes(task.projectId))
  );
}

/** What the form (and the MCP server's tools) edit on an unlock. */
export type UnlockDraft = Pick<RewardUnlock, 'title' | 'glyph' | 'sharePct' | 'requiredTaskIds' | 'playMinutes' | 'freeOnWeekends' | 'freeOnVacation' | 'ignoreAfter' | 'ignoreList' | 'guardsTaskId' | 'blockGroupId' | 'pin'>;

/** A draft as stored: trimmed, in range, no repeated requirement, blanks as null. */
export function cleanUnlockDraft(draft: UnlockDraft): UnlockDraft {
  return {
    title: draft.title.trim(),
    glyph: cleanRewardGlyph(draft.glyph),
    sharePct: cleanUnlockSharePct(draft.sharePct),
    requiredTaskIds: Array.from(new Set(draft.requiredTaskIds.filter(Boolean))),
    playMinutes: cleanPlayMinutes(draft.playMinutes),
    freeOnWeekends: !!draft.freeOnWeekends,
    freeOnVacation: !!draft.freeOnVacation,
    ignoreAfter: cleanIgnoreAfter(draft.ignoreAfter),
    ignoreList: cleanIgnoreList(draft.ignoreList),
    guardsTaskId: draft.guardsTaskId || null,
    blockGroupId: draft.blockGroupId || null,
    pin: draft.pin?.trim() || null,
  };
}

// ==== Editing a locked unlock ====

type DeferrableField = keyof UnlockPendingChange['fields'];

/**
 * Each change that would make an unlock easier to open: the field it is on, how
 * to say it ("you can't ___ today"), whether `after` is easier than `before`,
 * and what to keep for today instead (`today`, only for a field where part of
 * the edit is not easier: adding a requirement while dropping another).
 * Anything that only makes it harder (a higher share, another required task)
 * is not here, nor is a name, glyph, play time or code, which don't decide
 * whether it opens.
 */
const EASIER: readonly {
  field: DeferrableField;
  phrase: string;
  easier: (before: UnlockDraft, after: UnlockDraft) => boolean;
  today?: (before: UnlockDraft, after: UnlockDraft) => UnlockPendingChange['fields'];
}[] = [
  {
    field: 'sharePct',
    phrase: 'lower the percentage',
    easier: (b, a) => cleanUnlockSharePct(a.sharePct) < cleanUnlockSharePct(b.sharePct),
  },
  {
    field: 'requiredTaskIds',
    phrase: 'remove a task from Also needs',
    easier: (b, a) => b.requiredTaskIds.some(id => !a.requiredTaskIds.includes(id)),
    // Today it keeps everything it needed and takes on what was added.
    today: (b, a) => ({ requiredTaskIds: Array.from(new Set([...b.requiredTaskIds, ...a.requiredTaskIds])) }),
  },
  {
    field: 'freeOnWeekends',
    phrase: 'open it all weekend',
    easier: (b, a) => !b.freeOnWeekends && a.freeOnWeekends,
  },
  {
    field: 'freeOnVacation',
    phrase: 'open it all vacation',
    easier: (b, a) => !b.freeOnVacation && a.freeOnVacation,
  },
  {
    // A cutoff only shrinks what is owed, so setting one or moving it earlier is easier.
    field: 'ignoreAfter',
    phrase: 'ignore tasks that start later in the day',
    easier: (b, a) => {
      const before = cleanIgnoreAfter(b.ignoreAfter);
      const after = cleanIgnoreAfter(a.ignoreAfter);
      return !!after && (!before || after < before);
    },
  },
  {
    // Leaving a place out only shrinks what is owed, so adding to the list is easier; taking from it is not.
    field: 'ignoreList',
    phrase: 'leave out more categories, stacks or projects',
    easier: (b, a) => {
      const was = cleanIgnoreList(b.ignoreList);
      const now = cleanIgnoreList(a.ignoreList);
      const addedTo = (key: keyof UnlockIgnoreList) => (now?.[key] ?? []).some(x => !(was?.[key] ?? []).includes(x));
      return addedTo('categories') || addedTo('stackIds') || addedTo('projectIds');
    },
    // Today it leaves out only what it already did, minus anything taken off.
    today: (b, a) => {
      const was = cleanIgnoreList(b.ignoreList);
      const now = cleanIgnoreList(a.ignoreList);
      const kept = (key: keyof UnlockIgnoreList) => (was?.[key] ?? []).filter(x => (now?.[key] ?? []).includes(x));
      return { ignoreList: cleanIgnoreList({ categories: kept('categories'), stackIds: kept('stackIds'), projectIds: kept('projectIds') }) };
    },
  },
  {
    field: 'guardsTaskId',
    phrase: 'unlink its habit',
    easier: (b, a) => !!b.guardsTaskId && b.guardsTaskId !== (a.guardsTaskId || null),
  },
];

/** What dropping or swapping the blocked group would be called. Device-local, so it is refused, not held back. */
const UNBLOCK_PHRASE = 'stop blocking its apps';

/**
 * What a change to a locked unlock would do to make it easier to open, as
 * phrases for "you can't ___ while it's locked". The MCP server's refusal and
 * the form's note both read it, so asking Claude isn't a way round it.
 */
export function unlockLooseningsOf(before: UnlockDraft, after: UnlockDraft): string[] {
  const out = EASIER.filter(e => e.easier(before, after)).map(e => e.phrase);
  // Dropping or swapping the blocked group would lift the block the lock was set with.
  if (before.blockGroupId && before.blockGroupId !== (after.blockGroupId || null)) out.push(UNBLOCK_PHRASE);
  return out;
}

/**
 * What saving `wanted` over a stored unlock does. Open, or only harder to open:
 * all of it now. Locked and easier: the parts that aren't easier now, the easier
 * parts held in `pendingChange` for the next logical day (`tomorrowKey`), so the
 * edit can never help the lock it was made against. `refused` is the one thing
 * that can't be held back, dropping its app-block group (`blockGroupId` is
 * device-local, and a held change would sync). `deferred` says what is waiting,
 * for the form and the MCP server to tell the person.
 */
export function planUnlockEdit(
  stored: UnlockDraft,
  wanted: UnlockDraft,
  locked: boolean,
  tomorrowKey: string,
): { fields: UnlockDraft; pendingChange: UnlockPendingChange | null; deferred: string[]; refused: string[] } {
  const clean = cleanUnlockDraft(wanted);
  if (!locked) return { fields: clean, pendingChange: null, deferred: [], refused: [] };
  const refused = stored.blockGroupId && stored.blockGroupId !== (clean.blockGroupId || null) ? [UNBLOCK_PHRASE] : [];
  const fields: UnlockDraft = { ...clean };
  const held: UnlockPendingChange['fields'] = {};
  const deferred: string[] = [];
  for (const e of EASIER) {
    if (!e.easier(stored, clean)) continue;
    Object.assign(held, { [e.field]: clean[e.field] });
    Object.assign(fields, e.today ? e.today(stored, clean) : { [e.field]: stored[e.field] });
    deferred.push(e.phrase);
  }
  return { fields, pendingChange: deferred.length > 0 ? { from: tomorrowKey, fields: held } : null, deferred, refused };
}

/** The unlock as the person last asked for it: what is stored, with the held changes in place. For the form and for a patch to start from. */
export function withPendingChange<T extends RewardUnlock>(unlock: T): T {
  return unlock.pendingChange ? { ...unlock, ...unlock.pendingChange.fields } : unlock;
}

/**
 * The unlock as it stands on the logical day `todayKey`: a held change that has
 * come due is in place and no longer held, anything else is the same object.
 * Read, never written: every device and the MCP server settle the same row the
 * same way, so nothing has to run at midnight, and the next real edit stores it.
 */
export function settleUnlock<T extends RewardUnlock>(unlock: T, todayKey: string): T {
  const held = unlock.pendingChange;
  if (!held || todayKey < held.from) return unlock;
  return { ...unlock, ...held.fields, pendingChange: null };
}

/** "a", "a or b", "a, b or c". */
export function joinPhrases(phrases: readonly string[]): string {
  if (phrases.length <= 1) return phrases.join('');
  return `${phrases.slice(0, -1).join(', ')} or ${phrases[phrases.length - 1]}`;
}

// ==== Today's work ====

/**
 * Coins earned in the logical day starting at `todayStart`, without the streak
 * bonus (`CoinEntry.streakBonus`): the open side (`coinsStillOpenToday`) has no
 * streak term, so counting it here would let a long streak fill the share early.
 * A reset is no earning.
 */
export function coinsEarnedToday(entries: readonly CoinEntry[], todayStart: Date, skip?: (taskId: string) => boolean): number {
  const from = todayStart.getTime();
  const to = addDays(todayStart, 1).getTime();
  let total = 0;
  for (const e of entries) {
    if (e.kind !== 'earn' || isBalanceReset(e)) continue;
    if (skip && e.taskId && skip(e.taskId)) continue;
    const at = Date.parse(e.at);
    if (at >= from && at < to) total += e.amount - Math.min(e.amount, e.streakBonus ?? 0);
  }
  return total;
}

/**
 * What today's open tasks would still pay. `onToday` is what Today shows
 * (visible, and later today). A "don't do" habit is left out: it pays for a
 * clean day at the rollover, which is not work anyone does today.
 */
export function coinsStillOpenToday(onToday: readonly Task[], skip?: (task: Task) => boolean): number {
  let total = 0;
  for (const t of onToday) {
    if (t.completed || t.parentId || isNegativeTask(t)) continue;
    if (skip && skip(t)) continue;
    total += baseCoinsFor(t) + bountyCoinsFor(t);
  }
  return total;
}

/**
 * Whether a task's window starts at or after `cutoff` ("HH:MM") on the logical
 * day starting at `todayStart`. A task with no start time is never after it.
 */
export function isAfterCutoff(task: Task, cutoff: string | null, todayStart: Date): boolean {
  if (!cutoff) return false;
  const { start } = windowBoundsFor(task, todayStart);
  if (!start) return false;
  return onLogicalDay(todayStart, start).getTime() >= onLogicalDay(todayStart, cutoff).getTime();
}

/** The share of today's work done, 0..1. A day with nothing on it counts as done. */
export function workShareDone(earned: number, open: number): number {
  const total = earned + Math.max(0, open);
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, earned / total));
}

/** Coins still to earn before `sharePct` of today's work is done. */
export function coinsShortOf(sharePct: number, earned: number, open: number): number {
  const total = earned + Math.max(0, open);
  return Math.max(0, Math.ceil((total * sharePct) / 100 - earned - 1e-9));
}

// ==== Required tasks ====

function completedOn(task: Task, from: number, to: number): boolean {
  if (!task.completed || task.missedAt || !task.completedAt) return false;
  const at = Date.parse(task.completedAt);
  return at >= from && at < to;
}

/**
 * The family key for a stored required id: the row's own, or, once that row
 * is gone (the retention window), its successor's.
 */
function requiredFamilyKey(id: string, byId: Map<string, Task>, tasks: readonly Task[]): string | null {
  const own = byId.get(id);
  if (own) return occurrenceFamilyKey(own, byId);
  const next = tasks.find(t => t.previousOccurrenceId === id);
  return next ? occurrenceFamilyKey(next, byId) : null;
}

export interface RequiredToday {
  /** Required tasks due today and not done yet: what to show as still needed. */
  pending: Task[];
  /** Required tasks done today. */
  done: Task[];
}

/**
 * Where each required task stands today. A task neither due today nor done
 * today asks nothing; one whose every row is gone is dropped.
 */
export function requiredToday(
  requiredIds: readonly string[],
  tasks: readonly Task[],
  onToday: readonly Task[],
  todayStart: Date,
): RequiredToday {
  if (requiredIds.length === 0) return { pending: [], done: [] };
  const byId = new Map(tasks.map(t => [t.id, t]));
  const from = todayStart.getTime();
  const to = addDays(todayStart, 1).getTime();
  const keys = new Map<string, string>();
  for (const id of requiredIds) {
    const key = requiredFamilyKey(id, byId, tasks);
    if (key) keys.set(key, id);
  }
  const doneKeys = new Map<string, Task>();
  for (const t of tasks) {
    if (!completedOn(t, from, to)) continue;
    const key = occurrenceFamilyKey(t, byId);
    if (keys.has(key)) doneKeys.set(key, t);
  }
  const pendingKeys = new Map<string, Task>();
  for (const t of onToday) {
    if (t.completed || t.parentId) continue;
    const key = occurrenceFamilyKey(t, byId);
    if (keys.has(key) && !doneKeys.has(key)) pendingKeys.set(key, t);
  }
  return { pending: [...pendingKeys.values()], done: [...doneKeys.values()] };
}

/**
 * The ids to keep, each moved to its family's newest row, so a requirement
 * survives the retention window purging the row it was set on. Null when
 * nothing would change.
 */
export function repointRequired(requiredIds: readonly string[], tasks: readonly Task[]): string[] | null {
  if (requiredIds.length === 0) return null;
  const byId = new Map(tasks.map(t => [t.id, t]));
  let changed = false;
  const next = requiredIds.map(id => {
    const key = requiredFamilyKey(id, byId, tasks);
    if (!key) return id;
    let newest: Task | null = null;
    for (const t of tasks) {
      if (t.parentId || occurrenceFamilyKey(t, byId) !== key) continue;
      if (!newest || t.createdAt > newest.createdAt) newest = t;
    }
    if (newest && newest.id !== id) {
      changed = true;
      return newest.id;
    }
    return id;
  });
  return changed ? next : null;
}

// ==== Open or locked ====

export type UnlockStatus =
  | { kind: 'free'; reason: 'weekend' | 'vacation' }
  | { kind: 'open'; share: number; playing: boolean }
  | { kind: 'locked'; share: number; coinsShort: number; pending: Task[] };

export interface UnlockInputs {
  earned: number;
  open: number;
  pending: readonly Task[];
  /** The logical today is a Saturday or Sunday. */
  weekend: boolean;
  vacation: boolean;
  /** Play has started today (`playedToday`). */
  played: boolean;
}

export function unlockStatus(unlock: Pick<RewardUnlock, 'sharePct' | 'freeOnWeekends' | 'freeOnVacation'>, inputs: UnlockInputs): UnlockStatus {
  if (unlock.freeOnVacation && inputs.vacation) return { kind: 'free', reason: 'vacation' };
  if (unlock.freeOnWeekends && inputs.weekend) return { kind: 'free', reason: 'weekend' };
  const share = workShareDone(inputs.earned, inputs.open);
  if (inputs.played) return { kind: 'open', share, playing: true };
  const coinsShort = share * 100 >= unlock.sharePct - 1e-9 ? 0 : coinsShortOf(unlock.sharePct, inputs.earned, inputs.open);
  if (coinsShort === 0 && inputs.pending.length === 0) return { kind: 'open', share, playing: false };
  return { kind: 'locked', share, coinsShort, pending: [...inputs.pending] };
}

/** "42% of today's work done" and "About 5 more coins", over a locked unlock's progress bar. */
export function lockedProgressFacts(share: number, coinsShort: number): string[] {
  return factLines([
    `${Math.floor(share * 100)}% of today’s work done`,
    coinsShort > 0 && `about ${coinsShort} more ${coinsShort === 1 ? 'coin' : 'coins'}`,
  ]);
}

export function isUnlockOpen(status: UnlockStatus): boolean {
  return status.kind !== 'locked';
}

// ==== Play time ====

type PlayFields = Pick<RewardUnlock, 'playMinutes' | 'playDay' | 'playUsedMs' | 'playExtraMs' | 'playStartedAt'>;

export interface PlayState {
  /** A stretch is running and time is left. */
  running: boolean;
  /** Time used today, the running stretch included. */
  usedMs: number;
  /** Today's allowance with anything added, or null with no limit. */
  allowanceMs: number | null;
  /** What's left of the allowance, or null with no limit. */
  remainingMs: number | null;
  /** When the running stretch runs out, or null. */
  endsAt: Date | null;
}

export function playState(unlock: PlayFields, now: Date, todayKey: string): PlayState {
  const today = unlock.playDay === todayKey;
  const used = today ? unlock.playUsedMs : 0;
  const extra = today ? unlock.playExtraMs : 0;
  const startedAt = today && unlock.playStartedAt ? Date.parse(unlock.playStartedAt) : null;
  const allowance = unlock.playMinutes !== null ? unlock.playMinutes * 60_000 + extra : null;
  const elapsed = startedAt !== null ? Math.max(0, now.getTime() - startedAt) : 0;
  const total = allowance !== null ? Math.min(allowance, used + elapsed) : used + elapsed;
  const running = startedAt !== null && (allowance === null || used + elapsed < allowance);
  return {
    running,
    usedMs: total,
    allowanceMs: allowance,
    remainingMs: allowance !== null ? Math.max(0, allowance - total) : null,
    endsAt: running && allowance !== null && startedAt !== null ? new Date(startedAt + (allowance - used)) : null,
  };
}

/** Whether play has started on `todayKey`, which keeps the unlock open for the rest of it. */
export function playedToday(unlock: PlayFields, todayKey: string): boolean {
  return unlock.playDay === todayKey && (unlock.playUsedMs > 0 || unlock.playStartedAt !== null);
}

/** The fields to write to start (or carry on) today's play. */
export function startPlay(unlock: PlayFields, now: Date, todayKey: string): PlayFields {
  const today = unlock.playDay === todayKey;
  const state = playState(unlock, now, todayKey);
  if (state.running) return unlock;
  return {
    playMinutes: unlock.playMinutes,
    playDay: todayKey,
    playUsedMs: today ? state.usedMs : 0,
    playExtraMs: today ? unlock.playExtraMs : 0,
    playStartedAt: now.toISOString(),
  };
}

/**
 * The fields to write to stop: the stretch's time folded into what's used.
 * A stretch that was running counts for at least 1 ms, because `playedToday`
 * reads "started" off used time above zero once nothing is running: stopped in
 * the same millisecond it began, 0 folded in and the unlock locked again.
 */
export function stopPlay(unlock: PlayFields, now: Date, todayKey: string): PlayFields {
  if (unlock.playDay !== todayKey) return { ...unlock, playStartedAt: null };
  const used = playState(unlock, now, todayKey).usedMs;
  return { ...unlock, playUsedMs: unlock.playStartedAt !== null ? Math.max(1, used) : used, playStartedAt: null };
}

/** The fields to write to add `minutes` to today's allowance. */
export function addPlayTime(unlock: PlayFields, minutes: number, now: Date, todayKey: string): PlayFields {
  if (unlock.playDay !== todayKey) {
    return { ...unlock, playDay: todayKey, playUsedMs: 0, playExtraMs: minutes * 60_000, playStartedAt: null };
  }
  // A stretch that ran out is folded in and started again, so the added
  // time runs from now rather than being swallowed by the time it was over.
  const state = playState(unlock, now, todayKey);
  const folded = unlock.playStartedAt && !state.running
    ? { playUsedMs: state.usedMs, playStartedAt: now.toISOString() }
    : {};
  return { ...unlock, ...folded, playExtraMs: unlock.playExtraMs + minutes * 60_000 };
}

/** "1:24:37" or "24:37": a countdown. */
export function formatPlayClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** "2 hours", "90 minutes", "1 hour": a play time for the form and the card. */
export function describePlayMinutes(minutes: number): string {
  if (minutes % 60 === 0) {
    const h = minutes / 60;
    return h === 1 ? '1 hour' : `${h} hours`;
  }
  return `${minutes} minutes`;
}

// ==== One unlock, today ====

/** Everything an unlock's status is read against. */
export interface UnlockWorld {
  entries: readonly CoinEntry[];
  tasks: readonly Task[];
  /** What Today shows: visible, and later today. */
  onToday: readonly Task[];
  /** Start of the logical today. */
  todayStart: Date;
  /** The logical today's key (`getLogicalDayKey`). */
  todayKey: string;
  vacation: boolean;
}

/**
 * The coins earned and still open that an unlock's share is read from. A target
 * task (`isQuotaTask`) is on neither side: it is paced across the day, so
 * counting what is left of it held the share down for work that isn't due yet.
 * A coin whose task is gone (purged) still counts: there is nothing to read
 * its window or target from.
 */
export function workCoinsToday(unlock: Pick<RewardUnlock, 'ignoreAfter' | 'ignoreList'>, world: UnlockWorld): { earned: number; open: number } {
  const byId = new Map(world.tasks.map(t => [t.id, t]));
  const skipTask = (t: Task) => leftOutReason(unlock, t, world.todayStart) !== null;
  return {
    earned: coinsEarnedToday(world.entries, world.todayStart, taskId => { const t = byId.get(taskId); return !!t && skipTask(t); }),
    open: coinsStillOpenToday(world.onToday, skipTask),
  };
}

/** Why a task is on neither side of an unlock's share. */
export type LeftOutReason = 'target' | 'list' | 'cutoff';

/**
 * Whether, and why, a task is left out of an unlock's share. The one place the
 * three leave-out rules are decided, so `workCoinsToday` (the percentage) and
 * `unlockWorkBreakdown` (the list behind it) can't disagree.
 */
export function leftOutReason(unlock: Pick<RewardUnlock, 'ignoreAfter' | 'ignoreList'>, task: Task, todayStart: Date): LeftOutReason | null {
  if (isQuotaTask(task)) return 'target';
  if (isIgnoredByList(task, unlock.ignoreList)) return 'list';
  if (unlock.ignoreAfter && isAfterCutoff(task, unlock.ignoreAfter, todayStart)) return 'cutoff';
  return null;
}

/** One line in the "what counts" sheet. `task` is null when the row is gone (purged) or the coins have no task. */
export interface WorkRow {
  key: string;
  task: Task | null;
  coins: number;
  /** An "Also needs" task of the unlock, still to do. */
  required: boolean;
}

export interface LeftOutRow {
  key: string;
  task: Task;
  /** 'trivial' is a task rated trivial: it pays nothing, so it is on neither side. */
  reason: LeftOutReason | 'trivial';
}

export interface UnlockWorkBreakdown {
  /** Open tasks that would still add to the share, required ones on top, then biggest first. */
  todo: WorkRow[];
  /** Coins earned today that count, by task, biggest first. */
  done: WorkRow[];
  /** Today's tasks (open or done) that don't count, with why. */
  leftOut: LeftOutRow[];
  todoCoins: number;
  doneCoins: number;
}

/**
 * The tasks behind an unlock's percentage: what is still to do, what has
 * counted, and what is left out and why. It reads the same rules as
 * `workCoinsToday`, so `todoCoins` and `doneCoins` equal its `open` and
 * `earned`. A required task still to do is listed even when it pays nothing,
 * since it holds the unlock shut either way.
 */
export function unlockWorkBreakdown(unlock: RewardUnlock, world: UnlockWorld): UnlockWorkBreakdown {
  const byId = new Map(world.tasks.map(t => [t.id, t]));
  const required = new Set(requiredToday(unlock.requiredTaskIds, world.tasks, world.onToday, world.todayStart).pending.map(t => t.id));
  const todo: WorkRow[] = [];
  const leftOut: LeftOutRow[] = [];
  for (const t of world.onToday) {
    if (t.completed || t.parentId || isNegativeTask(t)) continue;
    const reason = leftOutReason(unlock, t, world.todayStart);
    if (reason) { leftOut.push({ key: t.id, task: t, reason }); continue; }
    const coins = baseCoinsFor(t) + bountyCoinsFor(t);
    if (coins <= 0 && !required.has(t.id)) { leftOut.push({ key: t.id, task: t, reason: 'trivial' }); continue; }
    todo.push({ key: t.id, task: t, coins, required: required.has(t.id) });
  }
  const from = world.todayStart.getTime();
  const to = addDays(world.todayStart, 1).getTime();
  const doneByTask = new Map<string, WorkRow>();
  for (const e of world.entries) {
    if (e.kind !== 'earn' || isBalanceReset(e)) continue;
    const when = Date.parse(e.at);
    if (when < from || when >= to) continue;
    const task = e.taskId ? byId.get(e.taskId) ?? null : null;
    const reason = task ? leftOutReason(unlock, task, world.todayStart) : null;
    if (task && reason) {
      if (!leftOut.some(r => r.key === task.id)) leftOut.push({ key: task.id, task, reason });
      continue;
    }
    const coins = e.amount - Math.min(e.amount, e.streakBonus ?? 0);
    if (coins <= 0) continue;
    const key = e.taskId ?? 'other';
    const row = doneByTask.get(key);
    if (row) row.coins += coins; else doneByTask.set(key, { key, task, coins, required: false });
  }
  const byCoins = (a: WorkRow, b: WorkRow) => Number(b.required) - Number(a.required) || b.coins - a.coins;
  todo.sort(byCoins);
  const done = [...doneByTask.values()].sort(byCoins);
  return {
    todo,
    done,
    leftOut,
    todoCoins: todo.reduce((n, r) => n + r.coins, 0),
    doneCoins: done.reduce((n, r) => n + r.coins, 0),
  };
}

/** Where one unlock stands now, and the required tasks behind it. */
/** Where one unlock stands now, and the required tasks behind it. */
export function statusOfUnlock(unlock: RewardUnlock, world: UnlockWorld): { status: UnlockStatus; required: RequiredToday } {
  const required = requiredToday(unlock.requiredTaskIds, world.tasks, world.onToday, world.todayStart);
  const weekday = world.todayStart.getDay();
  const status = unlockStatus(unlock, {
    ...workCoinsToday(unlock, world),
    pending: required.pending,
    weekend: weekday === 0 || weekday === 6,
    vacation: world.vacation,
    played: playedToday(unlock, world.todayKey),
  });
  return { status, required };
}

/**
 * The locked unlock that needs `task` (it is one of its "Also needs" tasks, by
 * family), or null. Deleting a required task would drop the requirement, so
 * while the unlock is locked the delete is refused: the same rule as editing
 * the unlock to need less. Once it is open the delete goes through.
 */
export function lockedUnlockNeeding(
  task: Task,
  tasks: readonly Task[],
  unlocks: readonly RewardUnlock[],
  world: UnlockWorld,
): RewardUnlock | null {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const key = occurrenceFamilyKey(task, byId);
  for (const unlock of unlocks) {
    if (!unlock.requiredTaskIds.some(id => requiredFamilyKey(id, byId, tasks) === key)) continue;
    if (statusOfUnlock(unlock, world).status.kind === 'locked') return unlock;
  }
  return null;
}
