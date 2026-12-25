import {
  COINS_BY_EFFORT,
  STREAK_BONUS_CAP,
  STREAK_BONUS_EVERY,
  baseCoinsFor,
  DEFAULT_EARN_RATE_PER_DAY,
  EARN_RATE_WINDOW_DAYS,
  REWARD_FREQUENCIES,
  REWARD_IDEAS,
  rewardIdeas,
  describeLastClaimed,
  claimWaitDays,
  cleanRewardGlyph,
  splitRewardsByWait,
  cleanClaimLimit,
  describeClaimLimit,
  describeClaimWait,
  goalProgress,
  goalBarFill,
  savingForGoal,
  lastClaimedAt,
  rewardDisplay,
  rewardIsOpen,
  canClaimReward,
  BALANCE_RESET_LABEL,
  coinBalance,
  describeRewardPace,
  earnRatePerDay,
  suggestRewardCost,
  coinsForPrice,
  formatSalesTaxPercent,
  MAX_SALES_TAX_PERCENT,
  parseSalesTaxPercent,
  priceWithTax,
  coinsPerDollar,
  describeExchangeRate,
  parseWeeklyBudget,
  coinsForCompletion,
  coinsForTap,
  coinsForLoss,
  coinsForMiss,
  coinsForSlip,
  slipStreakBefore,
  missStreakBefore,
  fullBountyFor,
  DIFFICULTY_MULTIPLIER,
  formatCoins,
  formatCoinChange,
  netCoinsForTask,
  latestLossFor,
  parseRewardCost,
  signedAmount,
  sortCoinEntries,
  streakBonusFor,
  streakCoinsFor,
  taskEarnsCoins,
  BOUNTY_MIN_COINS,
  BOUNTY_PUSHES_TO_EXPIRE,
  BOUNTY_WITHDRAWN,
  DEFAULT_BOUNTY_LIMIT,
  MAX_BOUNTY_LIMIT,
  bountyCoinsFor,
  canPostBounty,
  describeBounty,
  isBountyLive,
  liveBountyCount,
  nextBountyPushes,
  parseBountyLimit,
  projectBonusFor,
  suggestedBountyTasks,
} from '../utils/rewards';
import type { CoinEntry, ChainItem, Effort } from '../types';

const task = (estimatedMinutes: number | null, effort: Effort = 0, chain?: ChainItem[]) => ({
  estimatedMinutes,
  effort,
  chainEnabled: !!chain,
  chainIndex: 0,
  chainItems: chain ?? [],
});

const entry = (over: Partial<CoinEntry>): CoinEntry => ({
  id: 'e',
  kind: 'earn',
  amount: 1,
  at: '2026-10-01T09:00:00.000Z',
  taskId: null,
  rewardId: null,
  label: 'x',
  ...over,
});

describe('baseCoinsFor', () => {
  it('pays the 15-minute rate for a task with no estimate', () => {
    expect(baseCoinsFor(task(null))).toBe(COINS_BY_EFFORT[0]);
    expect(COINS_BY_EFFORT[0]).toBe(COINS_BY_EFFORT[2]);
  });

  it('reads the effort bucket off the minutes', () => {
    expect(baseCoinsFor(task(1))).toBe(1);
    expect(baseCoinsFor(task(30))).toBe(3);
    expect(baseCoinsFor(task(90))).toBe(5);
    expect(baseCoinsFor(task(600))).toBe(12);
  });

  it('falls back to the coarse effort when there are no minutes', () => {
    expect(baseCoinsFor(task(null, 5))).toBe(8);
  });

  it('pays for the active chain step, not the whole routine', () => {
    const chain: ChainItem[] = [
      { id: 'a', title: 'Stretch', estimatedMinutes: 1 },
      { id: 'b', title: 'Run', estimatedMinutes: 90 },
    ];
    expect(baseCoinsFor(task(240, 0, chain))).toBe(1);
  });
});

describe('difficulty', () => {
  const rated = (estimatedMinutes: number | null, difficulty: 'trivial' | 'easy' | 'normal' | 'hard') =>
    ({ ...task(estimatedMinutes), difficulty });

  it('leaves a normal or unrated task exactly as it was', () => {
    expect(DIFFICULTY_MULTIPLIER.normal).toBe(1);
    expect(baseCoinsFor(rated(30, 'normal'))).toBe(baseCoinsFor(task(30)));
    expect(baseCoinsFor(rated(600, 'normal'))).toBe(12);
    expect(baseCoinsFor({ ...task(30), difficulty: null })).toBe(3);
  });

  it('doubles a hard task, so a quick dreaded call is worth more than a coin', () => {
    expect(baseCoinsFor(rated(1, 'hard'))).toBe(2);
    expect(baseCoinsFor(rated(30, 'hard'))).toBe(6);
    expect(baseCoinsFor(rated(600, 'hard'))).toBe(24);
  });

  it('halves an easy task, rounding, and never below 1', () => {
    expect(baseCoinsFor(rated(600, 'easy'))).toBe(6);
    expect(baseCoinsFor(rated(90, 'easy'))).toBe(3);
    expect(baseCoinsFor(rated(1, 'easy'))).toBe(1);
  });

  it('pays a trivial task nothing, whatever its estimate', () => {
    expect(baseCoinsFor(rated(1, 'trivial'))).toBe(0);
    expect(baseCoinsFor(rated(600, 'trivial'))).toBe(0);
    expect(coinsForCompletion(rated(600, 'trivial'), 0)).toBe(0);
  });

  it('pays a trivial task no streak bonus or bounty either', () => {
    const live = { ...rated(30, 'trivial'), bountyPushes: 0 };
    expect(coinsForCompletion(live, STREAK_BONUS_EVERY * 3)).toBe(0);
    expect(bountyCoinsFor(live)).toBe(0);
  });

  it('never charges for missing a trivial task', () => {
    expect(coinsForLoss(rated(600, 'trivial'))).toBe(0);
  });

  it('refuses a bounty on a trivial task, and frees the slot of one rated trivial later', () => {
    const open = { completed: false, archived: false, parentId: null, polarity: 'positive' as const, bountyPushes: null };
    expect(canPostBounty({ ...open, difficulty: 'normal' }, false)).toBe(true);
    expect(canPostBounty({ ...open, difficulty: 'trivial' }, false)).toBe(false);
    expect(isBountyLive({ ...open, bountyPushes: 0, difficulty: 'hard' })).toBe(true);
    expect(isBountyLive({ ...open, bountyPushes: 0, difficulty: 'trivial' })).toBe(false);
  });

  it('carries into a completion and a bounty', () => {
    expect(coinsForCompletion(rated(30, 'hard'), 0)).toBe(6);
    expect(fullBountyFor(rated(30, 'hard'))).toBe(6);
  });

  it('never makes a miss cost more than the time amount', () => {
    expect(coinsForLoss(rated(30, 'hard'))).toBe(3);
    expect(coinsForLoss(rated(30, 'normal'))).toBe(3);
  });

  it('never makes an easy task cost more to miss than it earns', () => {
    expect(coinsForLoss(rated(600, 'easy'))).toBe(6);
    expect(coinsForLoss(rated(600, 'easy'))).toBeLessThanOrEqual(baseCoinsFor(rated(600, 'easy')));
  });
});

