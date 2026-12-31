import type { CoinEntry, Difficulty, Reward, Task } from '../types';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { estimatedMinutesFor, minutesToEffort, type EstimateSource } from './effort';
import { isMissed } from './missed';
import { CADENCE_UNIT_DAYS, CADENCE_UNIT_MAX, toCadenceParts } from './nudgeCadence';

/**
 * Coins and rewards: a light, Habitica-style economy over tasks you already
 * have. Completing a task earns coins, marking one missed or logging a slip
 * costs coins, and the coins buy rewards you define yourself ("an episode of
 * something", "takeout"). Off unless the user turns it on (`rewardsEnabled`);
 * while off, nothing here is written at all.
 *
 * The rules, each of which exists for a reason worth keeping:
 *
 * - **The balance is derived, never stored.** It is `coinBalance(entries)`.
 *   Sync is last-writer-wins per row, so a stored balance would keep whichever
 *   device wrote last and silently drop the other's coins. An append-only
 *   ledger with one row per event merges by union instead, and the entries
 *   tied to a completion or a miss carry derived ids so the same occurrence
 *   completed on two devices is one row (`spawnSeed.coinEarn`/`coinMiss`).
 *   It also can't be derived from completed tasks: `completedRetentionDays`
 *   purges those, and the balance would fall when it ran.
 *
 * - **Only what a person did moves it.** Completions passed `neutral` (the
 *   overshoot and interval sweeps), the quota rollover (which never reaches
 *   `completeTask`) and the expiry sweep earn and cost nothing. Losses come
 *   only from `markMissed`, `logSlip` and `keepAndCharge` (keptCharge.ts),
 *   each of which is a person saying
 *   so. The app never claims a miss on the user's behalf (see
 *   `sweepExpiredTasks`), so it doesn't charge for one either: a task left
 *   undone at the end of the day costs nothing until you say you missed it.
 *
 * - **Undo takes the entry back, exactly.** Unticking a task deletes the
 *   entry its completion or miss wrote; undoing a slip deletes that slip's
 *   entry. Unlike `undoSlip` and the penalty block, this can't be gamed: the
 *   entry removed is the one the action wrote, so a tick-untick round trip
 *   nets zero rather than buying anything.
 *
 * - **The balance can go below zero.** Losses are taken in full, and
 *   unticking a task whose coins were already spent takes them back anyway.
 *   Refusing the undo would be the app overruling a correction, and flooring
 *   the balance would make a miss free once you were broke. A negative
 *   balance just means nothing can be claimed until it's earned back.
 *
 * - **Coins never touch the app shield.** `penaltyCreditFor` says it plainly:
 *   anything that hands out unblocked minutes is a rewards feature wearing the
 *   penalty's clothes. A reward here is a note to yourself, and claiming one
 *   records it; it unlocks nothing in the app.
 */

/**
 * What a task is worth, by effort bucket (index = `Effort`). Index 0 is "no
 * estimate at all" and pays the same as a 15-minute task, so a list nobody
 * has estimated still earns something sensible.
 */
export const COINS_BY_EFFORT: readonly number[] = [2, 1, 2, 3, 5, 8, 12];

/** A completion earns one extra coin for each this-many in a row on its streak... */
export const STREAK_BONUS_EVERY = 7;
/** ...up to this many extra coins. */
export const STREAK_BONUS_CAP = 5;

/** The most a single reward can cost. Keeps a typo from making one unreachable. */
export const MAX_REWARD_COST = 100_000;

/**
 * What a task's difficulty does to its effort bucket's value. Time says how
 * long something takes and nothing about how hard it is to start, so a
 * two-minute call you dread would otherwise pay a coin. 'normal' is 1 so the
 * column's default, and a task with no rating, earns exactly what it did.
 * 'trivial' is 0, and is the one rating `baseCoinsFor` doesn't floor at 1: it
 * means the task isn't worth paying for at all.
 */
export const DIFFICULTY_MULTIPLIER: Readonly<Record<Difficulty, number>> = {
  trivial: 0,
  easy: 0.5,
  normal: 1,
  hard: 2,
};

/** The difficulty picker's options, shared by the task and template item editors. */
export const DIFFICULTY_SEGMENTS: { value: Difficulty; label: string }[] = [
  { value: 'trivial', label: 'Trivial' },
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
];

/**
 * The same, led by "Not set" for the pickers that edit a rating already given
 * (the editors, quick add): a segmented control can't be tapped off, so this
 * is the one way back to unrated. The backfill card asks about unrated tasks
 * only, so it offers the four ratings alone.
 */
export const DIFFICULTY_PICKER_SEGMENTS: { value: Difficulty | null; label: string }[] = [
  { value: null, label: 'Not set' },
  ...DIFFICULTY_SEGMENTS,
];

/** The editor's one-line hint, so the two editors can't describe it differently. */
export const DIFFICULTY_HINT = 'How hard this is to make yourself do, apart from how long it takes. Hard tasks earn double coins and easy ones half. Trivial tasks earn no coins.';

/** What the coin rules read off a task: its estimate, and how hard it is. */
export type CoinSource = EstimateSource & Partial<Pick<Task, 'difficulty'>>;

/**
 * The effort bucket's value alone, before difficulty. Read through
 * `estimatedMinutesFor` so a chain pays for the step being done rather than
 * the whole routine at every step.
 */
function effortCoinsFor(task: EstimateSource): number {
  return COINS_BY_EFFORT[minutesToEffort(estimatedMinutesFor(task))] ?? COINS_BY_EFFORT[0];
}

