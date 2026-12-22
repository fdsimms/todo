import { useMedicationStore, setDoseEffects } from '../store/useMedicationStore';
import { supplyRemaining } from '../utils/medicationSettings';
import {
  dbGetAllMedicationLogs,
  dbInsertMedicationLog,
  dbRenameMedicationRefills,
  dbUpdateMedicationLog,
  dbDeleteMedicationLog,
  dbDeleteMedicationLogsForTask,
  dbGetSetting,
  dbSetSetting,
} from '../db/database';

jest.mock('../db/database', () => ({
  dbGetAllMedicationLogs: jest.fn(() => []),
  dbGetMedicationRefills: jest.fn(() => []),
  dbInsertMedicationRefill: jest.fn(),
  dbRenameMedicationRefills: jest.fn(),
  dbInsertMedicationLog: jest.fn(),
  dbUpdateMedicationLog: jest.fn(),
  dbDeleteMedicationLog: jest.fn(),
  dbDeleteMedicationLogsForTask: jest.fn(),
  dbGetSetting: jest.fn(() => null),
  dbSetSetting: jest.fn(),
}));

jest.mock('../utils/dateUtils', () => ({
  dayKeyOf: jest.fn((d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }),
  getCurrentDayStart: jest.fn(() => new Date(2026, 8, 11)),
  getDayStart: jest.fn((d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())),
}));

beforeEach(() => {
  jest.clearAllMocks();
  useMedicationStore.setState({ logs: [], archived: [], registered: [], settings: {}, refills: [], milestoneDismissed: [], initialized: false });
});

const state = () => useMedicationStore.getState();

describe('initialize', () => {
  it('loads the whole history', () => {
    state().initialize();
    expect(dbGetAllMedicationLogs).toHaveBeenCalled();
    expect(state().initialized).toBe(true);
  });

  it('loads the archived list', () => {
    (dbGetSetting as jest.Mock).mockReturnValueOnce('["valtrex"]');
    state().initialize();
    expect(state().archived).toEqual(['valtrex']);
  });
});

describe('archiving', () => {
  it('stores the match key and persists it', () => {
    state().archiveMedication('  Valtrex ');
    expect(state().archived).toEqual(['valtrex']);
    expect(dbSetSetting).toHaveBeenCalledWith('medication_archived', '["valtrex"]');
  });

  it('registers an undo that restores it, and a redo that archives it again', () => {
    state().archiveMedication('Valtrex');
    expect(state().lastAction?.label).toBe('Stopped Valtrex');
    expect(state().lastAction?.announce).toBe(true);
    state().undoLastAction();
    expect(state().archived).toEqual([]);
    state().redoLastUndone();
    expect(state().archived).toEqual(['valtrex']);
  });

  it('registers no undo when it was already archived', () => {
    state().archiveMedication('Valtrex');
    state().setLastAction(null);
    state().archiveMedication('valtrex');
    expect(state().lastAction).toBeNull();
  });

  it('archives a name once', () => {
    state().archiveMedication('Valtrex');
    state().archiveMedication('valtrex');
    expect(state().archived).toEqual(['valtrex']);
    expect(dbSetSetting).toHaveBeenCalledTimes(1);
  });

  it('restores a medication, and ignores one that was not archived', () => {
    state().archiveMedication('Valtrex');
    state().unarchiveMedication('VALTREX');
    expect(state().archived).toEqual([]);
    (dbSetSetting as jest.Mock).mockClear();
    state().unarchiveMedication('Ibuprofen');
    expect(dbSetSetting).not.toHaveBeenCalled();
  });

  it('deletes no doses', () => {
    state().addLog({ name: 'Valtrex' });
    state().archiveMedication('Valtrex');
    expect(state().logs).toHaveLength(1);
    expect(dbDeleteMedicationLog).not.toHaveBeenCalled();
  });

  it('brings a medication back when another dose of it is recorded', () => {
    state().archiveMedication('Valtrex');
    state().addLog({ name: 'valtrex', at: new Date(2026, 8, 1, 9) });
    expect(state().archived).toEqual([]);
  });

  it('leaves other archived medications alone when one is recorded', () => {
    state().archiveMedication('Valtrex');
    state().addLog({ name: 'Ibuprofen' });
    expect(state().archived).toEqual(['valtrex']);
  });

  it('brings a medication back when a dose is renamed onto it', () => {
    const log = state().addLog({ name: 'Valtrex dose' })!;
    state().archiveMedication('Valtrex');
    state().updateLog(log.id, { name: 'Valtrex' });
    expect(state().archived).toEqual([]);
  });
});

