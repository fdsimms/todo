/**
 * The store holding WaniKani's queue as the tasks read it, carried over from
 * Franki's report (`useFranki`): when it takes one, when it drops the snapshot,
 * and when the same report again changes nothing, so no check re-runs for it.
 */
const settings: Record<string, unknown> = {};
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => settings },
}));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: jest.fn(() => false) }));

import { useWaniKaniStore } from '../store/useWaniKaniStore';
import { isDemoModeActive } from '../utils/demoState';
import type { FrankiWaniKani } from '../utils/frankiTasks';

const report = (overrides: Partial<FrankiWaniKani> = {}): FrankiWaniKani => ({
  reportedAt: new Date(2026, 9, 18, 10, 5).toISOString(),
  reviewsNow: 12,
  upcoming: [{ at: new Date(2026, 9, 18, 12).toISOString(), count: 3 }],
  lessonsNow: 7,
  lessonsDone: 4,
  apprentice: 30,
  ...overrides,
});

beforeEach(() => {
  useWaniKaniStore.setState({ snapshot: null });
  Object.assign(settings, { dayResetTime: '00:00', wanikaniTasks: true });
  (isDemoModeActive as jest.Mock).mockReturnValue(false);
});

describe('useFranki', () => {
  it('turns the report into the snapshot the tasks read, dated by when Franki reported it', () => {
    useWaniKaniStore.getState().useFranki(report());
    expect(useWaniKaniStore.getState().snapshot).toEqual({
      fetchedAt: new Date(2026, 9, 18, 10, 5).toISOString(),
      reviewsNow: 12,
      upcoming: [{ at: new Date(2026, 9, 18, 12).toISOString(), count: 3 }],
      lessonsNow: 7,
      dayKey: '2026-10-18',
      lessonsDone: 4,
      apprentice: 30,
    });
  });

  it('puts a report from just after midnight on the day before when the day starts later', () => {
    settings.dayResetTime = '04:00';
    useWaniKaniStore.getState().useFranki(report({ reportedAt: new Date(2026, 9, 18, 1, 30).toISOString() }));
    expect(useWaniKaniStore.getState().snapshot?.dayKey).toBe('2026-10-17');
  });

  it('keeps the very same snapshot for the same report, so nothing re-checks', () => {
    useWaniKaniStore.getState().useFranki(report());
    const first = useWaniKaniStore.getState().snapshot;
    useWaniKaniStore.getState().useFranki(report());
    expect(useWaniKaniStore.getState().snapshot).toBe(first);
  });

  it('takes a newer report', () => {
    useWaniKaniStore.getState().useFranki(report());
    useWaniKaniStore.getState().useFranki(report({ reportedAt: new Date(2026, 9, 18, 11, 5).toISOString(), reviewsNow: 2 }));
    expect(useWaniKaniStore.getState().snapshot?.reviewsNow).toBe(2);
  });

  it('holds nothing without a report, while switched off, or in demo mode', () => {
    useWaniKaniStore.getState().useFranki(report());
    useWaniKaniStore.getState().useFranki(null);
    expect(useWaniKaniStore.getState().snapshot).toBeNull();
    settings.wanikaniTasks = false;
    useWaniKaniStore.getState().useFranki(report());
    expect(useWaniKaniStore.getState().snapshot).toBeNull();
    settings.wanikaniTasks = true;
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    useWaniKaniStore.getState().useFranki(report());
    expect(useWaniKaniStore.getState().snapshot).toBeNull();
  });
});
