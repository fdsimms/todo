import { create } from 'zustand';
import { hasKeptCharge } from '../utils/keptCharge';
import type { CoinEntry, MealSlot, Reward, Task } from '../types';
import {
  dbGetAllCoinEntries,
  dbUpsertCoinEntry,
  dbDeleteCoinEntry,
  dbGetAllRewards,
  dbInsertReward,
  dbUpdateReward,
  dbDeleteReward,
} from '../db/database';
import { generateId } from '../utils/id';
import { derivedId, spawnSeed } from '../utils/syncIds';
import {
  canClaimReward,
  claimWaitDays,
  cleanClaimLimit,
  cleanRewardGlyph,
  coinBalance,
  coinsForPrice,
  BALANCE_RESET_LABEL,
  isBalanceReset,
  priceWithTax,
  lastClaimedAt,
  latestLossFor,
  projectBonusFor,
  rewardIsOpen,
  sortCoinEntries,
  type RewardSourceTask,
} from '../utils/rewards';
import { canGuard, claimedSince, planGuardedSlip, type GuardedSlip } from '../utils/rewardGuard';
import { cleanFoodWords } from '../utils/rewardSurfacing';
import {
  activeGoalPlan,
  savedForEarn,
  savedForLoss,
  savedForSpend,
  savingsBalance,
  savingsNeededFor,
  splitsEntry,
  spendingBalance,
  type GoalPlan,
} from '../utils/rewardSavings';
import type { NegativeHabitFields } from '../utils/negativeHabits';
import { getCurrentDayStart, getDayStart } from '../utils/dateUtils';
import { useSettingsStore } from './useSettingsStore';
import { keepUnchanged } from '../utils/structuralSharing';

/**
 * Coins and rewards — see `src/utils/rewards.ts` for every rule, including
 * why the balance is derived from the ledger rather than stored.
 *
 * Its own store, the same call `useMedicationStore` makes: rows with their own
 * lifecycle that only point at a task for provenance. The task store calls the
 * four `record*`/`take*` actions from its completion, miss and slip paths;
 * each is a no-op while `rewardsEnabled` is off, so nothing is written for a
 * feature nobody turned on.
 */
interface RewardStore {
  /** Newest first. */
  entries: CoinEntry[];
  /** Cheapest first. */
  rewards: Reward[];
  initialized: boolean;
  /**
   * The last earning or loss that happened just now, for `CoinToast`. Null
   * until one does. `at` is a wall-clock ms, so two equal amounts in a row
   * still read as two changes.
   */
  lastChange: { amount: number; kind: 'earn' | 'loss'; at: number } | null;
  initialize: () => void;
  /** The balance, summed off `entries`. */
  balance: () => number;
  /**
   * The plan for the goal in force, or null (see `src/utils/rewardSavings.ts`):
   * the stored plan, while it is for the goal and the goal can still be claimed.
   */
  goalPlan: () => GoalPlan | null;
  /** Coins set aside for the goal. 0 with no plan in force. */
  savings: () => number;
  /** The balance less savings: what a reward other than the goal is paid from. */
  spending: () => number;
  /**
   * How many coins claiming `rewardId` would take from savings: 0 when
   * spending money covers it (or it is the goal, which uses savings anyway),
   * null when the whole balance can't. A claim that needs savings is refused
   * unless `claimReward` is told to use them.
   */
  savingsNeededFor: (rewardId: string) => number | null;

