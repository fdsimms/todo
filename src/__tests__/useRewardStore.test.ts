import { useRewardStore } from '../store/useRewardStore';
import {
  dbGetAllCoinEntries,
  dbUpsertCoinEntry,
  dbDeleteCoinEntry,
  dbInsertReward,
  dbDeleteReward,
} from '../db/database';
import { derivedId, spawnSeed } from '../utils/syncIds';

jest.mock('../db/database', () => ({
  dbGetAllCoinEntries: jest.fn(() => []),
  dbUpsertCoinEntry: jest.fn(),
  dbDeleteCoinEntry: jest.fn(),
  dbGetAllRewards: jest.fn(() => []),
  dbInsertReward: jest.fn(),
  dbUpdateReward: jest.fn(),
  dbDeleteReward: jest.fn(),
}));

const settings = { rewardsEnabled: true, dayResetTime: '00:00' };
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => settings },
}));

const AT = '2026-10-01T09:00:00.000Z';

beforeEach(() => {
  jest.clearAllMocks();
  settings.rewardsEnabled = true;
  useRewardStore.setState({ entries: [], rewards: [], initialized: false, lastChange: null });
});

const state = () => useRewardStore.getState();

describe('initialize', () => {
  it('loads the ledger', () => {
    state().initialize();
    expect(dbGetAllCoinEntries).toHaveBeenCalled();
    expect(state().initialized).toBe(true);
  });
});

describe('earning and losing', () => {
  it('keeps the ledger newest first, whether an entry is written now or backdated', () => {
    state().recordEarn('t1', 1, 'First', '2026-10-01T09:00:00.000Z');
    state().recordEarn('t2', 1, 'Later', '2026-10-03T09:00:00.000Z');
    state().recordEarn('t3', 1, 'Backdated', '2026-10-02T09:00:00.000Z');
    expect(state().entries.map(e => e.label)).toEqual(['Later', 'Backdated', 'First']);
  });

  it('keys an earning by the completed row, so a redo writes the same entry', () => {
    state().recordEarn('t1', 3, 'Run', AT);
    state().recordEarn('t1', 3, 'Run', AT);
    expect(state().entries).toHaveLength(1);
    expect(state().entries[0].id).toBe(derivedId(spawnSeed.coinEarn('t1')));
    expect(state().balance()).toBe(3);
    expect(dbUpsertCoinEntry).toHaveBeenCalledTimes(2);
  });

  it('charges a miss under its own id', () => {
    state().recordMiss('t1', 2, 'Run', AT);
    expect(state().entries[0]).toMatchObject({ kind: 'loss', amount: 2, taskId: 't1' });
    expect(state().balance()).toBe(-2);
  });

  it('writes a separate entry for every slip', () => {
    state().recordSlip('neg', 2, 'Smoke');
    state().recordSlip('neg', 2, 'Smoke');
    expect(state().entries).toHaveLength(2);
    expect(state().balance()).toBe(-4);
  });

  it('writes nothing while rewards are off', () => {
    settings.rewardsEnabled = false;
    state().recordEarn('t1', 3, 'Run', AT);
    state().recordMiss('t2', 3, 'Run', AT);
    state().recordSlip('neg', 2, 'Smoke');
    expect(state().entries).toEqual([]);
    expect(dbUpsertCoinEntry).not.toHaveBeenCalled();
  });

  it('ignores a zero amount', () => {
    state().recordEarn('t1', 0, 'Run', AT);
    expect(state().entries).toEqual([]);
  });
});

