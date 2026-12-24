import type { Task } from '../types';
import type { BusyEvent } from '../utils/calendarBusy';
import type { AwaySpan } from '../utils/awayDates';
import { buildDayBuckets } from '../utils/calendarMonth';
import {
  ASSUMED_TASK_MINUTES,
  BUSY_DAY_MINUTES,
  FULL_DAY_MINUTES,
  buildDayLoads,
  describeDayLoad,
  describeDayShade,
  describeDayWeight,
  shadeFor,
  weightFor,
} from '../utils/dayLoad';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00' }),
  },
}));

const BASE: Task = {
  id: 'task-1',
  title: 'Test',
  notes: '',
  completed: false,
  completedAt: null,
  missedAt: null,
  autoScheduledAt: null,
  createdAt: new Date().toISOString(),
  seenAt: null,
  dueDate: null,
  deadline: null,
  deadlineOffsetDays: null,
  deadlineMonthDay: null,
  deferUntil: null,
  timeSegments: [],
  windowStart: null,
  windowEnd: null,
  recurrenceType: 'none',
  recurrenceInterval: 1,
  recurrenceDays: [],
  recurrenceMonthDay: null,
  recurrenceMonth: null,
  recurrenceWeekOrdinal: null,
  recurrenceAnchorDay: null,
  recurrenceAnchorDate: null,
  recurrenceEndDate: null,
  recurrenceCount: null,
  recurrenceFromCompletion: false,
  supplyCount: null,
  supplyUnit: null,
  supplyRefillCount: null,
  supplyReorderAt: 1,
  supplyLeadDays: null,
  supplyDeclinedAtCount: null,
  supplyGroceryItemId: null,
  targetCount: null,
  targetUnit: null,
  allowOvershoot: false,
  quotaIntervalMinutes: null,
  quotaReminders: false,
  quotaCountdownSeconds: null,
  quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false,
  quotaPeriod: 'day',
  rotationEnabled: false,
  rotationItems: [],
  rotationLog: [],
  rotationPeriodStart: null,
  rotationLastDone: {},
  rotationPlan: null,
  progressCount: 0,
  tags: [],
  sortOrder: 0,
  pinned: false,
  pinnedOrder: 0,
  postponeCount: 0,
  postponeMuted: false,
  driftingSince: null,
  priority: 0,
  effort: 0,
  estimatedMinutes: null,
  streakCount: 0,
  streakDate: null,
  previousStreakCount: 0,
  previousStreakDate: null,
  priorBestStreak: 0,
  polarity: 'positive',
  slipCount: 0,
  slipDate: null,
  penaltyMinutes: null,
  penaltyCutoffTime: null,
  penaltyFiredAt: null,
  penaltyCreditedAt: null,
  gatesApps: false,
  showStreak: false,
  streakRequiresWindow: false, streakCountsUnits: false, coinsPerTap: false,
  reminderTime: null,
  reminderKind: 'notification',
  reminderOffsetDays: null, reminderTracksVisibility: false, reminderTimeAnchor: 'wallClock', reminderUtcOffsetMinutes: null,
  parentId: null,
  groupId: null,
  projectId: null,
  category: null,
  chainEnabled: false,
  chainIndex: 0,
  chainItems: [],
  chainStepOnSchedule: false,
  followUpTaskEveryN: null,
  followUpTaskTitle: null,
  followUpTaskTally: 0,
  previousFollowUpTaskTally: 0,
  followUpTaskSourceTitle: null,
  followUpTaskSourceId: null,
  followUpTaskDraft: null,
  followUpTaskOneAtATime: false, followUpTaskAtEnd: false,
  vacationPause: false, excludeFromSuggestions: false,
  timerStartedAt: null,
  timedMinutes: null,
  timerElapsedSeconds: 0,
  healthMetric: null,
  healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null, estimateBeforeTiming: null,
  actualMinutes: null,
  previousOccurrenceId: null,
  seriesId: null,
  seriesMonthDays: [],
  seriesRepeatMonths: 1,
  seriesDefaults: null,
  archived: false,
  archivedAt: null,
  linkUrl: null,
  phoneNumber: null,
  emailAddress: null, location: null,
  blockedById: null,
  waitingOnPersonId: null,
  waitingOnPersonSince: null,
  waitingFollowUpDeclinedAt: null,
  deliverableKind: null,
  deliverableValue: null,
  generatedKind: null,
  generatedSourceId: null,
  deadlineOnCalendar: false,
  calendarEventId: null,
  logCompletionToCalendar: false,
  completionCalendarEventId: null,
  timeBlockEventId: null,
  pendingImport: null,
  backfillDismissedFields: [],
  personIds: [],
};