  /**
   * A completion earned `amount`, of which `streakBonus` was the streak bonus.
   * Keyed by the completed row.
   */
  recordEarn: (taskId: string, amount: number, label: string, at: string, streakBonus?: number) => void;
  /**
   * Marking an occurrence missed cost `amount`. Keyed by the missed row. `at` is
   * the day it was missed on; `tappedAt` is when the person said so, which is
   * what decides whether the change is announced.
   */
  recordMiss: (taskId: string, amount: number, label: string, at: string, tappedAt?: string) => void;
  /**
   * One tap on a target paid `amount` (`Task.coinsPerTap`). Keyed by the
   * occurrence and the tap number, so the tap that is undone names its entry.
   */
  /** One tap on a target paid `amount`, keyed by the tap's own row (`dbLogQuotaTap`). */
  /** Writes one day's charge for keeping an undone task open (`keptCharge.ts`). */
  recordKept: (id: string, taskId: string, amount: number, label: string, at: string, tappedAt: string) => void;
  /** Takes that charge back. Not gated, for the reason `takeBackTask` gives. */
  takeBackKept: (id: string) => void;
  recordTap: (taskId: string, tapId: string, amount: number, label: string) => void;
  /**
   * Undoing a tap: drop what `recordTap` wrote for it. `tapId` is the tap the
   * undo named (`dbUndoQuotaTap`); without one, `legacyTap` is the count the
   * tap left, which is how a tap paid before taps had rows was keyed.
   */
  takeBackTap: (taskId: string, tapId: string | null, legacyTap: number) => void;
  /**
   * Coins already paid to an occurrence's taps. The completion earns the
   * total less this, so paying per tap never pays twice.
   */
  tapCoinsPaid: (taskId: string) => number;
  /** A slip on a negative habit cost `amount`. Every slip is its own entry. */
  recordSlip: (taskId: string, amount: number, label: string) => void;
  /**
   * One clean day on a "don't do" habit earned `amount`. Keyed by habit and
   * day (`dayKey`), so collecting early and the rollover finding it later is one row.
   */
  recordCleanDay: (taskId: string, dayKey: string, amount: number, label: string, at: string, streakBonus?: number) => void;
  /** Reopening a day, or a slip that spoils it: drop what `recordCleanDay` wrote. */
  takeBackCleanDay: (taskId: string, dayKey: string) => void;
  /**
   * Pays one meal eaten while Today shows the meal strip, keyed by the day and
   * the meal (`spawnSeed.coinMeal`), so paying it again rewrites the same row.
   * `syncMealStripCoins` is the only caller.
   */
  recordMealEarn: (dayKey: string, slot: MealSlot, amount: number, label: string, at: string) => void;
  /** Takes a meal's coins back once it no longer counts as eaten (the log emptied, the cook undone). */
  takeBackMealEarn: (dayKey: string, slot: MealSlot) => void;
  /** Whether that meal has been paid. */
  hasMealEarn: (dayKey: string, slot: MealSlot) => boolean;
  /**
   * Completing a project paid its bonus (`projectBonusFor` over `taskIds`, the
   * project's own tasks). Keyed by the project. Returns the entry written, or
   * null when it pays nothing or rewards are off.
   */
  recordProjectBonus: (projectId: string, taskIds: ReadonlySet<string>, label: string, at: string) => CoinEntry | null;
  /** Reopening a project: drop its bonus. Returns the entries removed. */
  takeBackProjectBonus: (projectId: string) => CoinEntry[];
  /** Unticking a task: drop whatever its completion or miss wrote. Returns the entries removed. */
  takeBackTask: (taskId: string) => CoinEntry[];
  /** Writes back entries `takeBackTask` returned, for the undo of an action that took them. */
  restoreEntries: (entries: readonly CoinEntry[]) => void;
  /** Undoing a slip: drop the newest slip entry for the task. */
  takeBackSlip: (taskId: string, dayStart: Date) => void;
  /**
   * A slip on a habit a reward guards cost `amount` (the reward's price, down
   * to the balance). Keyed by `guardChargeSeed`, so its undo can name it.
   */
  recordGuardCharge: (taskId: string, amount: number, label: string, seed: string) => void;
  /**
   * Undoing a guarded slip: drop the charge `recordGuardCharge` wrote under
   * `seed`. False when it wrote none (a charge floored to zero, or a slip
   * logged before the reward guarded the habit).
   */
  takeBackGuardCharge: (seed: string) => boolean;
  /**
   * What the next slip on `task` does if a reward guards it, with what the
   * confirmation needs to say so; null for an ordinary slip. The one reading
   * both the slip's confirmation and `logSlip` act on.
   */
  slipGuardFor: (
    task: NegativeHabitFields & Pick<Task, 'id'>,
    todayStart: Date,
  ) => { plan: GuardedSlip; balance: number; claimedToday: boolean; fromSavings: number } | null;