describe('addLog', () => {
  it('records a dose and holds it', () => {
    const log = state().addLog({ name: 'Ibuprofen', amount: 400, unit: 'mg' });
    expect(log).not.toBeNull();
    expect(dbInsertMedicationLog).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ibuprofen', amount: 400, unit: 'mg' }),
    );
    expect(state().logs).toHaveLength(1);
  });

  it('refuses a dose with no name', () => {
    expect(state().addLog({ name: '   ' })).toBeNull();
    expect(dbInsertMedicationLog).not.toHaveBeenCalled();
    expect(state().logs).toHaveLength(0);
  });

  it('trims the name', () => {
    expect(state().addLog({ name: '  Sertraline ' })!.name).toBe('Sertraline');
  });

  it('drops an amount with no unit, and a unit with no amount', () => {
    // Half a dose is unreadable, so it is recorded as no dose rather than as a
    // figure a reader would have to guess at.
    expect(state().addLog({ name: 'A', amount: 2 })).toMatchObject({ amount: null, unit: null });
    expect(state().addLog({ name: 'B', unit: 'mg' })).toMatchObject({ amount: null, unit: null });
  });

  it('keeps a stated zero apart from an unstated amount', () => {
    expect(state().addLog({ name: 'A', amount: 0, unit: 'mg' })!.amount).toBe(0);
    expect(state().addLog({ name: 'B' })!.amount).toBeNull();
  });

  it('defaults to a scheduled dose with no task', () => {
    const log = state().addLog({ name: 'Sertraline' })!;
    expect(log.asNeeded).toBe(false);
    expect(log.taskId).toBeNull();
  });

  it('records an as-needed dose when told', () => {
    expect(state().addLog({ name: 'Ibuprofen', asNeeded: true })!.asNeeded).toBe(true);
  });

  it('stamps the day key from the logical day, not from the instant', () => {
    expect(state().addLog({ name: 'Sertraline' })!.dayKey).toBe('2026-09-11');
  });

  it('stamps a backdated dose against the day it happened on', () => {
    const log = state().addLog({ name: 'Ibuprofen', at: new Date(2026, 8, 4, 23, 30) })!;
    expect(log.dayKey).toBe('2026-09-04');
  });

  it('keeps the list newest first', () => {
    state().addLog({ name: 'First' });
    state().addLog({ name: 'Second' });
    expect(state().logs.map(l => l.name)).toEqual(['Second', 'First']);
  });

  it('keeps the task it came from as provenance', () => {
    expect(state().addLog({ name: 'Sertraline', taskId: 'task-1' })!.taskId).toBe('task-1');
  });

  it('drops a blank note to null rather than storing an empty string', () => {
    expect(state().addLog({ name: 'A', note: '   ' })!.note).toBeNull();
  });
});