let seq = 0;
function makeTask(overrides: Partial<Task>): Task {
  seq += 1;
  return { ...BASE, id: `task-${seq}`, ...overrides };
}

/** Local noon on a given day, so nothing here depends on the runner's zone. */
function at(year: number, month1: number, day: number): Date {
  return new Date(year, month1 - 1, day, 12, 0, 0, 0);
}
function iso(year: number, month1: number, day: number): string {
  return at(year, month1, day).toISOString();
}
/** Local wall-clock time on a day, for events. */
function hour(year: number, month1: number, day: number, h: number): string {
  return new Date(year, month1 - 1, day, h, 0, 0, 0).toISOString();
}

function makeEvent(overrides: Partial<BusyEvent>): BusyEvent {
  return {
    id: 'ev-1',
    title: 'Standup',
    start: hour(2026, 8, 12, 9),
    end: hour(2026, 8, 12, 10),
    allDay: false,
    calendarId: 'cal-1',
    location: null,
    status: 'confirmed',
    availability: 'busy',
    ...overrides,
  };
}

// August 2026, padded the way buildCalendarGrid pads a grid.
const FROM = at(2026, 7, 26);
const TO = at(2026, 9, 5);

/** Every day of the grid, the way a screen hands its own days over. */
const DAYS = (() => {
  const out: Date[] = [];
  for (let d = new Date(FROM); d <= TO; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
    out.push(new Date(d));
  }
  return out;
})();

function loadsFor(
  tasks: Task[],
  busy?: { events: BusyEvent[]; start: Date; end: Date },
  dayResetTime = '00:00',
  awaySpans?: AwaySpan[],
) {
  const buckets = buildDayBuckets(tasks, { from: FROM, to: TO, dayResetTime });
  return buildDayLoads(DAYS, buckets, {
    taskById: new Map(tasks.map(t => [t.id, t])),
    busyEvents: busy?.events,
    busyWindow: busy ? { start: busy.start, end: busy.end } : null,
    awaySpans,
    dayResetTime,
  });
}

describe('buildDayLoads away spans', () => {
  const span: AwaySpan = { start: at(2026, 8, 12), end: at(2026, 8, 16) };

  it('leaves every day unmarked with no spans', () => {
    const loads = loadsFor([]);
    expect([...loads.values()].every(l => !l.away)).toBe(true);
  });

  it('marks the departure and the days between, but not the return', () => {
    const loads = loadsFor([], undefined, '00:00', [span]);
    expect(loads.get('2026-08-11')!.away).toBe(false);
    expect(loads.get('2026-08-12')!.away).toBe(true);
    expect(loads.get('2026-08-15')!.away).toBe(true);
    expect(loads.get('2026-08-16')!.away).toBe(false);
  });

  it('marks days across more than one trip', () => {
    // A month grid reaches further than one trip, so the option is plural.
    const loads = loadsFor([], undefined, '00:00', [
      span,
      { start: at(2026, 8, 24), end: at(2026, 8, 26) },
    ]);
    expect(loads.get('2026-08-13')!.away).toBe(true);
    expect(loads.get('2026-08-24')!.away).toBe(true);
    expect(loads.get('2026-08-20')!.away).toBe(false);
  });

  it('does not touch rankedMinutes', () => {
    // Being away is not a quantity of work, and tightDeadlines sums that
    // number across a span expecting it to mean minutes.
    const bare = loadsFor([]).get('2026-08-13')!.rankedMinutes;
    const away = loadsFor([], undefined, '00:00', [span]).get('2026-08-13')!;
    expect(away.rankedMinutes).toBe(bare);
    expect(away.away).toBe(true);
  });
});

