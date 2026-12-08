/**
 * The PC lock's one question: is this unlock open right now? A script on the
 * person's Windows PC asks it every half minute and closes the game while the
 * answer is no (`pc/`). Ordinary functions over a `Replica`, no SDK, so they
 * run in the repo's jest; server.ts holds only the route.
 *
 * The answer is `statusOfUnlock`, the same call the Rewards screen, the shield
 * and `get_rewards` make, never a second copy of the share, weekend or vacation
 * checks (docs/arch/rewards.md, "Unlocks"). It adds nothing to what the phone
 * decides: it only carries that decision to a machine the phone can't reach.
 *
 * What it leaves out on purpose: the unlock's code (never leaves the phone), the
 * share, the task list and the balance. The caller holds a token that buys one
 * yes or no, so a PC that leaks it leaks nothing about the person's day.
 */
import { addDays } from 'date-fns';
import type { Replica } from './replica';

export interface PcStatus {
  /** True while the unlock is open (including a free weekend or vacation day). */
  open: boolean;
  /** The unlock's name as the person wrote it. */
  unlock: string;
  /** Why it is open or locked, in one word: 'work' (the share is done), 'weekend', 'vacation', 'playing' or 'locked'. */
  reason: 'work' | 'weekend' | 'vacation' | 'playing' | 'locked';
  /**
   * When this answer stops being good: the start of the next logical day. An
   * open answer is safe to keep until then if the server can't be reached;
   * after it the PC must ask again, because a new day brings a new share.
   */
  validUntil: string;
  /** When the answer was worked out. */
  checkedAt: string;
}

export class PcStatusRefusal extends Error {
  constructor(message: string, readonly status: 400 | 404) {
    super(message);
  }
}

/**
 * The status of one unlock, found by id or by its exact name (case ignored).
 * Throws `PcStatusRefusal` for a missing or ambiguous name, which the route
 * answers with 4xx, and which the script treats as locked: a typo in its
 * config must never read as open.
 */
export function pcStatus(replica: Replica, ref: string, now: Date = new Date()): PcStatus {
  const wanted = ref.trim();
  if (!wanted) throw new PcStatusRefusal('Say which unlock: ?unlock=<its name or id>.', 400);

  const { unlocks } = replica.rewardState();
  const byId = unlocks.find(u => u.id === wanted);
  const byName = unlocks.filter(u => u.title.trim().toLowerCase() === wanted.toLowerCase());
  if (!byId && byName.length > 1) {
    throw new PcStatusRefusal(`More than one unlock is named "${wanted}". Use its id.`, 400);
  }
  const unlock = byId ?? byName[0];
  if (!unlock) throw new PcStatusRefusal(`No unlock is named "${wanted}".`, 404);

  const world = replica.unlockWorld();
  const { status } = replica.lib().rewardUnlocks.statusOfUnlock(unlock, world);
  const reason: PcStatus['reason'] =
    status.kind === 'locked' ? 'locked'
    : status.kind === 'free' ? status.reason
    : status.playing ? 'playing'
    : 'work';

  return {
    open: status.kind !== 'locked',
    unlock: unlock.title,
    reason,
    validUntil: addDays(world.todayStart, 1).toISOString(),
    checkedAt: now.toISOString(),
  };
}
