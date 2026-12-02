import { catchUpWaitsForSync } from '../utils/catchUpSync';

describe('catchUpWaitsForSync', () => {
  // Day starts at 4 AM on June 14.
  const dayStartMs = new Date(2025, 5, 14, 4, 0, 0).getTime();

  it('never waits with nowhere to sync to', () => {
    expect(catchUpWaitsForSync({ syncing: false, lastSyncedAt: null, dayStartMs })).toBe(false);
    expect(catchUpWaitsForSync({ syncing: false, lastSyncedAt: '2025-01-01T00:00:00.000Z', dayStartMs })).toBe(false);
  });

  it('waits when the last sync was before today began', () => {
    const lastNight = new Date(2025, 5, 14, 1, 30, 0).toISOString(); // still yesterday's logical day
    expect(catchUpWaitsForSync({ syncing: true, lastSyncedAt: lastNight, dayStartMs })).toBe(true);
    const daysAgo = new Date(2025, 5, 5, 12, 0, 0).toISOString();
    expect(catchUpWaitsForSync({ syncing: true, lastSyncedAt: daysAgo, dayStartMs })).toBe(true);
  });

  it('does not wait once this device has synced today', () => {
    const thisMorning = new Date(2025, 5, 14, 7, 0, 0).toISOString();
    expect(catchUpWaitsForSync({ syncing: true, lastSyncedAt: thisMorning, dayStartMs })).toBe(false);
  });

  it('waits when it has never synced, or the stored time is unreadable', () => {
    expect(catchUpWaitsForSync({ syncing: true, lastSyncedAt: null, dayStartMs })).toBe(true);
    expect(catchUpWaitsForSync({ syncing: true, lastSyncedAt: 'not a date', dayStartMs })).toBe(true);
  });
});
