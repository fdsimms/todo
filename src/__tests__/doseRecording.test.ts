import { useMedicationStore } from '../store/useMedicationStore';
import { Alert } from 'react-native';
import { syncOkAgainNotification } from '../utils/okAgainNotification';
import { confirmWithinLimit, deleteDose, editDose, recordDose, restoreDose, unrecordDose } from '../utils/doseRecording';

jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Platform: { OS: 'ios' } }));
jest.mock('../utils/notifications', () => ({ requestNotificationPermissions: jest.fn() }));
jest.mock('../utils/okAgainNotification', () => ({ syncOkAgainNotification: jest.fn() }));
jest.mock('../utils/checkInRecording', () => ({ cancelCheckInFor: jest.fn() }));
jest.mock('../utils/permissionAlert', () => ({ alertPermissionOff: jest.fn() }));
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => ({ tasks: [], updateTask: jest.fn(), addTask: jest.fn() }) },
}));
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ use24HourTime: false, dayResetTime: '00:00' }) },
}));
jest.mock('../db/database', () => ({
  dbInsertMedicationLog: jest.fn(),
  dbDeleteMedicationLog: jest.fn(),
  dbUpdateMedicationLog: jest.fn(),
  dbSetSetting: jest.fn(),
  dbGetAllMedicationLogs: jest.fn(() => []),
}));

const state = () => useMedicationStore.getState();

beforeEach(() => {
  useMedicationStore.setState({
    logs: [], archived: [], registered: [], settings: {}, milestoneDismissed: [], initialized: false,
    lastAction: null, undoStack: [], redoStack: [],
  });
});

describe('recordDose and shake-to-undo', () => {
  it('files an undo that takes the dose back, and a redo that puts it back', () => {
    const log = recordDose({ name: 'Ibuprofen', amount: 200, unit: 'mg', asNeeded: true })!;
    expect(state().undoStack).toHaveLength(1);
    expect(state().lastAction?.label).toBe('Recorded Ibuprofen');

    state().undoLastAction();
    expect(state().logs).toHaveLength(0);
    expect(state().undoStack).toHaveLength(0);

    state().redoLastUndone();
    expect(state().logs.map(l => l.id)).toEqual([log.id]);
  });

  it('files nothing for a dose drained from a queue', () => {
    recordDose({ name: 'Ibuprofen', amount: 200, unit: 'mg', asNeeded: true }, { undoable: false });
    expect(state().logs).toHaveLength(1);
    expect(state().undoStack).toHaveLength(0);
  });

  it('a stale shake entry does nothing once the dose is already gone', () => {
    const log = recordDose({ name: 'Ibuprofen', amount: 200, unit: 'mg', asNeeded: true })!;
    unrecordDose(log);
    expect(() => state().undoLastAction()).not.toThrow();
    expect(state().logs).toHaveLength(0);
  });
});

describe('deleting and editing a dose and shake-to-undo', () => {
  it('deleteDose files an undo that brings the dose back, once', () => {
    const log = recordDose({ name: 'Ibuprofen', amount: 200, unit: 'mg', asNeeded: true }, { undoable: false })!;
    deleteDose(log);
    expect(state().logs).toHaveLength(0);
    expect(state().undoStack).toHaveLength(1);

    state().undoLastAction();
    expect(state().logs.map(l => l.id)).toEqual([log.id]);
    state().redoLastUndone();
    expect(state().logs).toHaveLength(0);
  });

  it('a stale delete entry does nothing once the sheet\'s own Undo restored the dose', () => {
    const log = recordDose({ name: 'Ibuprofen', amount: 200, unit: 'mg', asNeeded: true }, { undoable: false })!;
    deleteDose(log);
    restoreDose(log);
    state().undoLastAction();
    expect(state().logs).toHaveLength(1);
  });

  it('an edit files an undo that puts the old fields back', () => {
    const log = recordDose({ name: 'Ibuprofen', amount: 200, unit: 'mg', asNeeded: true }, { undoable: false })!;
    editDose(log, { amount: 400 });
    expect(state().undoStack).toHaveLength(1);
    state().undoLastAction();
    expect(state().logs[0].amount).toBe(200);
  });

  it('an edit and its undo each move the notification, under both names', () => {
    state().setStrength('Zinc', { amount: 50, unit: 'mg' });
    const log = recordDose({ name: 'Zinc', amount: 1, unit: 'capsule' }, { undoable: false })!;
    const sync = syncOkAgainNotification as jest.Mock;
    sync.mockClear();
    editDose(log, { name: 'Iron' });
    expect(sync.mock.calls.map(c => c[0])).toEqual(['Zinc', 'Iron']);
    sync.mockClear();
    state().undoLastAction();
    expect(sync.mock.calls.map(c => c[0])).toEqual(['Iron', 'Zinc']);
    expect(state().logs[0]).toMatchObject({ name: 'Zinc', strength: { amount: 50, unit: 'mg' } });
  });

  it('an edit that changes nothing files no undo', () => {
    const log = recordDose({ name: 'Zinc' }, { undoable: false })!;
    editDose(log, { name: 'Zinc' });
    expect(state().undoStack).toHaveLength(0);
  });
});

describe('confirmWithinLimit', () => {
  it('asks about a first dose that is over the whole 24-hour amount', async () => {
    useMedicationStore.setState({
      settings: { ibuprofen: { supply: null, limit: { minHours: null, maxPer24h: null, maxAmount24h: { amount: 1200, unit: 'mg' }, notify: false, since: '2026-01-01T00:00:00.000Z' } } },
    });
    (Alert.alert as jest.Mock).mockImplementationOnce((_t, _m, buttons) => buttons[0].onPress());
    await expect(confirmWithinLimit('Ibuprofen', new Date(), { amount: 1500, unit: 'mg' })).resolves.toBe(false);
    const [title, message] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Ibuprofen: more than your limit');
    expect(message).toContain('at once.');
    expect(message).not.toContain('next dose');
  });
});