describe('streakCoinsFor', () => {
  it('is the streak bonus of a completion, and nothing for a trivial task', () => {
    const task = { estimatedMinutes: 30 } as Parameters<typeof coinsForCompletion>[0];
    expect(streakCoinsFor(task, STREAK_BONUS_EVERY * 2)).toBe(2);
    expect(streakCoinsFor(task, 0)).toBe(0);
    expect(streakCoinsFor({ ...task, difficulty: 'trivial' }, STREAK_BONUS_EVERY * 2)).toBe(0);
    expect(coinsForCompletion(task, 14) - streakCoinsFor(task, 14)).toBe(coinsForCompletion(task, 0));
  });
});

describe('streakBonusFor', () => {
  it('adds nothing below the first step', () => {
    expect(streakBonusFor(0)).toBe(0);
    expect(streakBonusFor(STREAK_BONUS_EVERY - 1)).toBe(0);
  });

  it('adds one coin per step', () => {
    expect(streakBonusFor(STREAK_BONUS_EVERY)).toBe(1);
    expect(streakBonusFor(STREAK_BONUS_EVERY * 3 + 2)).toBe(3);
  });

  it('stops at the cap', () => {
    expect(streakBonusFor(10_000)).toBe(STREAK_BONUS_CAP);
  });

  it('treats junk as no streak', () => {
    expect(streakBonusFor(-4)).toBe(0);
    expect(streakBonusFor(NaN)).toBe(0);
  });
});

describe('coinsForCompletion and coinsForLoss', () => {
  it('adds the streak bonus to a completion', () => {
    expect(coinsForCompletion(task(30), STREAK_BONUS_EVERY * 2)).toBe(3 + 2);
  });

  it('charges a loss at the base value, with no streak term', () => {
    expect(coinsForLoss(task(30))).toBe(3);
  });
});

describe('taskEarnsCoins', () => {
  it('leaves subtasks out', () => {
    expect(taskEarnsCoins({ parentId: null }, false)).toBe(true);
    expect(taskEarnsCoins({ parentId: 'p' }, false)).toBe(false);
  });

  it('leaves list items out', () => {
    expect(taskEarnsCoins({ parentId: null }, true)).toBe(false);
    expect(taskEarnsCoins({ parentId: null }, false)).toBe(true);
  });
});

describe('coinBalance', () => {
  it('adds earnings and takes off losses and spends', () => {
    expect(coinBalance([
      entry({ kind: 'earn', amount: 10, taskId: 't' }),
      entry({ kind: 'loss', amount: 3, taskId: 't' }),
      entry({ kind: 'spend', amount: 4, rewardId: 'r' }),
    ])).toBe(3);
  });

  it('can go below zero', () => {
    expect(coinBalance([entry({ kind: 'loss', amount: 2, taskId: 't' })])).toBe(-2);
  });

  it('counts from the latest reset, so two devices resetting before a sync still land on zero', () => {
    const earned = entry({ id: 'e1', kind: 'earn', amount: 100, taskId: 't', at: '2026-10-01T09:00:00.000Z' });
    // Each device saw a balance of 100 and wrote its own reset of it.
    const resetA = entry({ id: 'r1', kind: 'spend', amount: 100, label: BALANCE_RESET_LABEL, at: '2026-10-02T09:00:00.000Z' });
    const resetB = entry({ id: 'r2', kind: 'spend', amount: 100, label: BALANCE_RESET_LABEL, at: '2026-10-02T09:05:00.000Z' });
    expect(coinBalance([earned, resetA, resetB])).toBe(0);
    const later = entry({ id: 'e2', kind: 'earn', amount: 5, taskId: 't2', at: '2026-10-03T09:00:00.000Z' });
    expect(coinBalance([earned, resetA, resetB, later])).toBe(5);
    // An entry dated before the reset that syncs in afterwards was reset too.
    const late = entry({ id: 'e3', kind: 'earn', amount: 7, taskId: 't3', at: '2026-10-01T12:00:00.000Z' });
    expect(coinBalance([earned, resetA, later, late])).toBe(5);
    // Undoing a reset drops its row, and the balance counts from the one before.
    expect(coinBalance([earned, resetA, later])).toBe(5);
    expect(coinBalance([earned, later])).toBe(105);
  });

  it('is zero with nothing recorded', () => {
    expect(coinBalance([])).toBe(0);
  });
});

