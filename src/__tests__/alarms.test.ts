import type { Alarm } from '../types';
import {
  soundOwesReroll,
  alarmMissionLine,
  alarmNativeUuid,
  alarmSubtitle,
  alarmCountdown,
  describeRepeat,
  shortRepeatLabel,
  missionGaveUpRecently,
  alarmToggleMessage,
  describeLongTimeUntil,
  describeTimeUntil,
  formatAlarmMinutes,
  describeQuickLength,
  isSpent,
  missedMissionRing,
  MISSED_MISSION_WINDOW_MS,
  nextClockTime,
  nextFireAt,
  previousFireAt,
  quickAlarmFields,
  scheduleFields,
  isSkipSpent,
  describeRingDay,
  repeatingRingOn,
  skippableRing,
  skippedRing,
  sortAlarms,
  messageOn,
  ringTitle,
} from '../utils/alarms';
import { taskAlarmUuid } from '../utils/alarmChain';

// Wed 14 Oct 2026, 10:00 local.
const NOW = new Date(2026, 9, 14, 10, 0);

function alarm(over: Partial<Alarm> = {}): Alarm {
  return {
    id: 'a1',
    label: '',
    hour: 7,
    minute: 0,
    repeatDays: [1, 2, 3, 4, 5],
    fireAt: null,
    enabled: true,
    mission: null,
    savedFocusId: null,
    quick: false,
    armedAt: new Date(2026, 9, 1).toISOString(),
    missionDoneAt: null,
    missionGaveUp: false,
    sound: null,
    soundPool: [],
    soundRolledAt: null,
    override: null, skippedOn: null, message: null,
    createdAt: new Date(2026, 9, 1).toISOString(),
    ...over,
  };
}

describe('soundOwesReroll', () => {
  const pool = ['chime', 'rise'];
  const rolled = new Date(2026, 9, 12, 12, 0).toISOString();

  it('is owed once a ring has passed since the last pick', () => {
    // Mon 12 Oct 12:00 picked, Tue 13 Oct 07:00 rang.
    expect(soundOwesReroll(alarm({ soundPool: pool, soundRolledAt: rolled }), NOW)).toBe(true);
  });

  it('is not owed before the next ring, or without a pool', () => {
    expect(soundOwesReroll(alarm({ soundPool: pool, soundRolledAt: new Date(2026, 9, 14, 8, 0).toISOString() }), NOW)).toBe(false);
    expect(soundOwesReroll(alarm({ soundPool: [], soundRolledAt: null }), NOW)).toBe(false);
  });

  it('counts from when the alarm was set if it was never picked', () => {
    expect(soundOwesReroll(alarm({ soundPool: pool, soundRolledAt: null, armedAt: new Date(2026, 9, 14, 8, 0).toISOString() }), NOW)).toBe(false);
    expect(soundOwesReroll(alarm({ soundPool: pool, soundRolledAt: null }), NOW)).toBe(true);
  });

  it('is never owed by a switched-off alarm or a one-off', () => {
    expect(soundOwesReroll(alarm({ soundPool: pool, soundRolledAt: rolled, enabled: false }), NOW)).toBe(false);
    expect(soundOwesReroll(alarm({ soundPool: pool, soundRolledAt: rolled, repeatDays: [], fireAt: new Date(2026, 9, 13, 7).toISOString() }), NOW)).toBe(false);
  });
});

const pushups = { kind: 'pushups' as const, count: 20 };

describe('nextClockTime', () => {
  it('is today when the time is still ahead, else tomorrow', () => {
    expect(nextClockTime(11, 30, NOW)).toEqual(new Date(2026, 9, 14, 11, 30));
    expect(nextClockTime(9, 0, NOW)).toEqual(new Date(2026, 9, 15, 9, 0));
    expect(nextClockTime(10, 0, NOW)).toEqual(new Date(2026, 9, 15, 10, 0));
  });

  it('is the next calendar day when 24 hours on would skip one (the night before spring-forward)', () => {
    // 23:30 on Saturday Mar 7 2026, asking for 07:00. Sunday is 23 hours long in
    // a US-style DST zone, so 24 hours later is already Monday. Visible in
    // `npm run test:tz`'s Newfoundland run; in a zone without DST it holds trivially.
    expect(nextClockTime(7, 0, new Date(2026, 2, 7, 23, 30))).toEqual(new Date(2026, 2, 8, 7, 0));
  });
});

