// Store actions are the passes themselves; what this file pins down is the
// *shape* of the three lists — which pass is in which group, and the order.
// Each pass's own behavior has its own test file.
// `mock`-prefixed because jest hoists the factories below above these
// declarations, and only that prefix is allowed through the out-of-scope check.
const mockNoop = () => {};
const mockActions = new Proxy({}, { get: () => mockNoop });

jest.mock('../store/useTaskStore', () => ({ useTaskStore: { getState: () => mockActions } }));
jest.mock('../store/useTemplateStore', () => ({ useTemplateStore: { getState: () => mockActions } }));
jest.mock('../store/useMealPlanStore', () => ({ useMealPlanStore: { getState: () => mockActions } }));
jest.mock('../store/useLeftoverStore', () => ({ useLeftoverStore: { getState: () => mockActions } }));
jest.mock('../store/useGroceryStore', () => ({ useGroceryStore: { getState: () => mockActions } }));
jest.mock('../store/useUnattendedStore', () => ({ useUnattendedStore: { getState: () => mockActions } }));
jest.mock('../store/useEventReminderStore', () => ({
  useEventReminderStore: { getState: () => ({ remindersByKey: {} }) },
}));
jest.mock('../db/database', () => ({ dbReclaimFreePages: jest.fn(), dbPruneRuleMarks: jest.fn(), dbPruneQuotaChanges: jest.fn(), dbPruneTallyChanges: jest.fn() }));
jest.mock('../utils/notifications', () => ({ rescheduleAllReminders: jest.fn() }));
jest.mock('../utils/deviceTimeZone', () => ({ recordDeviceTimeZone: jest.fn() }));
jest.mock('../utils/wakeUpAlarm', () => ({ syncWakeUpAlarm: jest.fn() }));
jest.mock('../store/useAlarmStore', () => ({ useAlarmStore: { getState: () => ({ rerollSounds: jest.fn() }) } }));

import { catchUpPasses, expiryPasses, launchCatchUpPasses, retentionPasses } from '../utils/maintenancePasses';

const names = (steps: [string, () => void][]) => steps.map(([name]) => name);

describe('the three maintenance groups', () => {
  it('keeps the catch-up passes in the launch sequence order', () => {
    // The order is load-bearing and documented pass by pass in the module: the
    // drip has to see a settled list after the rollover, the pantry review has
    // to precede the per-item checks it suppresses, and so on. Pinned as a
    // whole so a reorder has to be deliberate.
    expect(names(catchUpPasses())).toEqual([
      'record time zone',
      'reanchor wall-clock reminders',
      'check vacation expiry',
      'forgive paused project streaks',
      'check away vacation',
      'check scheduled vacation',
      'check away grocery list',
      'roll over quotas',
      'sweep overshoot quotas',
      'sync water quotas',
      'sync snack nudge',
      'sync limit warnings',
      'sync goal targets',
      'check book-event tasks',
      'drip stalled projects',
      'check meal plan nudge',
      'check project review tasks',
      'check meal slot tasks',
      'check pantry reviews',
      'check backfill tasks',
      'check pantry checks',
      'check produce floor',
      'check meal shortfall tasks',
      'check meal thaw tasks',
      'check meal log nudge tasks',
      'check calendar review tasks',
      'check event details tasks',
      'check weather tasks',
      'apply weather waits',
      'check event tasks',
      'check travel tasks',
      'check wake-up tasks',
      'reroll alarm sounds',
      'check screen time tasks',
      'check block offer tasks',
      'check health tasks',
      'check mood tasks',
      'check journal tasks',
      'check WaniKani tasks',
      'check Franki tasks',
      'check Recordmendations tasks',
      'check weekend nudge tasks',
      'check weigh-in tasks',
      'check blood pressure tasks',
      'check birthday tasks',
      'check person date tasks',
      'check birthday gift tasks',
      'check symptom tasks',
      'check reach-out tasks',
      'check waiting follow-up tasks',
      'reconcile use-up tasks',
      'check scheduled templates',
      'dismiss expired completion timers',
      'sweep task penalties',
    ]);
  });

  it('keeps every delete out of the catch-up group', () => {
    // This is the property the background run depends on: it spreads
    // catchUpPasses and nothing else, so anything destructive landing in here
    // would start deleting rows unattended.
    const destructive = /purge|sweep expired|delete|remove/;
    expect(names(catchUpPasses()).filter(n => destructive.test(n))).toEqual([]);
  });

  it('puts the expiry sweep and the purges in their own groups', () => {
    expect(names(expiryPasses())).toEqual(['sweep expired tasks']);
    expect(names(retentionPasses())).toEqual([
      'purge old completed tasks',
      'purge old meal plan entries',
      'purge old leftovers',
      'purge unattended ledger',
      'prune old rule day marks',
      'prune finished quota changes',
      'prune old tally changes',
      'discard idle workout',
      'sweep unused journal photos',
      'sweep unused task files',
      'sweep unused experiment photos',
      'reclaim freed storage',
    ]);
  });

  it('names every step, since a failure is reported by name', () => {
    const all = [...expiryPasses(), ...catchUpPasses(), ...retentionPasses()];
    for (const [name, fn] of all) {
      expect(typeof name).toBe('string');
      expect(name.length).toBeGreaterThan(0);
      expect(typeof fn).toBe('function');
    }
    // No duplicates: two steps sharing a name makes a failure unattributable.
    expect(new Set(names(all)).size).toBe(all.length);
  });
});

describe('the launch split of the catch-up passes', () => {
  it('cuts the same list in two without reordering it', () => {
    const { first, deferred } = launchCatchUpPasses();
    expect([...names(first), ...names(deferred)]).toEqual(names(catchUpPasses()));
  });

  it('runs what changes existing rows before the first frame and the generators after it', () => {
    const { first, deferred } = launchCatchUpPasses();
    expect(names(first)).toEqual([
      'record time zone',
      'reanchor wall-clock reminders',
      'check vacation expiry',
      'forgive paused project streaks',
      'check away vacation',
      'check scheduled vacation',
      'check away grocery list',
      'roll over quotas',
      'sweep overshoot quotas',
      'sync water quotas',
      'sync snack nudge',
      'sync limit warnings',
      'sync goal targets',
      'check book-event tasks',
      'drip stalled projects',
    ]);
    expect(names(deferred)[0]).toBe('check meal plan nudge');
    expect(names(deferred)).toContain('sweep task penalties');
  });
});