describe('announcing a change', () => {
  it('announces an earning or a loss that happens now', () => {
    state().recordEarn('t1', 3, 'Run', new Date().toISOString());
    expect(state().lastChange).toMatchObject({ kind: 'earn', amount: 3 });
    state().recordSlip('neg', 2, 'Smoke');
    expect(state().lastChange).toMatchObject({ kind: 'loss', amount: 2 });
  });

  it('adds up changes of one kind that land in a burst', () => {
    const now = new Date().toISOString();
    state().recordEarn('t1', 3, 'Run', now);
    state().recordEarn('t2', 5, 'Read', now);
    state().recordEarn('t3', 2, 'Cook', now);
    expect(state().lastChange).toMatchObject({ kind: 'earn', amount: 10 });
  });

  it('starts over when the kind changes or the last one has left the screen', () => {
    state().recordEarn('t1', 3, 'Run', new Date().toISOString());
    state().recordSlip('neg', 2, 'Smoke');
    expect(state().lastChange).toMatchObject({ kind: 'loss', amount: 2 });
    state().recordEarn('t2', 4, 'Read', new Date().toISOString());
    expect(state().lastChange).toMatchObject({ kind: 'earn', amount: 4 });
    const stale = state().lastChange!;
    useRewardStore.setState({ lastChange: { ...stale, at: stale.at - 5000 } });
    state().recordEarn('t3', 1, 'Cook', new Date().toISOString());
    expect(state().lastChange).toMatchObject({ kind: 'earn', amount: 1 });
  });

  it('stays quiet for a backdated entry', () => {
    state().recordEarn('t1', 3, 'Run', AT);
    state().recordMiss('t2', 3, 'Run', AT);
    expect(state().lastChange).toBeNull();
  });

  it('announces a miss dated to an earlier day when it was marked just now', () => {
    state().recordMiss('t2', 3, 'Run', AT, new Date().toISOString());
    expect(state().lastChange).toMatchObject({ kind: 'loss', amount: 3 });
    expect(state().entries[0].at).toBe(AT);
  });

  it('does not announce a claim', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    const r = state().addReward('Episode', 10)!;
    state().claimReward(r.id);
    expect(state().lastChange).toBeNull();
  });
});

describe('taking back', () => {
  it('drops what a completion earned when it is unticked', () => {
    state().recordEarn('t1', 3, 'Run', AT);
    state().recordEarn('t2', 5, 'Read', AT);
    state().takeBackTask('t1');
    expect(state().entries.map(e => e.taskId)).toEqual(['t2']);
    expect(dbDeleteCoinEntry).toHaveBeenCalledWith(derivedId(spawnSeed.coinEarn('t1')));
  });

  it('drops a miss charge the same way', () => {
    state().recordMiss('t1', 3, 'Run', AT);
    state().takeBackTask('t1');
    expect(state().balance()).toBe(0);
  });

  it('still takes back an entry after rewards were switched off', () => {
    state().recordEarn('t1', 3, 'Run', AT);
    settings.rewardsEnabled = false;
    state().takeBackTask('t1');
    expect(state().entries).toEqual([]);
  });

  it('touches nothing for a task that recorded nothing', () => {
    state().takeBackTask('nope');
    expect(dbDeleteCoinEntry).not.toHaveBeenCalled();
  });

  it('refunds only the newest slip', () => {
    state().recordSlip('neg', 2, 'Smoke');
    state().recordSlip('neg', 2, 'Smoke');
    state().takeBackSlip('neg', new Date(Date.now() - 60_000));
    expect(state().entries).toHaveLength(1);
    expect(state().balance()).toBe(-2);
  });
});

describe('a meal eaten while Today shows the meal strip', () => {
  it('pays one row per day and meal, which paying again rewrites', () => {
    state().recordMealEarn('2026-11-03', 'lunch', 2, 'Ate lunch', AT);
    state().recordMealEarn('2026-11-03', 'lunch', 2, 'Ate lunch', AT);
    state().recordMealEarn('2026-11-03', 'dinner', 2, 'Ate dinner', AT);
    expect(state().entries.map(e => e.id).sort()).toEqual([
      derivedId(spawnSeed.coinMeal('2026-11-03', 'dinner')),
      derivedId(spawnSeed.coinMeal('2026-11-03', 'lunch')),
    ].sort());
    expect(state().entries.every(e => e.taskId === null)).toBe(true);
    expect(state().balance()).toBe(4);
    expect(state().hasMealEarn('2026-11-03', 'lunch')).toBe(true);
    expect(state().hasMealEarn('2026-11-04', 'lunch')).toBe(false);
  });

  it('takes one meal back, and nothing for a meal never paid', () => {
    state().recordMealEarn('2026-11-03', 'lunch', 2, 'Ate lunch', AT);
    state().takeBackMealEarn('2026-11-03', 'dinner');
    expect(dbDeleteCoinEntry).not.toHaveBeenCalled();
    state().takeBackMealEarn('2026-11-03', 'lunch');
    expect(state().entries).toEqual([]);
  });

  it('pays nothing with rewards off', () => {
    settings.rewardsEnabled = false;
    state().recordMealEarn('2026-11-03', 'lunch', 2, 'Ate lunch', AT);
    expect(state().entries).toEqual([]);
  });
});

