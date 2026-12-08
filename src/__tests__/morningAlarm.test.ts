import type { Alarm } from '../types';
import {
  NEXT_ALARM_LINK,
  alarmDetails,
  isOverrideSpent,
  morningAlarmFor,
  morningChipLabel,
  morningFacts,
  morningDate,
  overrideAt,
  overrideFor,
  ringOn,
} from '../utils/morningAlarm';
import { nextFireAt } from '../utils/alarms';
import { parseAlarmOverride } from '../utils/alarmOverride';

// Sun 25 Oct 2026, 9:00 PM local.
const SUNDAY_NIGHT = new Date(2026, 9, 25, 21, 0);

function alarm(over: Partial<Alarm> = {}): Alarm {
  return {
    id: 'wake', label: 'Wake up', hour: 7, minute: 0, repeatDays: [1, 2, 3, 4, 5], fireAt: null, enabled: true,
    mission: null, savedFocusId: null, quick: false, armedAt: new Date(2026, 9, 1).toISOString(), missionDoneAt: null, missionGaveUp: false,
    sound: null, soundPool: [], soundRolledAt: null, override: null, skippedOn: null, createdAt: new Date(2026, 9, 1).toISOString(), ...over,
  };
}

const clock = (at: Date) => `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;

describe('morningDate', () => {
  it('is the calendar date after the logical today', () => {
    expect(morningDate(SUNDAY_NIGHT)).toEqual(new Date(2026, 9, 26));
  });

  it('still asks about Monday in the small hours before the day starts', () => {
    // 1 AM Monday with a 4 AM reset is still Sunday's logical day.
    expect(morningDate(new Date(2026, 9, 26, 1, 0), '04:00')).toEqual(new Date(2026, 9, 26));
  });
});

describe('morningAlarmFor', () => {
  it('finds the first switched-on alarm that rings that morning', () => {
    const gym = alarm({ id: 'gym', hour: 6, minute: 15, repeatDays: [1, 3] });
    const off = alarm({ id: 'off', hour: 5, minute: 0, enabled: false });
    const m = morningAlarmFor(NEXT_ALARM_LINK, [alarm(), gym, off], SUNDAY_NIGHT);
    expect(m.ring?.alarm.id).toBe('gym');
    expect(m.ring?.at).toEqual(new Date(2026, 9, 26, 6, 15));
  });

  it('counts a one-off set for that morning', () => {
    const nap = alarm({ id: 'once', repeatDays: [], fireAt: new Date(2026, 9, 26, 5, 45).toISOString() });
    expect(morningAlarmFor(NEXT_ALARM_LINK, [alarm(), nap], SUNDAY_NIGHT).ring?.alarm.id).toBe('once');
  });

  it('names the next ring when that morning has none', () => {
    const friday = new Date(2026, 9, 30, 21, 0);
    const m = morningAlarmFor(NEXT_ALARM_LINK, [alarm()], friday);
    expect(m.ring).toBeNull();
    expect(m.next?.at).toEqual(new Date(2026, 10, 2, 7, 0));
    expect(morningChipLabel(m, clock)).toBe('No alarm Sat');
  });

  it('looks only at the linked alarm, and treats an id from another phone as the next one', () => {
    const gym = alarm({ id: 'gym', hour: 6, minute: 15, repeatDays: [1, 3] });
    expect(morningAlarmFor('wake', [alarm(), gym], SUNDAY_NIGHT).ring?.alarm.id).toBe('wake');
    expect(morningAlarmFor('elsewhere', [alarm(), gym], SUNDAY_NIGHT).ring?.alarm.id).toBe('gym');
  });

  it('uses the override for that morning', () => {
    const moved = alarm({ override: { date: '2026-10-26', hour: 6, minute: 30 } });
    const m = morningAlarmFor(NEXT_ALARM_LINK, [moved], SUNDAY_NIGHT);
    expect(m.ring?.at).toEqual(new Date(2026, 9, 26, 6, 30));
    expect(morningChipLabel(m, clock)).toBe('Mon 6:30');
  });

  it('doesn’t count a ring that has already gone off that morning', () => {
    const monday8 = new Date(2026, 9, 26, 8, 0);
    expect(morningAlarmFor(NEXT_ALARM_LINK, [alarm()], monday8).ring?.at).toEqual(new Date(2026, 9, 27, 7, 0));
  });
});

describe('overrides', () => {
  it('moves only its own date', () => {
    const moved = alarm({ override: { date: '2026-10-26', hour: 6, minute: 30 } });
    expect(ringOn(moved, new Date(2026, 9, 26))).toEqual(new Date(2026, 9, 26, 6, 30));
    expect(ringOn(moved, new Date(2026, 9, 27))).toEqual(new Date(2026, 9, 27, 7, 0));
    expect(nextFireAt(moved, SUNDAY_NIGHT)).toEqual(new Date(2026, 9, 26, 6, 30));
  });

  it('needs none for the alarm’s own time', () => {
    expect(overrideFor(alarm(), new Date(2026, 9, 26), 7, 0)).toBeNull();
    const o = overrideFor(alarm(), new Date(2026, 9, 26), 6, 30)!;
    expect(o).toEqual({ date: '2026-10-26', hour: 6, minute: 30 });
    expect(overrideAt(o)).toEqual(new Date(2026, 9, 26, 6, 30));
  });

  it('is spent once its day is over', () => {
    const o = { date: '2026-10-26', hour: 6, minute: 30 };
    expect(isOverrideSpent(o, new Date(2026, 9, 26, 23, 59))).toBe(false);
    expect(isOverrideSpent(o, new Date(2026, 9, 27, 0, 0))).toBe(true);
  });

  it('reads back only a well-formed override', () => {
    expect(parseAlarmOverride(JSON.stringify({ date: '2026-10-26', hour: 6, minute: 30 })))
      .toEqual({ date: '2026-10-26', hour: 6, minute: 30 });
    expect(parseAlarmOverride(JSON.stringify({ date: '10/26', hour: 6, minute: 30 }))).toBeNull();
    expect(parseAlarmOverride(JSON.stringify({ date: '2026-10-26', hour: 24, minute: 0 }))).toBeNull();
    expect(parseAlarmOverride('{')).toBeNull();
    expect(parseAlarmOverride(null)).toBeNull();
  });
});

describe('alarmDetails', () => {
  const pushups = { kind: 'pushups' as const, count: 20 };

  it('says nothing for a plain alarm', () => {
    expect(alarmDetails(alarm(), SUNDAY_NIGHT, clock)).toBeNull();
  });

  it('lists the mission and a chosen sound', () => {
    const d = alarmDetails(alarm({ mission: pushups, sound: 'chime' }), SUNDAY_NIGHT, clock)!;
    expect(d.icons).toEqual(['barbell-outline', 'volume-high-outline']);
    expect(d.text).toBe('20 pushups');
  });

  it('names a one-night time by day until its day is over', () => {
    const moved = alarm({ override: { date: '2026-10-26', hour: 6, minute: 30 } });
    expect(alarmDetails(moved, SUNDAY_NIGHT, clock)).toEqual({ icons: ['moon-outline'], text: '6:30 tomorrow' });
    expect(alarmDetails(moved, new Date(2026, 9, 26, 5, 0), clock)!.text).toBe('6:30 today');
    expect(alarmDetails(moved, new Date(2026, 9, 27, 0, 0), clock)).toBeNull();
  });

  it('joins the mission and a one-night time', () => {
    const d = alarmDetails(alarm({ mission: pushups, override: { date: '2026-10-26', hour: 6, minute: 30 } }), SUNDAY_NIGHT, clock)!;
    expect(d.icons).toEqual(['barbell-outline', 'moon-outline']);
    expect(d.text).toBe('20 pushups · 6:30 tomorrow');
  });
});

describe('morningFacts', () => {
  const facts = (a: Alarm, now = SUNDAY_NIGHT) => morningFacts(morningAlarmFor(NEXT_ALARM_LINK, [a], now), now, clock, []);

  it('gives how it repeats and how long until it rings, one field each', () => {
    expect(facts(alarm())).toEqual({
      repeat: 'Weekdays', usualTime: null, mission: null, gaveUp: false, sound: null, countdown: 'in 10 hr',
    });
  });

  it('calls an every-day alarm Daily', () => {
    expect(facts(alarm({ repeatDays: [0, 1, 2, 3, 4, 5, 6] }))?.repeat).toBe('Daily');
  });

  it('adds the mission and a chosen sound as their own fields', () => {
    const f = facts(alarm({ mission: { kind: 'pushups', count: 20 }, sound: 'chime' }));
    expect(f?.mission).toBe('20 pushups');
    expect(f?.sound).toBe('Chime');
  });

  it('says a mission was given up only within the day', () => {
    const base = { mission: { kind: 'pushups' as const, count: 20 }, missionGaveUp: true };
    const recent = new Date(SUNDAY_NIGHT.getTime() - 3600 * 1000).toISOString();
    const old = new Date(SUNDAY_NIGHT.getTime() - 30 * 3600 * 1000).toISOString();
    expect(facts(alarm({ ...base, missionDoneAt: recent }))?.gaveUp).toBe(true);
    expect(facts(alarm({ ...base, missionDoneAt: old }))?.gaveUp).toBe(false);
  });

  it('names the usual time when this morning has its own', () => {
    const f = facts(alarm({ override: { date: '2026-10-26', hour: 6, minute: 15 } }));
    expect(f?.repeat).toBe('Just tomorrow');
    expect(f?.usualTime).toBe('7:00');
    expect(f?.countdown).toBe('in 9 hr 15 min');
  });

  it('calls a one-off alarm Once', () => {
    const f = facts(alarm({ repeatDays: [], fireAt: new Date(2026, 9, 26, 6, 30).toISOString() }));
    expect(f?.repeat).toBe('Once');
    expect(f?.countdown).toBe('in 9 hr 30 min');
  });

  it('is null with nothing ringing, which is the card\u2019s job', () => {
    expect(facts(alarm({ repeatDays: [3] }))).toBeNull();
    expect(facts(alarm({ skippedOn: '2026-10-26' }))).toBeNull();
  });
});
