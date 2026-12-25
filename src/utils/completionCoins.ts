import type { BlockOfferRule, Task } from '../types';
import { blockOfferCoinsFor, isBlockOfferTask, type BlockOfferRun } from './blockOfferTasks';
import { coinsForCompletion, coinsForMiss, streakCoinsFor } from './rewards';

/**
 * What closing a task moves on the coin ledger. The task store and the MCP
 * replica both write a completion, so both ask here: the replica had its own
 * shorter version, which paid a per-tap target twice and charged for a block
 * offer nobody took.
 */

/** What marking a task missed costs. Declining an offer is not failing a task, so a block offer costs nothing. */
export function missCoinsFor(
  task: Parameters<typeof coinsForMiss>[0] & Pick<Task, 'generatedKind' | 'generatedSourceId'>,
  taskById: (id: string) => Task | null | undefined,
): number {
  return isBlockOfferTask(task) ? 0 : coinsForMiss(task, taskById);
}

export interface CompletionCoinsContext {
  /** What this row's taps were already paid (`tapCoinsPaid`), for a task paid per tap. */
  tapCoinsPaid: number;
  /** The accepted block offers. A settings read, so asked for only when the task is one. */
  blockOfferRuns: () => readonly Pick<BlockOfferRun, 'taskId' | 'coins'>[];
  blockOfferRules: readonly Pick<BlockOfferRule, 'id' | 'coins'>[];
}

/**
 * What a completion earns, and the part of it that is the streak bonus.
 *
 * Taps on a task paid per tap (`Task.coinsPerTap`) were paid as they happened,
 * so the completion earns the rest of the total. A block offer pays the amount
 * its rule promised, and only once the block has run (`blockOfferCoinsFor` is
 * zero before that), whatever route completed it; it has no streak to pay.
 */
export function completionCoinsFor(
  task: Task,
  streakCount: number,
  ctx: CompletionCoinsContext,
): { coins: number; streakBonus: number } {
  const offer = isBlockOfferTask(task)
    ? blockOfferCoinsFor(task, ctx.blockOfferRuns(), ctx.blockOfferRules)
    : null;
  if (offer !== null) return { coins: offer, streakBonus: 0 };
  return {
    coins: coinsForCompletion(task, streakCount) - ctx.tapCoinsPaid,
    streakBonus: streakCoinsFor(task, streakCount),
  };
}