describe('updateLog', () => {
  it('edits what was recorded', () => {
    const log = state().addLog({ name: 'Ibuprofen' })!;
    state().updateLog(log.id, { amount: 200, unit: 'mg' });
    expect(dbUpdateMedicationLog).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 200, unit: 'mg' }),
    );
  });

  it('refuses to blank the name', () => {
    const log = state().addLog({ name: 'Ibuprofen' })!;
    state().updateLog(log.id, { name: '  ' });
    expect(dbUpdateMedicationLog).not.toHaveBeenCalled();
    expect(state().logs[0].name).toBe('Ibuprofen');
  });

  it('re-pairs the amount and unit when only one is edited away', () => {
    const log = state().addLog({ name: 'Ibuprofen', amount: 400, unit: 'mg' })!;
    state().updateLog(log.id, { unit: null });
    expect(state().logs[0]).toMatchObject({ amount: null, unit: null });
  });

  it('does nothing for an id that is not there', () => {
    state().updateLog('missing', { name: 'X' });
    expect(dbUpdateMedicationLog).not.toHaveBeenCalled();
  });

  it('stamps the strength again when the medicine or the kind of unit changes, and only then', () => {
    state().setStrength('Zinc', { amount: 50, unit: 'mg' });
    state().setStrength('Iron', { amount: 18, unit: 'mg' });
    const log = state().addLog({ name: 'Zinc', amount: 1, unit: 'capsule' })!;
    state().setStrength('Zinc', { amount: 25, unit: 'mg' });
    state().updateLog(log.id, { amount: 2 });
    expect(state().logs[0].strength).toEqual({ amount: 50, unit: 'mg' });
    state().updateLog(log.id, { name: 'Iron' });
    expect(state().logs[0].strength).toEqual({ amount: 18, unit: 'mg' });
    state().updateLog(log.id, { amount: 18, unit: 'mg' });
    expect(state().logs[0].strength).toBeNull();
    state().updateLog(log.id, { amount: 1, unit: 'capsule' });
    expect(state().logs[0].strength).toEqual({ amount: 18, unit: 'mg' });
  });

  it('cannot move the day an entry counts toward', () => {
    // Not expressible through MedicationLogPatch by design — correcting what a
    // dose says must not rewrite which day every window counts it in.
    const log = state().addLog({ name: 'Ibuprofen' })!;
    const before = log.dayKey;
    state().updateLog(log.id, { name: 'Ibuprofen 400' });
    expect(state().logs[0].dayKey).toBe(before);
    expect(state().logs[0].takenAt).toBe(log.takenAt);
  });
});

describe('removeLog', () => {
  it('drops one dose', () => {
    const log = state().addLog({ name: 'Ibuprofen' })!;
    state().removeLog(log.id);
    expect(dbDeleteMedicationLog).toHaveBeenCalledWith(log.id);
    expect(state().logs).toHaveLength(0);
  });
});

describe('removeLogsForTask', () => {
  it('drops every dose a task recorded and leaves the rest', () => {
    state().addLog({ name: 'Sertraline', taskId: 'task-1' });
    state().addLog({ name: 'Sertraline', taskId: 'task-1' });
    state().addLog({ name: 'Ibuprofen', asNeeded: true });
    state().removeLogsForTask('task-1');
    expect(dbDeleteMedicationLogsForTask).toHaveBeenCalledWith('task-1');
    expect(state().logs.map(l => l.name)).toEqual(['Ibuprofen']);
  });

  it('does nothing for a task that recorded none', () => {
    state().addLog({ name: 'Ibuprofen', asNeeded: true });
    state().removeLogsForTask('task-9');
    expect(state().logs).toHaveLength(1);
  });
});

describe('removeLatestLogForTask', () => {
  it('takes back only the most recent dose', () => {
    // Undoing one unit of a daily target: the day's earlier doses were still
    // taken and must survive it.
    state().addLog({ name: 'Sertraline', taskId: 'task-1', at: new Date(2026, 8, 11, 8) });
    state().addLog({ name: 'Sertraline', taskId: 'task-1', at: new Date(2026, 8, 11, 13) });
    state().addLog({ name: 'Sertraline', taskId: 'task-1', at: new Date(2026, 8, 11, 20) });
    state().removeLatestLogForTask('task-1');
    expect(state().logs).toHaveLength(2);
    expect(state().logs.every(l => l.takenAt < new Date(2026, 8, 11, 20).toISOString())).toBe(true);
  });

  it('does nothing for a task that recorded none', () => {
    state().addLog({ name: 'Ibuprofen', asNeeded: true });
    state().removeLatestLogForTask('task-9');
    expect(state().logs).toHaveLength(1);
  });
});