/**
 * A task's base value in coins: its effort bucket scaled by its difficulty,
 * and never below 1, so an easy quick task still earns something. A trivial
 * task is the exception and is worth nothing.
 */
export function baseCoinsFor(task: CoinSource): number {
  if (task.difficulty === 'trivial') return 0;
  const multiplier = DIFFICULTY_MULTIPLIER[task.difficulty ?? 'normal'] ?? 1;
  return Math.max(1, Math.round(effortCoinsFor(task) * multiplier));
}

/** The extra coins a streak of this length adds to a completion. */
export function streakBonusFor(streakCount: number): number {
  if (!Number.isFinite(streakCount) || streakCount <= 0) return 0;
  return Math.min(STREAK_BONUS_CAP, Math.floor(streakCount / STREAK_BONUS_EVERY));
}

/**
 * What completing a task earns. `streakCount` is the streak *after* this
 * completion, so the completion that reaches 7 in a row is the first to get
 * the bonus. A trivial task earns nothing at all, streak bonus included.
 */
export function coinsForCompletion(
  task: CoinSource & Partial<Pick<Task, 'bountyPushes'>>,
  streakCount: number,
): number {
  if (task.difficulty === 'trivial') return 0;
  return baseCoinsFor(task) + streakBonusFor(streakCount) + bountyCoinsFor(task);
}

/**
 * The part of `coinsForCompletion` that is the streak bonus. Written on the
 * ledger entry (`CoinEntry.streakBonus`) so an unlock's share of the day's work
 * can leave it out: the bonus rewards consistency, it is not work.
 */
export function streakCoinsFor(
  task: CoinSource & Partial<Pick<Task, 'bountyPushes'>>,
  streakCount: number,
): number {
  return coinsForCompletion(task, streakCount) - coinsForCompletion(task, 0);
}

/**
 * What tap number `tap` of `total` earns on a task paid per tap
 * (`Task.coinsPerTap`). The base coins are split by running total, so the
 * shares of taps 1 to `total` add up to exactly `baseCoinsFor` and paying per
 * tap changes when the coins arrive, never how many. A tap past the target
 * (an overshoot) earns nothing. The streak bonus and a bounty are not split:
 * they ride the completion.
 */
export function coinsForTap(task: CoinSource, tap: number, total: number): number {
  if (!(total > 0) || tap < 1 || tap > total) return 0;
  const base = baseCoinsFor(task);
  return Math.floor((base * tap) / total) - Math.floor((base * (tap - 1)) / total);
}

// ---------------------------------------------------------------------------
// Bounties
// ---------------------------------------------------------------------------
//
// A bounty is extra coins you post on a task you've been dreading. The one
// rule it has to keep: **a task is never worth more for having waited.** Any
// bonus that grew with `postponeCount` or with how long a task had drifted
// would pay you to push it once more, so this runs the other way. A bounty is
// worth the most the moment it's posted and loses a step every time the task
// is pushed, until after `BOUNTY_PUSHES_TO_EXPIRE` pushes it's gone.
//
// - **Pushes are counted from the post, not before it.** `Task.bountyPushes`
//   is its own count rather than a read of `postponeCount`, because the tasks
//   that most need a bounty are the ones already moved a dozen times, and
//   measured off that count they'd be posted already worthless. It also never
//   resets: pulling the task back to today doesn't buy the lost step back,
//   or push-then-pull would be free.
// - **Withdrawing spends it.** Taking a bounty down sets the count straight to
//   the expiry (`BOUNTY_WITHDRAWN`) rather than back to null, so post, push,
//   withdraw, repost can't restart the decay on the same occurrence.
// - **It belongs to the occurrence**, like `postponeCount`. A recurring task's
//   next occurrence starts with none, so the slot comes free when it's done.
// - **Only a few at once** (`bountyLimit`, 1 by default). A bounty on every
//   task is the same as a bigger base rate, which is no help with the one task
//   you're avoiding. An expired bounty frees its slot, so a bounty you let lapse
//   doesn't lock the feature.
// - **A miss costs the base value only.** The bounty is a bonus on doing it,
//   not a bigger stake on failing to.

/** Pushes after posting until a bounty is worth nothing. */
export const BOUNTY_PUSHES_TO_EXPIRE = 3;
/** What `bountyPushes` is set to when a bounty is withdrawn: spent, never reposted. */
export const BOUNTY_WITHDRAWN = BOUNTY_PUSHES_TO_EXPIRE;
/** The smallest full bounty, so a quick task you dread is still worth posting on. */
export const BOUNTY_MIN_COINS = 3;
/** How many live bounties are allowed at once: default and stepper bounds. */
export const DEFAULT_BOUNTY_LIMIT = 1;
export const MIN_BOUNTY_LIMIT = 1;
export const MAX_BOUNTY_LIMIT = 5;

type BountySource = CoinSource & Partial<Pick<Task, 'bountyPushes'>>;
type BountyState = Pick<Task, 'bountyPushes' | 'completed' | 'archived'> & Partial<Pick<Task, 'difficulty'>>;

/** A bounty's value before any pushes: the task's base value, floored at `BOUNTY_MIN_COINS`. */
export function fullBountyFor(task: CoinSource): number {
  return Math.max(BOUNTY_MIN_COINS, baseCoinsFor(task));
}

/**
 * What the bounty adds to a completion right now. Steps down linearly with
 * each push and never below 1 while it's live, so every push costs something
 * and none is free: 12 → 8 → 4 → 0, or 3 → 2 → 1 → 0.
 */
