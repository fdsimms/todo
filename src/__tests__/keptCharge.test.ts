import { hasKeptCharge, keptChargeCoins, keptChargeId } from '../utils/keptCharge';
import { coinsForSlip } from '../utils/rewards';
import type { CoinEntry, Task } from '../types';

jest.mock('expo-sqlite', () => ({ openDatabaseSync: () => ({}) }));

const task = { id: 'a', parentId: null, recurrenceType: 'none', completed: false, archived: false, effort: 3, difficulty: null, previousOccurrenceId: null } as unknown as Task;
const none = () => null;
const day = (d: number) => new Date(2026, 7, d, 12);
const charge = (d: number): CoinEntry => ({
  id: keptChargeId('a', day(d), '00:00'), kind: 'loss', amount: 1, at: day(d).toISOString(), taskId: 'a', rewardId: null, label: 'A',
});

describe('keptChargeCoins', () => {
  it('costs what a first miss does', () => {
    expect(keptChargeCoins(task, [], none, day(10), '00:00', false)).toBe(coinsForSlip(task, 0));
  });

  it('is offered once a day', () => {
    expect(hasKeptCharge([charge(10)], 'a', day(10), '00:00')).toBe(true);
    expect(keptChargeCoins(task, [charge(10)], none, day(10), '00:00', false)).toBeNull();
  });

  it('rises for days in a row and resets after a gap', () => {
    expect(keptChargeCoins(task, [charge(9), charge(10)], none, day(11), '00:00', false)).toBe(coinsForSlip(task, 2));
    expect(keptChargeCoins(task, [charge(9)], none, day(11), '00:00', false)).toBe(coinsForSlip(task, 0));
  });

  it('counts the small hours as the day before', () => {
    const night = new Date(2026, 7, 11, 1);
    expect(keptChargeCoins(task, [charge(10)], none, night, '04:00', false)).toBeNull();
  });

  it('is not offered for a list item', () => {
    expect(keptChargeCoins(task, [], none, day(10), '00:00', true)).toBeNull();
  });

  it('is not offered for a finished task', () => {
    expect(keptChargeCoins({ ...task, completed: true }, [], none, day(10), '00:00', false)).toBeNull();
  });
});