describe('limits and supply', () => {
  beforeEach(() => {
    useMedicationStore.setState({ settings: {}, lastSummaryAt: null });
  });

  it('stores a limit under the match key with a since stamp', () => {
    state().setLimit(' Ibuprofen ', { minHours: 6, maxPer24h: 4, notify: true });
    const limit = state().settings.ibuprofen.limit!;
    expect(limit).toMatchObject({ minHours: 6, maxPer24h: 4, notify: true });
    expect(typeof limit.since).toBe('string');
    expect(dbSetSetting).toHaveBeenCalledWith('medication_settings', expect.any(String));
  });

  it('keeps since when only the notification changes, restamps when a cap does', () => {
    state().setLimit('Ibuprofen', { minHours: 6, maxPer24h: null, notify: false });
    const first = state().settings.ibuprofen.limit!.since;
    useMedicationStore.setState({
      settings: { ibuprofen: { limit: { ...state().settings.ibuprofen.limit!, since: '2026-01-01T00:00:00.000Z' }, supply: null } },
    });
    state().setLimit('Ibuprofen', { minHours: 6, maxPer24h: null, notify: true });
    expect(state().settings.ibuprofen.limit!.since).toBe('2026-01-01T00:00:00.000Z');
    state().setLimit('Ibuprofen', { minHours: 8, maxPer24h: null, notify: true });
    expect(state().settings.ibuprofen.limit!.since).not.toBe('2026-01-01T00:00:00.000Z');
    expect(first).toBeTruthy();
  });

  it('clearing both the limit and the supply drops the entry', () => {
    state().setLimit('Ibuprofen', { minHours: 6, maxPer24h: null, notify: false });
    state().setLimit('Ibuprofen', null);
    expect(state().settings).toEqual({});
  });

  it('a refill adds to what is left and clears a decline', () => {
    state().setSupply('Ibuprofen', { count: 10, unit: 'tablet', refillCount: 30, reorderAt: 3 });
    useMedicationStore.setState({
      settings: { ibuprofen: { limit: null, supply: { ...state().settings.ibuprofen.supply!, since: '2026-09-01T00:00:00.000Z' } } },
    });
    state().addLog({ name: 'Ibuprofen', amount: 2, unit: 'tablet', asNeeded: true, at: new Date(2026, 8, 5, 9) });
    state().declineRefill('Ibuprofen');
    expect(state().settings.ibuprofen.supply!.declinedAt).toBe(8);
    state().refillSupply('Ibuprofen', 30);
    // The typed count stays; the refill is a row of its own, counted in.
    expect(state().settings.ibuprofen.supply!).toMatchObject({ count: 10, declinedAt: null });
    expect(state().refills).toEqual([expect.objectContaining({ medicationKey: 'ibuprofen', amount: 30 })]);
    const { dbInsertMedicationRefill } = jest.requireMock('../db/database') as { dbInsertMedicationRefill: jest.Mock };
    expect(dbInsertMedicationRefill).toHaveBeenCalledWith(state().refills[0]);
    expect(supplyRemaining(state().logs, state().refills, 'Ibuprofen', state().settings.ibuprofen.supply!)).toBe(38);
  });

  it('remembers when a summary was shared', () => {
    state().markSummaryShared(new Date('2026-09-10T12:00:00.000Z'));
    expect(state().lastSummaryAt).toBe('2026-09-10T12:00:00.000Z');
    expect(dbSetSetting).toHaveBeenCalledWith('medication_summary_last', '2026-09-10T12:00:00.000Z');
  });
});