export function bountyCoinsFor(task: BountySource): number {
  if (task.difficulty === 'trivial') return 0;
  const pushes = task.bountyPushes;
  if (pushes === null || pushes === undefined || pushes >= BOUNTY_PUSHES_TO_EXPIRE) return 0;
  const left = BOUNTY_PUSHES_TO_EXPIRE - Math.max(0, pushes);
  return Math.max(1, Math.round((fullBountyFor(task) * left) / BOUNTY_PUSHES_TO_EXPIRE));
}

/**
 * Whether a task holds a bounty that still pays, and so takes up a slot. A task
 * rated trivial after a bounty went up holds none: it can't pay, and shouldn't
 * keep the slot.
 */
export function isBountyLive(task: BountyState): boolean {
  return (
    !task.completed &&
    !task.archived &&
    task.difficulty !== 'trivial' &&
    task.bountyPushes != null &&
    task.bountyPushes < BOUNTY_PUSHES_TO_EXPIRE
  );
}

/** How many slots are taken. */
export function liveBountyCount(tasks: readonly BountyState[]): number {
  let n = 0;
  for (const t of tasks) if (isBountyLive(t)) n++;
  return n;
}

/**
 * Whether a bounty can go up on this task at all, slots aside: an open,
 * top-level, ordinary task that has never had one on this occurrence. A
 * negative habit is never completed, so a bounty on one could never pay, and
 * neither could one on a trivial task or a list item (`taskEarnsCoins`), so
 * the caller says which it is.
 */
export function canPostBounty(
  task: BountyState & Pick<Task, 'parentId' | 'polarity'>,
  isListItem: boolean,
): boolean {
  return (
    !task.completed &&
    !task.archived &&
    task.difficulty !== 'trivial' &&
    taskEarnsCoins(task, isListItem) &&
    task.polarity !== 'negative' &&
    task.bountyPushes == null
  );
}

/** How many tasks the Rewards screen suggests posting a bounty on. */
export const SUGGESTED_BOUNTY_COUNT = 3;

/**
 * Tasks worth offering a bounty on while none is posted: the ones already
 * being put off (`drifting`, worst first, as `driftingTaskList` returns them)
 * that a bounty can go on at all. The order is the caller's, so the task moved
 * the most comes first; nothing here ranks by age or push count itself.
 */
export function suggestedBountyTasks<T extends Parameters<typeof canPostBounty>[0]>(
  drifting: readonly T[],
  isListItem: (task: T) => boolean,
  max: number = SUGGESTED_BOUNTY_COUNT,
): T[] {
  return drifting.filter(t => canPostBounty(t, isListItem(t))).slice(0, max);
}

/**
 * The count after a schedule write. Only a push moves it, and it stops at the
 * expiry. Unlike `nextPostponeCount`, a pull back to today leaves it alone.
 */
export function nextBountyPushes(current: number | null | undefined, pushed: boolean): number | null {
  if (current == null || !pushed) return current ?? null;
  return Math.min(BOUNTY_PUSHES_TO_EXPIRE, current + 1);
}

/**
 * A stored limit back into a usable number. The settings table is all TEXT,
 * so a missing or unreadable row is the default rather than NaN.
 */
export function parseBountyLimit(stored: string | null | undefined): number {
  if (stored === null || stored === undefined || stored.trim() === '') return DEFAULT_BOUNTY_LIMIT;
  const n = Number(stored);
  if (!Number.isFinite(n)) return DEFAULT_BOUNTY_LIMIT;
  return Math.min(MAX_BOUNTY_LIMIT, Math.max(MIN_BOUNTY_LIMIT, Math.round(n)));
}

/**
 * The one line saying what a live bounty is worth and what the next push
 * costs. Null when there's no live bounty to describe.
 */
export function describeBounty(task: BountySource & BountyState): string | null {
  if (!isBountyLive(task)) return null;
  const now = bountyCoinsFor(task);
  const after = bountyCoinsFor({ ...task, bountyPushes: (task.bountyPushes ?? 0) + 1 });
  return after > 0
    ? `+${formatCoins(now)} extra when done. Moving it again drops it to +${formatCoins(after)}.`
    : `+${formatCoins(now)} extra when done. Moving it again ends the bounty.`;
}

/**
 * What marking an occurrence missed, or logging a slip, costs: the effort
 * bucket's value, or what doing it would have earned if that is less. No
 * streak term, because the miss is what ends the streak.
 *
 * Difficulty can lower the cost but never raise it. A hard task that cost
 * double to miss would be a bigger stake on trying the very tasks the rating
 * is meant to get done, and an easy one that cost more to miss than to do
 * would make the rating a penalty.
 */
export function coinsForLoss(task: CoinSource): number {
  return Math.min(effortCoinsFor(task), baseCoinsFor(task));
}

/**
 * What a repeating task costs to miss again: the multiplier on `coinsForLoss`,
 * indexed by how many occurrences just before this one were also missed. The
 * first miss already costs more than `coinsForLoss`, and each miss in a row
 * after it costs more again. The last step holds from then on, so a long run
 * stays a price rather than a debt. Any completion in between ends the run (the walk below stops).
 */
export const MISS_STREAK_MULTIPLIERS: readonly number[] = [1.5, 2, 2.5, 3];

/** Walks past this many missed occurrences are not worth reading: the multiplier stopped rising long before. */
const MISS_STREAK_WALK_LIMIT = 50;

/**
 * How many occurrences immediately before this one, of the same repeating
 * task, were marked missed. Read off the `previousOccurrenceId` chain, so it is
 * derived and never stored (no column, nothing to sync or drift). A row the
 * lookup can't find ends the walk, the way every cross-row pointer is read: a
 * retention purge that removed old history shortens a run rather than
 * breaking anything. A missed row can only end it if it is itself a miss.
 */