describe('nextFireAt', () => {
  it('finds the next repeat day', () => {
    // Weekdays at 7: today's has passed, so Thursday.
    expect(nextFireAt(alarm(), NOW)).toEqual(new Date(2026, 9, 15, 7, 0));
    // Weekends at 7 from a Wednesday: Saturday.
    expect(nextFireAt(alarm({ repeatDays: [0, 6] }), NOW)).toEqual(new Date(2026, 9, 17, 7, 0));
  });

  it('rings later today when the time is still ahead', () => {
    expect(nextFireAt(alarm({ hour: 22 }), NOW)).toEqual(new Date(2026, 9, 14, 22, 0));
  });

  it('wraps a whole week for a single day already past today', () => {
    expect(nextFireAt(alarm({ repeatDays: [3] }), NOW)).toEqual(new Date(2026, 9, 21, 7, 0));
  });

  it('reads a one-off from its instant, and a spent one as none', () => {
    const at = new Date(2026, 9, 14, 10, 30);
    expect(nextFireAt(alarm({ repeatDays: [], fireAt: at.toISOString() }), NOW)).toEqual(at);
    expect(nextFireAt(alarm({ repeatDays: [], fireAt: new Date(2026, 9, 14, 9).toISOString() }), NOW)).toBeNull();
  });
});

describe('previousFireAt and isSpent', () => {
  it('finds the last ring of a repeating alarm', () => {
    expect(previousFireAt(alarm(), NOW)).toEqual(new Date(2026, 9, 14, 7, 0));
    expect(previousFireAt(alarm({ repeatDays: [0, 6] }), NOW)).toEqual(new Date(2026, 9, 11, 7, 0));
  });

  it('marks a passed one-off spent and never a repeating alarm', () => {
    const past = alarm({ repeatDays: [], fireAt: new Date(2026, 9, 14, 9).toISOString() });
    expect(isSpent(past, NOW)).toBe(true);
    expect(previousFireAt(past, NOW)).toEqual(new Date(2026, 9, 14, 9));
    expect(isSpent(alarm(), NOW)).toBe(false);
  });
});

describe('missedMissionRing', () => {
  it('owes the mission for a ring this morning that nobody finished', () => {
    expect(missedMissionRing(alarm({ mission: pushups }), NOW)).toEqual(new Date(2026, 9, 14, 7, 0));
  });

  it('owes nothing once the mission was done after that ring', () => {
    const done = alarm({ mission: pushups, missionDoneAt: new Date(2026, 9, 14, 7, 5).toISOString() });
    expect(missedMissionRing(done, NOW)).toBeNull();
  });

  it('owes nothing for a ring from before the alarm was set', () => {
    const fresh = alarm({ mission: pushups, armedAt: new Date(2026, 9, 14, 8).toISOString() });
    expect(missedMissionRing(fresh, NOW)).toBeNull();
  });

  it('owes nothing for a ring too long ago, a switched-off alarm, or one with no mission', () => {
    const later = new Date(new Date(2026, 9, 14, 7).getTime() + MISSED_MISSION_WINDOW_MS + 60_000);
    expect(missedMissionRing(alarm({ mission: pushups }), later)).toBeNull();
    expect(missedMissionRing(alarm({ mission: pushups, enabled: false }), NOW)).toBeNull();
    expect(missedMissionRing(alarm(), NOW)).toBeNull();
  });

  it('owes the mission for a quick alarm that has rung', () => {
    const nap = alarm({ mission: pushups, repeatDays: [], quick: true, fireAt: new Date(2026, 9, 14, 9, 30).toISOString() });
    expect(missedMissionRing(nap, NOW)).toEqual(new Date(2026, 9, 14, 9, 30));
  });
});