describe('buildDayLoads', () => {
  it('counts an outstanding row and its estimate onto its due day', () => {
    const loads = loadsFor([makeTask({ dueDate: iso(2026, 8, 12), estimatedMinutes: 45 })]);
    const day = loads.get('2026-08-12')!;
    expect(day.taskCount).toBe(1);
    expect(day.taskMinutes).toBe(45);
    expect(day.unestimated).toBe(0);
  });

  it('counts a task with no estimate without pricing it', () => {
    const loads = loadsFor([makeTask({ dueDate: iso(2026, 8, 12) })]);
    const day = loads.get('2026-08-12')!;
    expect(day.taskCount).toBe(1);
    expect(day.taskMinutes).toBe(0);
    expect(day.unestimated).toBe(1);
    // Only the cue's number stands in for it.
    expect(day.rankedMinutes).toBe(ASSUMED_TASK_MINUTES);
  });

  it('counts one task once when it is both due and returning on a day', () => {
    const loads = loadsFor([
      makeTask({ dueDate: iso(2026, 8, 12), deferUntil: iso(2026, 8, 12), estimatedMinutes: 30 }),
    ]);
    const day = loads.get('2026-08-12')!;
    expect(day.taskCount).toBe(1);
    expect(day.taskMinutes).toBe(30);
  });

  it('ignores a completed row — the day has already accounted for it', () => {
    const loads = loadsFor([
      makeTask({ dueDate: iso(2026, 8, 12), estimatedMinutes: 60, completed: true, completedAt: iso(2026, 8, 12) }),
    ]);
    expect(loads.get('2026-08-12')!.taskCount).toBe(0);
    expect(loads.get('2026-08-12')!.taskMinutes).toBe(0);
  });

  it('does not charge a deadline day for work that is due elsewhere', () => {
    const loads = loadsFor([
      makeTask({ dueDate: iso(2026, 8, 12), deadline: iso(2026, 8, 20), estimatedMinutes: 90 }),
    ]);
    expect(loads.get('2026-08-12')!.taskMinutes).toBe(90);
    expect(loads.get('2026-08-20')!.taskCount).toBe(0);
    expect(loads.get('2026-08-20')!.rankedMinutes).toBe(0);
  });

  it('keeps a projected occurrence out of the counted rows but inside the ranking', () => {
    const loads = loadsFor([
      makeTask({
        dueDate: iso(2026, 8, 12),
        estimatedMinutes: 60,
        recurrenceType: 'daily',
        recurrenceInterval: 1,
      }),
    ]);
    const nextDay = loads.get('2026-08-13')!;
    expect(nextDay.taskCount).toBe(0);
    expect(nextDay.taskMinutes).toBe(0);
    expect(nextDay.projected).toBe(1);
    expect(nextDay.rankedMinutes).toBe(60);
  });

  it('reads meeting minutes for a day the calendar window covers', () => {
    const loads = loadsFor([makeTask({ dueDate: iso(2026, 8, 12), estimatedMinutes: 30 })], {
      events: [makeEvent({ start: hour(2026, 8, 12, 9), end: hour(2026, 8, 12, 11) })],
      start: at(2026, 8, 10),
      end: at(2026, 8, 24),
    });
    const day = loads.get('2026-08-12')!;
    expect(day.busyKnown).toBe(true);
    expect(day.busyMinutes).toBe(120);
    expect(day.rankedMinutes).toBe(150);
    // The stated task total never absorbs the meeting.
    expect(day.taskMinutes).toBe(30);
  });

  it('marks a day an all-day event was left busy for, without inventing minutes for it', () => {
    const conference = (day: number, availability = 'busy') => makeEvent({
      start: new Date(Date.UTC(2026, 7, day)).toISOString(),
      end: new Date(Date.UTC(2026, 7, day + 1)).toISOString(),
      allDay: true,
      availability,
    });
    const loads = loadsFor([], {
      events: [conference(12), conference(13, 'free')],
      start: at(2026, 8, 10),
      end: at(2026, 8, 24),
    });
    const busy = loads.get('2026-08-12')!;
    expect(busy.busyAllDay).toBe(true);
    expect(busy.busyMinutes).toBe(0);
    expect(busy.rankedMinutes).toBe(0);
    expect(weightFor(busy)).toBe('full');
    // A birthday or holiday, which calendars create as Free, is not the day taken.
    expect(loads.get('2026-08-13')!.busyAllDay).toBe(false);
    expect(weightFor(loads.get('2026-08-13'))).toBeNull();
  });

  it('says nothing about events on a day the window does not reach', () => {
    const loads = loadsFor([makeTask({ dueDate: iso(2026, 8, 30), estimatedMinutes: 30 })], {
      events: [makeEvent({ start: hour(2026, 8, 30, 9), end: hour(2026, 8, 30, 17) })],
      start: at(2026, 8, 10),
      end: at(2026, 8, 24),
    });
    const day = loads.get('2026-08-30')!;
    expect(day.busyKnown).toBe(false);
    expect(day.busyMinutes).toBe(0);
    expect(day.rankedMinutes).toBe(30);
  });

  it('leaves every day unknown when the caller supplies no window', () => {
    const loads = loadsFor([makeTask({ dueDate: iso(2026, 8, 12) })]);
    expect(loads.get('2026-08-12')!.busyKnown).toBe(false);
  });

  it('weighs a day of meetings that has no task on it at all', () => {
    // No task means no bucket, which is right for the dots — and is exactly
    // the day worth being warned about before scheduling onto it.
    const loads = loadsFor([], {
      events: [makeEvent({ start: hour(2026, 8, 12, 9), end: hour(2026, 8, 12, 16) })],
      start: at(2026, 8, 10),
      end: at(2026, 8, 24),
    });
    const day = loads.get('2026-08-12')!;
    expect(day.taskCount).toBe(0);
    expect(day.busyMinutes).toBe(420);
    expect(weightFor(day)).toBe('full');
  });

  it('reads a day\'s meetings from that day under a late day reset', () => {
    // With a 02:00 reset, anchoring from the key's own midnight lands in the
    // previous logical day and reads yesterday evening's events as today's.
    const loads = loadsFor(
      [],
      {
        events: [
          makeEvent({ id: 'ev-prev', start: hour(2026, 8, 11, 19), end: hour(2026, 8, 11, 23) }),
          makeEvent({ id: 'ev-own', start: hour(2026, 8, 12, 9), end: hour(2026, 8, 12, 10) }),
        ],
        start: at(2026, 8, 10),
        end: at(2026, 8, 24),
      },
      '02:00',
    );
    expect(loads.get('2026-08-12')!.busyMinutes).toBe(60);
    expect(loads.get('2026-08-11')!.busyMinutes).toBe(240);
  });
});

