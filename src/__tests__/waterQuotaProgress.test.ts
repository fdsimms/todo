import type { Task } from '../types';
// visibilityUtils reads two stores this file never needs; stubbed so the
// native modules behind them aren't loaded.
jest.mock('../store/useSettingsStore', () => ({ useSettingsStore: { getState: () => ({}) } }));
jest.mock('../store/useCategoryStore', () => ({ useCategoryStore: { getState: () => ({ categories: [] }) } }));

import { isLogMovedWaterQuota, progressAfterWaterChange, waterUnitsMoved } from '../utils/waterQuotaProgress';

// Only the fields these rules read; the rest of a Task plays no part.
const target = (over: Partial<Task> = {}): Task => ({
  id: 'water',
  completed: false,
  archived: false,
  targetCount: 8,
  progressCount: 0,
  quotaPeriod: 'day',
  allowOvershoot: false,
  quotaIntervalMinutes: null,
  logHealthMetric: 'waterMl',
  logHealthAmount: 250,
  ...over,
} as unknown as Task);

describe('waterUnitsMoved', () => {
  it('counts the whole units crossed between the total before and after', () => {
    expect(waterUnitsMoved(1000, 500, 250)).toBe(2);
    expect(waterUnitsMoved(1000, 100, 250)).toBe(1); // 900 -> 1000
    expect(waterUnitsMoved(1100, 100, 250)).toBe(0); // 1000 -> 1100
  });

  it('is negative for a write that lowered the day, and floors the total before at zero', () => {
    expect(waterUnitsMoved(500, -500, 250)).toBe(-2);
    expect(waterUnitsMoved(250, 400, 250)).toBe(1); // the log held less than this write says it added
  });

  it('moves nothing for no change or no unit', () => {
    expect(waterUnitsMoved(1000, 0, 250)).toBe(0);
    expect(waterUnitsMoved(1000, 500, 0)).toBe(0);
  });
});

describe('progressAfterWaterChange', () => {
  it('leaves the count where it is when no write is behind the pass', () => {
    // The reported bug: a device holding none of the day's water must not
    // read its own empty log as "nothing drunk".
    expect(progressAfterWaterChange(target({ progressCount: 7 }), 0, null)).toBe(7);
  });

  it('adds onto the shared count rather than replacing it with this device\'s total', () => {
    expect(progressAfterWaterChange(target({ progressCount: 7 }), 250, { ml: 250, byTaskId: null })).toBe(8);
  });

  it('skips the task whose own tap made the write', () => {
    expect(progressAfterWaterChange(target({ progressCount: 3 }), 750, { ml: 250, byTaskId: 'water' })).toBe(3);
    expect(progressAfterWaterChange(target({ progressCount: 3 }), 750, { ml: 250, byTaskId: 'other' })).toBe(4);
  });

  it('stays between zero and the target', () => {
    expect(progressAfterWaterChange(target({ progressCount: 1 }), 0, { ml: -1000, byTaskId: null })).toBe(0);
    expect(progressAfterWaterChange(target({ progressCount: 7 }), 3000, { ml: 3000, byTaskId: null })).toBe(8);
  });
});

describe('isLogMovedWaterQuota', () => {
  it('is an open daily water target that finishes at its count', () => {
    expect(isLogMovedWaterQuota(target())).toBe(true);
  });

  it('leaves out everything else', () => {
    expect(isLogMovedWaterQuota(target({ completed: true }))).toBe(false);
    expect(isLogMovedWaterQuota(target({ archived: true }))).toBe(false);
    expect(isLogMovedWaterQuota(target({ quotaPeriod: 'week' }))).toBe(false);
    expect(isLogMovedWaterQuota(target({ allowOvershoot: true }))).toBe(false);
    expect(isLogMovedWaterQuota(target({ logHealthMetric: 'caffeineMg' }))).toBe(false);
    expect(isLogMovedWaterQuota(target({ logHealthAmount: 0 }))).toBe(false);
    expect(isLogMovedWaterQuota(target({ targetCount: null }))).toBe(false);
  });
});