describe('rewards', () => {
  it('adds a reward and keeps the list cheapest first', () => {
    state().addReward('Takeout', 100);
    state().addReward('  Episode  ', 20);
    expect(state().rewards.map(r => r.title)).toEqual(['Episode', 'Takeout']);
    expect(dbInsertReward).toHaveBeenCalledTimes(2);
  });

  it('refuses a reward with no title or no cost', () => {
    expect(state().addReward('  ', 10)).toBeNull();
    expect(state().addReward('Episode', 0)).toBeNull();
    expect(state().rewards).toEqual([]);
  });

  it('edits a reward', () => {
    const r = state().addReward('Episode', 20)!;
    state().updateReward(r.id, { cost: 25 });
    expect(state().rewards[0].cost).toBe(25);
  });

  it('claims a reward the balance covers', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    const r = state().addReward('Episode', 10)!;
    const entry = state().claimReward(r.id);
    expect(entry).toMatchObject({ kind: 'spend', amount: 10, rewardId: r.id, label: 'Episode' });
    expect(state().balance()).toBe(2);
  });

  it('refuses a claim the balance does not cover', () => {
    state().recordEarn('t1', 5, 'Run', AT);
    const r = state().addReward('Episode', 10)!;
    expect(state().claimReward(r.id)).toBeNull();
    expect(state().balance()).toBe(5);
  });

  it('refuses a claim while rewards are off', () => {
    state().recordEarn('t1', 50, 'Run', AT);
    const r = state().addReward('Episode', 10)!;
    settings.rewardsEnabled = false;
    expect(state().claimReward(r.id)).toBeNull();
  });

  it('undoes a claim', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    const r = state().addReward('Episode', 10)!;
    const entry = state().claimReward(r.id)!;
    state().unclaim(entry.id);
    expect(state().balance()).toBe(12);
  });

  it('resets a positive balance to zero with a spend and undoes it', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    const entry = state().resetBalance()!;
    expect(entry).toMatchObject({ kind: 'spend', amount: 12, taskId: null, rewardId: null });
    expect(state().balance()).toBe(0);
    expect(state().entries).toHaveLength(2);
    state().unreset(entry.id);
    expect(state().balance()).toBe(12);
  });

  it('resets a negative balance to zero with an earning', () => {
    state().recordMiss('t1', 5, 'Run', AT);
    const entry = state().resetBalance()!;
    expect(entry).toMatchObject({ kind: 'earn', amount: 5 });
    expect(state().balance()).toBe(0);
    state().unreset(entry.id);
    expect(state().balance()).toBe(-5);
  });

  it('writes nothing when the balance is already zero or rewards are off', () => {
    expect(state().resetBalance()).toBeNull();
    state().recordEarn('t1', 4, 'Run', AT);
    settings.rewardsEnabled = false;
    expect(state().resetBalance()).toBeNull();
    expect(state().balance()).toBe(4);
  });

  it('will not unreset an ordinary entry', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    state().unreset(state().entries[0].id);
    expect(state().balance()).toBe(12);
  });

  it('will not unclaim an earning', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    state().unclaim(state().entries[0].id);
    expect(state().balance()).toBe(12);
  });

  it('stores a link, a note and one-time, cleaning blank text to null', () => {
    const r = state().addReward('Takeout', 70, { linkUrl: ' ubereats:// ', note: '   ', oneTime: true })!;
    expect(r).toMatchObject({ linkUrl: 'ubereats://', note: null, oneTime: true, taskId: null });
  });

  it('makes a list reward one-time whatever it is told', () => {
    const r = state().addReward('Headphones', 300, { taskId: 't1', oneTime: false })!;
    expect(r).toMatchObject({ taskId: 't1', oneTime: true });
    state().updateReward(r.id, { oneTime: false });
    expect(state().rewards[0].oneTime).toBe(true);
  });

  it('edits the details', () => {
    const r = state().addReward('Takeout', 70)!;
    state().updateReward(r.id, { note: 'Thai place', linkUrl: 'doordash://' });
    expect(state().rewards[0]).toMatchObject({ note: 'Thai place', linkUrl: 'doordash://' });
    state().updateReward(r.id, { note: '' });
    expect(state().rewards[0].note).toBeNull();
  });

  it('claims a one-time reward only once', () => {
    state().recordEarn('t1', 50, 'Run', AT);
    const r = state().addReward('Book', 10, { oneTime: true })!;
    const first = state().claimReward(r.id)!;
    expect(first).not.toBeNull();
    expect(state().claimReward(r.id)).toBeNull();
    state().unclaim(first.id);
    expect(state().claimReward(r.id)).not.toBeNull();
  });

  it('keeps coins spent on a reward that is later deleted', () => {
    state().recordEarn('t1', 12, 'Run', AT);
    const r = state().addReward('Episode', 10)!;
    state().claimReward(r.id);
    state().deleteReward(r.id);
    expect(dbDeleteReward).toHaveBeenCalledWith(r.id);
    expect(state().balance()).toBe(2);
  });
});