describe('canClaimReward', () => {
  it('needs the balance to cover the cost', () => {
    expect(canClaimReward(10, 10)).toBe(true);
    expect(canClaimReward(9, 10)).toBe(false);
    expect(canClaimReward(-1, 1)).toBe(false);
  });

  it('refuses a reward with no cost', () => {
    expect(canClaimReward(10, 0)).toBe(false);
  });
});

describe('parseRewardCost', () => {
  it('reads whole numbers, with separators and spaces', () => {
    expect(parseRewardCost('25')).toBe(25);
    expect(parseRewardCost(' 1,000 ')).toBe(1000);
  });

  it('refuses zero, fractions, words and anything past the ceiling', () => {
    expect(parseRewardCost('0')).toBeNull();
    expect(parseRewardCost('2.5')).toBeNull();
    expect(parseRewardCost('ten')).toBeNull();
    expect(parseRewardCost('')).toBeNull();
    expect(parseRewardCost('100001')).toBeNull();
  });
});

describe('formatting', () => {
  it('pluralizes coins', () => {
    expect(formatCoins(1)).toBe('1 coin');
    expect(formatCoins(-1)).toBe('-1 coin');
    expect(formatCoins(12)).toBe('12 coins');
  });

  it('signs a history row by kind', () => {
    expect(signedAmount(entry({ kind: 'earn', amount: 3 }))).toBe('+3');
    expect(signedAmount(entry({ kind: 'spend', amount: 3 }))).toBe('-3');
  });
});

describe('sortCoinEntries', () => {
  it('puts the newest first without touching the input', () => {
    const input = [
      entry({ id: 'old', at: '2026-10-01T09:00:00.000Z' }),
      entry({ id: 'new', at: '2026-10-02T09:00:00.000Z' }),
    ];
    expect(sortCoinEntries(input).map(e => e.id)).toEqual(['new', 'old']);
    expect(input[0].id).toBe('old');
  });
});

describe('latestLossFor', () => {
  it('finds the newest loss against the task', () => {
    const entries = [
      entry({ id: 'a', kind: 'loss', taskId: 't', at: '2026-10-01T09:00:00.000Z' }),
      entry({ id: 'b', kind: 'loss', taskId: 't', at: '2026-10-01T10:00:00.000Z' }),
      entry({ id: 'c', kind: 'earn', taskId: 't', at: '2026-10-01T11:00:00.000Z' }),
      entry({ id: 'd', kind: 'loss', taskId: 'other', at: '2026-10-01T12:00:00.000Z' }),
    ];
    expect(latestLossFor(entries, 't', new Date('2026-10-01T00:00:00.000Z'))?.id).toBe('b');
  });

  // A slip that cost nothing writes no loss, so its undo found an older one.
  it('is null when the only losses are from before today', () => {
    const entries = [entry({ id: 'a', kind: 'loss', taskId: 't', at: '2026-10-01T09:00:00.000Z' })];
    expect(latestLossFor(entries, 't', new Date('2026-10-02T00:00:00.000Z'))).toBeNull();
  });

  it('is null when nothing was charged', () => {
    expect(latestLossFor([], 't', new Date('2026-10-01T00:00:00.000Z'))).toBeNull();
  });
});

describe('earnRatePerDay', () => {
  const now = new Date(2026, 9, 3, 12);
  const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
  const notListed = () => false;
  const done = (over: Partial<Parameters<typeof earnRatePerDay>[0][number]> & { id?: string } = {}) => ({
    ...task(30),
    parentId: null,
    completed: true,
    completedAt: daysAgo(1),
    missedAt: null,
    streakCount: 0,
    ...over,
  });

  it('averages coins over the history actually there', () => {
    // Ten days of history, 3 coins a day.
    const tasks = Array.from({ length: 10 }, (_, i) => done({ completedAt: daysAgo(i + 0.5) }));
    expect(earnRatePerDay(tasks, now, notListed)).toBeCloseTo(30 / 9.5);
  });

  it('takes misses off and leaves subtasks and open tasks out', () => {
    const tasks = [
      done({ completedAt: daysAgo(10) }),
      done({ completedAt: daysAgo(2), missedAt: daysAgo(2) }),
      done({ completedAt: daysAgo(3), parentId: 'p' }),
      done({ completedAt: null, completed: false }),
    ];
    expect(earnRatePerDay(tasks, now, notListed)).toBeCloseTo(0 / 10);
  });

  it('leaves out a completion somebody else made, which paid nothing', () => {
    const tasks = [
      done({ completedAt: daysAgo(10) }),
      done({ completedAt: daysAgo(2), doneByOtherAt: daysAgo(2) }),
    ];
    expect(earnRatePerDay(tasks, now, notListed)).toBeCloseTo(3 / 10);
  });

  it('counts the streak bonus each completion was paid', () => {
    const tasks = [done({ completedAt: daysAgo(10), streakCount: 7 })];
    expect(earnRatePerDay(tasks, now, notListed)).toBeCloseTo(4 / 10);
  });

  it('ignores completions older than the window', () => {
    const tasks = [
      done({ completedAt: daysAgo(EARN_RATE_WINDOW_DAYS + 5) }),
      done({ completedAt: daysAgo(10) }),
    ];
    expect(earnRatePerDay(tasks, now, notListed)).toBeCloseTo(3 / 10);
  });

  it('leaves out list items, which paid nothing', () => {
    const tasks = [
      done({ completedAt: daysAgo(10) }),
      done({ completedAt: daysAgo(2), id: 'packed' }),
    ];
    expect(earnRatePerDay(tasks, now, t => t.id === 'packed')).toBeCloseTo(3 / 10);
  });

  it('refuses to guess from less than a week of history', () => {
    expect(earnRatePerDay([done({ completedAt: daysAgo(3) })], now, notListed)).toBeNull();
    expect(earnRatePerDay([], now, notListed)).toBeNull();
  });
});

