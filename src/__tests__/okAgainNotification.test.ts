import { useMedicationStore } from '../store/useMedicationStore';
import { syncAllOkAgainNotifications } from '../utils/okAgainNotification';
import { cancelMedicationOkAgain, cancelMedicationOkAgainExcept, scheduleMedicationOkAgain } from '../utils/notifications';
import type { MedicationLog } from '../types';
import type { MedicationLimit } from '../utils/medicationSettings';

jest.mock('../db/database', () => ({}));
jest.mock('../utils/notifications', () => ({
  scheduleMedicationOkAgain: jest.fn(() => Promise.resolve()),
  cancelMedicationOkAgain: jest.fn(() => Promise.resolve()),
  cancelMedicationOkAgainExcept: jest.fn(() => Promise.resolve()),
}));

const now = new Date(2026, 2, 10, 12);
const limit = (notify: boolean): MedicationLimit => ({ minHours: 6, maxPer24h: null, notify, since: new Date(2026, 0, 1).toISOString() });
const dose = (name: string, at: Date): MedicationLog => ({
  id: name, name, takenAt: at.toISOString(), dayKey: '2026-03-10', amount: null, unit: null, asNeeded: true, taskId: null, note: null,
});

beforeEach(() => jest.clearAllMocks());

describe('syncAllOkAgainNotifications', () => {
  it('aims each notifying medication at its doses now, and drops the rest', () => {
    useMedicationStore.setState({
      initialized: true,
      registered: ['Zinc'],
      logs: [dose('Ibuprofen', new Date(2026, 2, 10, 10)), dose('Aspirin', new Date(2026, 2, 10, 10))],
      settings: {
        ibuprofen: { limit: limit(true), supply: null },
        zinc: { limit: limit(true), supply: null },
        aspirin: { limit: limit(false), supply: null },
      },
    });
    syncAllOkAgainNotifications(now);
    expect((scheduleMedicationOkAgain as jest.Mock).mock.calls).toEqual([['ibuprofen', 'Ibuprofen', new Date(2026, 2, 10, 16)]]);
    expect(cancelMedicationOkAgain).toHaveBeenCalledWith('zinc');
    expect(cancelMedicationOkAgainExcept).toHaveBeenCalledWith(new Set(['ibuprofen', 'zinc']));
  });

  it('touches nothing before the medications are loaded', () => {
    useMedicationStore.setState({ initialized: false, logs: [], settings: {} });
    syncAllOkAgainNotifications(now);
    expect(cancelMedicationOkAgainExcept).not.toHaveBeenCalled();
  });
});
