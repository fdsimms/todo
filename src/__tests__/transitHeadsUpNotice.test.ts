import type { Task } from '../types';
import { headsUpNotice, HEADS_UP_MAX_TRIPS, type HeadsUpNoticeInput } from '../utils/transitHeadsUpNotice';
import { TRANSIT_HEADS_UP_TIME_DEFAULT, parseHeadsUpTime } from '../utils/transitHeadsUp';
import type { TransitAlert, TransitSnapshot } from '../utils/transitAlerts';

// Local times throughout, as every fixture here is (CLAUDE.md, "Never cut a day
// key out of toISOString()"): the notice is sent on Saturday 5 December and is
// about Sunday the 6th.
const SENT = new Date(2026, 11, 5, 12, 0);
const DAY_START = new Date(2026, 11, 6, 0, 0);
const DAY_END = new Date(2026, 11, 7, 0, 0);
const LIVE_UNTIL = DAY_START;

const clock = (date: Date) =>
  `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${date.getHours() < 12 ? 'AM' : 'PM'}`;

function alert(overrides: Partial<TransitAlert> = {}): TransitAlert {
  return {
    id: 'lmm:planned_work:1',
    routeIds: ['F', 'FX'],
    effect: 'rerouted',
    planned: true,
    periods: [{ start: +DAY_START, end: +DAY_END }],
    headline: 'In Brooklyn, G replaces F in both directions between Church Av and Jay St.',
    ...overrides,
  };
}

const snapshot = (...alerts: TransitAlert[]): TransitSnapshot => ({
  alerts,
  fetchedAt: new Date(2026, 11, 5, 11, 50).toISOString(),
});

/** A "Leave for" row for an event starting at `startHour` on the 6th, leaving 30 minutes earlier. */
function leaveTask(title: string, startHour: number, overrides: Partial<Task> = {}): Task {
  const start = new Date(2026, 11, 6, startHour, 30);
  const leave = new Date(2026, 11, 6, startHour, 0);
  return {
    id: `t-${title}-${startHour}`,
    title: `Leave for ${title}`,
    generatedKind: 'travel',
    generatedSourceId: `${title}|${start.toISOString()}`,
    reminderTime: leave.toISOString(),
    completed: false,
    archived: false,
    ...overrides,
  } as Task;
}

function notice(tasks: Task[], overrides: Partial<HeadsUpNoticeInput> = {}) {
  return headsUpNotice({
    tasks,
    snapshot: snapshot(alert()),
    lineKeys: ['F', 'G'],
    nowMs: +SENT,
    dayStartMs: +DAY_START,
    dayEndMs: +DAY_END,
    liveUntilMs: +LIVE_UNTIL,
    morningOnly: false,
    dayWord: 'tomorrow',
    formatTime: clock,
    ...overrides,
  });
}

describe('headsUpNotice', () => {
  it('names the trip, when to leave, the effect and the MTA headline, one fact per line', () => {
    expect(notice([leaveTask('Dentist', 8)])).toEqual({
      title: 'Subway changes tomorrow',
      body: [
        'Leave for Dentist at 8:00 AM',
        'F rerouted',
        'In Brooklyn, G replaces F in both directions between Church Av and Jay St.',
      ].join('\n'),
    });
  });

  it('says today when quiet hours held it into the day it is about', () => {
    expect(notice([leaveTask('Dentist', 8)], { dayWord: 'today' })?.title).toBe('Subway changes today');
  });

  it('is null when nothing touches the trips, so no notice is sent', () => {
    expect(notice([leaveTask('Dentist', 8)], { lineKeys: ['L'] })).toBeNull();
    expect(notice([leaveTask('Dentist', 8)], { snapshot: snapshot() })).toBeNull();
    expect(notice([])).toBeNull();
  });

  it('leaves out a live incident: it says nothing about a trip the next day', () => {
    const live = alert({ id: 'live-1', planned: false, effect: 'delays', periods: [] });
    expect(notice([leaveTask('Dentist', 8)], { snapshot: snapshot(live) })).toBeNull();
  });

  it('leaves out planned work whose period ends before the trip', () => {
    const early = alert({ periods: [{ start: +DAY_START, end: +new Date(2026, 11, 6, 6, 0) }] });
    expect(notice([leaveTask('Dentist', 8)], { snapshot: snapshot(early) })).toBeNull();
  });

  it('skips finished or archived rows and rows for another day', () => {
    const done = leaveTask('Done', 8, { completed: true });
    const archived = leaveTask('Archived', 9, { archived: true });
    const wrongDay = leaveTask('Later', 8, {
      generatedSourceId: `Later|${new Date(2026, 11, 7, 8, 30).toISOString()}`,
    });
    expect(notice([done, archived, wrongDay])).toBeNull();
  });

  it('skips tasks that are not leave-by rows', () => {
    expect(notice([leaveTask('Dentist', 8, { generatedKind: null })])).toBeNull();
  });

  it('keeps only events before noon when asked', () => {
    const tasks = [leaveTask('Dentist', 8), leaveTask('Dinner', 18)];
    const all = notice(tasks)!;
    expect(all.body).toContain('Leave for Dentist');
    expect(all.body).toContain('Leave for Dinner');
    const morning = notice(tasks, { morningOnly: true })!;
    expect(morning.body).toContain('Leave for Dentist');
    expect(morning.body).not.toContain('Dinner');
    expect(notice([leaveTask('Dinner', 18)], { morningOnly: true })).toBeNull();
  });

  it('lists trips in the order they start, whatever order the tasks come in', () => {
    const body = notice([leaveTask('Lunch', 12), leaveTask('Dentist', 8)])!.body;
    expect(body.indexOf('Dentist')).toBeLessThan(body.indexOf('Lunch'));
  });

  it('writes out three trips and counts the rest', () => {
    const tasks = [8, 9, 10, 11, 12].map(h => leaveTask(`Event ${h}`, h));
    const body = notice(tasks)!.body;
    expect(HEADS_UP_MAX_TRIPS).toBe(3);
    expect(body.match(/Leave for/g)).toHaveLength(3);
    expect(body.endsWith('2 more trips are affected')).toBe(true);
    expect(notice(tasks.slice(0, 4))!.body.endsWith('1 more trip is affected')).toBe(true);
  });

  it('works without a headline', () => {
    const bare = alert({ headline: undefined });
    expect(notice([leaveTask('Dentist', 8)], { snapshot: snapshot(bare) })!.body)
      .toBe('Leave for Dentist at 8:00 AM\nF rerouted');
  });
});

describe('parseHeadsUpTime', () => {
  it('keeps a clock time and pads it', () => {
    expect(parseHeadsUpTime('20:30')).toBe('20:30');
    expect(parseHeadsUpTime('9:05')).toBe('09:05');
  });

  it('falls back to 9 PM for anything that is not a clock time', () => {
    expect(TRANSIT_HEADS_UP_TIME_DEFAULT).toBe('21:00');
    for (const bad of [null, undefined, '', 'nine', '25:00', '12:75', 42]) {
      expect(parseHeadsUpTime(bad)).toBe('21:00');
    }
  });
});