describe('suggestRewardCost', () => {
  it('multiplies the rate by the days between claims', () => {
    expect(suggestRewardCost(3, 1)).toBe(3);
    expect(suggestRewardCost(3, 2.5)).toBe(8);
  });

  it('rounds to a clean price as it grows', () => {
    expect(suggestRewardCost(9.3, 7)).toBe(65);
    expect(suggestRewardCost(9.3, 30)).toBe(280);
    expect(suggestRewardCost(50, 30)).toBe(1500);
  });

  it('never suggests less than one coin', () => {
    expect(suggestRewardCost(0.1, 1)).toBe(1);
  });

  it('suggests nothing without a rate to price from', () => {
    expect(suggestRewardCost(null, 7)).toBeNull();
    expect(suggestRewardCost(0, 7)).toBeNull();
    expect(suggestRewardCost(-2, 7)).toBeNull();
  });
});

describe('describeRewardPace', () => {
  it('names the interval in days, then weeks, then months', () => {
    expect(describeRewardPace(10, 5)).toBe('more than once a day at your current pace');
    expect(describeRewardPace(10, 10)).toBe('about every day at your current pace');
    expect(describeRewardPace(10, 60)).toBe('about every 6 days at your current pace');
    expect(describeRewardPace(10, 210)).toBe('about every 3 weeks at your current pace');
    expect(describeRewardPace(10, 300)).toBe('about every 4 weeks at your current pace');
    expect(describeRewardPace(10, 700)).toBe('about every 2 months at your current pace');
    expect(describeRewardPace(10, 610)).toBe('about every 2 months at your current pace');
  });

  it('says nothing without a rate', () => {
    expect(describeRewardPace(null, 50)).toBeNull();
    expect(describeRewardPace(0, 50)).toBeNull();
  });
});

describe('rewardIdeas', () => {
  it('prices every idea by its frequency at your rate', () => {
    const ideas = rewardIdeas([], 4);
    expect(ideas).toHaveLength(REWARD_IDEAS.length);
    const takeout = ideas.find(i => i.title === 'Takeout dinner')!;
    expect(takeout).toMatchObject({ frequencyLabel: 'Weekly', cost: 30 });
  });

  it('falls back to the default rate with too little history', () => {
    const weekly = REWARD_FREQUENCIES.find(f => f.id === 'weekly')!;
    const takeout = rewardIdeas([], null).find(i => i.title === 'Takeout dinner')!;
    expect(takeout.cost).toBe(DEFAULT_EARN_RATE_PER_DAY * weekly.days);
    expect(rewardIdeas([], -3).find(i => i.title === 'Takeout dinner')!.cost).toBe(takeout.cost);
  });

  it('leaves out ideas already on the list, ignoring case and spaces', () => {
    const ideas = rewardIdeas(['  takeout DINNER '], 4);
    expect(ideas.some(i => i.title === 'Takeout dinner')).toBe(false);
    expect(ideas).toHaveLength(REWARD_IDEAS.length - 1);
  });

  it('names only frequencies that exist', () => {
    const ids = new Set(REWARD_FREQUENCIES.map(f => f.id));
    expect(REWARD_IDEAS.every(i => ids.has(i.frequency))).toBe(true);
  });
});