describe('weightFor', () => {
  const load = (rankedMinutes: number, away = false) => ({
    key: '2026-08-12',
    taskCount: 0,
    taskMinutes: 0,
    unestimated: 0,
    projected: 0,
    busyKnown: false,
    busyMinutes: 0,
    busyAllDay: false,
    rankedMinutes,
    away,
  });

  it('says nothing about an ordinary day', () => {
    expect(weightFor(load(0))).toBeNull();
    expect(weightFor(load(BUSY_DAY_MINUTES - 1))).toBeNull();
    expect(weightFor(undefined)).toBeNull();
  });

  it('marks a day at the busy threshold and above', () => {
    expect(weightFor(load(BUSY_DAY_MINUTES))).toBe('busy');
    expect(weightFor(load(FULL_DAY_MINUTES - 1))).toBe('busy');
  });

  it('marks a day full once it is twice over', () => {
    expect(weightFor(load(FULL_DAY_MINUTES))).toBe('full');
  });

  it('marks an away day, whatever else is on it', () => {
    // Away answers a different question from the two thresholds, and it is the
    // more useful of the two things to say about a day you are not there for.
    expect(weightFor(load(0, true))).toBe('away');
    expect(weightFor(load(FULL_DAY_MINUTES, true))).toBe('away');
  });

  it('lets unestimated tasks alone carry a day over the line', () => {
    const tasks = Array.from({ length: 6 }, () => makeTask({ dueDate: iso(2026, 8, 12) }));
    const loads = loadsFor(tasks);
    expect(loads.get('2026-08-12')!.taskMinutes).toBe(0);
    expect(weightFor(loads.get('2026-08-12'))).toBe('busy');
  });

  it('lets meetings alone carry a day over the line', () => {
    const loads = loadsFor([makeTask({ dueDate: iso(2026, 8, 12), estimatedMinutes: 15 })], {
      events: [makeEvent({ start: hour(2026, 8, 12, 9), end: hour(2026, 8, 12, 16) })],
      start: at(2026, 8, 10),
      end: at(2026, 8, 24),
    });
    expect(weightFor(loads.get('2026-08-12'))).toBe('full');
  });

  it('speaks a cue plainly', () => {
    expect(describeDayWeight('busy')).toBe('already busy');
    expect(describeDayWeight('full')).toBe('already full');
  });
});