describe('shortRepeatLabel', () => {
  it('says Daily for every day and otherwise matches describeRepeat', () => {
    expect(shortRepeatLabel([0, 1, 2, 3, 4, 5, 6])).toBe('Daily');
    expect(shortRepeatLabel([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(shortRepeatLabel([0, 6])).toBe('Weekends');
    expect(shortRepeatLabel([])).toBe('Once');
    expect(shortRepeatLabel([1, 3, 5])).toBe('Mon, Wed, Fri');
  });
});

describe('missionGaveUpRecently', () => {
  const now = new Date(2026, 9, 26, 9, 0);
  it('is true only for a give up inside the last day', () => {
    const hourAgo = new Date(now.getTime() - 3600 * 1000).toISOString();
    const twoDays = new Date(now.getTime() - 48 * 3600 * 1000).toISOString();
    expect(missionGaveUpRecently({ missionGaveUp: true, missionDoneAt: hourAgo }, now)).toBe(true);
    expect(missionGaveUpRecently({ missionGaveUp: true, missionDoneAt: twoDays }, now)).toBe(false);
    expect(missionGaveUpRecently({ missionGaveUp: false, missionDoneAt: hourAgo }, now)).toBe(false);
    expect(missionGaveUpRecently({ missionGaveUp: true, missionDoneAt: null }, now)).toBe(false);
  });
});

describe('describeRepeat', () => {
  it('names the common sets', () => {
    expect(describeRepeat([])).toBe('Once');
    expect(describeRepeat([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(describeRepeat([5, 1, 2, 3, 4])).toBe('Weekdays');
    expect(describeRepeat([6, 0])).toBe('Weekends');
  });

  it('lists the rest in week order', () => {
    expect(describeRepeat([5, 1, 3])).toBe('Mon, Wed, Fri');
    expect(describeRepeat([0, 3])).toBe('Sun, Wed');
    expect(describeRepeat([0, 3], 1)).toBe('Wed, Sun');
  });
});

describe('describing time', () => {
  it('formats minutes and the wait', () => {
    expect(formatAlarmMinutes(30)).toBe('30 min');
    expect(formatAlarmMinutes(60)).toBe('1 hr');
    expect(formatAlarmMinutes(90)).toBe('1.5 hr');
    expect(describeTimeUntil(new Date(NOW.getTime() + 28 * 60_000), NOW)).toBe('in 28 min');
    expect(describeTimeUntil(new Date(NOW.getTime() + 125 * 60_000), NOW)).toBe('in 2 hr 5 min');
    expect(describeTimeUntil(new Date(NOW.getTime() + 120 * 60_000), NOW)).toBe('in 2 hr');
  });

  it('spells out a wait of days, and says it for the toast after a switch', () => {
    expect(describeLongTimeUntil(new Date(NOW.getTime() + 28 * 60_000), NOW)).toBe('in 28 min');
    expect(describeLongTimeUntil(new Date(NOW.getTime() + 24 * 3_600_000), NOW)).toBe('in 1 day');
    expect(describeLongTimeUntil(new Date(NOW.getTime() + 53 * 3_600_000), NOW)).toBe('in 2 days 5 hr');
    const nap = alarm({ repeatDays: [], fireAt: new Date(NOW.getTime() + 28 * 60_000).toISOString() });
    expect(alarmToggleMessage(nap, NOW)).toBe('Alarm rings in 28 min');
    expect(alarmToggleMessage({ ...nap, enabled: false }, NOW)).toBe('Alarm off');
    expect(alarmToggleMessage(alarm({ repeatDays: [1, 2, 3, 4, 5], hour: 8, minute: 0 }), new Date(2026, 9, 16, 22, 0))).toBe('Alarm rings in 2 days 10 hr');
    expect(alarmToggleMessage(alarm({ repeatDays: [3], hour: 8, minute: 0, skippedOn: '2026-10-21' }), NOW)).toBe('Alarm on');
  });

  it('builds the row subtitle', () => {
    expect(alarmSubtitle(alarm({ label: 'Wake up' }), NOW)).toBe('Wake up, Weekdays');
    const nap = alarm({ label: 'Nap', repeatDays: [], fireAt: new Date(NOW.getTime() + 28 * 60_000).toISOString() });
    expect(alarmSubtitle(nap, NOW)).toBe('Nap, Once');
    expect(alarmCountdown(nap, NOW)).toBe('in 28 min');
    expect(alarmCountdown({ ...nap, enabled: false }, NOW)).toBeNull();
    expect(alarmCountdown(alarm({ repeatDays: [0, 1, 2, 3, 4, 5, 6] }), NOW)).toMatch(/^in /);
    expect(alarmSubtitle({ ...nap, fireAt: new Date(2026, 9, 14, 9).toISOString() }, NOW)).toBe('Nap, Rang');
  });
});

describe('scheduleFields and quickAlarmFields', () => {
  it('gives a one-off the next instant of its time, and a repeating alarm none', () => {
    expect(scheduleFields(7, 30, [], NOW).fireAt).toBe(new Date(2026, 9, 15, 7, 30).toISOString());
    expect(scheduleFields(7, 30, [3, 1, 1], NOW)).toEqual({ hour: 7, minute: 30, repeatDays: [1, 3], fireAt: null });
  });

  it('sets a quick alarm to the minute', () => {
    const now = new Date(2026, 9, 14, 14, 15, 40);
    expect(quickAlarmFields(30, now)).toEqual({
      hour: 14, minute: 45, repeatDays: [], fireAt: new Date(2026, 9, 14, 14, 45).toISOString(), quick: true,
    });
  });
});

describe('describeQuickLength', () => {
  it('says a length the way a person would', () => {
    expect(describeQuickLength(40)).toBe('40 min');
    expect(describeQuickLength(60)).toBe('1 hr');
    expect(describeQuickLength(100)).toBe('1 hr 40 min');
    expect(describeQuickLength(90)).toBe('1 hr 30 min');
  });
});

describe('sortAlarms', () => {
  it('puts the next to ring first and the switched off last', () => {
    const soon = alarm({ id: 'soon', repeatDays: [], fireAt: new Date(2026, 9, 14, 10, 30).toISOString() });
    const morning = alarm({ id: 'morning' });
    const off = alarm({ id: 'off', hour: 5, enabled: false });
    expect(sortAlarms([off, morning, soon], NOW).map(a => a.id)).toEqual(['soon', 'morning', 'off']);
  });
});

describe('alarmNativeUuid', () => {
  it('is a UUID that never collides with a task ring', () => {
    expect(alarmNativeUuid('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(alarmNativeUuid('x')).not.toBe(taskAlarmUuid('x'));
  });
});

describe('alarmMissionLine', () => {
  it('names the mission, and a give-up for a day after', () => {
    expect(alarmMissionLine(alarm(), NOW)).toBeNull();
    expect(alarmMissionLine(alarm({ mission: pushups }), NOW)).toBe('20 pushups');
    const gaveUp = alarm({ mission: pushups, missionGaveUp: true, missionDoneAt: new Date(2026, 9, 14, 7, 5).toISOString() });
    expect(alarmMissionLine(gaveUp, NOW)).toBe('20 pushups (gave up)');
    expect(alarmMissionLine(gaveUp, new Date(2026, 9, 15, 8))).toBe('20 pushups');
  });
});

describe('skip next', () => {
  // Wed 14 Oct 2026. The 7:00 weekday alarm has rung; an 18:00 one hasn't.
  const evening = (over: Partial<Alarm> = {}) => alarm({ hour: 18, ...over });

  it('offers the next ring, today\'s while it is ahead, and nothing for an alarm it cannot skip', () => {
    expect(skippableRing(evening(), NOW)).toEqual(new Date(2026, 9, 14, 18, 0));
    expect(skippableRing(alarm(), NOW)).toEqual(new Date(2026, 9, 15, 7, 0));
    expect(skippableRing(evening({ repeatDays: [1, 5] }), NOW)).toEqual(new Date(2026, 9, 16, 18, 0));
    expect(skippableRing(evening({ repeatDays: [3] }), new Date(2026, 9, 14, 19))).toEqual(new Date(2026, 9, 21, 18, 0));
    expect(skippableRing(evening({ enabled: false }), NOW)).toBeNull();
    expect(skippableRing(evening({ repeatDays: [] , fireAt: new Date(2026, 9, 14, 18).toISOString() }), NOW)).toBeNull();
    expect(skippableRing(evening({ skippedOn: '2026-10-14' }), NOW)).toBeNull();
  });

  it('offers the ring after a skipped one that has already passed', () => {
    const rung = evening({ skippedOn: '2026-10-14' });
    expect(skippableRing(rung, new Date(2026, 9, 14, 19))).toEqual(new Date(2026, 9, 15, 18, 0));
  });

  it('names the day a ring falls on', () => {
    expect(describeRingDay(new Date(2026, 9, 14, 18), NOW)).toBe('today');
    expect(describeRingDay(new Date(2026, 9, 15, 7), NOW)).toBe('tomorrow');
    expect(describeRingDay(new Date(2026, 9, 19, 7), NOW)).toBe('Mon');
  });

  it('leaves the skipped day out of every question about its rings, and no other day', () => {
    const skipping = evening({ skippedOn: '2026-10-14' });
    expect(repeatingRingOn(skipping, new Date(2026, 9, 14))).toBeNull();
    expect(repeatingRingOn(skipping, new Date(2026, 9, 15))).toEqual(new Date(2026, 9, 15, 18, 0));
    expect(nextFireAt(skipping, NOW)).toEqual(new Date(2026, 9, 15, 18, 0));
    expect(previousFireAt(skipping, new Date(2026, 9, 14, 20))).toEqual(new Date(2026, 9, 13, 18, 0));
    expect(missedMissionRing(skipping, new Date(2026, 9, 14, 18, 5))).toBeNull();
  });

  it('skips the one-night time too, since the day has no ring', () => {
    const moved = evening({ skippedOn: '2026-10-14', override: { date: '2026-10-14', hour: 19, minute: 0 } });
    expect(repeatingRingOn(moved, new Date(2026, 9, 14))).toBeNull();
  });

  it('says it is skipping only on a day it would have rung, and a skip is spent when its day is over', () => {
    expect(skippedRing(evening({ skippedOn: '2026-10-14' }), NOW)).toEqual(new Date(2026, 9, 14, 18, 0));
    expect(skippedRing(evening({ skippedOn: '2026-10-15' }), NOW)).toEqual(new Date(2026, 9, 15, 18, 0));
    expect(skippedRing(evening({ skippedOn: '2026-10-13' }), NOW)).toBeNull();
    expect(skippedRing(evening({ skippedOn: '2026-10-14' }), new Date(2026, 9, 14, 19))).toBeNull();
    expect(skippedRing(evening({ skippedOn: '2026-10-14', enabled: false }), NOW)).toBeNull();
    expect(isSkipSpent('2026-10-14', new Date(2026, 9, 14, 23, 59))).toBe(false);
    expect(isSkipSpent('2026-10-14', new Date(2026, 9, 15, 0, 0))).toBe(true);
  });
});

describe('ringTitle', () => {
  const at = new Date(2026, 9, 15, 7);

  it('is the message on the day it is for, and the name otherwise', () => {
    const a = alarm({ label: 'Wake up', message: { text: 'Dentist', detail: '9:00 AM', date: '2026-10-15' } });
    expect(ringTitle(a, at)).toBe('9:00 AM Dentist');
    expect(ringTitle(a, new Date(2026, 9, 16, 7))).toBe('Wake up');
    expect(messageOn(a, new Date(2026, 9, 16, 7))).toBeNull();
  });
});