describe('a reward on the list', () => {
  const spend = (rewardId: string, at: string) => entry({ id: `s-${at}`, kind: 'spend', rewardId, at });
  const item = (over = {}) => ({ title: 'Headphones', notes: 'The blue ones', linkUrl: 'https://example.com', completed: false, archived: false, ...over });
  const reward = (over = {}) => ({ id: 'r', title: 'Old title', note: null, linkUrl: null, oneTime: false, taskId: null, ...over });

  it('finds when a reward was last claimed', () => {
    const entries = [spend('r', '2026-10-01T09:00:00.000Z'), spend('r', '2026-10-02T09:00:00.000Z'), spend('x', '2026-10-03T09:00:00.000Z')];
    expect(lastClaimedAt(entries, 'r')).toBe('2026-10-02T09:00:00.000Z');
    expect(lastClaimedAt(entries, 'none')).toBeNull();
  });

  it('keeps a repeatable reward open after a claim', () => {
    expect(rewardIsOpen(reward(), [spend('r', '2026-10-01T09:00:00.000Z')], null)).toBe(true);
  });

  it('retires a one-time reward once claimed, and brings it back when the claim is undone', () => {
    const r = reward({ oneTime: true });
    expect(rewardIsOpen(r, [spend('r', '2026-10-01T09:00:00.000Z')], null)).toBe(false);
    expect(rewardIsOpen(r, [], null)).toBe(true);
  });

  it('retires a list reward whose item is checked off, archived or gone', () => {
    const r = reward({ taskId: 't', oneTime: true });
    expect(rewardIsOpen(r, [], item())).toBe(true);
    expect(rewardIsOpen(r, [], item({ completed: true }))).toBe(false);
    expect(rewardIsOpen(r, [], item({ archived: true }))).toBe(false);
    expect(rewardIsOpen(r, [], null)).toBe(false);
  });

  it('shows a list reward as its item, and its own fields otherwise', () => {
    expect(rewardDisplay(reward({ taskId: 't' }), item())).toEqual({ title: 'Headphones', note: 'The blue ones', linkUrl: 'https://example.com' });
    expect(rewardDisplay(reward({ taskId: 't' }), item({ notes: '  ' })).note).toBeNull();
    expect(rewardDisplay(reward({ taskId: 't' }), null).title).toBe('Old title');
    expect(rewardDisplay(reward({ note: 'n', linkUrl: 'ubereats://' }), null)).toEqual({ title: 'Old title', note: 'n', linkUrl: 'ubereats://' });
  });

  it('says when it was last claimed by calendar day under a midnight day start', () => {
    const today = new Date(2026, 9, 3);
    expect(describeLastClaimed(new Date(2026, 9, 3, 1).toISOString(), today)).toBe('Claimed today');
    expect(describeLastClaimed(new Date(2026, 9, 2, 23).toISOString(), today)).toBe('Claimed yesterday');
    expect(describeLastClaimed(new Date(2026, 8, 28, 12).toISOString(), today)).toBe('Last claimed 5 days ago');
  });

  // Before the day start is still the day before, as everywhere else.
  it('counts a claim made before the day start toward the day before', () => {
    const today = new Date(2026, 9, 3, 2, 30);
    expect(describeLastClaimed(new Date(2026, 9, 3, 1).toISOString(), today)).toBe('Claimed yesterday');
    expect(describeLastClaimed(new Date(2026, 9, 3, 2, 30).toISOString(), today)).toBe('Claimed today');
    expect(describeLastClaimed(new Date(2026, 9, 4, 1).toISOString(), new Date(2026, 9, 3, 2, 30))).toBe('Claimed today');
    expect(describeLastClaimed(new Date(2026, 9, 2, 1).toISOString(), today)).toBe('Last claimed 2 days ago');
  });

  describe('tile glyph', () => {
    it('keeps an emoji, trims, and stores nothing for blank text', () => {
      expect(cleanRewardGlyph(' ☕ ')).toBe('☕');
      expect(cleanRewardGlyph('')).toBeNull();
      expect(cleanRewardGlyph('   ')).toBeNull();
      expect(cleanRewardGlyph(null)).toBeNull();
    });

    it('cuts by code point so an emoji is never split', () => {
      expect(cleanRewardGlyph('🍨🍨🍨🍨🍨🍨🍨🍨🍨🍨')).toBe('🍨'.repeat(8));
    });
  });

  describe('grid order', () => {
    const spend = (id: string, at: Date) => ({ id: 'e' + id, kind: 'spend' as const, amount: 5, at: at.toISOString(), taskId: null, rewardId: id, label: id });
    const today = new Date(2026, 9, 12);

    it('puts rewards resting under a claim limit last, each group in its own order', () => {
      const rewards = [
        { id: 'a', claimEveryDays: 7 },
        { id: 'b', claimEveryDays: null },
        { id: 'c', claimEveryDays: 7 },
      ];
      const { ready, resting } = splitRewardsByWait(rewards, [spend('a', today)], today);
      expect(ready.map(r => r.id)).toEqual(['b', 'c']);
      expect(resting.map(r => r.id)).toEqual(['a']);
    });

    it('has nothing resting once the limit has elapsed', () => {
      const { resting } = splitRewardsByWait([{ id: 'a', claimEveryDays: 2 }], [spend('a', new Date(2026, 9, 8))], today);
      expect(resting).toEqual([]);
    });
  });

  describe('claim limit', () => {
    const spend = (at: Date) => ({ id: 'e', kind: 'spend' as const, amount: 5, at: at.toISOString(), taskId: null, rewardId: 'r', label: 'R' });
    const weekly = { id: 'r', claimEveryDays: 7 };

    it('is free when there is no limit or no claim', () => {
      const today = new Date(2026, 9, 12);
      expect(claimWaitDays({ id: 'r', claimEveryDays: null }, [spend(today)], today)).toBe(0);
      expect(claimWaitDays(weekly, [], today)).toBe(0);
    });

    it('counts logical days from the newest claim', () => {
      const today = new Date(2026, 9, 12);
      expect(claimWaitDays(weekly, [spend(new Date(2026, 9, 12, 8))], today)).toBe(7);
      expect(claimWaitDays(weekly, [spend(new Date(2026, 9, 9, 8))], today)).toBe(4);
      expect(claimWaitDays(weekly, [spend(new Date(2026, 9, 6, 8))], today)).toBe(1);
      expect(claimWaitDays(weekly, [spend(new Date(2026, 9, 5, 8))], today)).toBe(0);
      expect(claimWaitDays(weekly, [spend(new Date(2026, 8, 1)), spend(new Date(2026, 9, 11))], today)).toBe(6);
    });

    it('counts a claim before the day start toward the day before', () => {
      const today = new Date(2026, 9, 12, 2, 0);
      expect(claimWaitDays({ id: 'r', claimEveryDays: 1 }, [spend(new Date(2026, 9, 12, 1))], today)).toBe(0);
      expect(claimWaitDays({ id: 'r', claimEveryDays: 1 }, [spend(new Date(2026, 9, 12, 3))], today)).toBe(1);
    });

    it('stores a whole number of days, none for a one-time reward', () => {
      expect(cleanClaimLimit(14, false)).toBe(14);
      expect(cleanClaimLimit(14, true)).toBeNull();
      expect(cleanClaimLimit(0, false)).toBeNull();
      expect(cleanClaimLimit(null, false)).toBeNull();
      expect(cleanClaimLimit(99999, false)).toBe(720);
    });

    it('says it in plain terms', () => {
      expect(describeClaimLimit(1)).toBe('Once a day');
      expect(describeClaimLimit(7)).toBe('Once a week');
      expect(describeClaimLimit(14)).toBe('Once every 2 weeks');
      expect(describeClaimLimit(10)).toBe('Once every 10 days');
      expect(describeClaimLimit(30)).toBe('Once a month');
      expect(describeClaimWait(1)).toBe('Available again tomorrow');
      expect(describeClaimWait(4)).toBe('Available again in 4 days');
    });
  });

  it('measures progress toward a goal, clamped', () => {
    expect(goalProgress(30, 120)).toBe(0.25);
    expect(goalProgress(500, 120)).toBe(1);
    expect(goalProgress(-10, 120)).toBe(0);
    expect(goalProgress(10, 0)).toBe(0);
  });
});

