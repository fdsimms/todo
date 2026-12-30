import type { Alarm } from '../types';

let mockDemo = false;
jest.mock('../utils/demoState', () => ({ isDemoModeActive: () => mockDemo }));
jest.mock('todo-alarmkit-bridge', () => ({
  armNativeMissionBackups: jest.fn().mockResolvedValue(true),
  disarmNativeMissionBackups: jest.fn().mockResolvedValue(true),
  isAlarmKitAvailable: jest.fn(() => true),
  requestAlarmAuthorization: jest.fn().mockResolvedValue('authorized'),
  cancelNativeAlarm: jest.fn().mockResolvedValue(true),
  completeNativeMission: jest.fn().mockResolvedValue(true),
  scheduleNativeAlarm: jest.fn().mockResolvedValue(true),
  scheduleWeeklyNativeAlarm: jest.fn().mockResolvedValue(true),
}));
const mockSoundFile = jest.fn(async (sound: string | null) => (sound === 'chime' ? 'dundundun-chime.caf' : null));
jest.mock('../utils/alarmSoundDevice', () => ({
  soundFileForAlarm: (sound: string | null) => mockSoundFile(sound),
}));

import {
  armNativeMissionBackups,
  cancelNativeAlarm,
  completeNativeMission,
  disarmNativeMissionBackups,
  scheduleNativeAlarm,
  scheduleWeeklyNativeAlarm,
} from 'todo-alarmkit-bridge';
import { armAlarmMissionBackups, removeAlarmFromDevice, syncAlarmToDevice } from '../utils/alarmSchedule';
import { alarmNativeUuid } from '../utils/alarms';

const NOW = new Date(2026, 9, 14, 10, 0);

function alarm(over: Partial<Alarm> = {}): Alarm {
  return {
    id: 'a1', label: 'Wake up', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], fireAt: null, enabled: true,
    mission: { kind: 'pushups', count: 20 }, savedFocusId: null, quick: false, armedAt: NOW.toISOString(), missionDoneAt: null,
    missionGaveUp: false, sound: null, soundPool: [], soundRolledAt: null, override: null, skippedOn: null,
    message: null,
    createdAt: NOW.toISOString(), ...over,
  };
}

beforeEach(() => {
  mockDemo = false;
  jest.clearAllMocks();
});