  /**
   * `details` carries the optional fields. A reward made from a wish list item
   * passes its `taskId` and is always one-time, whatever `oneTime` says.
   */
  addReward: (title: string, cost: number, details?: Partial<RewardDetails>) => Reward | null;
  updateReward: (id: string, patch: Partial<Pick<Reward, 'title' | 'cost'> & RewardDetails>) => void;
  /**
   * Rewrites the coin cost of every dollar-priced reward from its price at
   * `rate` (coins per dollar). The one place a saved cost moves on its own,
   * and only for a reward whose price is in dollars. `savingForId` (the
   * reward being saved for) is left alone, so the goal doesn't move while you
   * save toward it. A taxable reward is priced with `taxPercent` added.
   * Returns how many changed.
   */
  repriceDollarRewards: (rate: number, savingForId?: string | null, taxPercent?: number | null) => number;
  /** Deletes the reward. Coins already spent on it stay spent. */
  deleteReward: (id: string) => void;
  /**
   * Spend the reward's cost. Returns the entry, or null when the balance
   * doesn't cover it (or rewards are off). `at` backdates the claim, which
   * only the demo seed uses. A reward other than the goal is paid from
   * spending money, and one spending can't cover is refused unless
   * `useSavings` says to take the rest from savings (the caller asked first).
   */
  claimReward: (id: string, at?: Date, useSavings?: boolean) => CoinEntry | null;
  /** Take back a claim: the undo for `claimReward`. */
  unclaim: (entryId: string) => void;
  /**
   * Sets the balance to zero by writing one entry that offsets it (a spend
   * against a positive balance, an earning against a negative one), so the
   * balance stays a sum over the ledger and the history keeps every row.
   * Returns the entry, or null when the balance is already zero or rewards
   * are off.
   */
  resetBalance: (at?: Date) => CoinEntry | null;
  /** The undo for `resetBalance`: drops that entry and nothing else. */
  unreset: (entryId: string) => void;
}

export { BALANCE_RESET_LABEL, isBalanceReset } from '../utils/rewards';

/** How recent an entry's own time has to be for `CoinToast` to announce it. */
const ANNOUNCE_WINDOW_MS = 60_000;

/**
 * How long `CoinToast` stays up after a change, and so how long a following
 * change of the same kind keeps adding to the one shown instead of replacing it.
 */
export const COIN_BURST_MS = 1500;

/** The optional half of a reward, as the form edits it. */
export type RewardDetails = Pick<Reward, 'linkUrl' | 'note' | 'oneTime' | 'taskId' | 'priceMinor' | 'taxable' | 'guardsTaskId' | 'claimEveryDays' | 'glyph' | 'foodWords'>;

/** Blank text is no value, so a cleared field stores null rather than "". */
function cleanText(text: string | null | undefined): string | null {
  return text?.trim() || null;
}

function enabled(): boolean {
  return useSettingsStore.getState().rewardsEnabled;
}

/**
 * How the store finds a wish list goal's item, which lives in the task store
 * (or, in the MCP server, the replica's task table). Registered by whichever
 * owns the tasks, since the task store imports this one. With none registered
 * a wish list goal counts as open until it is claimed.
 */
let goalSourceLookup: ((taskId: string) => RewardSourceTask | null | undefined) | null = null;

export function registerGoalSourceLookup(lookup: (taskId: string) => RewardSourceTask | null | undefined): void {
  goalSourceLookup = lookup;
}

/** Whether the goal can still be claimed, the store's half of `savingForGoal`. */
function goalStillOpen(reward: Reward, entries: readonly CoinEntry[]): boolean {
  if (reward.taskId && goalSourceLookup) return rewardIsOpen(reward, entries, goalSourceLookup(reward.taskId));
  return rewardIsOpen({ ...reward, taskId: null }, entries, null);
}

