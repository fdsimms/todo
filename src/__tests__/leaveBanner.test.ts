// The pure builder only; leaveLiveActivity.ts pulls in stores that can't load
// under the node test env, so stub them the way leaveLiveActivity.test.ts does.
jest.mock('react-native', () => ({
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
  Platform: { OS: 'ios' },
}));
jest.mock('../store/useTaskStore', () => ({ useTaskStore: { subscribe: jest.fn(), getState: jest.fn() } }));
jest.mock('../store/useCalendarStore', () => ({ useCalendarStore: { subscribe: jest.fn(), getState: jest.fn() } }));
jest.mock('../store/useSettingsStore', () => ({ useSettingsStore: { subscribe: jest.fn(), getState: jest.fn() } }));
jest.mock('../store/useTravelTimeStore', () => ({
  travelOriginOfEvent: jest.fn(),
  useTravelTimeStore: { subscribe: jest.fn(), getState: jest.fn() },
}));

import { buildLeaveBanner, describeLeaveCountdown, leaveBannerKey } from '../utils/leaveBanner';
import { travelSourceId } from '../utils/travelTasks';
import type { BusyEvent } from '../utils/calendarBusy';
import type { Task } from '../types';

const NOW = new Date(2026, 7, 12, 18, 0, 0);
const at = (minutesFromNow: number) => new Date(NOW.getTime() + minutesFromNow * 60000).toISOString();

function makeEvent(): BusyEvent {
  return {
    id: 'ev-1', title: 'Dentist', start: at(90), end: at(150), allDay: false,
    calendarId: 'cal-1', location: '12 Main St', status: 'confirmed', availability: 'busy',
  };
}

function travelTaskFor(event: BusyEvent, leaveInMinutes: number): Task {
  return {
    id: `t-${event.id}`, generatedKind: 'travel', generatedSourceId: travelSourceId(event),
    reminderTime: at(leaveInMinutes), completed: false, archived: false,
  } as Task;
}

const opts = { enabled: true, dismissed: [] as string[], use24Hour: false };

describe('buildLeaveBanner', () => {
  it('appears within 30 minutes of the leave-by time, not before', () => {
    const event = makeEvent();
    expect(buildLeaveBanner([travelTaskFor(event, 31)], [event], NOW, opts)).toBeNull();
    expect(buildLeaveBanner([travelTaskFor(event, 30)], [event], NOW, opts)).not.toBeNull();
  });

  it('says what, when and how long', () => {
    const event = makeEvent();
    expect(buildLeaveBanner([travelTaskFor(event, 12)], [event], NOW, opts)).toEqual({
      key: 't-ev-1@' + new Date(at(12)).getTime(),
      taskId: 't-ev-1',
      eventTitle: 'Dentist',
      leaveByLine: 'Leave by 6:12 PM',
      countdownLine: 'In 12 min',
    });
  });

  it('stays up after the leave-by time until the event starts, then goes', () => {
    const event = makeEvent();
    expect(buildLeaveBanner([travelTaskFor(event, -10)], [event], NOW, opts)?.countdownLine).toBe('Leave now');
    const started = new Date(NOW.getTime() + 91 * 60000);
    expect(buildLeaveBanner([travelTaskFor(event, -10)], [event], started, opts)).toBeNull();
  });

  it('is off when the setting is off, and a dismissed time stays hidden', () => {
    const event = makeEvent();
    const task = travelTaskFor(event, 12);
    expect(buildLeaveBanner([task], [event], NOW, { ...opts, enabled: false })).toBeNull();
    const key = leaveBannerKey({ taskId: task.id, leaveAtMs: Date.parse(task.reminderTime!) });
    expect(buildLeaveBanner([task], [event], NOW, { ...opts, dismissed: [key] })).toBeNull();
  });

  it('comes back when the leave-by time changes', () => {
    const event = makeEvent();
    const old = leaveBannerKey({ taskId: 't-ev-1', leaveAtMs: Date.parse(at(12)) });
    expect(buildLeaveBanner([travelTaskFor(event, 20)], [event], NOW, { ...opts, dismissed: [old] })).not.toBeNull();
  });
});

describe('describeLeaveCountdown', () => {
  it('rounds up and switches to hours', () => {
    const n = NOW.getTime();
    expect(describeLeaveCountdown(n + 30_000, n)).toBe('In 1 min');
    expect(describeLeaveCountdown(n, n)).toBe('Leave now');
    expect(describeLeaveCountdown(n + 60 * 60000, n)).toBe('In 1 hr');
    expect(describeLeaveCountdown(n + 75 * 60000, n)).toBe('In 1 hr 15 min');
  });
});