describe('bounties', () => {
  const open = { completed: false, archived: false, parentId: null, polarity: 'positive' as const };
  const withBounty = (minutes: number | null, bountyPushes: number | null) => ({
    ...task(minutes), ...open, bountyPushes,
  });

  it('pays nothing without a bounty', () => {
    expect(bountyCoinsFor(withBounty(30, null))).toBe(0);
    expect(bountyCoinsFor(task(30))).toBe(0);
  });

  it('is never worth more after a push, and is gone at the expiry', () => {
    const values = [0, 1, 2, 3, 4].map(p => bountyCoinsFor(withBounty(480, p)));
    expect(values).toEqual([12, 8, 4, 0, 0]);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeLessThanOrEqual(values[i - 1]);
  });

  it('floors a small task at the minimum, and every live step pays something', () => {
    const values = [0, 1, 2].map(p => bountyCoinsFor(withBounty(5, p)));
    expect(values[0]).toBe(BOUNTY_MIN_COINS);
    expect(values).toEqual([3, 2, 1]);
  });

  it('adds the bounty to a completion but not to a loss', () => {
    expect(coinsForCompletion(withBounty(30, 0), 0)).toBe(3 + 3);
    expect(coinsForLoss(withBounty(30, 0))).toBe(3);
  });

  it('counts pushes from the post and never resets on a pull', () => {
    expect(nextBountyPushes(null, true)).toBeNull();
    expect(nextBountyPushes(undefined, true)).toBeNull();
    expect(nextBountyPushes(0, true)).toBe(1);
    expect(nextBountyPushes(2, false)).toBe(2);
    expect(nextBountyPushes(BOUNTY_PUSHES_TO_EXPIRE, true)).toBe(BOUNTY_PUSHES_TO_EXPIRE);
  });

  it('takes a slot only while it is live', () => {
    expect(isBountyLive(withBounty(30, 0))).toBe(true);
    expect(isBountyLive(withBounty(30, BOUNTY_WITHDRAWN))).toBe(false);
    expect(isBountyLive({ ...withBounty(30, 0), completed: true })).toBe(false);
    expect(liveBountyCount([withBounty(30, 0), withBounty(30, 2), withBounty(30, 3), withBounty(30, null)])).toBe(2);
  });

  it('refuses a repost on the same occurrence, a subtask and a negative habit', () => {
    expect(canPostBounty(withBounty(30, null), false)).toBe(true);
    expect(canPostBounty(withBounty(30, BOUNTY_WITHDRAWN), false)).toBe(false);
    expect(canPostBounty({ ...withBounty(30, null), parentId: 'p' }, false)).toBe(false);
    expect(canPostBounty({ ...withBounty(30, null), polarity: 'negative' }, false)).toBe(false);
    expect(canPostBounty({ ...withBounty(30, null), completed: true }, false)).toBe(false);
  });

  it('refuses a list item, which earns nothing and so could never pay', () => {
    expect(canPostBounty(withBounty(30, null), true)).toBe(false);
  });

  it('suggests only drifting tasks a bounty can go on, in the order given, up to the cap', () => {
    const t = (id: string, over: object = {}) => ({ id, ...withBounty(30, null), ...over });
    const drifting = [
      t('a'),
      t('b', { polarity: 'negative' }),
      t('c', { bountyPushes: BOUNTY_WITHDRAWN }),
      t('d'),
      t('e'),
      t('f'),
    ];
    const notListed = () => false;
    expect(suggestedBountyTasks(drifting, notListed).map(x => x.id)).toEqual(['a', 'd', 'e']);
    expect(suggestedBountyTasks(drifting, notListed, 1).map(x => x.id)).toEqual(['a']);
    expect(suggestedBountyTasks([], notListed)).toEqual([]);
    // A list item is skipped, and the next one takes its place.
    expect(suggestedBountyTasks(drifting, x => x.id === 'd').map(x => x.id)).toEqual(['a', 'e', 'f']);
  });

  it('reads a stored limit back, clamped', () => {
    expect(parseBountyLimit(null)).toBe(DEFAULT_BOUNTY_LIMIT);
    expect(parseBountyLimit('')).toBe(DEFAULT_BOUNTY_LIMIT);
    expect(parseBountyLimit('nope')).toBe(DEFAULT_BOUNTY_LIMIT);
    expect(parseBountyLimit('0')).toBe(1);
    expect(parseBountyLimit('99')).toBe(MAX_BOUNTY_LIMIT);
    expect(parseBountyLimit('3')).toBe(3);
  });

  it('says what the next push costs', () => {
    expect(describeBounty(withBounty(480, 0))).toBe('+12 coins extra when done. Moving it again drops it to +8 coins.');
    expect(describeBounty(withBounty(480, 2))).toBe('+4 coins extra when done. Moving it again ends the bounty.');
    expect(describeBounty(withBounty(480, null))).toBeNull();
  });
});