export function missStreakBefore(
  task: Pick<Task, 'previousOccurrenceId'>,
  taskById: (id: string) => Task | null | undefined,
): number {
  let count = 0;
  let id = task.previousOccurrenceId;
  while (id && count < MISS_STREAK_WALK_LIMIT) {
    const prev = taskById(id);
    if (!prev || !isMissed(prev)) break;
    count++;
    id = prev.previousOccurrenceId;
  }
  return count;
}

/**
 * What marking this occurrence missed costs, counting the misses in a row
 * before it. Even a first miss is `coinsForLoss` scaled by the first step.
 */
export function coinsForMiss(
  task: CoinSource & Pick<Task, 'previousOccurrenceId'>,
  taskById: (id: string) => Task | null | undefined,
): number {
  return Math.round(coinsForLoss(task) * missStreakMultiplier(missStreakBefore(task, taskById)));
}

/** The multiplier for a run of this many earlier misses (or slip days), holding at the last step. */
function missStreakMultiplier(earlier: number): number {
  const steps = MISS_STREAK_MULTIPLIERS;
  return steps[Math.min(Math.max(0, earlier), steps.length - 1)];
}

/**
 * How many days in a row, ending yesterday, a "don't do" habit had a slip
 * charged against it. There is no occurrence chain to walk (the habit is one
 * row that keeps only today's slip count), so this reads the coin ledger: a
 * loss entry on the habit is a slip that cost something. A slip inside the
 * day's allowance writes no entry and so doesn't count, and a day with no
 * slip ends the run. `dayStartOf` is the caller's `dayResetTime`-aware day
 * start for an entry's timestamp, so a 1 AM slip belongs to the day before.
 * Derived like `missStreakBefore`: nothing stored, and undoing a slip removes
 * its entry and so shortens the run.
 */
export function slipStreakBefore(
  entries: readonly CoinEntry[],
  taskId: string,
  todayStart: Date,
  dayStartOf: (at: string) => Date,
): number {
  const slippedDays = new Set<number>();
  for (const e of entries) {
    if (e.kind === 'loss' && e.taskId === taskId) slippedDays.add(dayStartOf(e.at).getTime());
  }
  let count = 0;
  let day = addDays(todayStart, -1);
  while (count < MISS_STREAK_WALK_LIMIT && slippedDays.has(day.getTime())) {
    count++;
    day = addDays(day, -1);
  }
  return count;
}

/**
 * What a slip costs after this many days in a row with one before today: the
 * same steps as repeated misses, so the first slip of a run is already
 * `coinsForLoss` times the first step.
 */
export function coinsForSlip(task: CoinSource, slipDaysBefore: number): number {
  return Math.round(coinsForLoss(task) * missStreakMultiplier(slipDaysBefore));
}

/**
 * Whether a task takes part at all. Subtasks don't: they are steps of the task
 * that pays, and paying for each would make splitting a task into ten
 * subtasks the way to earn more. Nor do list items (`listItemFinder` in
 * listMode.ts, which the caller reads since it needs the stacks and projects):
 * ticking off a packed charger or a bought game is keeping a list, not doing
 * a task, and a 70-item packing list would otherwise pay more than a day's work.
 * The flag is required rather than defaulted: a default let the bounty and
 * earn-rate checks keep compiling without it, so a bounty was offered on a
 * list item that could never pay it.
 */
export function taskEarnsCoins(task: { parentId: string | null }, isListItem: boolean): boolean {
  return !task.parentId && !isListItem;
}

/** The label a balance reset's entry carries, and how the history spots one. */
export const BALANCE_RESET_LABEL = 'Balance reset';

/**
 * A reset belongs to no task and no reward, which no other entry can say, and
 * carries its own label: it decides where the balance starts, so a stray row
 * with no task can't pass for one.
 */
export function isBalanceReset(entry: Pick<CoinEntry, 'taskId' | 'rewardId' | 'label'>): boolean {
  return entry.taskId === null && entry.rewardId === null && entry.label === BALANCE_RESET_LABEL;
}

/**
 * The current balance: everything earned, less everything lost or spent, since
 * the latest reset.
 *
 * A reset is the balance's zero rather than an amount taken off it: what came
 * before the latest one counts for nothing, and the reset itself adds nothing.
 * Read as an offset, two devices that each reset 100 coins before syncing
 * merged to two offsets and a balance of -100. The cost is that an entry dated
 * before the latest reset no longer counts, which is what "reset to 0" says.
 */