describe('a reward guarding a habit', () => {
  it('stores the habit it guards', () => {
    const r = state().addReward('A dessert', 110, { guardsTaskId: 'no-dessert' })!;
    expect(r.guardsTaskId).toBe('no-dessert');
    state().updateReward(r.id, { guardsTaskId: null });
    expect(state().rewards[0].guardsTaskId).toBeNull();
  });

  it('never lets a one-time or list reward guard one', () => {
    expect(state().addReward('Boots', 300, { oneTime: true, guardsTaskId: 'h' })!.guardsTaskId).toBeNull();
    expect(state().addReward('Headphones', 300, { taskId: 't1', guardsTaskId: 'h' })!.guardsTaskId).toBeNull();
  });

  it('drops the habit when an edit makes the reward one-time', () => {
    const r = state().addReward('A dessert', 110, { guardsTaskId: 'no-dessert' })!;
    state().updateReward(r.id, { oneTime: true });
    expect(state().rewards[0].guardsTaskId).toBeNull();
  });

  it('writes a guarded slip’s charge under its seed, and takes back only that', () => {
    state().recordGuardCharge('no-dessert', 6, 'No dessert', 'seed-0');
    state().recordGuardCharge('no-dessert', 0, 'No dessert', 'seed-1');
    expect(state().balance()).toBe(-6);
    state().takeBackGuardCharge('seed-1');
    expect(state().balance()).toBe(-6);
    state().takeBackGuardCharge('seed-0');
    expect(state().balance()).toBe(0);
  });

  it('reads the plan a slip on the habit would follow', () => {
    state().recordEarn('t1', 120, 'Run', AT);
    state().addReward('A dessert', 110, { guardsTaskId: 'no-dessert' });
    const habit = { id: 'no-dessert', polarity: 'negative' as const, slipCount: 0, slipDate: null, slipAllowance: null,
      streakCount: 0, streakDate: null, previousStreakCount: 0, previousStreakDate: null, priorBestStreak: 0 };
    const guard = state().slipGuardFor(habit, new Date(2026, 0, 1))!;
    expect(guard).toMatchObject({ balance: 120, claimedToday: false, plan: { kind: 'claim' } });
    expect(state().slipGuardFor({ ...habit, id: 'other' }, new Date(2026, 0, 1))).toBeNull();
  });
});