describe('exchange rate', () => {
  it('divides a week of earning by a week of spending', () => {
    // 12 coins a day is 84 a week; $20 a week is 4.2 coins to the dollar.
    expect(coinsPerDollar(12, 2000)).toBeCloseTo(4.2);
  });

  it('has no rate until both halves exist', () => {
    expect(coinsPerDollar(null, 2000)).toBeNull();
    expect(coinsPerDollar(0, 2000)).toBeNull();
    expect(coinsPerDollar(12, null)).toBeNull();
    expect(coinsPerDollar(12, 0)).toBeNull();
  });

  it('prices in clean coins and moves with the rate', () => {
    expect(coinsForPrice(450, 10)).toBe(45);
    expect(coinsForPrice(450, 20)).toBe(90);
    expect(coinsForPrice(1, 0.1)).toBe(1);
  });

  it('adds the sales tax to a taxable price only', () => {
    expect(priceWithTax(1000, true, 8.875)).toBe(1089);
    expect(priceWithTax(1000, false, 8.875)).toBe(1000);
  });

  it('prices a taxable reward as typed while no rate is set', () => {
    expect(priceWithTax(1000, true, null)).toBe(1000);
    expect(priceWithTax(1000, true, 0)).toBe(1000);
  });

  it('reads a stored tax rate, refusing anything that is not a plausible percent', () => {
    expect(parseSalesTaxPercent('8.875')).toBe(8.875);
    expect(parseSalesTaxPercent(7)).toBe(7);
    expect(parseSalesTaxPercent('8.87549')).toBe(8.875);
    expect(parseSalesTaxPercent('')).toBeNull();
    expect(parseSalesTaxPercent(null)).toBeNull();
    expect(parseSalesTaxPercent('0')).toBeNull();
    expect(parseSalesTaxPercent('-3')).toBeNull();
    expect(parseSalesTaxPercent('abc')).toBeNull();
    expect(parseSalesTaxPercent(MAX_SALES_TAX_PERCENT + 1)).toBeNull();
  });

  it('writes a rate without trailing zeros', () => {
    expect(formatSalesTaxPercent(7)).toBe('7%');
    expect(formatSalesTaxPercent(8.875)).toBe('8.875%');
    expect(formatSalesTaxPercent(6.25)).toBe('6.25%');
  });

  it('reads a stored budget, refusing anything that is not a positive amount', () => {
    expect(parseWeeklyBudget('2000')).toBe(2000);
    expect(parseWeeklyBudget('')).toBeNull();
    expect(parseWeeklyBudget(null)).toBeNull();
    expect(parseWeeklyBudget('-5')).toBeNull();
  });

  it('describes the rate in whole coins once it is large', () => {
    expect(describeExchangeRate(4.24, '$')).toBe('About 4.2 coins per $1');
    expect(describeExchangeRate(12.4, '$')).toBe('About 12 coins per $1');
    expect(describeExchangeRate(1, '$')).toBe('About 1 coin per $1');
  });
});

describe('savingForGoal', () => {
  const r = (over = {}) => ({ id: 'g', title: 'Headphones', cost: 110, note: null, linkUrl: null, oneTime: true, taskId: null, ...over }) as never;
  const none = () => null;

  it('returns the chosen reward and its title', () => {
    expect(savingForGoal([r()], [], 'g', none)?.title).toBe('Headphones');
  });

  it('returns null with no goal, an unknown id, or a claimed one-time reward', () => {
    expect(savingForGoal([r()], [], null, none)).toBeNull();
    expect(savingForGoal([r()], [], 'x', none)).toBeNull();
    const spend = { id: 's', kind: 'spend', amount: -110, at: '2026-10-01T00:00:00.000Z', rewardId: 'g' } as never;
    expect(savingForGoal([r()], [spend], 'g', none)).toBeNull();
  });

  it('reads a wish list reward title off its item', () => {
    const task = { title: 'Fancy headphones', notes: '', linkUrl: null, completed: false, archived: false };
    expect(savingForGoal([r({ taskId: 't' })], [], 'g', () => task)?.title).toBe('Fancy headphones');
  });
});

describe('goalBarFill', () => {
  it('never drops below a sliver, so an empty goal still reads as a bar', () => {
    expect(goalBarFill(0, 110)).toBe(0.05);
    expect(goalBarFill(-10, 110)).toBe(0.05);
    expect(goalBarFill(1, 110)).toBe(0.05);
  });

  it('follows the real progress above the floor, capped at full', () => {
    expect(goalBarFill(55, 110)).toBe(0.5);
    expect(goalBarFill(500, 110)).toBe(1);
  });
});

describe('coinsForTap', () => {
  it('splits the base coins across the taps, adding up to exactly the base', () => {
    for (const minutes of [15, 30, 90, 240]) {
      for (const total of [1, 2, 3, 5, 8, 13]) {
        const t = task(minutes);
        let sum = 0;
        for (let n = 1; n <= total; n++) sum += coinsForTap(t, n, total);
        expect(sum).toBe(baseCoinsFor(t));
      }
    }
  });

  it('pays nothing past the target or before the first tap', () => {
    expect(coinsForTap(task(90), 6, 5)).toBe(0);
    expect(coinsForTap(task(90), 0, 5)).toBe(0);
    expect(coinsForTap(task(90), 1, 0)).toBe(0);
  });

  it('pays nothing on a trivial task', () => {
    expect(coinsForTap({ ...task(90), difficulty: 'trivial' }, 1, 3)).toBe(0);
  });
});

