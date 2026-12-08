/**
 * The PC lock's status answer against a real replica. The open/locked rule is
 * the app's own (rewardTools.test.ts, rewardUnlocks.test.ts); this holds what the
 * script is told, and that a wrong name can never read as open.
 */
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import { createUnlock, updateUnlock } from '../rewardTools';
import { pcStatus, PcStatusRefusal } from '../pcStatus';

let mockRaw: ShimDatabase;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

describe('pcStatus', () => {
  let replica: ReturnType<typeof openReplica>;

  beforeAll(() => {
    replica = openReplica(':memory:');
  });

  beforeEach(() => {
    mockRaw.runSync('DELETE FROM coin_entries');
    mockRaw.runSync('DELETE FROM reward_unlocks');
    mockRaw.runSync('DELETE FROM tasks');
    mockRaw.runSync("INSERT OR REPLACE INTO settings (key, value) VALUES ('rewardsEnabled', 'true')");
    // Free on no weekend or vacation, so the share alone decides in any run.
    mockRaw.runSync("INSERT OR REPLACE INTO settings (key, value) VALUES ('vacationMode', 'false')");
    replica.refresh();
  });

  const dueToday = (title: string) =>
    replica.createTask({ title, estimatedMinutes: 90, dueDate: replica.currentDayStart().toISOString() });

  it('says open with no work owed, locked while work is still open, and open again once it is done', () => {
    const fortnite = createUnlock(replica, { title: 'Fortnite', unlocksAtPct: 100, freeOnWeekends: false, freeOnVacation: false });
    expect(pcStatus(replica, 'Fortnite')).toMatchObject({ open: true, unlock: 'Fortnite', reason: 'work' });

    const job = dueToday('Write the report');
    expect(pcStatus(replica, 'Fortnite')).toMatchObject({ open: false, reason: 'locked' });

    replica.completeTask(job.id, {});
    expect(pcStatus(replica, 'Fortnite')).toMatchObject({ open: true, reason: 'work' });
    // By name in any case, or by id.
    expect(pcStatus(replica, 'fortnite').open).toBe(true);
    expect(pcStatus(replica, fortnite.id).open).toBe(true);
  });

  it('is good until the next logical day starts, and says when it was worked out', () => {
    createUnlock(replica, { title: 'Fortnite', freeOnWeekends: false, freeOnVacation: false });
    const now = new Date(2026, 11, 8, 12);
    const status = pcStatus(replica, 'Fortnite', now);
    expect(status.checkedAt).toBe(now.toISOString());
    const until = new Date(status.validUntil).getTime();
    expect(until).toBeGreaterThan(Date.now());
    expect(until - replica.currentDayStart().getTime()).toBeGreaterThanOrEqual(23 * 3_600_000);
    expect(until - replica.currentDayStart().getTime()).toBeLessThanOrEqual(25 * 3_600_000);
  });

  it('never reads as open for a name it cannot place', () => {
    createUnlock(replica, { title: 'Fortnite' });
    expect(() => pcStatus(replica, 'Fortnit')).toThrow(PcStatusRefusal);
    expect(() => pcStatus(replica, '   ')).toThrow(/Say which unlock/);
    try {
      pcStatus(replica, 'Roblox');
    } catch (e) {
      expect((e as PcStatusRefusal).status).toBe(404);
    }
  });

  it('asks for the id when two unlocks share a name', () => {
    createUnlock(replica, { title: 'Games' });
    createUnlock(replica, { title: 'games' });
    expect(() => pcStatus(replica, 'GAMES')).toThrow(/More than one unlock/);
  });

  it('gives nothing but the answer: no code, share or task titles', () => {
    createUnlock(replica, { title: 'Fortnite', unlocksAtPct: 100 });
    dueToday('Secret errand');
    const body = JSON.stringify(pcStatus(replica, 'Fortnite'));
    expect(body).not.toMatch(/Secret errand|pin|share|donePct/i);
    expect(Object.keys(JSON.parse(body)).sort()).toEqual(['checkedAt', 'open', 'reason', 'unlock', 'validUntil']);
  });

  it('keeps a locked unlock locked after an easier edit (the hold on loosening applies here too)', () => {
    const u = createUnlock(replica, { title: 'Fortnite', unlocksAtPct: 100, freeOnWeekends: false, freeOnVacation: false });
    dueToday('Big job');
    expect(pcStatus(replica, 'Fortnite').open).toBe(false);
    updateUnlock(replica, u.id, { unlocksAtPct: 5, title: 'Fortnite' });
    expect(pcStatus(replica, 'Fortnite').open).toBe(false);
  });
});
