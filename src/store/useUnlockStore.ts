import { create } from 'zustand';
import type { RewardUnlock, Task } from '../types';
import { dbDeleteRewardUnlock, dbGetAllRewardUnlocks, dbUpsertRewardUnlock } from '../db/database';
import { generateId } from '../utils/id';
import {
  addPlayTime,
  cleanUnlockDraft,
  planUnlockEdit,
  playState,
  renameCategoryInUnlock,
  repointRequired,
  settleUnlock,
  startPlay,
  stopPlay,
  withPendingChange,
  type UnlockDraft,
} from '../utils/rewardUnlocks';
import { cancelPlayTimeUp, schedulePlayTimeUp } from '../utils/notifications';
import { getLogicalDayKey, getLogicalTomorrowKey } from '../utils/dateUtils';
import { useSettingsStore } from './useSettingsStore';
import { keepUnchanged } from '../utils/structuralSharing';

/**
 * Unlocks: treats opened by the day's work rather than bought with coins.
 * Every rule is in `src/utils/rewardUnlocks.ts`; this keeps the rows and the
 * one notification per unlock that says the day's play time is up, which
 * every play write re-schedules or cancels so it can't outlive the timer.
 *
 * Its own store beside `useRewardStore` because an unlock never touches the
 * ledger: nothing here reads or writes a coin.
 */
interface UnlockStore {
  /** Oldest first, the order they were made in. */
  unlocks: RewardUnlock[];
  initialized: boolean;
  initialize: () => void;
  /** Follow a category rename in every unlock's leave-out list (`useTaskStore.renameCategory`). */
  renameIgnoredCategory: (from: string, to: string) => void;
  addUnlock: (draft: UnlockDraft) => RewardUnlock | null;
  /**
   * `locked` is whether the unlock is locked right now (`statusOfUnlock`, which
   * needs the tasks and coins this store doesn't hold). While it is, a change
   * that makes it easier to open is held for the next logical day
   * (`planUnlockEdit`); a change to its blocked app group that would lift the
   * block is not saved. The caller says so before it saves (`unlockLooseningsOf`).
   */
  updateUnlock: (id: string, patch: Partial<UnlockDraft>, locked: boolean) => void;
  /**
   * Put in place any held change that has come due. The rows are settled when
   * loaded; this is the new logical day arriving while the app stays open.
   */
  settlePending: (now?: Date) => void;
  deleteUnlock: (id: string) => void;
  /** Start (or carry on) today's play, and schedule the time-up notice. */
  startPlay: (id: string, now?: Date) => void;
  /** Stop the running stretch, keeping what was used. */
  stopPlay: (id: string, now?: Date) => void;
  /** Add `minutes` to today's play time. */
  addPlayTime: (id: string, minutes: number, now?: Date) => void;
  /**
   * Move each required task to its family's newest row, so a requirement
   * outlives the retention window purging the row it was set on. Run from the
   * Rewards screen, the way dollar repricing is.
   */
  repointRequirements: (tasks: readonly Task[]) => void;
  /** The unlock whose linked habit is `taskId`, if one is. */
  unlockLinkedTo: (taskId: string) => RewardUnlock | null;
}

export type { UnlockDraft } from '../utils/rewardUnlocks';

function todayKey(now: Date): string {
  return getLogicalDayKey(now, useSettingsStore.getState().dayResetTime);
}


export const useUnlockStore = create<UnlockStore>((set, get) => {
  const write = (next: RewardUnlock) => {
    dbUpsertRewardUnlock(next);
    set(s => ({ unlocks: s.unlocks.map(u => (u.id === next.id ? next : u)) }));
  };
  // The notice follows the timer: scheduled for when the running stretch runs
  // out, cancelled when nothing is running.
  const syncNotice = (unlock: RewardUnlock, now: Date) => {
    const state = playState(unlock, now, todayKey(now));
    if (state.running && state.endsAt) void schedulePlayTimeUp(unlock.id, unlock.title, state.endsAt);
    else void cancelPlayTimeUp(unlock.id);
  };
  const play = (id: string, now: Date, change: (u: RewardUnlock, key: string) => Partial<RewardUnlock>) => {
    const current = get().unlocks.find(u => u.id === id);
    if (!current) return;
    const next = { ...current, ...change(current, todayKey(now)) };
    write(next);
    syncNotice(next, now);
  };

  return {
    unlocks: [],
    initialized: false,

    initialize() {
      const key = todayKey(new Date());
      const unlocks = dbGetAllRewardUnlocks().map(u => settleUnlock(u, key));
      set(state => keepUnchanged(state, { unlocks, initialized: true }));
      // A timer started on another device, or by the MCP server, arrives here
      // with no notice scheduled on this one; one stopped elsewhere leaves a
      // notice to cancel. Both are settled from the rows as loaded.
      const now = new Date();
      unlocks.forEach(u => syncNotice(u, now));
    },

    renameIgnoredCategory(from, to) {
      for (const unlock of get().unlocks) {
        const next = renameCategoryInUnlock(unlock, from, to);
        if (next !== unlock) write(next);
      }
    },

    addUnlock(draft) {
      const clean = cleanUnlockDraft(draft);
      if (!clean.title) return null;
      const unlock: RewardUnlock = {
        id: generateId(),
        createdAt: new Date().toISOString(),
        ...clean,
        playDay: null,
        playUsedMs: 0,
        playExtraMs: 0,
        playStartedAt: null,
      };
      dbUpsertRewardUnlock(unlock);
      set(s => ({ unlocks: [...s.unlocks, unlock] }));
      return unlock;
    },

    settlePending(now = new Date()) {
      const key = todayKey(now);
      set(state => keepUnchanged(state, { unlocks: state.unlocks.map(u => settleUnlock(u, key)) }));
    },

    updateUnlock(id, patch, locked) {
      const current = get().unlocks.find(u => u.id === id);
      if (!current) return;
      const now = new Date();
      // A patch starts from what the person last asked for, held changes included.
      const wanted = cleanUnlockDraft({ ...withPendingChange(current), ...patch });
      if (!wanted.title) return;
      const plan = planUnlockEdit(current, wanted, locked, getLogicalTomorrowKey(now, useSettingsStore.getState().dayResetTime));
      if (plan.refused.length > 0) return;
      const next = { ...current, ...plan.fields, pendingChange: plan.pendingChange };
      write(next);
      // A new play time moves when the running stretch ends.
      if (patch.playMinutes !== undefined || patch.title !== undefined) syncNotice(next, new Date());
    },

    deleteUnlock(id) {
      dbDeleteRewardUnlock(id);
      void cancelPlayTimeUp(id);
      set(s => ({ unlocks: s.unlocks.filter(u => u.id !== id) }));
    },

    startPlay(id, now = new Date()) {
      play(id, now, (u, key) => startPlay(u, now, key));
    },

    stopPlay(id, now = new Date()) {
      play(id, now, (u, key) => stopPlay(u, now, key));
    },

    addPlayTime(id, minutes, now = new Date()) {
      if (!(minutes > 0)) return;
      play(id, now, (u, key) => addPlayTime(u, minutes, now, key));
    },

    repointRequirements(tasks) {
      for (const unlock of get().unlocks) {
        const next = repointRequired(unlock.requiredTaskIds, tasks);
        if (next) write({ ...unlock, requiredTaskIds: next });
      }
    },

    unlockLinkedTo(taskId) {
      return get().unlocks.find(u => u.guardsTaskId === taskId) ?? null;
    },
  };
});
