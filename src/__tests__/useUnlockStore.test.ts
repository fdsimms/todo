import { useUnlockStore, type UnlockDraft } from '../store/useUnlockStore';
import { dbDeleteRewardUnlock, dbUpsertRewardUnlock } from '../db/database';
import { cancelPlayTimeUp, schedulePlayTimeUp } from '../utils/notifications';

jest.mock('../db/database', () => ({
  dbGetAllRewardUnlocks: jest.fn(() => []),
  dbUpsertRewardUnlock: jest.fn(),
  dbDeleteRewardUnlock: jest.fn(),
}));
jest.mock('../utils/notifications', () => ({
  schedulePlayTimeUp: jest.fn(() => Promise.resolve()),
  cancelPlayTimeUp: jest.fn(() => Promise.resolve()),
}));
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00', vacationMode: false }) },
}));
jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: { getState: () => ({ categories: [], getCategoryByName: () => null }) },
}));

const draft = (extra: Partial<UnlockDraft> = {}): UnlockDraft => ({
  title: ' Switch ', glyph: '🕹️', sharePct: 60, requiredTaskIds: ['w', 'w'], playMinutes: 120,
  freeOnWeekends: true, freeOnVacation: false, guardsTaskId: null, pin: ' 4817 ', ...extra,
});

const state = () => useUnlockStore.getState();

beforeEach(() => {
  jest.clearAllMocks();
  useUnlockStore.setState({ unlocks: [], initialized: false });
});

describe('useUnlockStore', () => {
  it('cleans what the form saves', () => {
    const u = state().addUnlock(draft());
    expect(u).toMatchObject({ title: 'Switch', pin: '4817', requiredTaskIds: ['w'], playDay: null });
    expect(dbUpsertRewardUnlock).toHaveBeenCalledTimes(1);
  });

  it('refuses one with no name', () => {
    expect(state().addUnlock(draft({ title: '  ' }))).toBeNull();
  });

  it('schedules the time-up notice on start and cancels it on stop', () => {
    const u = state().addUnlock(draft())!;
    const start = new Date(2026, 10, 4, 19);
    state().startPlay(u.id, start);
    expect(schedulePlayTimeUp).toHaveBeenCalledWith(u.id, 'Switch', new Date(2026, 10, 4, 21));
    state().stopPlay(u.id, new Date(2026, 10, 4, 20));
    expect(cancelPlayTimeUp).toHaveBeenCalledWith(u.id);
    expect(state().unlocks[0].playUsedMs).toBe(60 * 60_000);
  });

  it('finds the unlock a habit is linked to', () => {
    const u = state().addUnlock(draft({ guardsTaskId: 'habit' }))!;
    expect(state().unlockLinkedTo('habit')?.id).toBe(u.id);
    expect(state().unlockLinkedTo('other')).toBeNull();
  });

  it('follows a category rename in the leave-out lists that name it', () => {
    const named = state().addUnlock(draft({ ignoreList: { categories: ['Hobbies'], stackIds: ['g'], projectIds: [] } }))!;
    const other = state().addUnlock(draft({ ignoreList: { categories: ['Chores'], stackIds: [], projectIds: [] } }))!;
    const none = state().addUnlock(draft())!;
    jest.clearAllMocks();
    state().renameIgnoredCategory('Hobbies', 'Play');
    const byId = (id: string) => state().unlocks.find(u => u.id === id)!;
    expect(byId(named.id).ignoreList).toEqual({ categories: ['Play'], stackIds: ['g'], projectIds: [] });
    expect(byId(other.id).ignoreList).toEqual({ categories: ['Chores'], stackIds: [], projectIds: [] });
    expect(byId(none.id).ignoreList).toBeNull();
    expect(dbUpsertRewardUnlock).toHaveBeenCalledTimes(1);
  });

  it('holds an easier change made while locked for the next day', () => {
    const u = state().addUnlock(draft({ sharePct: 80 }))!;
    const asked = { categories: ['Leave By'], stackIds: [], projectIds: [] };
    state().updateUnlock(u.id, { ignoreList: asked, title: 'Switch 2' }, true);
    const saved = state().unlocks[0];
    // The rename counts now; the leave-out does not.
    expect(saved).toMatchObject({ title: 'Switch 2', ignoreList: null });
    expect(saved.pendingChange?.fields).toEqual({ ignoreList: asked });
    expect(saved.pendingChange?.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // A day later it is in place, and the row stops holding it.
    state().settlePending(new Date(2100, 0, 1, 12));
    expect(state().unlocks[0]).toMatchObject({ ignoreList: asked, pendingChange: null });
  });

  it('applies an edit at once when it is not locked', () => {
    const u = state().addUnlock(draft({ sharePct: 80 }))!;
    state().updateUnlock(u.id, { sharePct: 40 }, false);
    expect(state().unlocks[0]).toMatchObject({ sharePct: 40, pendingChange: null });
  });

  it('does not save dropping the app block while locked', () => {
    const u = state().addUnlock(draft({ blockGroupId: 'g' }))!;
    jest.clearAllMocks();
    state().updateUnlock(u.id, { blockGroupId: null }, true);
    expect(state().unlocks[0].blockGroupId).toBe('g');
    expect(dbUpsertRewardUnlock).not.toHaveBeenCalled();
  });

  it('deletes the row and its notice', () => {
    const u = state().addUnlock(draft())!;
    state().deleteUnlock(u.id);
    expect(dbDeleteRewardUnlock).toHaveBeenCalledWith(u.id);
    expect(cancelPlayTimeUp).toHaveBeenCalledWith(u.id);
    expect(state().unlocks).toEqual([]);
  });
});