describe('shadeFor', () => {
  const load = (over: Partial<ReturnType<typeof base>> = {}) => ({ ...base(), ...over });
  const base = () => ({
    key: '2026-08-12',
    taskCount: 0,
    taskMinutes: 0,
    unestimated: 0,
    projected: 0,
    busyKnown: false,
    busyMinutes: 0,
    busyAllDay: false,
    rankedMinutes: 0,
    away: false,
  });

  it('leaves an empty day unshaded', () => {
    expect(shadeFor(undefined)).toBe(0);
    expect(shadeFor(load())).toBe(0);
  });

  it('shades a day with anything on it at the lightest step', () => {
    expect(shadeFor(load({ taskCount: 1, rankedMinutes: 30 }))).toBe(1);
    expect(shadeFor(load({ projected: 1, rankedMinutes: 30 }))).toBe(1);
    expect(shadeFor(load({ busyMinutes: 60, rankedMinutes: 60 }))).toBe(1);
  });

  it('uses the busy and full thresholds for the darker steps', () => {
    expect(shadeFor(load({ taskCount: 1, rankedMinutes: BUSY_DAY_MINUTES }))).toBe(2);
    expect(shadeFor(load({ taskCount: 1, rankedMinutes: FULL_DAY_MINUTES }))).toBe(3);
    expect(shadeFor(load({ busyAllDay: true }))).toBe(3);
  });

  it('agrees with weightFor on every day it marks', () => {
    expect(weightFor(load({ rankedMinutes: BUSY_DAY_MINUTES }))).toBe('busy');
    expect(weightFor(load({ rankedMinutes: FULL_DAY_MINUTES }))).toBe('full');
  });

  it('ignores being away, which the trip band says', () => {
    expect(shadeFor(load({ away: true }))).toBe(0);
    expect(shadeFor(load({ away: true, taskCount: 1, rankedMinutes: 30 }))).toBe(1);
  });

  it('leaves out completed rows and deadlines, as the load does', () => {
    const loads = loadsFor([
      makeTask({ dueDate: iso(2026, 8, 12), completed: true, completedAt: iso(2026, 8, 12) }),
      makeTask({ deadline: iso(2026, 8, 13) }),
    ]);
    expect(shadeFor(loads.get('2026-08-12'))).toBe(0);
    expect(shadeFor(loads.get('2026-08-13'))).toBe(0);
  });

  it('speaks a shade plainly', () => {
    expect(describeDayShade(0)).toBe('');
    expect(describeDayShade(1)).toBe('something planned');
    expect(describeDayShade(2)).toBe('busy');
    expect(describeDayShade(3)).toBe('full');
  });
});

describe('describeDayLoad', () => {
  const loadFor = (over: Partial<ReturnType<typeof base>> = {}) => ({ ...base(), ...over });
  function base() {
    return {
      key: '2026-08-12',
      taskCount: 0,
      taskMinutes: 0,
      unestimated: 0,
      projected: 0,
      busyKnown: false,
      busyMinutes: 0,
      busyAllDay: false,
      rankedMinutes: 0,
      away: false,
    };
  }

  it('says nothing about a day with nothing to report', () => {
    expect(describeDayLoad(loadFor())).toEqual([]);
    expect(describeDayLoad(undefined)).toEqual([]);
  });

  it('states a total when every counted row is estimated', () => {
    expect(describeDayLoad(loadFor({ taskCount: 2, taskMinutes: 150 }))).toEqual(['~2.5h']);
  });

  it('states a floor when some counted row is not', () => {
    expect(describeDayLoad(loadFor({ taskCount: 3, taskMinutes: 150, unestimated: 1 }))).toEqual(['at least 2.5h']);
  });

  it('prices nothing at all when no counted row carries an estimate', () => {
    expect(describeDayLoad(loadFor({ taskCount: 3, unestimated: 3, rankedMinutes: 90 }))).toEqual([]);
  });

  it('drops a partial floor too small to describe the day', () => {
    // Four things to do, two minutes of them priced: "at least 2m" reads as an
    // empty day, and the count above it has already said more.
    expect(describeDayLoad(loadFor({ taskCount: 4, taskMinutes: 2, unestimated: 2 }))).toEqual([]);
    expect(describeDayLoad(loadFor({ taskCount: 4, taskMinutes: 30, unestimated: 2 }))).toEqual(['at least 30m']);
  });

  it('keeps a small total when it is the whole day', () => {
    expect(describeDayLoad(loadFor({ taskCount: 2, taskMinutes: 2 }))).toEqual(['~2m']);
  });

  it('says a day is busy all day when an all-day event took it', () => {
    expect(describeDayLoad(loadFor({ busyKnown: true, busyAllDay: true }))).toEqual(['busy all day']);
  });

  it('keeps meeting time in its own clause', () => {
    expect(describeDayLoad(loadFor({ taskCount: 1, taskMinutes: 60, busyKnown: true, busyMinutes: 120 })))
      .toEqual(['~1h', '2h of events']);
  });

  it('never prices an occurrence that has no row', () => {
    expect(describeDayLoad(loadFor({ projected: 4, rankedMinutes: 240 }))).toEqual([]);
  });
});