describe('syncAlarmToDevice', () => {
  it('schedules a repeating alarm weekly, carrying its mission', async () => {
    expect(await syncAlarmToDevice(alarm(), NOW)).toBe(true);
    expect(cancelNativeAlarm).toHaveBeenCalledWith(alarmNativeUuid('a1'));
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 4, 5], 'Wake up',
      { key: 'alarm:a1', kind: 'pushups', count: 20, title: 'Wake up', buttonLabel: 'Pushups' },
      null,
    );
  });

  it('schedules a one-off at its instant', async () => {
    const at = new Date(2026, 9, 14, 10, 30);
    await syncAlarmToDevice(alarm({ repeatDays: [], fireAt: at.toISOString(), mission: null, label: '' }), NOW);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(alarmNativeUuid('a1'), at, 'Alarm', null, null);
  });

  it('rings with its sound once the file is installed', async () => {
    await syncAlarmToDevice(alarm({ sound: 'chime' }), NOW);
    expect(mockSoundFile).toHaveBeenCalledWith('chime');
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 4, 5], 'Wake up', expect.anything(), 'dundundun-chime.caf');
  });

  it('rings with the default when the sound can’t be had', async () => {
    await syncAlarmToDevice(alarm({ sound: 'custom:gone' }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 4, 5], 'Wake up', expect.anything(), null);
  });

  it('only cancels an alarm that is off or spent', async () => {
    await syncAlarmToDevice(alarm({ enabled: false }), NOW);
    await syncAlarmToDevice(alarm({ repeatDays: [], fireAt: new Date(2026, 9, 14, 9).toISOString() }), NOW);
    expect(cancelNativeAlarm).toHaveBeenCalledWith(alarmNativeUuid('a1'));
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
    expect(scheduleWeeklyNativeAlarm).not.toHaveBeenCalled();
  });

  it('rings one morning at its override, leaving that weekday out of the weekly and covering it next week', async () => {
    // Mon 26 Oct at 6:30 instead of 7:00.
    await syncAlarmToDevice(alarm({ override: { date: '2026-10-26', hour: 6, minute: 30 } }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [2, 3, 4, 5], 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:override'), new Date(2026, 9, 26, 6, 30), 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:fallback'), new Date(2026, 10, 2, 7, 0), 'Wake up', expect.anything(), null);
  });

  it('goes back to the plain weekly once the override’s day is over', async () => {
    await syncAlarmToDevice(alarm({ override: { date: '2026-10-12', hour: 6, minute: 30 } }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 4, 5], 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
    expect(cancelNativeAlarm).toHaveBeenCalledWith(alarmNativeUuid('a1:override'));
    expect(cancelNativeAlarm).toHaveBeenCalledWith(alarmNativeUuid('a1:fallback'));
  });

  it('leaves a skipped weekday out of the weekly and covers it a week later', async () => {
    // Wed 14 Oct skipped: Mon, Tue, Thu, Fri weekly, and Wed 21 Oct at the usual time.
    await syncAlarmToDevice(alarm({ hour: 18, skippedOn: '2026-10-14' }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 18, 0, [1, 2, 4, 5], 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).toHaveBeenCalledTimes(1);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:skip-fallback'), new Date(2026, 9, 21, 18, 0), 'Wake up', expect.anything(), null);
  });

  it('handles a skipped day and a different day’s override together', async () => {
    await syncAlarmToDevice(alarm({
      hour: 18, skippedOn: '2026-10-14', override: { date: '2026-10-15', hour: 6, minute: 30 },
    }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 18, 0, [1, 2, 5], 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:override'), new Date(2026, 9, 15, 6, 30), 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:fallback'), new Date(2026, 9, 22, 18, 0), 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:skip-fallback'), new Date(2026, 9, 21, 18, 0), 'Wake up', expect.anything(), null);
  });

  it('rings nothing of its own when the override day is the skipped one', async () => {
    await syncAlarmToDevice(alarm({
      hour: 18, skippedOn: '2026-10-14', override: { date: '2026-10-14', hour: 19, minute: 0 },
    }), NOW);
    expect(scheduleNativeAlarm).toHaveBeenCalledTimes(1);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:fallback'), new Date(2026, 9, 21, 18, 0), 'Wake up', expect.anything(), null);
  });

  it('goes back to the plain weekly once the skipped day is over', async () => {
    await syncAlarmToDevice(alarm({ skippedOn: '2026-10-12' }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 4, 5], 'Wake up', expect.anything(), null);
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
  });

  it('does nothing on the device in demo mode', async () => {
    mockDemo = true;
    expect(await syncAlarmToDevice(alarm(), NOW)).toBe(false);
    await removeAlarmFromDevice('a1');
    expect(cancelNativeAlarm).not.toHaveBeenCalled();
    expect(completeNativeMission).not.toHaveBeenCalled();
    expect(armNativeMissionBackups).not.toHaveBeenCalled();
    expect(disarmNativeMissionBackups).not.toHaveBeenCalled();
  });
});

describe('armAlarmMissionBackups', () => {
  const PUSHUPS = { key: 'alarm:a1', kind: 'pushups', count: 20, title: 'Wake up', buttonLabel: 'Pushups' };

  it('lays the backup rings after the next ring when the alarm is synced', async () => {
    // Wednesday 10:00: the next weekday ring is Thursday at 7:00.
    await syncAlarmToDevice(alarm({ sound: 'chime' }), NOW);
    expect(armNativeMissionBackups).toHaveBeenCalledWith(
      PUSHUPS, new Date(2026, 9, 15, 7, 0), alarmNativeUuid('a1'), 'dundundun-chime.caf');
    expect(disarmNativeMissionBackups).not.toHaveBeenCalled();
  });

  it('follows a one-off ring', async () => {
    const at = new Date(2026, 9, 14, 10, 30);
    await armAlarmMissionBackups(alarm({ repeatDays: [], fireAt: at.toISOString() }), NOW);
    expect(armNativeMissionBackups).toHaveBeenCalledWith(PUSHUPS, at, alarmNativeUuid('a1'), null);
  });

  it('names the override’s own ring when that is the next one', async () => {
    await armAlarmMissionBackups(alarm({ override: { date: '2026-10-15', hour: 6, minute: 30 } }), NOW);
    expect(armNativeMissionBackups).toHaveBeenCalledWith(
      PUSHUPS, new Date(2026, 9, 15, 6, 30), alarmNativeUuid('a1:override'), null);
  });

  it('names the stand-in a week after a skipped day when that is the next ring', async () => {
    // Wednesdays only, today's skipped: next is Wed 21 Oct, rung by the stand-in.
    await armAlarmMissionBackups(alarm({ hour: 18, repeatDays: [3], skippedOn: '2026-10-14' }), NOW);
    expect(armNativeMissionBackups).toHaveBeenCalledWith(
      PUSHUPS, new Date(2026, 9, 21, 18, 0), alarmNativeUuid('a1:skip-fallback'), null);
  });

  it('takes them away from an alarm that is off, spent or has no mission', async () => {
    await armAlarmMissionBackups(alarm({ enabled: false }), NOW);
    await armAlarmMissionBackups(alarm({ repeatDays: [], fireAt: new Date(2026, 9, 14, 9).toISOString() }), NOW);
    await armAlarmMissionBackups(alarm({ mission: null }), NOW);
    expect(armNativeMissionBackups).not.toHaveBeenCalled();
    expect(disarmNativeMissionBackups).toHaveBeenCalledTimes(3);
    expect(disarmNativeMissionBackups).toHaveBeenCalledWith('alarm:a1');
  });

  it('lays none for an alarm that only offers a focus session', async () => {
    await armAlarmMissionBackups(alarm({ mission: null, savedFocusId: 'f1' }), NOW);
    expect(armNativeMissionBackups).not.toHaveBeenCalled();
    expect(disarmNativeMissionBackups).toHaveBeenCalledWith('alarm:a1');
  });
});

describe('removeAlarmFromDevice', () => {
  it('cancels the alarm and ends any mission it left owed', async () => {
    await removeAlarmFromDevice('a1');
    expect(cancelNativeAlarm).toHaveBeenCalledWith(alarmNativeUuid('a1'));
    expect(completeNativeMission).toHaveBeenCalledWith('alarm:a1');
    expect(disarmNativeMissionBackups).toHaveBeenCalledWith('alarm:a1');
  });
});

describe('an alarm with a message', () => {
  const thursday = { text: 'Dentist', detail: '9:00 AM', date: '2026-10-15' };

  it('says it on the one day it is for, and rings the other days as usual', async () => {
    await syncAlarmToDevice(alarm({ mission: null, message: thursday }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 5], 'Wake up', null, null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:message'), new Date(2026, 9, 15, 7), '9:00 AM Dentist', null, null);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:message-fallback'), new Date(2026, 9, 22, 7), 'Wake up', null, null);
  });

  it('says it on a one-night time without a second ring', async () => {
    const override = { date: '2026-10-15', hour: 6, minute: 0 };
    await syncAlarmToDevice(alarm({ mission: null, message: thursday, override }), NOW);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1:override'), new Date(2026, 9, 15, 6), '9:00 AM Dentist', null, null);
    expect(scheduleNativeAlarm).not.toHaveBeenCalledWith(
      alarmNativeUuid('a1:message'), expect.anything(), expect.anything(), expect.anything(), null);
  });

  it('keeps one for every ring on the weekly schedule', async () => {
    await syncAlarmToDevice(alarm({ mission: null, message: { text: 'Stretch', detail: null, date: null } }), NOW);
    expect(scheduleWeeklyNativeAlarm).toHaveBeenCalledWith(
      alarmNativeUuid('a1'), 7, 0, [1, 2, 3, 4, 5], 'Stretch', null, null);
  });
});