describe('dollar-priced rewards', () => {
  it('keeps the price beside the coin cost', () => {
    const r = state().addReward('Coffee', 45, { priceMinor: 450 })!;
    expect(r.priceMinor).toBe(450);
    expect(state().addReward('Episode', 10)!.priceMinor).toBeNull();
  });

  it('rewrites only dollar-priced costs when the rate moves', () => {
    const coffee = state().addReward('Coffee', 45, { priceMinor: 450 })!;
    const episode = state().addReward('Episode', 10)!;
    expect(state().repriceDollarRewards(20)).toBe(1);
    expect(state().rewards.find(r => r.id === coffee.id)!.cost).toBe(90);
    expect(state().rewards.find(r => r.id === episode.id)!.cost).toBe(10);
  });

  it('leaves the reward being saved for alone, then catches it up once it is not', () => {
    const coffee = state().addReward('Coffee', 45, { priceMinor: 450 })!;
    const lunch = state().addReward('Lunch', 100, { priceMinor: 1000 })!;
    expect(state().repriceDollarRewards(20, coffee.id)).toBe(1);
    expect(state().rewards.find(r => r.id === coffee.id)!.cost).toBe(45);
    expect(state().rewards.find(r => r.id === lunch.id)!.cost).toBe(200);
    expect(state().repriceDollarRewards(20, null)).toBe(1);
    expect(state().rewards.find(r => r.id === coffee.id)!.cost).toBe(90);
  });

  it('writes nothing when the clean cost is unchanged or there is no rate', () => {
    state().addReward('Coffee', 45, { priceMinor: 450 });
    expect(state().repriceDollarRewards(10)).toBe(0);
    expect(state().repriceDollarRewards(0)).toBe(0);
  });

  it('claims at the repriced cost', () => {
    state().recordEarn('t1', 100, 'Run', AT);
    const r = state().addReward('Coffee', 45, { priceMinor: 450 })!;
    state().repriceDollarRewards(20);
    expect(state().claimReward(r.id)).toMatchObject({ amount: 90 });
  });

  it('adds tax to a taxable price when repricing, and leaves other rewards alone', () => {
    const taxed = state().addReward('Lunch', 100, { priceMinor: 1000, taxable: true })!;
    const plain = state().addReward('Coffee', 45, { priceMinor: 450 })!;
    // $10.00 + 10% = $11.00 at 10 coins a dollar; the untaxed one stays $4.50.
    expect(state().repriceDollarRewards(10, null, 10)).toBe(1);
    expect(state().rewards.find(r => r.id === taxed.id)!.cost).toBe(110);
    expect(state().rewards.find(r => r.id === plain.id)!.cost).toBe(45);
  });

  it('takes the tax back off when the rate is cleared', () => {
    const taxed = state().addReward('Lunch', 110, { priceMinor: 1000, taxable: true })!;
    expect(state().repriceDollarRewards(10, null, null)).toBe(1);
    expect(state().rewards.find(r => r.id === taxed.id)!.cost).toBe(100);
  });

  it('keeps tax only with a dollar price', () => {
    expect(state().addReward('Episode', 10, { taxable: true })!.taxable).toBe(false);
    const r = state().addReward('Lunch', 110, { priceMinor: 1000, taxable: true })!;
    expect(r.taxable).toBe(true);
    state().updateReward(r.id, { taxable: false });
    expect(state().rewards[0].taxable).toBe(false);
    state().updateReward(r.id, { taxable: true });
    state().updateReward(r.id, { priceMinor: null });
    expect(state().rewards[0].taxable).toBe(false);
  });

  it('clears the price when an edit passes null', () => {
    const r = state().addReward('Coffee', 45, { priceMinor: 450 })!;
    state().updateReward(r.id, { priceMinor: null });
    expect(state().rewards[0].priceMinor).toBeNull();
  });
});

describe('glyph', () => {
  it('stores a trimmed glyph, clears it on null, and keeps it on a wish list reward', () => {
    state().addReward('Coffee', 5, { glyph: ' ☕ ' });
    const r = state().rewards[0];
    expect(r.glyph).toBe('☕');
    state().updateReward(r.id, { title: 'Latte' });
    expect(state().rewards[0].glyph).toBe('☕');
    state().updateReward(r.id, { glyph: null });
    expect(state().rewards[0].glyph).toBeNull();
    state().addReward('Book', 50, { taskId: 'wish', glyph: '📚' });
    const book = state().rewards.find(x => x.title === 'Book')!;
    expect(book.glyph).toBe('📚');
    state().updateReward(book.id, { cost: 60 });
    expect(state().rewards.find(x => x.id === book.id)!.glyph).toBe('📚');
    state().updateReward(book.id, { glyph: null });
    expect(state().rewards.find(x => x.id === book.id)!.glyph).toBeNull();
  });
});