describe('renameMedication', () => {
  const dose = (id: string, name: string, amount: number | null = null) => ({
    id, name, takenAt: '2026-09-01T09:00:00.000Z', dayKey: '2026-09-01',
    amount, unit: amount === null ? null : 'mg', asNeeded: true, taskId: null, note: null,
  });

  it('renames the doses, persists each, and fills a strength', () => {
    useMedicationStore.setState({ logs: [dose('a', 'Ibuprofen 200'), dose('b', 'Ibuprofen 200', 400)] });
    expect(state().renameMedication('ibuprofen 200', 'Ibuprofen', { amount: 200, unit: 'mg' })).toBe(2);
    expect(state().logs.map(l => [l.name, l.amount])).toEqual([['Ibuprofen', 200], ['Ibuprofen', 400]]);
    expect(dbUpdateMedicationLog).toHaveBeenCalledTimes(2);
  });

  it('refuses a blank name or an unknown medication', () => {
    useMedicationStore.setState({ logs: [dose('a', 'Ibuprofen')] });
    expect(state().renameMedication('Ibuprofen', '  ')).toBeNull();
    expect(state().renameMedication('Nothing', 'X')).toBeNull();
  });

  it('moves the archived key with the doses', () => {
    useMedicationStore.setState({ logs: [dose('a', 'Old')], archived: ['old'] });
    state().renameMedication('Old', 'New');
    expect(state().archived).toEqual(['new']);
  });

  it('un-archives a target that live doses are folded into', () => {
    useMedicationStore.setState({ logs: [dose('a', 'Old'), dose('b', 'New')], archived: ['new'] });
    state().renameMedication('Old', 'New');
    expect(state().archived).toEqual([]);
  });

  it('keeps the target archived when both were', () => {
    useMedicationStore.setState({ logs: [dose('a', 'Old'), dose('b', 'New')], archived: ['old', 'new'] });
    state().renameMedication('Old', 'New');
    expect(state().archived).toEqual(['new']);
  });

  it('moves the limit to the new key', () => {
    const limit = { minHours: 6, maxPer24h: null, notify: false, since: '2026-01-01T00:00:00.000Z' };
    useMedicationStore.setState({ logs: [dose('a', 'Old')], settings: { old: { limit, supply: null } } });
    state().renameMedication('Old', 'New');
    expect(state().settings).toEqual({ new: { limit, supply: null } });
  });

  const refill = { id: 'r', medicationKey: 'old', amount: 30, at: '2026-02-01T00:00:00.000Z' };
  const box = { count: 10, unit: 'tablet', refillCount: 30, reorderAt: 3, declinedAt: null, since: '2026-01-01T00:00:00.000Z' };

  it('moves the refills with the supply', () => {
    useMedicationStore.setState({ logs: [dose('a', 'Old')], refills: [refill], settings: { old: { limit: null, supply: box } } });
    state().renameMedication('Old', 'New');
    expect(dbRenameMedicationRefills).toHaveBeenCalledWith('old', 'new');
    expect(state().refills[0].medicationKey).toBe('new');
  });

  it('leaves the refills behind when the target keeps its own supply', () => {
    useMedicationStore.setState({
      logs: [dose('a', 'Old')], refills: [refill],
      settings: { old: { limit: null, supply: box }, new: { limit: null, supply: { ...box, count: 4 } } },
    });
    state().renameMedication('Old', 'New');
    expect(dbRenameMedicationRefills).not.toHaveBeenCalled();
    expect(state().refills[0].medicationKey).toBe('old');
  });

  it('tells the dose effects about each renamed dose', () => {
    const updated = jest.fn();
    setDoseEffects({ added: jest.fn(), updated, removed: jest.fn() });
    useMedicationStore.setState({ logs: [dose('a', 'Old')] });
    state().renameMedication('Old', 'New');
    setDoseEffects(null);
    expect(updated).toHaveBeenCalledTimes(1);
    expect(updated.mock.calls[0][0].name).toBe('Old');
    expect(updated.mock.calls[0][1].name).toBe('New');
  });
});