export function coinBalance(entries: readonly Pick<CoinEntry, 'kind' | 'amount' | 'at' | 'taskId' | 'rewardId' | 'label'>[]): number {
  let zeroAt = -Infinity;
  for (const e of entries) {
    if (isBalanceReset(e)) zeroAt = Math.max(zeroAt, Date.parse(e.at));
  }
  let total = 0;
  for (const e of entries) {
    if (isBalanceReset(e) || Date.parse(e.at) <= zeroAt) continue;
    total += e.kind === 'earn' ? e.amount : -e.amount;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Finishing a project
// ---------------------------------------------------------------------------
//
// Completing a project pays a share of what its own tasks already paid, so the
// bonus follows how big and how hard the project was, measured in the one
// unit the app already uses for that. Rules in `docs/arch/rewards.md`,
// "Finishing a project".

/** The share of a project's earned coins paid again when it is completed. */
export const PROJECT_BONUS_PERCENT = 25;

/**
 * The bonus for completing a project: `PROJECT_BONUS_PERCENT` of the coins its
 * tasks earned, rounded. Read off the ledger (`earn` entries naming one of
 * `taskIds`) rather than recomputed from the tasks, so it is exactly what was
 * paid: a trivial task adds nothing, a task done by someone else or marked
 * missed adds nothing, an unticked one is gone, and a project completed with
 * its remaining tasks archived pays only for what got done. It never reads how
 * long the project took or how often anything was pushed, since a bonus that
 * grew with waiting would pay for waiting.
 */
export function projectBonusFor(
  entries: readonly Pick<CoinEntry, 'kind' | 'amount' | 'taskId'>[],
  taskIds: ReadonlySet<string>,
): number {
  let earned = 0;
  for (const e of entries) {
    if (e.kind === 'earn' && e.taskId !== null && taskIds.has(e.taskId)) earned += e.amount;
  }
  return Math.round((earned * PROJECT_BONUS_PERCENT) / 100);
}

/** Whether the balance covers a reward. */
export function canClaimReward(balance: number, cost: number): boolean {
  return cost > 0 && balance >= cost;
}

/**
 * Reads a typed cost: a positive whole number up to `MAX_REWARD_COST`, or null.
 * Digits only, so "1,000" and " 25 " both read and "2.5" doesn't.
 */
export function parseRewardCost(text: string): number | null {
  const digits = text.replace(/[,\s]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  if (n <= 0 || n > MAX_REWARD_COST) return null;
  return n;
}

/** "1 coin", "12 coins", "-3 coins". */
export function formatCoins(n: number): string {
  return `${n} ${Math.abs(n) === 1 ? 'coin' : 'coins'}`;
}

/** The signed figure a history row shows: "+3", "-2". */
export function signedAmount(entry: Pick<CoinEntry, 'kind' | 'amount'>): string {
  return entry.kind === 'earn' ? `+${entry.amount}` : `-${entry.amount}`;
}

/** Newest first, the order the history list reads in. */
export function sortCoinEntries(entries: readonly CoinEntry[]): CoinEntry[] {
  return [...entries].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/**
 * The entry a slip undo should take back: the newest loss recorded against
 * this task today. Null when there is none (rewards were off when the slip was
 * logged, or the habit is one that costs nothing), in which case there is
 * nothing to refund: only today's slip can be undone, so a loss from before
 * `dayStart` belongs to a slip that stands.
 */
export function latestLossFor(entries: readonly CoinEntry[], taskId: string, dayStart: Date): CoinEntry | null {
  let latest: CoinEntry | null = null;
  for (const e of entries) {
    if (e.kind !== 'loss' || e.taskId !== taskId || new Date(e.at) < dayStart) continue;
    if (!latest || e.at > latest.at) latest = e;
  }
  return latest;
}

/**
 * What the ledger holds for one task, earnings minus losses. Read before and
 * after an action, the difference is what that action paid or cost, streak
 * bonus and bounty included, without recomputing the rules.
 */
export function netCoinsForTask(entries: readonly Pick<CoinEntry, 'kind' | 'amount' | 'taskId'>[], taskId: string): number {
  let net = 0;
  for (const e of entries) {
    if (e.taskId !== taskId) continue;
    net += e.kind === 'earn' ? e.amount : -e.amount;
  }
  return net;
}

/** "+3 coins", "-1 coin". */
export function formatCoinChange(n: number): string {
  return `${n > 0 ? '+' : '-'}${formatCoins(Math.abs(n))}`;
}

// ==== Pricing a reward by how often you want it ====
//
// A cost typed as a bare number is a guess, and a wrong guess is how this kind
// of system goes stale: priced too low and a reward stops meaning anything,
// too high and it's never reached. So a reward is priced in *time*: you say
// how often you'd want it, and the cost is your own recent earning rate times
// that. The rate is read off completed tasks rather than the coin ledger, so
// it works on the day rewards are switched on, from history already kept.
//
// The suggestion fills the field and is never applied behind your back: a
// price that moved after you'd saved toward it would be the goalposts moving.
// What does move is `describeRewardPace`, the "about every 6 days" line, so a
// reward drifting toward too easy or too hard is visible and yours to reprice.

/** How far back the earning rate looks. Four weeks, so one odd week can't swing it. */
export const EARN_RATE_WINDOW_DAYS = 28;
/** Less history than this and the rate is too noisy to price anything from. */
export const MIN_EARN_HISTORY_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RewardFrequency {
  id: 'daily' | 'few-weekly' | 'weekly' | 'biweekly' | 'monthly';
  label: string;
  /** Days between claims. */
  days: number;
}

export const REWARD_FREQUENCIES: readonly RewardFrequency[] = [
  { id: 'daily', label: 'Daily', days: 1 },
  { id: 'few-weekly', label: 'A few times a week', days: 2.5 },
  { id: 'weekly', label: 'Weekly', days: 7 },
  { id: 'biweekly', label: 'Every two weeks', days: 14 },
  { id: 'monthly', label: 'Monthly', days: 30 },
];

/** What `earnRatePerDay` reads off a task row. */
export type EarnHistoryTask = CoinSource & {
  parentId: string | null;
  completed: boolean;
  completedAt: string | null;
  missedAt?: string | null;
  doneByOtherAt?: string | null;
  streakCount: number;
};

/**
 * Coins a day, net of misses, over the last `EARN_RATE_WINDOW_DAYS` of
 * completed tasks, as the coin rules would have paid them. Null when there is
 * less than `MIN_EARN_HISTORY_DAYS` of history to read.
 *
 * Divides by the history actually there (from the oldest completion in the
 * window), not by the whole window, so a retention window shorter than four
 * weeks, or a new install, isn't read as a slow month.
 *
 * Slips aren't counted: a negative habit keeps only today's slip count, not a
 * history of them. Nor are the app's own neutral completions told apart from
 * yours, since a stored row doesn't record which it was. Both make this an
 * estimate, which is all a suggested price needs.
 */
export function earnRatePerDay<T extends EarnHistoryTask>(
  tasks: readonly T[],
  now: Date,
  isListItem: (task: T) => boolean,
): number | null {
  const nowMs = now.getTime();
  const from = nowMs - EARN_RATE_WINDOW_DAYS * DAY_MS;
  let total = 0;
  let oldest = nowMs;
  for (const t of tasks) {
    if (!t.completed || !t.completedAt || !taskEarnsCoins(t, isListItem(t)) || t.doneByOtherAt) continue;
    const at = Date.parse(t.completedAt);
    if (!Number.isFinite(at) || at < from || at > nowMs) continue;
    oldest = Math.min(oldest, at);
    // The same truthiness test `isMissed` makes, which takes a whole Task.
    total += t.missedAt ? -coinsForLoss(t) : coinsForCompletion(t, t.streakCount);
  }
  const spanDays = (nowMs - oldest) / DAY_MS;
  if (spanDays < MIN_EARN_HISTORY_DAYS) return null;
  return total / spanDays;
}

/**
 * A clean price for a reward claimed every `days` at `ratePerDay`: whole
 * coins under 20, then fives, tens and fifties, so it reads as a price rather
 * than as arithmetic. Null when the rate can't price anything (no history, or
 * losing more than earning lately).
 */
export function suggestRewardCost(ratePerDay: number | null, days: number): number | null {
  if (ratePerDay === null || !(ratePerDay > 0)) return null;
  return cleanCoins(ratePerDay * days);
}

/** Rounds a raw coin figure to the clean steps a price reads in, within 1..MAX_REWARD_COST. */
function cleanCoins(raw: number): number {
  const step = raw < 20 ? 1 : raw < 100 ? 5 : raw < 1000 ? 10 : 50;
  return Math.min(MAX_REWARD_COST, Math.max(1, Math.round(raw / step) * step));
}

// ==== Pricing a reward in dollars ====
//
// A reward that costs real money gets a dollar price, and the coin cost is that
// price at an exchange rate: the coins you earn in a week divided by what you'd
// spend on rewards in a week. Both halves are the person's own: the earning
// rate is the same one `suggestRewardCost` reads, and the budget is typed, so
// the rate is never a number the app made up. Because the earning rate moves,
// so does the rate, and `cost` is rewritten from the price when it does (see
// `repriceDollarRewards` in `useRewardStore`). That is the one place a saved
// price moves by itself, and only for a reward the person priced in dollars.
// The reward being saved for is skipped, so the goal doesn't move under the
// person while they save toward it.

/** Reads the stored weekly budget: a positive whole number of minor units, or null. */
export function parseWeeklyBudget(stored: string | null | undefined): number | null {
  const n = Number(stored);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * Coins per whole dollar: a week of earning over a week of spending. Null when
 * either half is missing, which leaves dollar prices unconverted rather than
 * guessed.
 */
export function coinsPerDollar(ratePerDay: number | null, weeklyBudgetMinor: number | null): number | null {
  if (ratePerDay === null || !(ratePerDay > 0)) return null;
  if (weeklyBudgetMinor === null || !(weeklyBudgetMinor > 0)) return null;
  return (ratePerDay * 7) / (weeklyBudgetMinor / 100);
}

/** The clean coin cost of a dollar price at an exchange rate. */
export function coinsForPrice(priceMinor: number, rate: number): number {
  return cleanCoins((priceMinor / 100) * rate);
}

// ==== Sales tax on a dollar price ====
//
// A reward can be marked taxable, and the typed sales tax rate is then added
// to its dollar price before the price becomes coins. The rate is the person's
// own, never looked up from where they are. A taxable reward with no rate set
// is priced as typed, so the tax is applied only when it can be, and clearing
// the rate takes it back off at the next repricing.

/** The highest sales tax rate the field accepts, so a slipped digit can't price everything out of reach. */
export const MAX_SALES_TAX_PERCENT = 25;

/** Reads the stored sales tax rate: a percent above zero up to the cap, to three decimals, or null. */
export function parseSalesTaxPercent(stored: string | number | null | undefined): number | null {
  if (stored === null || stored === undefined || stored === '') return null;
  const n = Number(stored);
  if (!Number.isFinite(n) || !(n > 0) || n > MAX_SALES_TAX_PERCENT) return null;
  return Math.round(n * 1000) / 1000;
}

/** "8.875%" or "7%": the rate as it is typed and shown, without trailing zeros. */
export function formatSalesTaxPercent(percent: number): string {
  return `${Number(percent.toFixed(3))}%`;
}

/**
 * What a dollar-priced reward costs in minor units once tax is added. The
 * price as typed when the reward isn't taxable or no rate is set.
 */
export function priceWithTax(priceMinor: number, taxable: boolean, taxPercent: number | null): number {
  if (!taxable || taxPercent === null || !(taxPercent > 0)) return priceMinor;
  return Math.round(priceMinor * (1 + taxPercent / 100));
}

/** "About 12 coins per $1", for the line under the budget field. */
export function describeExchangeRate(rate: number, symbol: string): string {
  const perDollar = rate >= 10 ? Math.round(rate) : Math.round(rate * 10) / 10;
  return `About ${perDollar} ${perDollar === 1 ? 'coin' : 'coins'} per ${symbol}1`;
}

/**
 * "about every 6 days": how often a reward at this cost comes round at the
 * current rate. Null when the rate says nothing (too little history, or not
 * earning), which the screen shows as no line at all rather than a guess.
 */
export function describeRewardPace(ratePerDay: number | null, cost: number): string | null {
  if (ratePerDay === null || !(ratePerDay > 0) || !(cost > 0)) return null;
  const days = cost / ratePerDay;
  if (days < 0.75) return 'more than once a day at your current pace';
  if (days < 1.5) return 'about every day at your current pace';
  if (days < 13) return `about every ${Math.round(days)} days at your current pace`;
  if (days < 60) {
    const weeks = Math.round(days / 7);
    return `about every ${weeks} weeks at your current pace`;
  }
  // Past 60 days, so this is always two months or more.
  return `about every ${Math.round(days / 30)} months at your current pace`;
}

// ==== Reward ideas ====
//
// A starter set, offered rather than inserted: rewards the app wrote unasked
// would be clutter for anyone with their own ideas, and two devices each
// seeding the same list would sync into duplicates. Each idea carries a
// frequency rather than a price, so it's priced by the same rule as a
// reward you type yourself.

export interface RewardIdea {
  title: string;
  frequency: RewardFrequency['id'];
}

export const REWARD_IDEAS: readonly RewardIdea[] = [
  { title: 'An episode of a show', frequency: 'daily' },
  { title: 'An hour of gaming', frequency: 'daily' },
  { title: 'A fancy coffee', frequency: 'few-weekly' },
  { title: 'A dessert', frequency: 'few-weekly' },
  { title: 'Takeout dinner', frequency: 'weekly' },
  { title: 'A movie night', frequency: 'weekly' },
  { title: 'Sleeping in', frequency: 'weekly' },
  { title: 'A new book', frequency: 'biweekly' },
  { title: 'A day trip', frequency: 'monthly' },
  { title: 'A massage', frequency: 'monthly' },
];

/**
 * The rate ideas are priced at until there's a week of history to read: about
 * what three or four ordinary tasks a day earn. Only ever used to price an
 * idea, never to describe a pace, so it can't pass itself off as yours.
 */
export const DEFAULT_EARN_RATE_PER_DAY = 10;

export interface PricedRewardIdea extends RewardIdea {
  frequencyLabel: string;
  cost: number;
}

/**
 * The ideas not already on your list, each priced at your rate (or the
 * default while there's too little history). An idea is "already on your list"
 * by title, ignoring case and surrounding spaces, so adding one takes it out.
 */
export function rewardIdeas(existingTitles: readonly string[], ratePerDay: number | null): PricedRewardIdea[] {
  const have = new Set(existingTitles.map(t => t.trim().toLowerCase()));
  const rate = ratePerDay !== null && ratePerDay > 0 ? ratePerDay : DEFAULT_EARN_RATE_PER_DAY;
  const out: PricedRewardIdea[] = [];
  for (const idea of REWARD_IDEAS) {
    if (have.has(idea.title.toLowerCase())) continue;
    const frequency = REWARD_FREQUENCIES.find(f => f.id === idea.frequency)!;
    out.push({ ...idea, frequencyLabel: frequency.label, cost: suggestRewardCost(rate, frequency.days)! });
  }
  return out;
}

// ==== A reward on the list ====

/** What a reward made from a wish list item reads off the item. */
export type RewardSourceTask = Pick<Task, 'title' | 'notes' | 'linkUrl' | 'completed' | 'archived'>;

/** When a reward was last claimed: its newest spend, or null if it never was. */
export function lastClaimedAt(entries: readonly CoinEntry[], rewardId: string): string | null {
  let latest: string | null = null;
  for (const e of entries) {
    if (e.kind !== 'spend' || e.rewardId !== rewardId) continue;
    if (latest === null || e.at > latest) latest = e.at;
  }
  return latest;
}

/**
 * Whether a reward belongs on the list. A one-time reward goes once claimed
 * (undoing the claim removes the spend, so it comes back). A wish list
 * reward also goes when its item is checked off, archived or deleted by hand:
 * the item was the reward, and it's been dealt with.
 */
export function rewardIsOpen(
  reward: Pick<Reward, 'id' | 'oneTime' | 'taskId'>,
  entries: readonly CoinEntry[],
  task: RewardSourceTask | null | undefined,
): boolean {
  if (reward.oneTime && lastClaimedAt(entries, reward.id) !== null) return false;
  if (reward.taskId && (!task || task.completed || task.archived)) return false;
  return true;
}

/**
 * The title, note and link to show. A wish list reward reads all three off its
 * item, so editing the item edits the reward; the stored title is only the
 * fallback for an item that's gone.
 */
export function rewardDisplay(
  reward: Pick<Reward, 'title' | 'note' | 'linkUrl' | 'taskId'>,
  task: RewardSourceTask | null | undefined,
): { title: string; note: string | null; linkUrl: string | null } {
  if (reward.taskId && task) {
    return { title: task.title, note: task.notes?.trim() || null, linkUrl: task.linkUrl ?? null };
  }
  return { title: reward.title, note: reward.note, linkUrl: reward.linkUrl };
}

/**
 * "Claimed today", "Claimed yesterday", "Last claimed 5 days ago", by logical
 * day: `todayStart` is the start of the current one (`getCurrentDayStart`), so
 * a claim at 1am under a 2am day start counts as the day before, as it does
 * for a guarded slip's "already claimed it today" (`claimedSince`).
 */
export function describeLastClaimed(at: string, todayStart: Date): string {
  const days = claimDaysAgo(at, todayStart);
  if (days <= 0) return 'Claimed today';
  if (days === 1) return 'Claimed yesterday';
  return `Last claimed ${days} days ago`;
}

/** How many logical days before `todayStart`'s day a claim at `at` falls. */
function claimDaysAgo(at: string, todayStart: Date): number {
  // The claim's own logical day: its time pulled back by the day start's
  // clock time, which rolls one made before the reset onto the date before.
  const claimDay = new Date(at);
  claimDay.setHours(claimDay.getHours() - todayStart.getHours(), claimDay.getMinutes() - todayStart.getMinutes());
  return differenceInCalendarDays(todayStart, claimDay);
}

// ==== A claim limit ====

/** The most a limit can be: 24 months, the nudge cadence's own ceiling. */
export const MAX_CLAIM_EVERY_DAYS = CADENCE_UNIT_MAX.months * CADENCE_UNIT_DAYS.months;

/**
 * A limit as it is stored: a whole number of days from 1 to the ceiling, or
 * null. A one-time or wish list reward takes none, since it is claimed once.
 */
export function cleanClaimLimit(days: number | null | undefined, oneTime: boolean): number | null {
  if (oneTime || days == null || !Number.isFinite(days) || days < 1) return null;
  return Math.min(MAX_CLAIM_EVERY_DAYS, Math.round(days));
}

/** Most characters a tile glyph keeps: room for a ZWJ sequence, not for a word. */
export const MAX_GLYPH_CHARS = 8;

/**
 * What a typed glyph is stored as: trimmed and cut to `MAX_GLYPH_CHARS`
 * characters (counted as code points, so an emoji is never split), or null when
 * nothing is left, which draws the gift icon.
 */
export function cleanRewardGlyph(text: string | null | undefined): string | null {
  const kept = Array.from((text ?? '').trim()).slice(0, MAX_GLYPH_CHARS).join('');
  return kept || null;
}

/**
 * The rewards in the order the grid draws them: the ones that can be claimed
 * now first, then the ones resting under a claim limit, each group keeping the
 * order it came in (cheapest first, from `sortRewards`). A reward the balance
 * can't cover yet stays with the first group; it dims, but it isn't resting.
 */
export function splitRewardsByWait<T extends Pick<Reward, 'id' | 'claimEveryDays'>>(
  rewards: readonly T[],
  entries: readonly CoinEntry[],
  todayStart: Date,
): { ready: T[]; resting: T[] } {
  const ready: T[] = [];
  const resting: T[] = [];
  for (const reward of rewards) {
    (claimWaitDays(reward, entries, todayStart) > 0 ? resting : ready).push(reward);
  }
  return { ready, resting };
}

/**
 * Logical days before a limited reward can be claimed again, 0 when it can be
 * now. Counted in logical days from the newest claim, so a claim on Monday
 * under "once a week" is free again the next Monday, and a claim at 1am under
 * a 2am day start counts as the day before. Read off the ledger, so undoing
 * the claim frees it.
 */
export function claimWaitDays(
  reward: Pick<Reward, 'id' | 'claimEveryDays'>,
  entries: readonly CoinEntry[],
  todayStart: Date,
): number {
  if (!reward.claimEveryDays) return 0;
  const last = lastClaimedAt(entries, reward.id);
  if (last === null) return 0;
  return Math.max(0, reward.claimEveryDays - claimDaysAgo(last, todayStart));
}

/** "Once a week", "Once every 3 days": the card's line and the form's summary. */
export function describeClaimLimit(days: number): string {
  const { count, unit } = toCadenceParts(days);
  if (count === null) return '';
  const noun = unit.replace(/s$/, '');
  return count === 1 ? `Once a ${noun}` : `Once every ${count} ${unit}`;
}

/** "Available again tomorrow" / "Available again in 3 days". */
export function describeClaimWait(waitDays: number): string {
  return waitDays <= 1 ? 'Available again tomorrow' : `Available again in ${waitDays} days`;
}

/** The share of a goal bar's track that is always filled, so an empty goal still reads as a bar. */
export const GOAL_BAR_MIN_FILL = 0.05;

/**
 * The width of a goal bar's fill, 0..1: `goalProgress` with a floor. Display
 * only; the text beside the bar still states the real figures.
 */
export function goalBarFill(balance: number, cost: number): number {
  return Math.max(goalProgress(balance, cost), GOAL_BAR_MIN_FILL);
}

/** How far the balance is toward a goal's cost, 0..1. */
export function goalProgress(balance: number, cost: number): number {
  if (!(cost > 0)) return 0;
  return Math.min(1, Math.max(0, balance / cost));
}

/**
 * The reward being saved for, if it can still be claimed: the `rewardGoalId`
 * reward, ignored when it was claimed (one-time), deleted, or its wish list
 * item is gone. Today's progress strip and the Rewards screen both read it.
 */
export function savingForGoal(
  rewards: readonly Reward[],
  entries: readonly CoinEntry[],
  goalId: string | null,
  sourceOf: (reward: Reward) => RewardSourceTask | null | undefined,
): { reward: Reward; title: string } | null {
  if (!goalId) return null;
  const reward = rewards.find(r => r.id === goalId);
  if (!reward || !rewardIsOpen(reward, entries, sourceOf(reward))) return null;
  return { reward, title: rewardDisplay(reward, sourceOf(reward)).title };
}