export const useRewardStore = create<RewardStore>((set, get) => {
  const write = (entry: CoinEntry) => {
    dbUpsertCoinEntry(entry);
    set(s => {
      const rest = s.entries.filter(e => e.id !== entry.id);
      // The ledger is kept newest first and nearly every entry is written
      // now, so it goes on the front. Only a backdated one needs the sort.
      const newest = rest.length === 0 || entry.at >= rest[0].at;
      return { entries: newest ? [entry, ...rest] : sortCoinEntries([entry, ...rest]) };
    });
  };
  // Only a change happening now is announced. A backdated one (the morning
  // check-in, a widget tap drained later, the demo seed) is something nobody
  // is watching happen, and a "+3" for it would land on whatever screen
  // they've since moved to.
  // `tappedAt` is when the person acted, for an entry dated to an earlier day.
  const announce = (entry: CoinEntry, tappedAt: string = entry.at) => {
    if (entry.kind === 'spend') return;
    const now = Date.now();
    if (Math.abs(now - Date.parse(tappedAt)) > ANNOUNCE_WINDOW_MS) return;
    // A change landing while the previous one is still on screen is part of
    // the same burst (a bulk or stack completion writes one entry per task),
    // so the pill shows the running total instead of only the last entry.
    const prev = get().lastChange;
    const sameBurst = prev !== null && prev.kind === entry.kind && now - prev.at < COIN_BURST_MS;
    set({ lastChange: { amount: sameBurst ? prev.amount + entry.amount : entry.amount, kind: entry.kind, at: now } });
  };
  // Every new earning or loss records its share of savings as it is written
  // (`CoinEntry.saved`); entries put back by an undo keep the share they had.
  const plan = (): GoalPlan | null => {
    const { rewardGoalId, rewardGoalPlan } = useSettingsStore.getState();
    const goal = rewardGoalPlan ? get().rewards.find(r => r.id === rewardGoalPlan.rewardId) : undefined;
    return activeGoalPlan(rewardGoalPlan, rewardGoalId, !!goal && goalStillOpen(goal, get().entries));
  };
  const earning = (entry: CoinEntry): CoinEntry => {
    const p = plan();
    return splitsEntry(entry.at, p) ? { ...entry, saved: savedForEarn(entry.amount, p, get().entries, entry.id) } : entry;
  };
  const losing = (entry: CoinEntry): CoinEntry => {
    const p = plan();
    return splitsEntry(entry.at, p) ? { ...entry, saved: savedForLoss(entry.amount, p, savingsBalance(get().entries, p)) } : entry;
  };
  const remove = (ids: string[]) => {
    if (ids.length === 0) return;
    ids.forEach(id => dbDeleteCoinEntry(id));
    const gone = new Set(ids);
    set(s => ({ entries: s.entries.filter(e => !gone.has(e.id)) }));
  };

  return {
    entries: [],
    rewards: [],
    initialized: false,
    lastChange: null,

    initialize() {
      set(state => keepUnchanged(state, { entries: dbGetAllCoinEntries(), rewards: dbGetAllRewards(), initialized: true }));
    },

    balance() {
      return coinBalance(get().entries);
    },

    goalPlan() {
      return plan();
    },

    savings() {
      return savingsBalance(get().entries, plan());
    },

    spending() {
      return spendingBalance(get().balance(), get().savings());
    },

    savingsNeededFor(rewardId) {
      const reward = get().rewards.find(r => r.id === rewardId);
      if (!reward) return null;
      const balance = get().balance();
      if (!canClaimReward(balance, reward.cost)) return null;
      const p = plan();
      if (!p || p.rewardId === reward.id) return 0;
      return savingsNeededFor(reward.cost, balance, savingsBalance(get().entries, p));
    },

    recordEarn(taskId, amount, label, at, streakBonus = 0) {
      if (!enabled() || amount <= 0) return;
      const entry = earning({ id: derivedId(spawnSeed.coinEarn(taskId)), kind: 'earn', amount, at, taskId, rewardId: null, label, streakBonus });
      write(entry);
      announce(entry);
    },

    recordMiss(taskId, amount, label, at, tappedAt) {
      if (!enabled() || amount <= 0) return;
      // The day was already paid for by keeping the task open, so closing it as missed costs nothing more.
      if (hasKeptCharge(get().entries, taskId, new Date(at), useSettingsStore.getState().dayResetTime)) return;
      const entry = losing({ id: derivedId(spawnSeed.coinMiss(taskId)), kind: 'loss', amount, at, taskId, rewardId: null, label });
      write(entry);
      announce(entry, tappedAt);
    },

    recordKept(id, taskId, amount, label, at, tappedAt) {
      if (!enabled() || amount <= 0) return;
      const entry = losing({ id, kind: 'loss', amount, at, taskId, rewardId: null, label });
      write(entry);
      announce(entry, tappedAt);
    },

    takeBackKept(id) {
      if (get().entries.some(e => e.id === id)) remove([id]);
    },

    recordTap(taskId, tapId, amount, label) {
      if (!enabled() || amount <= 0) return;
      const entry = earning({ id: derivedId(spawnSeed.coinTapRow(tapId)), kind: 'earn', amount, at: new Date().toISOString(), taskId, rewardId: null, label });
      write(entry);
      announce(entry);
    },

    // Not gated, for the reason takeBackTask gives.
    takeBackTap(taskId, tapId, legacyTap) {
      // A tap with no row is one logged before taps had rows, paid the old way.
      const id = tapId ? derivedId(spawnSeed.coinTapRow(tapId)) : derivedId(spawnSeed.coinTap(taskId, legacyTap));
      if (get().entries.some(e => e.id === id)) remove([id]);
    },

    tapCoinsPaid(taskId) {
      const completionId = derivedId(spawnSeed.coinEarn(taskId));
      let paid = 0;
      for (const e of get().entries) {
        if (e.kind === 'earn' && e.taskId === taskId && e.id !== completionId) paid += e.amount;
      }
      return paid;
    },

    recordSlip(taskId, amount, label) {
      if (!enabled() || amount <= 0) return;
      const entry = losing({ id: generateId(), kind: 'loss', amount, at: new Date().toISOString(), taskId, rewardId: null, label });
      write(entry);
      announce(entry);
    },

    recordCleanDay(taskId, dayKey, amount, label, at, streakBonus = 0) {
      if (!enabled() || amount <= 0) return;
      const entry = earning({ id: derivedId(spawnSeed.coinClean(taskId, dayKey)), kind: 'earn', amount, at, taskId, rewardId: null, label, streakBonus });
      write(entry);
      announce(entry);
    },

    // Not gated, for the reason takeBackTask gives.
    takeBackCleanDay(taskId, dayKey) {
      const id = derivedId(spawnSeed.coinClean(taskId, dayKey));
      if (get().entries.some(e => e.id === id)) remove([id]);
    },

    recordMealEarn(dayKey, slot, amount, label, at) {
      if (!enabled() || amount <= 0) return;
      const entry = earning({ id: derivedId(spawnSeed.coinMeal(dayKey, slot)), kind: 'earn', amount, at, taskId: null, rewardId: null, label });
      write(entry);
      announce(entry);
    },

    // Not gated, for the reason takeBackTask gives.
    takeBackMealEarn(dayKey, slot) {
      const id = derivedId(spawnSeed.coinMeal(dayKey, slot));
      if (get().entries.some(e => e.id === id)) remove([id]);
    },

    hasMealEarn(dayKey, slot) {
      const id = derivedId(spawnSeed.coinMeal(dayKey, slot));
      return get().entries.some(e => e.id === id);
    },

    recordProjectBonus(projectId, taskIds, label, at) {
      if (!enabled()) return null;
      const amount = projectBonusFor(get().entries, taskIds);
      if (amount <= 0) return null;
      const entry = earning({ id: derivedId(spawnSeed.coinProject(projectId)), kind: 'earn', amount, at, taskId: null, rewardId: null, label });
      write(entry);
      announce(entry);
      return entry;
    },

    // Not gated, for the reason takeBackTask gives.
    takeBackProjectBonus(projectId) {
      const id = derivedId(spawnSeed.coinProject(projectId));
      const taken = get().entries.filter(e => e.id === id);
      remove(taken.map(e => e.id));
      return taken;
    },

    // Not gated on `rewardsEnabled`: an entry written while the feature was on
    // still has to go when its completion is undone after it was switched off,
    // or switching back on would show coins for something that didn't happen.
    takeBackTask(taskId) {
      const ids = new Set([derivedId(spawnSeed.coinEarn(taskId)), derivedId(spawnSeed.coinMiss(taskId))]);
      const taken = get().entries.filter(e => ids.has(e.id));
      remove(taken.map(e => e.id));
      return taken;
    },

    // Not gated, for the reason takeBackTask gives: it only puts back what was there.
    restoreEntries(entries) {
      entries.forEach(write);
    },

    takeBackSlip(taskId, dayStart) {
      const entry = latestLossFor(get().entries, taskId, dayStart);
      if (entry) remove([entry.id]);
    },

    recordGuardCharge(taskId, amount, label, seed) {
      if (!enabled() || amount <= 0) return;
      const entry = losing({ id: derivedId(seed), kind: 'loss', amount, at: new Date().toISOString(), taskId, rewardId: null, label });
      write(entry);
      announce(entry);
    },

    // Not gated, for the reason takeBackTask gives.
    takeBackGuardCharge(seed) {
      const id = derivedId(seed);
      if (!get().entries.some(e => e.id === id)) return false;
      remove([id]);
      return true;
    },

    slipGuardFor(task, todayStart) {
      const balance = get().balance();
      const plan = planGuardedSlip({ task, rewards: get().rewards, entries: get().entries, balance, todayStart, rewardsEnabled: enabled() });
      if (!plan) return null;
      return {
        plan,
        balance,
        claimedToday: claimedSince(get().entries, plan.reward.id, todayStart),
        fromSavings: plan.kind === 'claim' ? get().savingsNeededFor(plan.reward.id) ?? 0 : 0,
      };
    },

    addReward(title, cost, details) {
      const trimmed = title.trim();
      if (!trimmed || !(cost > 0)) return null;
      const taskId = details?.taskId ?? null;
      const oneTime = !!taskId || !!details?.oneTime;
      const reward: Reward = {
        id: generateId(),
        title: trimmed,
        cost: Math.round(cost),
        createdAt: new Date().toISOString(),
        linkUrl: cleanText(details?.linkUrl),
        note: cleanText(details?.note),
        oneTime,
        taskId,
        priceMinor: details?.priceMinor ?? null,
        taxable: details?.priceMinor != null && !!details.taxable,
        guardsTaskId: canGuard({ oneTime, taskId }) ? details?.guardsTaskId ?? null : null,
        claimEveryDays: cleanClaimLimit(details?.claimEveryDays, oneTime),
        glyph: cleanRewardGlyph(details?.glyph),
        foodWords: cleanFoodWords(details?.foodWords, { oneTime, taskId }),
      };
      dbInsertReward(reward);
      set(s => ({ rewards: sortRewards([...s.rewards, reward]) }));
      return reward;
    },

    updateReward(id, patch) {
      const current = get().rewards.find(r => r.id === id);
      if (!current) return;
      const title = patch.title !== undefined ? patch.title.trim() : current.title;
      const cost = patch.cost !== undefined ? Math.round(patch.cost) : current.cost;
      if (!title || !(cost > 0)) return;
      const taskId = patch.taskId !== undefined ? patch.taskId : current.taskId;
      const oneTime = !!taskId || (patch.oneTime !== undefined ? patch.oneTime : current.oneTime);
      const guardsTaskId = patch.guardsTaskId !== undefined ? patch.guardsTaskId : current.guardsTaskId;
      const priceMinor = patch.priceMinor !== undefined ? patch.priceMinor : current.priceMinor;
      const next: Reward = {
        ...current,
        title,
        cost,
        linkUrl: patch.linkUrl !== undefined ? cleanText(patch.linkUrl) : current.linkUrl,
        note: patch.note !== undefined ? cleanText(patch.note) : current.note,
        oneTime,
        taskId,
        priceMinor,
        // Tax belongs to a dollar price, so dropping the price drops it too.
        taxable: priceMinor !== null && (patch.taxable !== undefined ? patch.taxable : current.taxable),
        // Turning a reward one-time drops the habit it guarded (see canGuard).
        guardsTaskId: canGuard({ oneTime, taskId }) ? guardsTaskId : null,
        // Turning a reward one-time drops its limit, which it has no use for.
        claimEveryDays: cleanClaimLimit(patch.claimEveryDays !== undefined ? patch.claimEveryDays : current.claimEveryDays, oneTime),
        glyph: patch.glyph !== undefined ? cleanRewardGlyph(patch.glyph) : current.glyph,
        // Turning a reward one-time drops its words: a log can't be the claim of a thing bought once.
        foodWords: cleanFoodWords(patch.foodWords !== undefined ? patch.foodWords : current.foodWords, { oneTime, taskId }),
      };
      dbUpdateReward(next);
      set(s => ({ rewards: sortRewards(s.rewards.map(r => (r.id === id ? next : r))) }));
    },

    repriceDollarRewards(rate, savingForId, taxPercent = null) {
      if (!(rate > 0)) return 0;
      let changed = 0;
      const next = get().rewards.map(r => {
        if (r.priceMinor === null || r.id === savingForId) return r;
        const cost = coinsForPrice(priceWithTax(r.priceMinor, r.taxable, taxPercent), rate);
        if (cost === r.cost) return r;
        changed += 1;
        const updated = { ...r, cost };
        dbUpdateReward(updated);
        return updated;
      });
      if (changed > 0) set({ rewards: sortRewards(next) });
      return changed;
    },

    deleteReward(id) {
      dbDeleteReward(id);
      set(s => ({ rewards: s.rewards.filter(r => r.id !== id) }));
    },

    claimReward(id, at, useSavings = false) {
      if (!enabled()) return null;
      const reward = get().rewards.find(r => r.id === id);
      const balance = get().balance();
      if (!reward || !canClaimReward(balance, reward.cost)) return null;
      // Spending money pays for anything but the goal, and savings only make
      // up the rest when the person said to (see rewardSavings.ts).
      const p = plan();
      const savings = savingsBalance(get().entries, p);
      const isGoal = p?.rewardId === reward.id;
      if (p && !isGoal && !useSavings && savingsNeededFor(reward.cost, balance, savings) > 0) return null;
      // A one-time reward is claimed once. The list hides it after, so this is
      // the guard for a second device that claimed it before the first synced.
      if (reward.oneTime && lastClaimedAt(get().entries, reward.id) !== null) return null;
      // A limited reward waits out its limit. The Claim button says so first;
      // this is the guard for a second device, the MCP replica and a backdated
      // claim, which `at` counts from its own day.
      if (claimWaitDays(reward, get().entries, at ? getDayStart(at, useSettingsStore.getState().dayResetTime) : getCurrentDayStart()) > 0) return null;
      const entry: CoinEntry = {
        id: generateId(),
        kind: 'spend',
        amount: reward.cost,
        at: (at ?? new Date()).toISOString(),
        taskId: null,
        rewardId: reward.id,
        label: reward.title,
      };
      if (splitsEntry(entry.at, p)) entry.saved = savedForSpend(reward.cost, balance, savings, isGoal);
      write(entry);
      return entry;
    },

    unclaim(entryId) {
      const entry = get().entries.find(e => e.id === entryId);
      // A reset is a spend too, but it is no claim: `unreset` is its undo.
      if (entry?.kind === 'spend' && !isBalanceReset(entry)) remove([entryId]);
    },

    resetBalance(at) {
      if (!enabled()) return null;
      const balance = get().balance();
      if (balance === 0) return null;
      const entry: CoinEntry = {
        id: generateId(),
        kind: balance > 0 ? 'spend' : 'earn',
        amount: Math.abs(balance),
        at: (at ?? new Date()).toISOString(),
        taskId: null,
        rewardId: null,
        label: BALANCE_RESET_LABEL,
      };
      write(entry);
      return entry;
    },

    // Not gated, for the reason takeBackTask gives.
    unreset(entryId) {
      const entry = get().entries.find(e => e.id === entryId);
      if (entry && isBalanceReset(entry)) remove([entryId]);
    },
  };
});

function sortRewards(rewards: Reward[]): Reward[] {
  return [...rewards].sort((a, b) => a.cost - b.cost || (a.createdAt < b.createdAt ? -1 : 1));
}