describe('medications added by name', () => {
  it('adds one with no dose and persists the spelling typed', () => {
    expect(state().addMedication('  Sertraline ')).toBe(true);
    expect(state().registered).toEqual(['Sertraline']);
    expect(dbSetSetting).toHaveBeenCalledWith('medication_registered', '["Sertraline"]');
    expect(state().logs).toEqual([]);
  });

  it('refuses a blank name and one already listed under another case', () => {
    expect(state().addMedication('   ')).toBe(false);
    state().addMedication('Sertraline');
    expect(state().addMedication('sertraline')).toBe(false);
    expect(state().registered).toEqual(['Sertraline']);
  });

  it('refuses a name that already has doses', () => {
    state().addLog({ name: 'Ibuprofen' });
    expect(state().addMedication('ibuprofen')).toBe(false);
    expect(state().registered).toEqual([]);
  });

  it('adding an archived medication restores it', () => {
    state().archiveMedication('Valtrex');
    expect(state().addMedication('Valtrex')).toBe(true);
    expect(state().archived).toEqual([]);
  });

  it('loads the list', () => {
    (dbGetSetting as jest.Mock).mockImplementation((k: string) => (k === 'medication_registered' ? '["Zinc"]' : null));
    state().initialize();
    expect(state().registered).toEqual(['Zinc']);
    (dbGetSetting as jest.Mock).mockImplementation(() => null);
  });

  it('keeps a medication listed after its last dose is deleted', () => {
    const log = state().addLog({ name: 'Ibuprofen', amount: 200, unit: 'mg' })!;
    state().setLimit('Ibuprofen', { minHours: 6, maxPer24h: null, notify: false });
    state().removeLog(log.id);
    expect(state().logs).toEqual([]);
    expect(state().registered).toEqual(['Ibuprofen']);
    expect(state().settings['ibuprofen']).toBeDefined();
  });

  it('does not register a medication that still has doses', () => {
    const a = state().addLog({ name: 'Ibuprofen' })!;
    state().addLog({ name: 'Ibuprofen' });
    state().removeLog(a.id);
    expect(state().registered).toEqual([]);
  });

  it('removes one with no doses, and its settings, but never one with doses', () => {
    state().addMedication('Zinc');
    state().setSupply('Zinc', { count: 30, unit: 'tablets', perDose: 1 } as never);
    expect(state().removeMedication('Zinc')).toBe(true);
    expect(state().registered).toEqual([]);
    expect(state().settings['zinc']).toBeUndefined();
    state().addLog({ name: 'Ibuprofen' });
    expect(state().removeMedication('Ibuprofen')).toBe(false);
    expect(state().logs).toHaveLength(1);
  });

  it('renames one that has no doses', () => {
    state().addMedication('Zinc');
    expect(state().renameMedication('Zinc', 'Zinc 50 mg')).toBe(0);
    expect(state().registered).toEqual(['Zinc 50 mg']);
  });
});

describe('how it is taken and the usual amount', () => {
  it('stores an answer for a medication with no doses, and clears it', () => {
    state().addMedication('Zinc');
    state().setAsNeeded('Zinc', true);
    expect(state().settings.zinc.asNeeded).toBe(true);
    state().setAsNeeded('Zinc', null);
    expect(state().settings.zinc).toBeUndefined();
  });

  it('stores usual amounts in order, folds repeats and refuses nonsense', () => {
    state().setUsualDoses('Zinc', [
      { amount: 50, unit: 'mg' }, { amount: 25, unit: 'mg' }, { amount: 50, unit: 'mg' }, { amount: 0, unit: 'mg' },
    ]);
    expect(state().settings.zinc.usualDoses).toEqual([{ amount: 50, unit: 'mg' }, { amount: 25, unit: 'mg' }]);
    state().setUsualDoses('Zinc', []);
    expect(state().settings.zinc).toBeUndefined();
  });

  it('stops at the maximum number of usual amounts', () => {
    state().setUsualDoses('Zinc', Array.from({ length: 10 }, (_, i) => ({ amount: i + 1, unit: 'mg' })));
    expect(state().settings.zinc.usualDoses).toHaveLength(6);
  });

  it('sets a limit on one dose, keeps its start time while unchanged, and drops it when cleared', () => {
    const none = { minHours: null, maxPer24h: null, notify: false };
    state().setLimit('Ibuprofen', { ...none, maxDose: { amount: 2, unit: 'tablet' } });
    const first = state().settings.ibuprofen.limit!;
    expect(first.maxDose).toEqual({ amount: 2, unit: 'tablet' });
    state().setLimit('Ibuprofen', { ...none, notify: true, maxDose: { amount: 2, unit: 'tablet' } });
    expect(state().settings.ibuprofen.limit!.since).toBe(first.since);
    useMedicationStore.setState({
      settings: { ibuprofen: { limit: { ...first, since: '2026-01-01T00:00:00.000Z' }, supply: null } },
    });
    state().setLimit('Ibuprofen', { ...none, maxDose: { amount: 1, unit: 'tablet' } });
    expect(state().settings.ibuprofen.limit!.since).not.toBe('2026-01-01T00:00:00.000Z');
    state().setLimit('Ibuprofen', { ...none, maxDose: null });
    expect(state().settings.ibuprofen).toBeUndefined();
  });

  it('sets a limit on a total, and keeps its start time while the caps are unchanged', () => {
    state().setLimit('Ibuprofen', { minHours: null, maxPer24h: null, notify: false, maxAmount24h: { amount: 1200, unit: 'mg' } });
    const first = state().settings.ibuprofen.limit!;
    expect(first.maxAmount24h).toEqual({ amount: 1200, unit: 'mg' });
    state().setLimit('Ibuprofen', { minHours: null, maxPer24h: null, notify: true, maxAmount24h: { amount: 1200, unit: 'mg' } });
    expect(state().settings.ibuprofen.limit!.since).toBe(first.since);
    state().setLimit('Ibuprofen', { minHours: null, maxPer24h: null, notify: true, maxAmount24h: { amount: 800, unit: 'mg' } });
    expect(state().settings.ibuprofen.limit!.since >= first.since).toBe(true);
    state().setLimit('Ibuprofen', { minHours: null, maxPer24h: null, notify: true, maxAmount24h: null });
    expect(state().settings.ibuprofen).toBeUndefined();
  });

  it('keeps them through a rename', () => {
    state().addMedication('Zinc');
    state().setAsNeeded('Zinc', false);
    state().setUsualDoses('Zinc', [{ amount: 50, unit: 'mg' }, { amount: 25, unit: 'mg' }]);
    state().renameMedication('Zinc', 'Zinc picolinate');
    expect(state().settings['zinc picolinate']).toMatchObject({
      asNeeded: false, usualDoses: [{ amount: 50, unit: 'mg' }, { amount: 25, unit: 'mg' }],
    });
  });
});