describe('claim limit', () => {
  it('refuses a second claim inside the limit and allows it once undone or elapsed', () => {
    state().addReward('Coffee', 5, { claimEveryDays: 7 });
    const r = state().rewards[0];
    expect(r.claimEveryDays).toBe(7);
    useRewardStore.setState({ entries: [{ id: 'e', kind: 'earn', amount: 50, at: AT, taskId: 't', rewardId: null, label: 'x' }] });
    const first = state().claimReward(r.id)!;
    expect(first).not.toBeNull();
    expect(state().claimReward(r.id)).toBeNull();
    state().unclaim(first.id);
    expect(state().claimReward(r.id)).not.toBeNull();
    // A claim from long ago no longer holds it.
    useRewardStore.setState(s => ({ entries: s.entries.filter(e => e.kind !== 'spend').concat({ id: 'old', kind: 'spend', amount: 5, at: '2026-01-01T09:00:00.000Z', taskId: null, rewardId: r.id, label: 'Coffee' }) }));
    expect(state().claimReward(r.id)).not.toBeNull();
  });

  it('drops the limit on a one-time reward and keeps it across an edit', () => {
    const r = state().addReward('Boots', 300, { oneTime: true, claimEveryDays: 7 })!;
    expect(r.claimEveryDays).toBeNull();
    const c = state().addReward('Tea', 3, { claimEveryDays: 14 })!;
    state().updateReward(c.id, { title: 'Green tea' });
    expect(state().rewards.find(x => x.id === c.id)!.claimEveryDays).toBe(14);
    state().updateReward(c.id, { claimEveryDays: null });
    expect(state().rewards.find(x => x.id === c.id)!.claimEveryDays).toBeNull();
  });
});

describe('food words', () => {
  it('cleans them on add, keeps them across an edit and replaces them when given', () => {
    const r = state().addReward('A dessert', 110, { foodWords: [' Brownie', 'cake', 'brownie', ''] })!;
    expect(r.foodWords).toEqual(['brownie', 'cake']);
    state().updateReward(r.id, { cost: 120 });
    expect(state().rewards.find(x => x.id === r.id)!.foodWords).toEqual(['brownie', 'cake']);
    state().updateReward(r.id, { foodWords: ['Pie'] });
    expect(state().rewards.find(x => x.id === r.id)!.foodWords).toEqual(['pie']);
    state().updateReward(r.id, { foodWords: [] });
    expect(state().rewards.find(x => x.id === r.id)!.foodWords).toEqual([]);
  });

  it('keeps none on a one-time or wish list reward, and drops them when one turns one-time', () => {
    expect(state().addReward('Boots', 300, { oneTime: true, foodWords: ['boot'] })!.foodWords).toEqual([]);
    expect(state().addReward('Book', 50, { taskId: 'wish', foodWords: ['book'] })!.foodWords).toEqual([]);
    const r = state().addReward('A dessert', 110, { foodWords: ['brownie'] })!;
    state().updateReward(r.id, { oneTime: true });
    expect(state().rewards.find(x => x.id === r.id)!.foodWords).toEqual([]);
  });
});

