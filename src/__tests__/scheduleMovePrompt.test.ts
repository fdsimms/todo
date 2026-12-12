import { Alert } from 'react-native';
import type { Task } from '../types';

jest.mock('react-native', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00', weekStartsOn: 0 }) },
}));
const mockTap = jest.fn();
jest.mock('../utils/haptics', () => ({ haptics: { tap: (...args: unknown[]) => mockTap(...args) } }));
const mockBulkSetWhen = jest.fn();
let mockStoreTasks: Task[] = [];
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => ({ tasks: mockStoreTasks, bulkSetWhen: mockBulkSetWhen }) },
}));

import { confirmBulkSetWhen, confirmScheduleMove, confirmSegmentScope } from '../utils/scheduleMovePrompt';

const at = (d: number) => new Date(2026, 5, d, 12, 0, 0, 0);
const task = (over: Partial<Task> = {}): Task => ({
  id: 't',
  title: 'Walk',
  dueDate: at(10).toISOString(),
  recurrenceType: 'daily',
  recurrenceInterval: 1,
  recurrenceDays: [],
  recurrenceMonthDay: null,
  recurrenceWeekOrdinal: null,
  recurrenceAnchorDay: null,
  recurrenceAnchorDate: null,
  recurrenceFromCompletion: false,
  recurrenceEndDate: null,
  recurrenceCount: null,
  seriesId: null,
  ...over,
} as Task);

const buttons = () =>
  (Alert.alert as jest.Mock).mock.calls[0][2] as { text: string; onPress?: () => void }[];

beforeEach(() => {
  jest.clearAllMocks();
  mockStoreTasks = [];
});

describe('confirmScheduleMove', () => {
  it('goes straight through, keeping the schedule, when nothing is a pull', () => {
    const proceed = jest.fn();
    confirmScheduleMove([task()], at(12), proceed);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(proceed).toHaveBeenCalledWith(false);
  });

  it('tells an open picker about Cancel so it can unlock', () => {
    const proceed = jest.fn();
    const onCancel = jest.fn();
    confirmScheduleMove([task()], at(9), proceed, onCancel);
    buttons()[2].onPress!();
    expect(proceed).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('puts both next dates on the buttons for one task', () => {
    const proceed = jest.fn();
    confirmScheduleMove([task()], at(9), proceed);
    expect(buttons().map(b => b.text)).toEqual(['Next on Thu, Jun 11', 'Next on Wed, Jun 10', 'Cancel']);
    buttons()[1].onPress!();
    expect(proceed).toHaveBeenCalledWith(true);
  });

  it('does nothing on Cancel', () => {
    const proceed = jest.fn();
    confirmScheduleMove([task()], at(9), proceed);
    buttons()[2].onPress?.();
    expect(proceed).not.toHaveBeenCalled();
  });

  it('asks once for several', () => {
    const proceed = jest.fn();
    confirmScheduleMove([task({ id: 'a' }), task({ id: 'b' }), task({ id: 'c', recurrenceType: 'none' })], at(9), proceed);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect((Alert.alert as jest.Mock).mock.calls[0][1]).toBe('2 of these repeat. Keep their schedules as they are, or count each one from Tue, Jun 9?');
    buttons()[0].onPress!();
    expect(proceed).toHaveBeenCalledWith(false);
  });
});

describe('confirmSegmentScope', () => {
  it('goes straight through when the time of day is unchanged', () => {
    const proceed = jest.fn();
    confirmSegmentScope([task({ timeSegments: ['morning'] })], ['morning'], proceed);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(proceed).toHaveBeenCalledWith('series');
  });

  it('goes straight through for a task that does not repeat', () => {
    const proceed = jest.fn();
    confirmSegmentScope([task({ recurrenceType: 'none', timeSegments: [] })], ['evening'], proceed);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(proceed).toHaveBeenCalledWith('series');
  });

  it('asks for a repeating task whose time of day changes', () => {
    const proceed = jest.fn();
    confirmSegmentScope([task({ timeSegments: ['morning'] })], ['evening'], proceed);
    expect(buttons().map(b => b.text)).toEqual(['This task', 'This and future tasks', 'Cancel']);
    buttons()[0].onPress!();
    expect(proceed).toHaveBeenCalledWith('occurrence');
  });

  it('says "these tasks" when several repeating tasks change', () => {
    const proceed = jest.fn();
    confirmSegmentScope([task({ id: 'a', timeSegments: [] }), task({ id: 'b', timeSegments: [] })], ['evening'], proceed);
    expect(buttons().map(b => b.text)).toEqual(['These tasks', 'These and future tasks', 'Cancel']);
  });

  it('does nothing on Cancel', () => {
    const proceed = jest.fn();
    confirmSegmentScope([task({ timeSegments: [] })], ['evening'], proceed);
    buttons()[2].onPress?.();
    expect(proceed).not.toHaveBeenCalled();
  });
});

describe('confirmBulkSetWhen', () => {
  it('passes the answer through to bulkSetWhen and then finishes', () => {
    mockStoreTasks = [task({ id: 'a' })];
    const done = jest.fn();
    confirmBulkSetWhen(['a'], at(9), [], done);
    buttons()[1].onPress!();
    expect(mockBulkSetWhen).toHaveBeenCalledWith(['a'], at(9), [], { restartSchedules: true, scope: 'series' });
    expect(done).toHaveBeenCalled();
    expect(mockTap).toHaveBeenCalledTimes(1);
  });

  it('does not ask about the time of day when only a day was picked', () => {
    mockStoreTasks = [task({ id: 'a', timeSegments: ['morning'] }), task({ id: 'b', timeSegments: ['evening'] })];
    const done = jest.fn();
    confirmBulkSetWhen(['a', 'b'], at(12), null, done);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(mockBulkSetWhen).toHaveBeenCalledWith(['a', 'b'], at(12), null, { restartSchedules: false });
    expect(done).toHaveBeenCalled();
  });

  it('leaves the selection alone on Cancel', () => {
    mockStoreTasks = [task({ id: 'a' })];
    const done = jest.fn();
    confirmBulkSetWhen(['a'], at(9), [], done);
    buttons()[2].onPress?.();
    expect(mockBulkSetWhen).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(mockTap).not.toHaveBeenCalled();
  });
});