describe('restoreLog', () => {
  it('puts a deleted dose back with its own id, time and day, in order', () => {
    const older = state().addLog({ name: 'Ibuprofen', at: new Date(2026, 8, 9, 9) })!;
    const newer = state().addLog({ name: 'Ibuprofen', at: new Date(2026, 8, 10, 9) })!;
    state().removeLog(older.id);
    (dbInsertMedicationLog as jest.Mock).mockClear();
    state().restoreLog(older);
    expect(dbInsertMedicationLog).toHaveBeenCalledWith(older);
    expect(state().logs.map(l => l.id)).toEqual([newer.id, older.id]);
    expect(state().logs[1]).toEqual(older);
  });

  it('ignores a dose that is already there, and does not unarchive', () => {
    const log = state().addLog({ name: 'Ibuprofen' })!;
    (dbInsertMedicationLog as jest.Mock).mockClear();
    state().restoreLog(log);
    expect(dbInsertMedicationLog).not.toHaveBeenCalled();
    state().removeLog(log.id);
    state().archiveMedication('Ibuprofen');
    state().restoreLog(log);
    expect(state().archived).toEqual(['ibuprofen']);
  });
});

describe('usual amount and strength on a dose', () => {
  it('fills an empty task dose from the default usual amount', () => {
    state().setUsualDoses('Vitamin D', [{ amount: 1, unit: 'capsule' }, { amount: 2, unit: 'capsule' }]);
    const log = state().addLog({ name: 'Vitamin D', useUsualDose: true, taskId: 't1' })!;
    expect([log.amount, log.unit]).toEqual([1, 'capsule']);
  });

  it('leaves a task dose that names its own amount alone', () => {
    state().setUsualDoses('Vitamin D', [{ amount: 1, unit: 'capsule' }]);
    const log = state().addLog({ name: 'Vitamin D', amount: 2000, unit: 'mcg', useUsualDose: true })!;
    expect([log.amount, log.unit]).toEqual([2000, 'mcg']);
  });

  it('records no amount when there is no usual one, and never fills a hand-recorded dose', () => {
    expect(state().addLog({ name: 'Vitamin D', useUsualDose: true })!.amount).toBeNull();
    state().setUsualDoses('Vitamin D', [{ amount: 1, unit: 'capsule' }]);
    expect(state().addLog({ name: 'Vitamin D' })!.amount).toBeNull();
  });

  it('does not borrow another medicine\'s usual amount', () => {
    state().setUsualDoses('Aleve', [{ amount: 1, unit: 'tablet' }]);
    expect(state().addLog({ name: 'Vitamin D', useUsualDose: true })!.amount).toBeNull();
  });

  it('stamps the strength on a counted dose, and only then', () => {
    state().setStrength('Vitamin D', { amount: 125, unit: 'mcg' });
    const counted = state().addLog({ name: 'Vitamin D', amount: 1, unit: 'capsule' })!;
    expect(counted.strength).toEqual({ amount: 125, unit: 'mcg' });
    expect(dbInsertMedicationLog).toHaveBeenLastCalledWith(expect.objectContaining({ strength: { amount: 125, unit: 'mcg' } }));
    expect(state().addLog({ name: 'Vitamin D', amount: 400, unit: 'mcg' })!.strength).toBeUndefined();
    expect(state().addLog({ name: 'Vitamin D' })!.strength).toBeUndefined();
  });

  it('leaves earlier doses at the strength they were stamped with', () => {
    state().setStrength('Vitamin D', { amount: 125, unit: 'mcg' });
    const before = state().addLog({ name: 'Vitamin D', amount: 1, unit: 'capsule' })!;
    state().setStrength('Vitamin D', { amount: 250, unit: 'mcg' });
    const after = state().addLog({ name: 'Vitamin D', amount: 1, unit: 'capsule' })!;
    expect(state().logs.find(l => l.id === before.id)!.strength).toEqual({ amount: 125, unit: 'mcg' });
    expect(after.strength).toEqual({ amount: 250, unit: 'mcg' });
  });

  it('keeps instructions trimmed, clears them when blank, and drops the entry when nothing else is set', () => {
    state().setInstructions('Sumatriptan', '  Take 1 tablet by mouth once as needed for headache.  ');
    expect(state().settings.sumatriptan?.instructions).toBe('Take 1 tablet by mouth once as needed for headache.');
    state().setInstructions('Sumatriptan', '   ');
    expect(state().settings.sumatriptan).toBeUndefined();
  });

  it('keeps the other settings when instructions change', () => {
    state().setStrength('Sumatriptan', { amount: 25, unit: 'mg' });
    state().setInstructions('Sumatriptan', 'Take 1 tablet.');
    state().setInstructions('Sumatriptan', null);
    expect(state().settings.sumatriptan).toEqual(expect.objectContaining({ strength: { amount: 25, unit: 'mg' } }));
    expect(state().settings.sumatriptan?.instructions).toBeUndefined();
  });

  it('clears a strength, and refuses one that is not a measured unit', () => {
    state().setStrength('Vitamin D', { amount: 125, unit: 'mcg' });
    state().setStrength('Vitamin D', null);
    expect(state().settings.vitamind?.strength).toBeUndefined();
    state().setStrength('Vitamin D', { amount: 1, unit: 'capsule' });
    expect(state().settings.vitamind).toBeUndefined();
  });

  it('sets, replaces and clears the days a medicine is taken, leaving its other settings', () => {
    state().setStrength('Vitamin D', { amount: 125, unit: 'mcg' });
    state().setSchedule('Vitamin D', { kind: 'interval', everyDays: 2 });
    expect(state().settings['vitamin d']).toEqual(expect.objectContaining({
      schedule: { kind: 'interval', everyDays: 2 }, strength: { amount: 125, unit: 'mcg' },
    }));
    state().setSchedule('Vitamin D', { kind: 'weekdays', days: [5, 1] });
    expect(state().settings['vitamin d']?.schedule).toEqual({ kind: 'weekdays', days: [1, 5] });
    state().setSchedule('Vitamin D', null);
    expect(state().settings['vitamin d']?.schedule).toBeUndefined();
    expect(state().settings['vitamin d']?.strength).toEqual({ amount: 125, unit: 'mcg' });
  });

  it('refuses a schedule it cannot read rather than storing it', () => {
    state().setSchedule('Zinc', { kind: 'interval', everyDays: 0 });
    expect(state().settings.zinc).toBeUndefined();
  });
});