describe('savings for the goal', () => {
  const SINCE = '2026-10-01T00:00:00.000Z';
  const goal = { id: 'game', title: 'Game', cost: 600, createdAt: AT, linkUrl: null, note: null, oneTime: true, taskId: null, priceMinor: null, taxable: false, guardsTaskId: null, claimEveryDays: null, glyph: null, foodWords: [] };
  const coffee = { ...goal, id: 'coffee', title: 'Coffee', cost: 15, oneTime: false };
  const s = settings as typeof settings & { rewardGoalId?: string | null; rewardGoalPlan?: unknown };

  beforeEach(() => {
    s.rewardGoalId = 'game';
    s.rewardGoalPlan = { rewardId: 'game', sharePct: 70, by: null, since: SINCE, deposit: 0 };
    useRewardStore.setState({ rewards: [goal, coffee] });
  });
  afterEach(() => {
    s.rewardGoalId = null;
    s.rewardGoalPlan = null;
  });

  it('puts the share of every earning aside and leaves the rest to spend', () => {
    state().recordEarn('t1', 10, 'Run', AT);
    expect(state().entries[0].saved).toBe(7);
    expect(state().savings()).toBe(7);
    expect(state().spending()).toBe(3);
  });

  it('takes a miss from both by the same share', () => {
    state().recordEarn('t1', 10, 'Run', AT);
    state().recordMiss('t2', 4, 'Gym', AT);
    expect(state().savings()).toBe(7 - 3);
    expect(state().balance()).toBe(6);
  });

  it('pays a small reward from spending money, and refuses one that needs savings unless told', () => {
    state().recordEarn('t1', 20, 'Run', AT);
    state().recordEarn('t2', 20, 'Run', AT);
    // 40 earned: 28 saved, 12 to spend.
    expect(state().savingsNeededFor('coffee')).toBe(3);
    expect(state().claimReward('coffee')).toBeNull();
    const claim = state().claimReward('coffee', undefined, true);
    expect(claim?.saved).toBe(3);
    expect(state().savings()).toBe(25);
    expect(state().spending()).toBe(0);
  });

  it('pays the goal from savings first', () => {
    // 600 earned before the plan, 590 of it put in when it started.
    state().recordEarn('t0', 600, 'Run', '2026-09-30T09:00:00.000Z');
    s.rewardGoalPlan = { rewardId: 'game', sharePct: 70, by: null, since: SINCE, deposit: 590 };
    state().recordEarn('t1', 20, 'Run', AT);
    expect(state().savings()).toBe(604);
    const claim = state().claimReward('game');
    expect(claim?.saved).toBe(600);
  });

  it('splits nothing for a plan that is not for the goal', () => {
    s.rewardGoalId = 'coffee';
    state().recordEarn('t1', 10, 'Run', AT);
    expect(state().entries[0].saved ?? 0).toBe(0);
    expect(state().savings()).toBe(0);
  });

  it('stops once the one-time goal has been claimed', () => {
    state().recordEarn('t0', 600, 'Run', '2026-09-30T09:00:00.000Z');
    s.rewardGoalPlan = { rewardId: 'game', sharePct: 70, by: null, since: SINCE, deposit: 600 };
    expect(state().claimReward('game')).not.toBeNull();
    state().recordEarn('t1', 10, 'Run', AT);
    expect(state().entries.find(e => e.taskId === 't1')?.saved ?? 0).toBe(0);
  });
});

describe('finishing a project', () => {
  const ids = new Set(['a', 'b']);

  it('pays a share of what the project tasks earned, under the project id', () => {
    state().recordEarn('a', 8, 'One', AT);
    state().recordEarn('b', 4, 'Two', AT);
    state().recordEarn('other', 40, 'Elsewhere', AT);
    const entry = state().recordProjectBonus('p1', ids, 'Project complete: Party', AT);
    expect(entry).toMatchObject({ kind: 'earn', amount: 3, taskId: null });
    expect(entry!.id).toBe(derivedId(spawnSeed.coinProject('p1')));
    expect(state().balance()).toBe(8 + 4 + 40 + 3);
  });

  it('writes one row however many times the project is completed', () => {
    state().recordEarn('a', 8, 'One', AT);
    state().recordProjectBonus('p1', ids, 'Done', AT);
    state().recordProjectBonus('p1', ids, 'Done', AT);
    expect(state().entries.filter(e => e.id === derivedId(spawnSeed.coinProject('p1')))).toHaveLength(1);
  });

  it('does not count its own row, so completing again cannot compound', () => {
    state().recordEarn('a', 8, 'One', AT);
    state().recordProjectBonus('p1', new Set(['a', 'x']), 'Done', AT);
    expect(state().balance()).toBe(10);
  });

  it('pays nothing for a project that earned nothing, or while rewards are off', () => {
    expect(state().recordProjectBonus('p1', ids, 'Done', AT)).toBeNull();
    state().recordEarn('a', 8, 'One', AT);
    settings.rewardsEnabled = false;
    expect(state().recordProjectBonus('p1', ids, 'Done', AT)).toBeNull();
    expect(state().entries).toHaveLength(1);
  });

  it('takes the bonus back when the project is reopened, even with rewards off', () => {
    state().recordEarn('a', 8, 'One', AT);
    state().recordProjectBonus('p1', ids, 'Done', AT);
    settings.rewardsEnabled = false;
    const taken = state().takeBackProjectBonus('p1');
    expect(taken).toHaveLength(1);
    expect(state().balance()).toBe(8);
    expect(state().takeBackProjectBonus('p1')).toEqual([]);
  });
});