describe('projectBonusFor', () => {
  const earn = (taskId: string | null, amount: number, kind: 'earn' | 'loss' | 'spend' = 'earn') => ({ kind, amount, taskId });
  const ids = new Set(['a', 'b']);

  it('is a quarter of what the project tasks earned, rounded', () => {
    expect(projectBonusFor([earn('a', 8), earn('b', 4)], ids)).toBe(3);
    expect(projectBonusFor([earn('a', 6)], ids)).toBe(2);
    expect(projectBonusFor([earn('a', 1)], ids)).toBe(0);
  });

  it('ignores other tasks, losses, spends and entries with no task', () => {
    expect(projectBonusFor([earn('x', 100), earn('a', 4, 'loss'), earn('a', 4, 'spend'), earn(null, 100)], ids)).toBe(0);
  });

  it('grows with the coins earned, so a harder project pays more', () => {
    const easy = projectBonusFor([earn('a', 2), earn('b', 2)], ids);
    const hard = projectBonusFor([earn('a', 12), earn('b', 12)], ids);
    expect(hard).toBeGreaterThan(easy);
  });
});

describe('netCoinsForTask and formatCoinChange', () => {
  const e = (kind: 'earn' | 'loss', amount: number, taskId: string | null) => ({ kind, amount, taskId });
  it('sums earnings minus losses for one task only', () => {
    const entries = [e('earn', 5, 'a'), e('loss', 2, 'a'), e('earn', 9, 'b'), e('earn', 4, null)];
    expect(netCoinsForTask(entries, 'a')).toBe(3);
    expect(netCoinsForTask(entries, 'c')).toBe(0);
  });
  it('signs the change and pluralizes', () => {
    expect(formatCoinChange(3)).toBe('+3 coins');
    expect(formatCoinChange(1)).toBe('+1 coin');
    expect(formatCoinChange(-1)).toBe('-1 coin');
    expect(formatCoinChange(-4)).toBe('-4 coins');
  });
});

describe('miss streaks', () => {
  type Row = { id: string; previousOccurrenceId: string | null; missedAt: string | null };
  const row = (id: string, prev: string | null, missed: boolean): Row => ({ id, previousOccurrenceId: prev, missedAt: missed ? '2026-12-01T09:00:00' : null });
  const lookup = (rows: Row[]) => (id: string) => (rows.find(r => r.id === id) ?? null) as never;
  const current = (prev: string | null) => ({ ...task(30), difficulty: 'normal' as const, previousOccurrenceId: prev });

  it('costs one and a half times the usual amount for a first miss', () => {
    expect(coinsForMiss(current(null), lookup([]))).toBe(5);
    expect(coinsForMiss(current('a'), lookup([row('a', null, false)]))).toBe(5);
  });

  it('counts misses in a row before this one and stops at a completion', () => {
    const rows = [row('d', 'c', false), row('c', 'b', true), row('b', 'a', true), row('a', null, true)];
    expect(missStreakBefore({ previousOccurrenceId: 'c' }, lookup(rows))).toBe(3);
    expect(missStreakBefore({ previousOccurrenceId: 'd' }, lookup(rows))).toBe(0);
  });

  it('escalates 1.5x, 2x, 2.5x, 3x and then holds', () => {
    const chain = (n: number) => {
      const rows: Row[] = [];
      for (let i = 0; i < n; i++) rows.push(row(`m${i}`, i + 1 < n ? `m${i + 1}` : null, true));
      return rows;
    };
    const cost = (n: number) => coinsForMiss(current(n ? 'm0' : null), lookup(chain(n)));
    expect([0, 1, 2, 3, 4, 9].map(cost)).toEqual([5, 6, 8, 9, 9, 9]);
  });

  it('treats a purged predecessor as the end of the run', () => {
    expect(missStreakBefore({ previousOccurrenceId: 'gone' }, lookup([]))).toBe(0);
  });

  it('never loops on a cyclic chain', () => {
    const rows = [row('a', 'b', true), row('b', 'a', true)];
    expect(missStreakBefore({ previousOccurrenceId: 'a' }, lookup(rows))).toBeLessThanOrEqual(50);
  });

  it('keeps a trivial task free to miss at any streak', () => {
    const t = { ...task(600), difficulty: 'trivial' as const, previousOccurrenceId: 'a' };
    expect(coinsForMiss(t, lookup([row('a', null, true)]))).toBe(0);
  });
});

describe('slip streaks', () => {
  const today = new Date(2026, 11, 10, 4);
  const dayStartOf = (at: string) => { const d = new Date(at); d.setHours(4, 0, 0, 0); return d; };
  const slip = (day: number, taskId = 'h') => ({ id: `s${day}${taskId}`, kind: 'loss' as const, amount: 2, at: new Date(2026, 11, day, 12).toISOString(), taskId, rewardId: null, label: 'x' });

  it('counts days in a row ending yesterday, and not today', () => {
    expect(slipStreakBefore([slip(9), slip(8), slip(7), slip(10)], 'h', today, dayStartOf)).toBe(3);
  });

  it('stops at a day with no slip and ignores other habits', () => {
    expect(slipStreakBefore([slip(9), slip(7), slip(8, 'other')], 'h', today, dayStartOf)).toBe(1);
    expect(slipStreakBefore([slip(8)], 'h', today, dayStartOf)).toBe(0);
  });

  it('counts several slips on one day once', () => {
    expect(slipStreakBefore([slip(9), slip(9), slip(9)], 'h', today, dayStartOf)).toBe(1);
  });

  it('scales the cost with the same steps as repeated misses', () => {
    const t = { ...task(30), difficulty: 'normal' as const };
    expect([0, 1, 2, 3, 9].map(n => coinsForSlip(t, n))).toEqual([5, 6, 8, 9, 9]);
  });
});
