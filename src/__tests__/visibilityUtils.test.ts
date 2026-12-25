import {
  isTaskVisible,
  isPinnedOnToday,
  isTaskDeferred,
  isTaskWindowActive,
  isTaskExpired,
  isTaskSweepable,
  getVisibleAt,
  isWithheld,
  isHiddenForVacation,
  isVisibleApartFromVacation,
  isRecurrenceNotYetDue,
  isTaskNew,
  isInboxTask,
  isUnscheduledTask,
  isLiveRecurring,
  isMissableMealPlanTask,
  isUpcomingToday,
  isQuotaTask,
  quotaExpectedByNow,
  quotaUnitsToPace,
  quotaPaceFraction,
  isQuotaOnPace,
  quotaRidesOutTheDay,
  quotaLeavesTodayAfterLog,
  quotaNextDueAt,
  quotaNextDueLabel,
  formatQuotaNextDue,
  isQuotaPartial,
  isOnPaceQuota,
  quotaHidesWhenOnPace,
  quotaRestsForToday,
  isDismissedToday,
  isTaskBlocked,
  isWaitingTask,
  activeChainStepTitle,
  displayTitleFor,
  sameTimeSegments,
  isCompletionOnTime,
  isCategoryScheduledDay,
  currentTimeSegment,
  timeSegmentThreshold,
  windowBoundsFor,
  sunLocationOn,
} from '../utils/visibilityUtils';
import { sunAnchorHHMM } from '../utils/sunTimes';
import { registerTaskSource } from '../utils/blockerRegistry';
import { registerAwayProjectSource } from '../utils/awayDates';
import { registerPausedProjectSource } from '../utils/projectPause';
import { registerPersonSource } from '../utils/peopleRegistry';
import { useCategoryStore } from '../store/useCategoryStore';
import type { Task, Category } from '../types';

const mockSettingsState = {
  dayResetTime: '00:00',
  morningStart: '06:00',
  afternoonStart: '12:00',
  eveningStart: '18:00',
  nightStart: '21:00',
  activeHoursStart: '08:00',
  activeHoursEnd: '22:00',
  weekStartsOn: 1,
  vacationMode: false,
  sunLocation: null as { latitude: number; longitude: number } | null,
};

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => mockSettingsState,
  },
}));

jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: {
    getState: jest.fn(() => ({
      categories: [],
      getCategoryByName: jest.fn().mockReturnValue(null),
    })),
  },
}));

const mockCategorySchedule = (schedule: Partial<Category> | null) => {
  (useCategoryStore.getState as jest.Mock).mockReturnValue({
    categories: schedule ? [schedule] : [],
    getCategoryByName: (name: string) =>
      schedule && name === (schedule as Category).name ? schedule as Category : null,
  });
};

const workCategory: Category = {
  id: 'cat-work',
  name: 'Work',
  scheduleDays: [1, 2, 3, 4, 5],
  scheduleStart: '09:00',
  scheduleEnd: '18:00',
  hideOnVacation: false,
  excludeFromSuggestions: false,
  excludeFromNewTasksBanner: false,
  slotIn: false,
  defaultTimeSegments: [],
  sortOrder: 1,
  emoji: null,
  backfillDismissedFields: [],
};

const baseTask: Task = {
  id: 'test-1',
  title: 'Test Task',
  notes: '',
  completed: false,
  completedAt: null,
  missedAt: null,
  autoScheduledAt: null,
  createdAt: new Date(2025, 0, 1).toISOString(),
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
  quotaStartedAt: null, quotaAlwaysVisible: false, followWaterTarget: false, quotaPeriod: 'day',
  rotationEnabled: false,
  rotationItems: [],
  rotationLog: [],
  rotationPeriodStart: null,
  rotationLastDone: {},
  rotationPlan: null,
  progressCount: 0,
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
  followUpTaskDraft: null,
  followUpTaskOneAtATime: false, followUpTaskAtEnd: false,
  followUpTaskTally: 0,
  previousFollowUpTaskTally: 0,
  followUpTaskSourceTitle: null,
  followUpTaskSourceId: null,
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

// June 10, 2025 at 10:00 AM
const NOW = new Date(2025, 5, 10, 10, 0, 0);

// ─── isTaskVisible ────────────────────────────────────────────────────────────

describe('isTaskVisible', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('hides completed tasks', () => {
    expect(isTaskVisible({ ...baseTask, completed: true })).toBe(false);
  });

  // Paused with its project (Project.pausedUntil), and back on the day the
  // pause ends.
  it('hides a task in a paused project until the pause ends', () => {
    const due = { ...baseTask, projectId: 'garden', dueDate: NOW.toISOString() };
    const pausedUntil = (days: number) => {
      const d = new Date(NOW); d.setDate(d.getDate() + days);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    registerPausedProjectSource(() => [{ id: 'garden', pausedUntil: pausedUntil(1), archived: false, completed: false }]);
    expect(isTaskVisible(due)).toBe(false);
    registerPausedProjectSource(() => [{ id: 'garden', pausedUntil: pausedUntil(0), archived: false, completed: false }]);
    expect(isTaskVisible(due)).toBe(true);
    registerPausedProjectSource(null);
  });

  it('keeps a paused project\'s task and negative habit off Today, not expired, and back on the resume day', () => {
    const inDays = (days: number) => {
      const d = new Date(NOW); d.setDate(d.getDate() + days);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    registerPausedProjectSource(() => [{ id: 'garden', pausedUntil: inDays(3), archived: false, completed: false }]);
    try {
      const due = { ...baseTask, projectId: 'garden', dueDate: NOW.toISOString() };
      expect(isWithheld(due)).toBe(true);
      expect(isTaskVisible({ ...due, polarity: 'negative' as const })).toBe(false);
      expect(isTaskExpired({ ...due, windowEnd: '00:01' })).toBe(false);
      const back = getVisibleAt(due);
      expect(back.getDate()).toBe(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 3).getDate());
      expect(back > NOW).toBe(true);
    } finally {
      registerPausedProjectSource(null);
    }
  });

  it('hides an uncompleted task with no date signal (it belongs in Inbox/Unscheduled, not Today)', () => {
    expect(isTaskVisible(baseTask)).toBe(false);
  });

  it('shows an uncompleted task once it has a due date', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, dueDate })).toBe(true);
  });

  it('hides archived tasks unconditionally, regardless of vacation mode', () => {
    expect(isTaskVisible({ ...baseTask, archived: true })).toBe(false);
    mockSettingsState.vacationMode = true;
    expect(isTaskVisible({ ...baseTask, archived: true })).toBe(false);
    mockSettingsState.vacationMode = false;
  });

  it('hides tasks deferred to a future day', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, deferUntil })).toBe(false);
  });

  it('shows tasks whose deferUntil day has arrived (noon today)', () => {
    const deferUntil = new Date(2025, 5, 10, 12, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, deferUntil })).toBe(true);
  });

  // Unlike every other type, an 'hours' recurrence's deferUntil is an exact
  // instant, not a day — "noon today" at 10 AM has to stay hidden, or a
  // same-day gap (medication due again in a few hours) would be visible the
  // moment the calendar day ticked over instead of when it actually resolves.
  it('keeps an hours-recurrence task hidden until its precise deferUntil, even later today', () => {
    const deferUntil = new Date(2025, 5, 10, 12, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, recurrenceType: 'hours', deferUntil })).toBe(false);
  });

  it('shows an hours-recurrence task once its precise deferUntil has passed', () => {
    const deferUntil = new Date(2025, 5, 10, 9, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, recurrenceType: 'hours', deferUntil })).toBe(true);
  });

  it('hides tasks with afternoon segment before noon', () => {
    // NOW is 10:00 AM, afternoon starts at 12:00
    expect(isTaskVisible({ ...baseTask, timeSegments: ['afternoon'] })).toBe(false);
  });

  it('shows tasks with morning segment at 10 AM (morning started at 6 AM)', () => {
    expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['morning'] })).toBe(true);
  });

  it('hides tasks with evening segment before 6 PM', () => {
    expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['evening'] })).toBe(false);
  });

  it('shows tasks when earliest segment (morning) has started even if other segment (evening) has not', () => {
    // morning started at 6 AM — task is visible even though evening hasn't started
    expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['morning', 'evening'] })).toBe(true);
  });

  it('hides tasks where all segments are in the future', () => {
    // both afternoon (12:00) and evening (18:00) haven't started at 10 AM
    expect(isTaskVisible({ ...baseTask, timeSegments: ['afternoon', 'evening'] })).toBe(false);
  });

  it('shows tasks due today', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, dueDate })).toBe(true);
  });

  it('shows overdue tasks (due in the past)', () => {
    const dueDate = new Date(2025, 5, 8, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, dueDate })).toBe(true);
  });

  it('hides tasks with a future due date', () => {
    const dueDate = new Date(2025, 5, 11, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, dueDate })).toBe(false);
  });

  it('hides a task due tomorrow (noon-anchored) even with an afternoon dayResetTime', () => {
    // WhenPicker anchors calendar-picked due dates at noon, regardless of
    // dayResetTime. With a 2 PM reset and "now" past that reset today, a due
    // date of tomorrow at noon must not collapse into today's logical day —
    // that anchor hour is just where the picker landed, not a signal that
    // the date belongs to the previous logical day.
    mockSettingsState.dayResetTime = '14:00';
    jest.setSystemTime(new Date(2025, 5, 10, 15, 0, 0)); // 3 PM, after today's reset
    const dueDate = new Date(2025, 5, 11, 12, 0, 0).toISOString(); // tomorrow, noon
    expect(isTaskVisible({ ...baseTask, dueDate })).toBe(false);
    mockSettingsState.dayResetTime = '00:00';
  });

  it('hides when both deferUntil (future day) and segment block visibility', () => {
    const task: Task = {
      ...baseTask,
      deferUntil: new Date(2025, 5, 11, 12, 0, 0).toISOString(),
      timeSegments: ['evening'],
    };
    expect(isTaskVisible(task)).toBe(false);
  });

  it('hides tasks whose time window has not started yet', () => {
    // NOW is 10:00 AM
    expect(isTaskVisible({ ...baseTask, windowStart: '12:00', windowEnd: '18:00' })).toBe(false);
  });

  it('shows tasks currently inside their time window', () => {
    expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), windowStart: '08:00', windowEnd: '13:00' })).toBe(true);
  });

  it('hides tasks whose time window has already closed', () => {
    expect(isTaskVisible({ ...baseTask, windowStart: '07:00', windowEnd: '09:00' })).toBe(false);
  });

  it('keeps a windowed task due yesterday visible past midnight until dayResetTime', () => {
    // A task due Jun 10 with an open-ended windowStart, checked at 12:30 AM
    // Jun 11 with a 4 AM reset — still Jun 10's logical day, so the window
    // should still be considered open, not compared against Jun 11's
    // (not-yet-arrived) windowStart.
    mockSettingsState.dayResetTime = '04:00';
    jest.setSystemTime(new Date(2025, 5, 11, 0, 30, 0));
    const dueDate = new Date(2025, 5, 10, 12, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, dueDate, windowStart: '08:00' })).toBe(true);
    mockSettingsState.dayResetTime = '00:00';
  });

  it('hides a project task with no due date, unlike an equivalent non-project task', () => {
    expect(isTaskVisible({ ...baseTask, projectId: 'proj1' })).toBe(false);
  });

  it('shows a project task due today', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, projectId: 'proj1', dueDate })).toBe(true);
  });

  it('hides a project task with a future due date', () => {
    const dueDate = new Date(2025, 5, 11, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, projectId: 'proj1', dueDate })).toBe(false);
  });

});

// ─── isUpcomingToday ───────────────────────────────────────────────────────────

describe('isUpcomingToday', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockSettingsState.dayResetTime = '00:00';
    mockSettingsState.morningStart = '06:00';
  });

  it('is true when the segment threshold has not started today', () => {
    // NOW is 10:00 AM, evening starts at 18:00
    expect(isUpcomingToday({ ...baseTask, timeSegments: ['evening'] })).toBe(true);
  });

  it('leaves out one whose category is closed when its time comes', () => {
    const evening = { ...baseTask, category: 'Work', timeSegments: ['evening'] as Task['timeSegments'] };
    // Tuesday June 10; evening starts at 18:00.
    const work = { name: 'Work', scheduleDays: [1, 2, 3, 4, 5], scheduleStart: '09:00', scheduleEnd: '20:00' } as Category;
    try {
      mockCategorySchedule(work);
      expect(isUpcomingToday(evening)).toBe(true);
      mockCategorySchedule({ ...work, scheduleEnd: '17:00' });
      expect(isUpcomingToday(evening)).toBe(false);
      mockCategorySchedule({ ...work, scheduleDays: [0, 6] });
      expect(isUpcomingToday(evening)).toBe(false);
    } finally {
      mockCategorySchedule(null);
    }
  });

  it('is false once the segment threshold has passed', () => {
    expect(isUpcomingToday({ ...baseTask, timeSegments: ['morning'] })).toBe(false);
  });

  // Later Today is for a task only the clock is holding back. One that won't
  // come back at its segment either was listed there all morning, then dropped.
  it('leaves out a task its segment will not bring back', () => {
    const evening = { ...baseTask, timeSegments: ['evening'] as Task['timeSegments'] };
    registerPausedProjectSource(() => [{ id: 'garden', pausedUntil: '2025-06-20', archived: false, completed: false }]);
    try {
      expect(isUpcomingToday({ ...evening, projectId: 'garden', dueDate: NOW.toISOString() })).toBe(false);
    } finally {
      registerPausedProjectSource(null);
    }
    const blocker = { ...baseTask, id: 'blocker' };
    registerTaskSource(() => [blocker]);
    try {
      expect(isUpcomingToday({ ...evening, id: 'waiter', blockedById: 'blocker' })).toBe(false);
    } finally {
      registerTaskSource(null);
    }
    expect(isUpcomingToday({ ...evening, projectId: 'garden', dueDate: null })).toBe(false);
    expect(isUpcomingToday({ ...evening, polarity: 'negative' })).toBe(false);
    // An unpaused project's dated task is still upcoming.
    expect(isUpcomingToday({ ...evening, projectId: 'garden', dueDate: NOW.toISOString() })).toBe(true);
  });

  it('does not treat an already-started segment as upcoming during the early-morning grace window', () => {
    // dayResetTime and morningStart both 04:00 (setDayResetTime keeps them in
    // sync). At 1:49 AM the wall clock hasn't reached 4 AM yet, so we're
    // still inside *yesterday's* logical day (which began at 4 AM yesterday
    // and is still ongoing) — the morning segment for that logical day
    // started 21+ hours ago, not "later today".
    mockSettingsState.dayResetTime = '04:00';
    mockSettingsState.morningStart = '04:00';
    jest.setSystemTime(new Date(2026, 6, 31, 1, 49, 0)); // Fri Jul 31, 1:49 AM
    const task: Task = { ...baseTask, dueDate: new Date(2026, 6, 30, 12).toISOString(), timeSegments: ['morning'] };
    expect(isUpcomingToday(task)).toBe(false);
    expect(isTaskVisible(task)).toBe(true);
  });

  it('places a segment starting before dayResetTime at the end of the day, except morning', () => {
    // A night that starts at 01:00 under a 4 AM reset is the day's last hours.
    // Placed before the day began, night tasks showed from the day's start.
    mockSettingsState.dayResetTime = '04:00';
    mockSettingsState.morningStart = '03:00';
    mockSettingsState.nightStart = '01:00';
    try {
      jest.setSystemTime(new Date(2025, 5, 10, 10, 0, 0));
      expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['night'] })).toBe(false);
      // Morning first thing is the one segment that must not roll: it has begun.
      expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['morning'] })).toBe(true);
      jest.setSystemTime(new Date(2025, 5, 11, 1, 30, 0)); // still logical June 10
      expect(isTaskVisible({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['night'] })).toBe(true);
    } finally {
      mockSettingsState.dayResetTime = '00:00';
      mockSettingsState.morningStart = '06:00';
      mockSettingsState.nightStart = '21:00';
    }
  });
});

// ─── isTaskWindowActive ────────────────────────────────────────────────────────

describe('isTaskWindowActive', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // 10:00 AM
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is false for a task with no windowStart', () => {
    expect(isTaskWindowActive(baseTask)).toBe(false);
  });

  it('is false before windowStart', () => {
    expect(isTaskWindowActive({ ...baseTask, windowStart: '12:00', windowEnd: '18:00' })).toBe(false);
  });

  it('is true between windowStart and windowEnd', () => {
    expect(isTaskWindowActive({ ...baseTask, windowStart: '08:00', windowEnd: '13:00' })).toBe(true);
  });

  it('is false at/after windowEnd', () => {
    expect(isTaskWindowActive({ ...baseTask, windowStart: '07:00', windowEnd: '09:00' })).toBe(false);
  });

  it('is true with windowStart in the past and no windowEnd (open-ended)', () => {
    expect(isTaskWindowActive({ ...baseTask, windowStart: '08:00', windowEnd: null })).toBe(true);
  });

  it('is false for a completed task', () => {
    expect(isTaskWindowActive({ ...baseTask, completed: true, windowStart: '08:00', windowEnd: '13:00' })).toBe(false);
  });

  // "Act now" on a task nobody can act on: a paused project's, or one waiting
  // on another task.
  it('is false for a task in a paused project or waiting on another', () => {
    const open = { ...baseTask, windowStart: '08:00', windowEnd: '13:00' };
    registerPausedProjectSource(() => [{ id: 'garden', pausedUntil: '2999-01-01', archived: false, completed: false }]);
    try {
      expect(isTaskWindowActive({ ...open, projectId: 'garden' })).toBe(false);
    } finally {
      registerPausedProjectSource(null);
    }
    registerTaskSource(() => [{ ...baseTask, id: 'blocker' }]);
    try {
      expect(isTaskWindowActive({ ...open, id: 'waiter', blockedById: 'blocker' })).toBe(false);
    } finally {
      registerTaskSource(null);
    }
    expect(isTaskWindowActive(open)).toBe(true);
  });
});

// ─── isTaskExpired ─────────────────────────────────────────────────────────────

describe('isTaskExpired', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // 10:00 AM
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is false for a task with no windowEnd', () => {
    expect(isTaskExpired(baseTask)).toBe(false);
  });

  it('is false before windowEnd', () => {
    expect(isTaskExpired({ ...baseTask, windowStart: '08:00', windowEnd: '13:00' })).toBe(false);
  });

  it('is true once windowEnd has passed', () => {
    expect(isTaskExpired({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), windowStart: '07:00', windowEnd: '09:00' })).toBe(true);
  });

  it('is true exactly at windowEnd', () => {
    expect(isTaskExpired({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), windowStart: '07:00', windowEnd: '10:00' })).toBe(true);
  });

  // Waiting on another task: not actionable, so not late. It used to read as
  // Waiting and Expired at once and was sweepable.
  it('is false for a task waiting on another, however long its window has been closed', () => {
    const closed = { ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), windowStart: '07:00', windowEnd: '09:00' };
    registerTaskSource(() => [{ ...baseTask, id: 'blocker' }]);
    try {
      const waiter = { ...closed, id: 'waiter', blockedById: 'blocker' };
      expect(isTaskExpired(waiter)).toBe(false);
      expect(isTaskSweepable(waiter, 0)).toBe(false);
      // Once the blocker is done it is late like any other.
      registerTaskSource(() => [{ ...baseTask, id: 'blocker', completed: true }]);
      expect(isTaskExpired(waiter)).toBe(true);
    } finally {
      registerTaskSource(null);
    }
  });

  // A window that runs into the small hours ("22:00–02:00"). Both gates anchor
  // to one logical day, so taken literally the task is past 02:00 from 02:00
  // onward — expired before it ever opened, and never visible once.
  it('is false all day for a window whose end is not after its start', () => {
    const nightly = { ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), windowStart: '22:00', windowEnd: '02:00' };
    expect(isTaskExpired(nightly)).toBe(false);
    jest.setSystemTime(new Date(2025, 5, 10, 23, 30, 0));
    expect(isTaskExpired(nightly)).toBe(false);
    expect(isTaskVisible(nightly)).toBe(true);
    expect(isTaskWindowActive(nightly)).toBe(true);
  });

  // "Before 1am tonight" under a 4 AM reset: 01:00 is earlier than the day's
  // start, so it belongs to the small hours at the day's end. It used to be
  // placed on the day start's own date, closing three hours before the day
  // began, so the task was expired (and swept under Immediately) all day.
  it('closes a window ending before dayResetTime at the end of the logical day', () => {
    mockSettingsState.dayResetTime = '04:00';
    try {
      const dueDate = new Date(2025, 5, 10, 12, 0, 0).toISOString();
      const task = { ...baseTask, dueDate, windowEnd: '01:00' };
      expect(isTaskExpired(task)).toBe(false);
      expect(isTaskSweepable(task, 0)).toBe(false);
      jest.setSystemTime(new Date(2025, 5, 11, 0, 30, 0)); // still logical June 10
      expect(isTaskExpired(task)).toBe(false);
      jest.setSystemTime(new Date(2025, 5, 11, 1, 30, 0));
      expect(isTaskExpired(task)).toBe(true);
    } finally {
      mockSettingsState.dayResetTime = '00:00';
    }
  });

  it('is false for a window with identical start and end', () => {
    expect(isTaskExpired({ ...baseTask, windowStart: '09:00', windowEnd: '09:00' })).toBe(false);
  });

  // windowEnd alone never puts a task on Today (see hasNoDateSignal) — it sits
  // in Unscheduled — so there's no day for it to be late for. It used to read
  // as expired from that clock time onward on every day forever, which handed
  // it to autoRemoveExpiredTasks.
  it('is false for a task carrying only a windowEnd, today and years later', () => {
    const someday = { ...baseTask, priority: 3 as const, windowEnd: '09:00' };
    expect(isTaskExpired(someday)).toBe(false);
    expect(isUnscheduledTask(someday)).toBe(true);
    jest.setSystemTime(new Date(2030, 5, 10, 18, 0, 0));
    expect(isTaskExpired(someday)).toBe(false);
  });

  it('is false for an undated project task with a windowEnd', () => {
    expect(isTaskExpired({ ...baseTask, projectId: 'p1', windowEnd: '09:00' })).toBe(false);
  });

  // A window says when in a day, not which day, so with no date there is no day
  // for it to have closed on (see hasNoDateSignal).
  it('does not expire an undated task, however long its window has been closed', () => {
    expect(isTaskExpired({ ...baseTask, windowStart: '07:00', windowEnd: '09:00' })).toBe(false);
  });

  it('is false for a completed task', () => {
    expect(isTaskExpired({ ...baseTask, completed: true, windowEnd: '09:00' })).toBe(false);
  });

  it('is false when the task is due on a future day, even if the clock time has passed', () => {
    const dueDate = new Date(2025, 5, 11, 0, 0, 0).toISOString(); // tomorrow
    expect(isTaskExpired({ ...baseTask, dueDate, windowEnd: '09:00' })).toBe(false);
  });

  it('is true when the task was due on a past day and the window has closed', () => {
    const dueDate = new Date(2025, 5, 8, 0, 0, 0).toISOString(); // 2 days ago
    expect(isTaskExpired({ ...baseTask, dueDate, windowEnd: '09:00' })).toBe(true);
  });
});

// ─── isCompletionOnTime ────────────────────────────────────────────────────────
// #1255: what makes a completion "late" for Task.streakRequiresWindow — a
// task with no window has nothing to be late against, an explicit
// windowStart/windowEnd reuses effectiveWindowEnd (same as expiry), and a
// timeSegments-only task's window ends at the start of the next segment
// (morningStart=06:00, afternoonStart=12:00, eveningStart=18:00,
// nightStart=21:00 — see mockSettingsState).

describe('isCompletionOnTime', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is true for a task with no window at all', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 23, 59, 0));
    expect(isCompletionOnTime(baseTask, new Date())).toBe(true);
  });

  it('follows an explicit windowStart/windowEnd, same as effectiveWindowEnd', () => {
    const windowed = { ...baseTask, windowStart: '08:00', windowEnd: '13:00' };
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 12, 59, 0));
    expect(isCompletionOnTime(windowed, new Date())).toBe(true);
    jest.setSystemTime(new Date(2025, 5, 10, 13, 0, 0));
    expect(isCompletionOnTime(windowed, new Date())).toBe(false);
  });

  it('goes by when it was done, not when it was recorded', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 18, 0, 0));
    const morningHabit = { ...baseTask, timeSegments: ['morning'] as Task['timeSegments'] };
    expect(isCompletionOnTime(morningHabit, new Date(2025, 5, 10, 8, 0, 0))).toBe(true);
  });

  it('is true for a windowStart with no windowEnd (open-ended, nothing to be late against)', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2030, 5, 10, 18, 0, 0));
    expect(isCompletionOnTime({ ...baseTask, windowStart: '08:00', windowEnd: null }, new Date())).toBe(true);
  });

  it('a morning-only task is on time up to afternoonStart', () => {
    const morningHabit: Task = { ...baseTask, timeSegments: ['morning'] };
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 11, 59, 0));
    expect(isCompletionOnTime(morningHabit, new Date())).toBe(true);
    jest.setSystemTime(new Date(2025, 5, 10, 12, 0, 0));
    expect(isCompletionOnTime(morningHabit, new Date())).toBe(false);
  });

  // The brush-teeth-at-11pm example from #1255 itself.
  it('a morning-only task completed at 11pm is late', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
    expect(isCompletionOnTime({ ...baseTask, timeSegments: ['morning'] }, new Date())).toBe(false);
  });

  it('uses the latest of several segments', () => {
    const morningAndEvening: Task = { ...baseTask, timeSegments: ['morning', 'evening'] };
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 20, 59, 0)); // before nightStart
    expect(isCompletionOnTime(morningAndEvening, new Date())).toBe(true);
    jest.setSystemTime(new Date(2025, 5, 10, 21, 0, 0)); // nightStart
    expect(isCompletionOnTime(morningAndEvening, new Date())).toBe(false);
  });

  // Anchored to the task's own dueDate (June 10), not to "today" at
  // evaluation time — recomputed against "today" every call, this boundary
  // would be tautologically always in the future (tomorrow can never have
  // already arrived relative to whatever "now" the check runs at), and would
  // never actually catch a late completion. See streakWindowAnchor.
  it('a night-only task runs to the next day\'s morningStart', () => {
    const nightHabit: Task = { ...baseTask, timeSegments: ['night'], dueDate: new Date(2025, 5, 10).toISOString() };
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
    expect(isCompletionOnTime(nightHabit, new Date())).toBe(true);
    jest.setSystemTime(new Date(2025, 5, 11, 5, 59, 0));
    expect(isCompletionOnTime(nightHabit, new Date())).toBe(true);
    jest.setSystemTime(new Date(2025, 5, 11, 6, 0, 0));
    expect(isCompletionOnTime(nightHabit, new Date())).toBe(false);
  });

  // The window sits on the day the task was moved to. Measured from the old
  // dueDate, a completion inside Thursday's window read as late.
  it('measures a deferred task\'s window on the day it was moved to', () => {
    const deferred = {
      ...baseTask, windowStart: '08:00', windowEnd: '13:00',
      dueDate: new Date(2025, 5, 9, 0, 0, 0).toISOString(),
      deferUntil: new Date(2025, 5, 10, 0, 0, 0).toISOString(),
    };
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 12, 0, 0));
    expect(isCompletionOnTime(deferred, new Date())).toBe(true);
    jest.setSystemTime(new Date(2025, 5, 10, 13, 0, 0));
    expect(isCompletionOnTime(deferred, new Date())).toBe(false);
  });

  it('an explicit windowEnd takes precedence over timeSegments when both are set', () => {
    const both: Task = { ...baseTask, timeSegments: ['morning'], windowStart: '08:00', windowEnd: '20:00' };
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 15, 0, 0)); // past the morning segment, before windowEnd
    expect(isCompletionOnTime(both, new Date())).toBe(true);
  });
});

// ─── isTaskSweepable ───────────────────────────────────────────────────────────
// The one gate sweepExpiredTasks actually deletes on — isTaskExpired plus a
// grace period (issue #898).

describe('isTaskSweepable', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // 2025-06-10, 10:00 AM
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is false when the setting is Never (null), no matter how expired the task is', () => {
    const dueDate = new Date(2025, 4, 1, 0, 0, 0).toISOString(); // over a month ago
    const task = { ...baseTask, dueDate, windowStart: '07:00', windowEnd: '09:00' };
    expect(isTaskSweepable(task, null)).toBe(false);
  });

  it('is false for a task that has not expired yet, at any grace setting', () => {
    const task = { ...baseTask, windowStart: '08:00', windowEnd: '13:00' }; // not yet closed
    expect(isTaskSweepable(task, 0)).toBe(false);
    expect(isTaskSweepable(task, 1)).toBe(false);
    expect(isTaskSweepable(task, 7)).toBe(false);
    expect(isTaskSweepable(task, 30)).toBe(false);
  });

  it('is true immediately once expired when the grace is 0 (Immediately)', () => {
    const dueDate = new Date(2025, 5, 8, 0, 0, 0).toISOString(); // 2 days ago
    const task = { ...baseTask, dueDate, windowStart: '07:00', windowEnd: '09:00' };
    expect(isTaskSweepable(task, 0)).toBe(true);
  });

  it('is false the moment a task expires when a grace period is set', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString(); // today
    const task = { ...baseTask, dueDate, windowStart: '07:00', windowEnd: '09:00' };
    expect(isTaskExpired(task)).toBe(true);
    expect(isTaskSweepable(task, 1)).toBe(false);
    expect(isTaskSweepable(task, 7)).toBe(false);
  });

  it('is false while inside the grace period, true once it elapses', () => {
    // Window closed at 09:00 on 2025-06-03; the 7-day grace period's cutoff is
    // 09:00 on 2025-06-10. Both checks sit at 10:00 so isTaskExpired's own
    // today-anchored windowEnd check (see getWindowThreshold) is satisfied on
    // both days, isolating what the grace period itself is gating.
    const dueDate = new Date(2025, 5, 3, 0, 0, 0).toISOString();
    const task = { ...baseTask, dueDate, windowStart: '07:00', windowEnd: '09:00' };

    jest.setSystemTime(new Date(2025, 5, 9, 10, 0, 0)); // 6 days later — inside grace
    expect(isTaskExpired(task)).toBe(true);
    expect(isTaskSweepable(task, 7)).toBe(false);

    jest.setSystemTime(new Date(2025, 5, 10, 10, 0, 0)); // 7 days later — grace elapsed
    expect(isTaskSweepable(task, 7)).toBe(true);
  });

  // The grace clock starts on the day the window closed *for the task as it now
  // sits*. Anchored on the stale dueDate, a task deferred from June 3 to June 8
  // was swept the moment it expired instead of 7 days after June 8.
  it('starts the grace period on the day a deferred task was moved to', () => {
    const task = {
      ...baseTask, windowStart: '07:00', windowEnd: '09:00',
      dueDate: new Date(2025, 5, 3, 0, 0, 0).toISOString(),
      deferUntil: new Date(2025, 5, 8, 0, 0, 0).toISOString(),
    };
    expect(isTaskExpired(task)).toBe(true); // June 10, 10:00; window closed 09:00
    expect(isTaskSweepable(task, 7)).toBe(false);

    jest.setSystemTime(new Date(2025, 5, 15, 10, 0, 0)); // 7 days after June 8
    expect(isTaskSweepable(task, 7)).toBe(true);
  });

  // A task carrying only windowStart/windowEnd (no dueDate/deferUntil) re-expires
  // every day rather than on one fixed day — see windowClosedAt's fallback.
  // With no day to measure a grace period from, only Immediately ever sweeps it.
  it('never sweeps a window-only task with no day, even Immediately', () => {
    const task = { ...baseTask, windowStart: '07:00', windowEnd: '09:00' };
    expect(isTaskExpired(task)).toBe(false);
    expect(isTaskSweepable(task, 0)).toBe(false);
    expect(isTaskSweepable(task, 1)).toBe(false);
  });

  it('respects the same "no day to be late for" gate isTaskExpired does', () => {
    const someday = { ...baseTask, priority: 3 as const, windowEnd: '09:00' }; // no windowStart
    expect(isTaskExpired(someday)).toBe(false);
    expect(isTaskSweepable(someday, 0)).toBe(false);
  });
});

// ─── isTaskDeferred ───────────────────────────────────────────────────────────

describe('isTaskDeferred', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns false for completed tasks', () => {
    expect(isTaskDeferred({ ...baseTask, completed: true })).toBe(false);
  });

  it('returns false for archived tasks', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0).toISOString();
    expect(isTaskDeferred({ ...baseTask, archived: true, deferUntil })).toBe(false);
  });

  it('returns false for a task with no constraints (no date to defer to, belongs in Inbox/Unscheduled)', () => {
    expect(isTaskDeferred(baseTask)).toBe(false);
  });

  it('returns true for tasks deferred to a future day', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0).toISOString();
    expect(isTaskDeferred({ ...baseTask, deferUntil })).toBe(true);
  });

  it('returns true when evening segment has not started yet', () => {
    expect(isTaskDeferred({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), timeSegments: ['evening'] })).toBe(true);
  });

  it('returns false when morning segment has already started', () => {
    expect(isTaskDeferred({ ...baseTask, timeSegments: ['morning'] })).toBe(false);
  });

  it('returns true for tasks with a future due date', () => {
    const dueDate = new Date(2025, 5, 15, 0, 0, 0).toISOString();
    expect(isTaskDeferred({ ...baseTask, dueDate })).toBe(true);
  });

  it('returns false (not deferred) for overdue tasks', () => {
    const dueDate = new Date(2025, 5, 5, 0, 0, 0).toISOString();
    expect(isTaskDeferred({ ...baseTask, dueDate })).toBe(false);
  });

  it('returns false for an expired task (it belongs in the Expired bucket, not Later)', () => {
    expect(isTaskDeferred({ ...baseTask, windowStart: '07:00', windowEnd: '09:00' })).toBe(false);
  });

  it('returns true for a task whose window has not started yet today', () => {
    expect(isTaskDeferred({ ...baseTask, dueDate: new Date(2025, 5, 10, 12).toISOString(), windowStart: '12:00', windowEnd: '18:00' })).toBe(true);
  });

  it('returns false for an undated project task (it belongs in its project, not Later)', () => {
    expect(isTaskDeferred({ ...baseTask, projectId: 'proj1' })).toBe(false);
  });

  it('returns true for a project task with a future due date', () => {
    const dueDate = new Date(2025, 5, 15, 0, 0, 0).toISOString();
    expect(isTaskDeferred({ ...baseTask, projectId: 'proj1', dueDate })).toBe(true);
  });

});

// ─── isRecurrenceNotYetDue ────────────────────────────────────────────────────

describe('isRecurrenceNotYetDue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns false for a non-recurring task with a future due date', () => {
    const dueDate = new Date(2025, 5, 15, 0, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'none', dueDate })).toBe(false);
  });

  it('returns true for a recurring task due on a future day', () => {
    const dueDate = new Date(2025, 5, 15, 0, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'daily', dueDate })).toBe(true);
  });

  it('returns true for a recurring task deferred to a future day', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'daily', deferUntil })).toBe(true);
  });

  it('returns false for a recurring task due today', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'daily', dueDate })).toBe(false);
  });

  it('returns false for a recurring task hidden only behind a same-day time segment', () => {
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'daily', timeSegments: ['evening'] })).toBe(false);
  });

  it('returns false for a completed recurring task', () => {
    const dueDate = new Date(2025, 5, 15, 0, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'daily', dueDate, completed: true })).toBe(false);
  });

  it('returns true for an hours-recurrence task still short of its precise deferUntil, even later today', () => {
    const deferUntil = new Date(2025, 5, 10, 12, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'hours', deferUntil })).toBe(true);
  });

  it('returns false for an hours-recurrence task once its precise deferUntil has passed', () => {
    const deferUntil = new Date(2025, 5, 10, 9, 0, 0).toISOString();
    expect(isRecurrenceNotYetDue({ ...baseTask, recurrenceType: 'hours', deferUntil })).toBe(false);
  });
});

// ─── isLiveRecurring ──────────────────────────────────────────────────────────

describe('isLiveRecurring', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns false for a non-recurring task', () => {
    expect(isLiveRecurring({ ...baseTask, recurrenceType: 'none' })).toBe(false);
  });

  it('returns false for a completed recurring task', () => {
    expect(isLiveRecurring({ ...baseTask, recurrenceType: 'daily', completed: true })).toBe(false);
  });

  it('returns true for a not-yet-completed recurring task with a next occurrence', () => {
    expect(isLiveRecurring({ ...baseTask, recurrenceType: 'daily' })).toBe(true);
  });

  it('returns false once the series has ended (recurrenceEndDate already passed)', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    const recurrenceEndDate = new Date(2025, 5, 10, 0, 0, 0).toISOString(); // next due would exceed this
    expect(isLiveRecurring({ ...baseTask, recurrenceType: 'daily', dueDate, recurrenceEndDate })).toBe(false);
  });

  it('returns false once recurrenceCount has run out', () => {
    expect(isLiveRecurring({ ...baseTask, recurrenceType: 'daily', recurrenceCount: 1 })).toBe(false);
  });
});

// ─── isMissableMealPlanTask ───────────────────────────────────────────────────

describe('isMissableMealPlanTask', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns false for a task not generated by the meal-plan slot generator', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isMissableMealPlanTask({ ...baseTask, generatedKind: null, dueDate })).toBe(false);
    expect(isMissableMealPlanTask({ ...baseTask, generatedKind: 'groceryUseUp', dueDate })).toBe(false);
  });

  it('returns true for a meal-plan task due today', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isMissableMealPlanTask({ ...baseTask, generatedKind: 'mealSlot', dueDate })).toBe(true);
  });

  it('returns false for a meal-plan task due on a future day — nothing to have missed yet', () => {
    const dueDate = new Date(2025, 5, 15, 0, 0, 0).toISOString();
    expect(isMissableMealPlanTask({ ...baseTask, generatedKind: 'mealSlot', dueDate })).toBe(false);
  });

  it('returns false for an already-completed meal-plan task', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isMissableMealPlanTask({ ...baseTask, generatedKind: 'mealSlot', dueDate, completed: true })).toBe(false);
  });
});

// ─── getVisibleAt ─────────────────────────────────────────────────────────────

describe('getVisibleAt', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns now when there are no constraints', () => {
    const result = getVisibleAt(baseTask);
    expect(result.getTime()).toBe(NOW.getTime());
  });

  it('returns the deferUntil day start when deferred to a future day', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0);
    const task: Task = { ...baseTask, deferUntil: deferUntil.toISOString() };
    const result = getVisibleAt(task);
    expect(result.getDate()).toBe(11);
  });

  // An 'hours' recurrence's deferUntil is the exact moment, not a day start —
  // "noon today" at 10 AM has to surface at noon, not at today's midnight.
  it('returns the precise instant for an hours-recurrence deferUntil, not its day start', () => {
    const deferUntil = new Date(2025, 5, 10, 12, 0, 0);
    const task: Task = { ...baseTask, recurrenceType: 'hours', deferUntil: deferUntil.toISOString() };
    const result = getVisibleAt(task);
    expect(result.getTime()).toBe(deferUntil.getTime());
  });

  it('returns earliest segment threshold when no segment has started today', () => {
    // NOW is 10:00 AM, evening starts at 18:00
    const task: Task = { ...baseTask, timeSegments: ['evening'] };
    const result = getVisibleAt(task);
    expect(result.getHours()).toBe(18);
    expect(result.getMinutes()).toBe(0);
    expect(result.getDate()).toBe(10);
  });

  it('returns afternoon start when afternoon has not started', () => {
    const task: Task = { ...baseTask, timeSegments: ['afternoon'] };
    const result = getVisibleAt(task);
    expect(result.getHours()).toBe(12);
    expect(result.getMinutes()).toBe(0);
  });

  it('returns earliest of multiple segments when none have started', () => {
    // afternoon (12:00) is earlier than evening (18:00), both are future at 10 AM
    const task: Task = { ...baseTask, timeSegments: ['evening', 'afternoon'] };
    const result = getVisibleAt(task);
    expect(result.getHours()).toBe(12);
  });

  it('returns dueDate day start when due date is in the future', () => {
    const dueDate = new Date(2025, 5, 11, 0, 0, 0);
    const task: Task = { ...baseTask, dueDate: dueDate.toISOString() };
    const result = getVisibleAt(task);
    expect(result.getDate()).toBe(11);
    expect(result.getHours()).toBe(0);
  });

  it('applies earliest segment to the deferUntil day', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0);
    const task: Task = { ...baseTask, deferUntil: deferUntil.toISOString(), timeSegments: ['evening'] };
    const result = getVisibleAt(task);
    expect(result.getDate()).toBe(11);
    expect(result.getHours()).toBe(18);
  });

  it('ignores past deferUntil when building candidates', () => {
    const deferUntil = new Date(2025, 5, 10, 8, 0, 0); // 8 AM today, before NOW
    const task: Task = { ...baseTask, deferUntil: deferUntil.toISOString() };
    const result = getVisibleAt(task);
    expect(result.getTime()).toBe(NOW.getTime());
  });

  it('returns windowStart threshold when the window has not started today', () => {
    const task: Task = { ...baseTask, windowStart: '12:00', windowEnd: '18:00' };
    const result = getVisibleAt(task);
    expect(result.getHours()).toBe(12);
    expect(result.getMinutes()).toBe(0);
    expect(result.getDate()).toBe(10);
  });

  it('returns now when already inside the time window', () => {
    const task: Task = { ...baseTask, windowStart: '08:00', windowEnd: '13:00' };
    const result = getVisibleAt(task);
    expect(result.getTime()).toBe(NOW.getTime());
  });

  it('applies windowStart to a future dueDate day', () => {
    const dueDate = new Date(2025, 5, 11, 0, 0, 0);
    const task: Task = { ...baseTask, dueDate: dueDate.toISOString(), windowStart: '08:00', windowEnd: '13:00' };
    const result = getVisibleAt(task);
    expect(result.getDate()).toBe(11);
    expect(result.getHours()).toBe(8);
  });
});

// ─── Category schedule visibility ─────────────────────────────────────────────
// NOW = Tuesday June 10, 2025 at 10:00 AM (getDay() === 2)
// workCategory = Mon–Fri, 09:00–18:00

describe('category schedule — isTaskVisible', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    mockCategorySchedule(workCategory);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCategorySchedule(null);
  });

  // These cases test category-schedule gating specifically, so every task
  // carries a due date of today — otherwise the lack of a date signal alone
  // (see isTaskVisible's Inbox/Unscheduled gate) would hide it regardless of
  // category, muddying what's actually under test here.
  const dueToday = new Date(2025, 5, 10, 0, 0, 0).toISOString();

  it('shows work task on a weekday within work hours', () => {
    // Tuesday 10:00 AM — inside Mon–Fri 09:00–18:00
    expect(isTaskVisible({ ...baseTask, category: 'Work', dueDate: dueToday })).toBe(true);
  });

  it('hides work task on a weekend', () => {
    // June 14, 2025 = Saturday
    jest.setSystemTime(new Date(2025, 5, 14, 10, 0, 0));
    expect(isTaskVisible({ ...baseTask, category: 'Work', dueDate: dueToday })).toBe(false);
  });

  it('hides work task before start time on a weekday', () => {
    // Tuesday 8:00 AM — before 09:00
    jest.setSystemTime(new Date(2025, 5, 10, 8, 0, 0));
    expect(isTaskVisible({ ...baseTask, category: 'Work', dueDate: dueToday })).toBe(false);
  });

  it('hides work task after end time on a weekday', () => {
    // Tuesday 19:00 — after 18:00
    jest.setSystemTime(new Date(2025, 5, 10, 19, 0, 0));
    expect(isTaskVisible({ ...baseTask, category: 'Work', dueDate: dueToday })).toBe(false);
  });

  it('shows task with no category regardless of work schedule', () => {
    expect(isTaskVisible({ ...baseTask, dueDate: dueToday })).toBe(true);
  });

  it('shows task in a different category not in work schedule', () => {
    expect(isTaskVisible({ ...baseTask, category: 'Personal', dueDate: dueToday })).toBe(true);
  });
});

describe('isCategoryScheduledDay', () => {
  afterEach(() => mockCategorySchedule(null));

  it('is true for a scheduled weekday', () => {
    mockCategorySchedule(workCategory);
    // Tuesday June 10, 2025
    expect(isCategoryScheduledDay('Work', new Date(2025, 5, 10))).toBe(true);
  });

  it('is false for a weekend the schedule excludes', () => {
    mockCategorySchedule(workCategory);
    // Saturday June 14, 2025
    expect(isCategoryScheduledDay('Work', new Date(2025, 5, 14))).toBe(false);
  });

  it('ignores the hour-of-day window, unlike isCategoryScheduleActive', () => {
    mockCategorySchedule(workCategory);
    // Tuesday at 3am — well outside 09:00–18:00, but still a scheduled day.
    expect(isCategoryScheduledDay('Work', new Date(2025, 5, 10, 3, 0, 0))).toBe(true);
  });

  it('is true for no category', () => {
    mockCategorySchedule(workCategory);
    expect(isCategoryScheduledDay(null, new Date(2025, 5, 14))).toBe(true);
  });

  it('is true for a category with no schedule', () => {
    mockCategorySchedule(null);
    expect(isCategoryScheduledDay('Work', new Date(2025, 5, 14))).toBe(true);
  });

  it('is true for a category not in the schedule (e.g. a different one)', () => {
    mockCategorySchedule(workCategory);
    expect(isCategoryScheduledDay('Personal', new Date(2025, 5, 14))).toBe(true);
  });
});

describe('category schedule — getVisibleAt', () => {
  afterEach(() => {
    jest.useRealTimers();
    mockCategorySchedule(null);
  });

  it('returns start time today when before the window on a valid day', () => {
    // Tuesday 8:00 AM — before 09:00 start
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 8, 0, 0));
    mockCategorySchedule(workCategory);
    const result = getVisibleAt({ ...baseTask, category: 'Work' });
    expect(result.getHours()).toBe(9);
    expect(result.getMinutes()).toBe(0);
    expect(result.getDate()).toBe(10);
  });

  it('returns Monday 09:00 when called on Saturday', () => {
    // Saturday June 14 at 10:00 AM → next window is Monday June 16 09:00
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 14, 10, 0, 0));
    mockCategorySchedule(workCategory);
    const result = getVisibleAt({ ...baseTask, category: 'Work' });
    expect(result.getDay()).toBe(1); // Monday
    expect(result.getHours()).toBe(9);
    expect(result.getMinutes()).toBe(0);
  });

  it('returns next day start when after work hours on a weekday', () => {
    // Tuesday 19:00 — after 18:00 → next window is Wednesday 09:00
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 19, 0, 0));
    mockCategorySchedule(workCategory);
    const result = getVisibleAt({ ...baseTask, category: 'Work' });
    expect(result.getDay()).toBe(3); // Wednesday
    expect(result.getHours()).toBe(9);
  });
});

// ─── Category schedule across midnight ────────────────────────────────────────
// Both halves of the same anchoring bug: the window used to be compared against
// raw wall-clock minutes and the wall-clock day-of-week, so it closed at
// midnight no matter where dayResetTime sat, and a window running into the
// small hours was unsatisfiable (end minutes below start minutes) and so never
// opened at all.

const eveningCategory: Category = {
  id: 'cat-evening',
  name: 'Evening Tasks',
  scheduleDays: [0, 1, 2, 3, 4, 5, 6],
  scheduleStart: '17:00',
  scheduleEnd: '02:00',
  hideOnVacation: false,
  excludeFromSuggestions: false,
  excludeFromNewTasksBanner: false,
  slotIn: false,
  defaultTimeSegments: [],
  sortOrder: 1,
  emoji: null,
  backfillDismissedFields: [],
};

describe('category schedule — across midnight', () => {
  // Tuesday June 10's logical day, under a 4 AM reset: still running at
  // 00:30 on Wednesday the 11th.
  const dueTuesday = new Date(2025, 5, 10, 0, 0, 0).toISOString();

  beforeEach(() => {
    jest.useFakeTimers();
    mockSettingsState.dayResetTime = '04:00';
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCategorySchedule(null);
    mockSettingsState.dayResetTime = '00:00';
  });

  it('keeps an evening category showing past midnight, until its own end time', () => {
    mockCategorySchedule(eveningCategory);
    jest.setSystemTime(new Date(2025, 5, 11, 0, 30, 0)); // 00:30, still Tuesday's day
    expect(isTaskVisible({ ...baseTask, category: 'Evening Tasks', dueDate: dueTuesday })).toBe(true);
  });

  it('closes the window at its end time in the small hours, not at midnight', () => {
    mockCategorySchedule(eveningCategory);
    jest.setSystemTime(new Date(2025, 5, 11, 2, 30, 0)); // 02:30 — past the 02:00 end
    expect(isTaskVisible({ ...baseTask, category: 'Evening Tasks', dueDate: dueTuesday })).toBe(false);
  });

  it('reads the day-of-week off the logical day, not the wall clock', () => {
    // Mon–Thu evenings. At 00:30 on Friday the logical day is still Thursday,
    // so the schedule is on — the wall clock's Friday must not end it early.
    mockCategorySchedule({ ...eveningCategory, scheduleDays: [1, 2, 3, 4] });
    jest.setSystemTime(new Date(2025, 5, 13, 0, 30, 0)); // Fri Jun 13, 00:30
    const dueThursday = new Date(2025, 5, 12, 0, 0, 0).toISOString();
    expect(isTaskVisible({ ...baseTask, category: 'Evening Tasks', dueDate: dueThursday })).toBe(true);
  });

  it('does not open the window before its start time on the logical day', () => {
    mockCategorySchedule(eveningCategory);
    jest.setSystemTime(new Date(2025, 5, 10, 16, 0, 0)); // 16:00 — before the 17:00 start
    expect(isTaskVisible({ ...baseTask, category: 'Evening Tasks', dueDate: dueTuesday })).toBe(false);
  });

  it('treats a window straddling the reset itself as running to the end of the day', () => {
    // 02:00–06:00 under a 4 AM reset: the end lands before the start on the
    // logical day's timeline, so there is no closing time to honour.
    mockCategorySchedule({ ...eveningCategory, scheduleStart: '02:00', scheduleEnd: '06:00' });
    jest.setSystemTime(new Date(2025, 5, 11, 3, 0, 0));
    expect(isTaskVisible({ ...baseTask, category: 'Evening Tasks', dueDate: dueTuesday })).toBe(true);
  });

  it('sends a closed window to a next start the task will actually show at', () => {
    mockCategorySchedule(eveningCategory);
    jest.setSystemTime(new Date(2025, 5, 11, 3, 0, 0)); // past 02:00, still Tuesday's day
    const result = getVisibleAt({ ...baseTask, category: 'Evening Tasks', dueDate: dueTuesday });
    expect(result.getDate()).toBe(11);
    expect(result.getHours()).toBe(17);
  });
});

// ─── Category hidden on vacation ──────────────────────────────────────────────

const errandsCategory: Category = {
  id: 'cat-errands',
  name: 'Errands',
  scheduleDays: null,
  scheduleStart: null,
  scheduleEnd: null,
  hideOnVacation: true,
  excludeFromSuggestions: false,
  excludeFromNewTasksBanner: false,
  slotIn: false,
  defaultTimeSegments: [],
  sortOrder: 1,
  emoji: null,
  backfillDismissedFields: [],
};

describe('category hide-on-vacation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    mockCategorySchedule(errandsCategory);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCategorySchedule(null);
    mockSettingsState.vacationMode = false;
  });

  // Same reasoning as the category-schedule block above: give every task a
  // due date of today so vacation-category gating is isolated from the
  // separate Inbox/Unscheduled date-signal gate.
  const dueToday = new Date(2025, 5, 10, 0, 0, 0).toISOString();

  it('hides tasks in a hidden category while vacation mode is on', () => {
    mockSettingsState.vacationMode = true;
    expect(isTaskVisible({ ...baseTask, category: 'Errands', dueDate: dueToday })).toBe(false);
  });

  it('shows tasks in a hidden category when vacation mode is off', () => {
    mockSettingsState.vacationMode = false;
    expect(isTaskVisible({ ...baseTask, category: 'Errands', dueDate: dueToday })).toBe(true);
  });

  it('does not treat the task as deferred (hidden everywhere, not surfaced on Later)', () => {
    mockSettingsState.vacationMode = true;
    expect(isTaskDeferred({ ...baseTask, category: 'Errands', dueDate: dueToday })).toBe(false);
  });

  it('leaves tasks in other categories visible during vacation mode', () => {
    mockSettingsState.vacationMode = true;
    expect(isTaskVisible({ ...baseTask, category: 'Work', dueDate: dueToday })).toBe(true);
    expect(isTaskVisible({ ...baseTask, category: null, dueDate: dueToday })).toBe(true);
  });
});

// ─── isTaskNew ─────────────────────────────────────────────────────────────────

describe('isTaskNew', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // June 10, 2025, 10:00 AM
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is false for a task with no scheduling constraints', () => {
    expect(isTaskNew(baseTask)).toBe(false);
  });

  it('is false for a completed task even if its due day just arrived', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskNew({ ...baseTask, completed: true, dueDate })).toBe(false);
  });

  it('is true when a task becomes visible on its due day and has never been seen', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskNew({ ...baseTask, dueDate })).toBe(true);
  });

  it('is false when the due day has not arrived yet (task is hidden)', () => {
    const dueDate = new Date(2025, 5, 11, 0, 0, 0).toISOString();
    expect(isTaskNew({ ...baseTask, dueDate })).toBe(false);
  });

  it('is true when a deferred task’s day has just arrived and has never been seen', () => {
    const deferUntil = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskNew({ ...baseTask, deferUntil })).toBe(true);
  });

  it('is true when a same-day time segment threshold has just passed and has never been seen', () => {
    // morning started at 6 AM, NOW is 10 AM
    expect(isTaskNew({ ...baseTask, timeSegments: ['morning'] })).toBe(true);
  });

  it('is false while the time segment threshold has not passed yet', () => {
    expect(isTaskNew({ ...baseTask, timeSegments: ['evening'] })).toBe(false);
  });

  it('is false once seenAt is after the task became visible', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    const seenAt = new Date(2025, 5, 10, 9, 0, 0).toISOString(); // after due-day start
    expect(isTaskNew({ ...baseTask, dueDate, seenAt })).toBe(false);
  });

  it('is true again if seenAt predates the day the task became visible', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    const seenAt = new Date(2025, 5, 9, 9, 0, 0).toISOString(); // before due-day start
    expect(isTaskNew({ ...baseTask, dueDate, seenAt })).toBe(true);
  });

  it('is false for a task only gated by windowStart (not a day-turnover cause)', () => {
    expect(isTaskNew({ ...baseTask, windowStart: '08:00', windowEnd: '13:00' })).toBe(false);
  });

  it('is false for a task whose category is excluded from the new todos banner', () => {
    mockCategorySchedule({ ...workCategory, excludeFromNewTasksBanner: true });
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskNew({ ...baseTask, category: workCategory.name, dueDate })).toBe(false);
    mockCategorySchedule(null);
  });

  it('is unaffected by other categories being excluded from the new todos banner', () => {
    mockCategorySchedule({ ...workCategory, excludeFromNewTasksBanner: true });
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    expect(isTaskNew({ ...baseTask, category: null, dueDate })).toBe(true);
    mockCategorySchedule(null);
  });
});

// ─── isTaskNew, for the gate that isn't a clock ───────────────────────────────

// Being held back is the one reason a task is hidden that no day turnover
// resolves (see isHeldBack), so until getReleasedFromHoldAt it was also the one
// release nothing marked. Every task here is dated today and seen at 9 AM, an
// hour before NOW: the day gates have all passed and been acknowledged, so the
// only thing left that can make a row new is the hold coming off.
describe('isTaskNew when a hold comes off', () => {
  const dueToday = new Date(2025, 5, 10, 0, 0, 0).toISOString();
  const seenAt = new Date(2025, 5, 10, 9, 0, 0).toISOString();
  const releasedAt = new Date(2025, 5, 10, 9, 30, 0).toISOString();

  const blocker: Task = { ...baseTask, id: 'blocker', title: 'Get the quote' };
  const waiter: Task = {
    ...baseTask,
    id: 'waiter',
    title: 'Book the plumber',
    blockedById: 'blocker',
    dueDate: dueToday,
    seenAt,
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    registerTaskSource(null);
    jest.useRealTimers();
  });

  it('is false while the blocker is still open, because the waiter is still hidden', () => {
    registerTaskSource(() => [blocker, waiter]);
    expect(isTaskNew(waiter)).toBe(false);
  });

  it('is true once the blocker is completed', () => {
    registerTaskSource(() => [{ ...blocker, completed: true, completedAt: releasedAt }, waiter]);
    expect(isTaskNew(waiter)).toBe(true);
  });

  it('is true once the blocker is archived', () => {
    registerTaskSource(() => [{ ...blocker, archived: true, archivedAt: releasedAt }, waiter]);
    expect(isTaskNew(waiter)).toBe(true);
  });

  it('is false when the blocker was completed before the waiter was last seen', () => {
    const earlier = new Date(2025, 5, 10, 8, 30, 0).toISOString();
    registerTaskSource(() => [{ ...blocker, completed: true, completedAt: earlier }, waiter]);
    expect(isTaskNew(waiter)).toBe(false);
  });

  // A deleted blocker frees its waiter with no row left to read a moment off —
  // the trade canBlock makes deliberately, so this marks nothing rather than
  // guessing.
  it('is false when the blocker was deleted outright', () => {
    registerTaskSource(() => [waiter]);
    expect(isTaskVisible(waiter)).toBe(true);
    expect(isTaskNew(waiter)).toBe(false);
  });

  // The undated half, and the reason isTaskNew stopped being Today-only: a
  // task you can't start yet often carries no date *because* it can't be
  // started yet, so the release lands it in Inbox or Unscheduled instead.
  describe('a released task with no date at all', () => {
    const bare: Task = { ...waiter, id: 'bare', dueDate: null };
    const freed = { ...blocker, completed: true, completedAt: releasedAt };

    it('is true in the Inbox', () => {
      registerTaskSource(() => [freed, bare]);
      expect(isTaskVisible(bare)).toBe(false);
      expect(isInboxTask(bare)).toBe(true);
      expect(isTaskNew(bare)).toBe(true);
    });

    it('is true in Unscheduled', () => {
      // A priority is enough to make it triaged rather than untriaged, which
      // is the whole difference between the two views.
      const sorted: Task = { ...bare, priority: 2 };
      registerTaskSource(() => [freed, sorted]);
      expect(isUnscheduledTask(sorted)).toBe(true);
      expect(isTaskNew(sorted)).toBe(true);
    });

    // The guard on widening the gate: an ordinary Inbox task has no gate to
    // have crossed, so nothing in either view is flagged merely for sitting
    // there.
    it('is false for an Inbox task that was never held back', () => {
      const loose = { ...bare, blockedById: null };
      registerTaskSource(() => [freed, loose]);
      expect(isInboxTask(loose)).toBe(true);
      expect(isTaskNew(loose)).toBe(false);
    });

    // Released, but onto a day that hasn't come: it joined Later's queue
    // rather than arriving anywhere it can be acted on, and Later flags
    // nothing.
    it('is false when the release lands it on a future day', () => {
      const deferred = { ...bare, deferUntil: new Date(2025, 5, 12, 0, 0, 0).toISOString() };
      registerTaskSource(() => [freed, deferred]);
      expect(isTaskDeferred(deferred)).toBe(true);
      expect(isTaskNew(deferred)).toBe(false);
    });
  });

  it('is true once the person a task was waiting on is archived', () => {
    const gideon = {
      id: 'p1', name: 'Gideon', kind: 'individual' as const, nickname: '', notes: '', sortOrder: 1,
      archived: true, archivedAt: releasedAt, createdAt: NOW.toISOString(),
      birthdayMonth: null, birthdayDay: null, birthYear: null, birthdayTaskOptOut: false, birthdayGiftTaskOptOut: false, pinned: false,
      phoneNumber: null, email: null, linkUrl: null,
      cadenceDays: 0, nudgeOptIn: false, cadenceSetAt: null, reachOutDeclinedAt: null, reachOutOfferDeclinedAt: null, askAbout: '',
      backfillDismissedFields: [],
      groupId: null,
      location: null, faxNumber: null, address: null,
    };
    const chasing: Task = {
      ...baseTask, id: 'chase', title: 'Photos from the trip',
      waitingOnPersonId: 'p1', blockedById: null, dueDate: dueToday, seenAt,
    };
    registerPersonSource(() => [gideon]);
    registerTaskSource(() => [chasing]);
    expect(isTaskNew(chasing)).toBe(true);
    registerPersonSource(null);
  });

});

// ─── isHiddenForVacation ──────────────────────────────────────────────────────

describe('isHiddenForVacation', () => {
  afterEach(() => {
    mockCategorySchedule(null);
    mockSettingsState.vacationMode = false;
  });

  it('is false when vacation mode is off, even for a paused task', () => {
    mockSettingsState.vacationMode = false;
    expect(isHiddenForVacation({ ...baseTask, vacationPause: true })).toBe(false);
  });

  it('is true for a vacation-paused task while vacation mode is on', () => {
    mockSettingsState.vacationMode = true;
    expect(isHiddenForVacation({ ...baseTask, vacationPause: true })).toBe(true);
  });

  it('is true for a task in a hide-on-vacation category', () => {
    mockSettingsState.vacationMode = true;
    mockCategorySchedule(errandsCategory);
    expect(isHiddenForVacation({ ...baseTask, category: 'Errands' })).toBe(true);
  });

  it('is false for an unrelated task during vacation mode', () => {
    mockSettingsState.vacationMode = true;
    expect(isHiddenForVacation(baseTask)).toBe(false);
  });

  it('is false for a completed paused task', () => {
    mockSettingsState.vacationMode = true;
    expect(isHiddenForVacation({ ...baseTask, vacationPause: true, completed: true })).toBe(false);
  });
});

// ─── isVisibleApartFromVacation ────────────────────────────────────────────────
// (#1753: the "hidden on vacation" reveal used to list every vacation-paused
// task, not just ones that would otherwise be on Today — this is the check
// that narrows it.)

describe('isVisibleApartFromVacation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCategorySchedule(null);
    mockSettingsState.vacationMode = false;
  });

  it('ignores vacationPause and the task\'s hide-on-vacation category', () => {
    const dueDate = new Date(2025, 5, 10, 0, 0, 0).toISOString();
    mockSettingsState.vacationMode = true;
    expect(isVisibleApartFromVacation({ ...baseTask, dueDate, vacationPause: true })).toBe(true);
    mockCategorySchedule(errandsCategory);
    expect(isVisibleApartFromVacation({ ...baseTask, dueDate, category: 'Errands' })).toBe(true);
  });

  it('still hides a task deferred to a future day', () => {
    const deferUntil = new Date(2025, 5, 11, 12, 0, 0).toISOString();
    mockSettingsState.vacationMode = true;
    expect(isVisibleApartFromVacation({ ...baseTask, deferUntil, vacationPause: true })).toBe(false);
  });

  it('still hides a task with no date signal', () => {
    mockSettingsState.vacationMode = true;
    expect(isVisibleApartFromVacation({ ...baseTask, vacationPause: true })).toBe(false);
  });
});

// ─── negative habits ─────────────────────────────────────────────────────────

// A negative habit is a standing commitment rather than work waiting for its
// moment, so it sits on Today all day and none of the ordinary gates apply. The
// three lenses over dateless tasks are disjoint by design, so it also has to
// stay out of Inbox and Unscheduled — otherwise one habit shows up in all three.
describe('a negative habit', () => {
  const avoid: Task = { ...baseTask, polarity: 'negative' };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockSettingsState.vacationMode = false;
  });

  it('is visible with no date signal at all, where an ordinary task is not', () => {
    expect(isVisibleApartFromVacation(baseTask)).toBe(false);
    expect(isVisibleApartFromVacation(avoid)).toBe(true);
  });

  it('stays visible outside its own window and under a defer that has passed', () => {
    const passed = new Date(2025, 5, 5, 12, 0, 0).toISOString();
    expect(isVisibleApartFromVacation({ ...avoid, deferUntil: passed })).toBe(true);
    expect(isVisibleApartFromVacation({ ...avoid, windowStart: '23:00' })).toBe(true);
  });

  // Rescheduling one saved a date that nothing read, so the row stayed on Today.
  it('leaves Today for Later while rescheduled, and returns on that day', () => {
    const deferUntil = new Date(2025, 5, 20, 12, 0, 0).toISOString();
    const held = { ...avoid, deferUntil };
    expect(isTaskVisible(held)).toBe(false);
    expect(isTaskDeferred(held)).toBe(true);
    expect(getVisibleAt(held).getTime()).toBeGreaterThan(NOW.getTime());

    jest.setSystemTime(new Date(2025, 5, 20, 10, 0, 0));
    expect(isTaskVisible(held)).toBe(true);
    expect(isTaskDeferred(held)).toBe(false);
  });

  // A weekly habit is owed on its own day only; the day after, the row sits on
  // next week's occurrence (or still on the old one until the rollover moves it).
  it('leaves Today on the days a weekly repeat is not scheduled', () => {
    const weekly: Task = { ...avoid, recurrenceType: 'weekly', recurrenceInterval: 1, recurrenceDays: [2] };
    const today = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), 12).toISOString();
    const nextWeek = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 7, 12).toISOString();
    const yesterday = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - 1, 12).toISOString();
    expect(isTaskVisible({ ...weekly, dueDate: today })).toBe(true);
    expect(isTaskVisible({ ...weekly, dueDate: nextWeek })).toBe(false);
    expect(isTaskDeferred({ ...weekly, dueDate: nextWeek })).toBe(true);
    expect(isTaskVisible({ ...weekly, dueDate: yesterday })).toBe(false);
    // A daily one is owed every day, whatever its date says.
    const daily: Task = { ...avoid, recurrenceType: 'daily', recurrenceInterval: 1, dueDate: yesterday };
    expect(isTaskVisible(daily)).toBe(true);
  });

  it('is hidden once archived', () => {
    expect(isVisibleApartFromVacation({ ...avoid, archived: true })).toBe(false);
  });

  // The one intended way to pause tracking one, short of archiving it.
  it('is hidden by vacation mode like anything else', () => {
    mockSettingsState.vacationMode = true;
    expect(isTaskVisible({ ...avoid, vacationPause: true })).toBe(false);
  });

  it('is neither an inbox task nor an unscheduled one', () => {
    expect(isInboxTask(baseTask)).toBe(true);
    expect(isInboxTask(avoid)).toBe(false);
    expect(isUnscheduledTask({ ...avoid, category: 'Health' })).toBe(false);
  });
});

// ─── isInboxTask ──────────────────────────────────────────────────────────────

describe('isInboxTask', () => {
  it('is true for a title-only task (all defaults)', () => {
    expect(isInboxTask(baseTask)).toBe(true);
  });

  it('is false once the task has a category', () => {
    expect(isInboxTask({ ...baseTask, category: 'Work' })).toBe(false);
  });

  it('is false once the task has a tag', () => {
    expect(isInboxTask({ ...baseTask, tags: ['home'] })).toBe(false);
  });

  it('is false with a due date, deadline, defer date or reminder', () => {
    const d = new Date(2025, 5, 12).toISOString();
    expect(isInboxTask({ ...baseTask, dueDate: d })).toBe(false);
    expect(isInboxTask({ ...baseTask, deadline: d })).toBe(false);
    expect(isInboxTask({ ...baseTask, deferUntil: d })).toBe(false);
    expect(isInboxTask({ ...baseTask, reminderTime: '09:00' })).toBe(false);
  });

  it('is false with a time segment or time window', () => {
    expect(isInboxTask({ ...baseTask, timeSegments: ['morning'] })).toBe(false);
    expect(isInboxTask({ ...baseTask, windowStart: '09:00' })).toBe(false);
    expect(isInboxTask({ ...baseTask, windowEnd: '17:00' })).toBe(false);
  });

  it('is false with recurrence or a non-default priority', () => {
    expect(isInboxTask({ ...baseTask, recurrenceType: 'daily' })).toBe(false);
    expect(isInboxTask({ ...baseTask, priority: 2 })).toBe(false);
  });

  it('is false for completed tasks and subtasks', () => {
    expect(isInboxTask({ ...baseTask, completed: true })).toBe(false);
    expect(isInboxTask({ ...baseTask, parentId: 'p1' })).toBe(false);
  });

  it('is false for a task assigned to a project, even with no other metadata', () => {
    expect(isInboxTask({ ...baseTask, projectId: 'proj1' })).toBe(false);
  });

  it('stays true for notes/effort/pin (they do not file a task)', () => {
    expect(isInboxTask({ ...baseTask, notes: 'a note', effort: 3, pinned: true })).toBe(true);
  });
});

// ─── isUnscheduledTask ───────────────────────────────────────────────────────

describe('isUnscheduledTask', () => {
  it('is false for a bare title-only task (that is an Inbox task instead)', () => {
    expect(isUnscheduledTask(baseTask)).toBe(false);
  });

  it('is true once an otherwise-undated task has organizing metadata', () => {
    expect(isUnscheduledTask({ ...baseTask, category: 'Work' })).toBe(true);
    expect(isUnscheduledTask({ ...baseTask, tags: ['home'] })).toBe(true);
    expect(isUnscheduledTask({ ...baseTask, priority: 2 })).toBe(true);
  });

  it('is false once the task has a due date or defer date', () => {
    const d = new Date(2025, 5, 12).toISOString();
    expect(isUnscheduledTask({ ...baseTask, category: 'Work', dueDate: d })).toBe(false);
    expect(isUnscheduledTask({ ...baseTask, category: 'Work', deferUntil: d })).toBe(false);
  });

  // A time of day says when in a day, not which day: a task with only one has no
  // day, so it is Unscheduled and not on Today every day.
  it('is true for a task with only a time of day or a time window, which is not on Today', () => {
    for (const extra of [{ timeSegments: ['morning' as const] }, { windowStart: '08:00', windowEnd: '13:00' }]) {
      const task = { ...baseTask, category: 'Work', ...extra };
      expect(isUnscheduledTask(task)).toBe(true);
      expect(isTaskVisible(task)).toBe(false);
      expect(isTaskDeferred(task)).toBe(false);
    }
  });

  it('is false for a task assigned to a project (it lives in the project instead)', () => {
    expect(isUnscheduledTask({ ...baseTask, category: 'Work', projectId: 'proj1' })).toBe(false);
  });

  it('is false for completed tasks and subtasks', () => {
    expect(isUnscheduledTask({ ...baseTask, category: 'Work', completed: true })).toBe(false);
    expect(isUnscheduledTask({ ...baseTask, category: 'Work', parentId: 'p1' })).toBe(false);
  });
});

// ─── Quota tasks ──────────────────────────────────────────────────────────────

// Active hours run 08:00–22:00 (840 minutes) and NOW is 10:00 AM, so 120 of
// those minutes have passed — 1/7 of the day, which owes 2 of 8 units.
const quotaTask: Task = {
  ...baseTask,
  targetCount: 8,
  progressCount: 0,
  recurrenceType: 'daily',
  dueDate: new Date(2025, 5, 10, 12, 0, 0).toISOString(),
};

describe('quota tasks', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('isQuotaTask', () => {
    it('is false without a target, and for a target of one', () => {
      expect(isQuotaTask(baseTask)).toBe(false);
      expect(isQuotaTask({ ...quotaTask, targetCount: 1 })).toBe(false);
    });

    it('is true for a target of two or more', () => {
      expect(isQuotaTask(quotaTask)).toBe(true);
    });

    // The first week of a weekly target scaled down to one (set up on the
    // last day of a week) is still counting toward that target.
    it('is true for a weekly target of one scaled down from more', () => {
      expect(isQuotaTask({ ...quotaTask, targetCount: 1, quotaPeriod: 'week', seriesDefaults: { targetCount: 3 } })).toBe(true);
      expect(isQuotaTask({ ...quotaTask, targetCount: 1, quotaPeriod: 'week' })).toBe(false);
      expect(isQuotaTask({ ...quotaTask, targetCount: 1, quotaPeriod: 'day', seriesDefaults: { targetCount: 3 } })).toBe(false);
    });
  });

  describe('quotaExpectedByNow', () => {
    it('owes nothing before active hours open', () => {
      jest.setSystemTime(new Date(2025, 5, 10, 7, 0, 0));
      expect(quotaExpectedByNow(quotaTask)).toBe(0);
    });

    it('owes the first unit the moment they open', () => {
      jest.setSystemTime(new Date(2025, 5, 10, 8, 1, 0));
      expect(quotaExpectedByNow(quotaTask)).toBe(1);
    });

    it('ramps across the span', () => {
      expect(quotaExpectedByNow(quotaTask)).toBe(2);            // 10:00
      jest.setSystemTime(new Date(2025, 5, 10, 15, 0, 0));
      expect(quotaExpectedByNow(quotaTask)).toBe(4);            // half way
    });

    it('owes the lot once they close, and never more than the target', () => {
      jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
      expect(quotaExpectedByNow(quotaTask)).toBe(8);
    });

    it('uses the task\'s own time window over the global active hours', () => {
      // 09:00–11:00, so at 10:00 exactly half the window has gone.
      const windowed = { ...quotaTask, windowStart: '09:00', windowEnd: '11:00' };
      expect(quotaExpectedByNow(windowed)).toBe(4);
    });

    it('owes nothing for a task that is not a quota', () => {
      expect(quotaExpectedByNow(baseTask)).toBe(0);
    });

    it('ramps across an overnight active-hours span instead of reading as instantly past due', () => {
      // A night owl's active hours, "20:00–08:00", used to make the pace mark
      // read as maxed out the instant the day began — the span looked closed
      // before it opened, so quotaExpectedByNow read it as already shut.
      mockSettingsState.activeHoursStart = '20:00';
      mockSettingsState.activeHoursEnd = '08:00';
      jest.setSystemTime(new Date(2025, 5, 10, 22, 0, 0)); // 2h into a 12h overnight span
      expect(quotaExpectedByNow(quotaTask)).toBe(2);
      mockSettingsState.activeHoursStart = '08:00';
      mockSettingsState.activeHoursEnd = '22:00';
    });
  });

  describe('quotaUnitsToPace', () => {
    it('counts the units between here and back on pace', () => {
      // 10:00, so two are owed of the eight.
      expect(quotaUnitsToPace({ ...quotaTask, progressCount: 0 })).toBe(2);
      expect(quotaUnitsToPace({ ...quotaTask, progressCount: 1 })).toBe(1);
    });

    it('is zero once you are on pace, and never negative when ahead', () => {
      expect(quotaUnitsToPace({ ...quotaTask, progressCount: 2 })).toBe(0);
      expect(quotaUnitsToPace({ ...quotaTask, progressCount: 6 })).toBe(0);
    });

    it('never asks for more than the target once the span has closed', () => {
      jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
      expect(quotaUnitsToPace({ ...quotaTask, progressCount: 0 })).toBe(8);
    });

    it('asks for nothing of an overshoot target already past its target', () => {
      // isQuotaOnPace deliberately reads false there; no number of units would
      // change that, so the catch-up count must not invent one.
      const over = { ...quotaTask, allowOvershoot: true, progressCount: 9 };
      expect(quotaUnitsToPace(over)).toBe(0);
    });

    it('still counts a weekly overshoot target at its count as on pace', () => {
      // A daily one stays up past its target; a weekly one follows the normal
      // rule and leaves Today until a later unit falls due.
      const weekly = { ...quotaTask, allowOvershoot: true, quotaPeriod: 'week' as const, targetCount: 3, progressCount: 3 };
      expect(isQuotaOnPace(weekly)).toBe(true);
    });

    it('is zero for a task that is not a quota', () => {
      expect(quotaUnitsToPace(baseTask)).toBe(0);
    });
  });

  describe('quotaPaceFraction', () => {
    it('reads expected-by-now on the same 0-1 scale as quotaFraction', () => {
      // 10:00, two of the eight owed.
      expect(quotaPaceFraction(quotaTask)).toBe(2 / 8);
    });

    it('reaches 1 once the span has closed', () => {
      jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
      expect(quotaPaceFraction(quotaTask)).toBe(1);
    });

    it('is zero for a task that is not a quota', () => {
      expect(quotaPaceFraction(baseTask)).toBe(0);
    });
  });

  describe('visibility', () => {
    it('hides from Today while you are keeping up', () => {
      const onPace = { ...quotaTask, progressCount: 2 };
      expect(isQuotaOnPace(onPace)).toBe(true);
      expect(isTaskVisible(onPace)).toBe(false);
    });

    it('surfaces on Today once you fall behind', () => {
      const behind = { ...quotaTask, progressCount: 1 };
      expect(isQuotaOnPace(behind)).toBe(false);
      expect(isTaskVisible(behind)).toBe(true);
    });

    it('a rotation leaves Today while on pace, unless it is always visible', () => {
      const item = (id: string) => ({ id, title: id });
      const rotation = {
        ...quotaTask,
        rotationEnabled: true,
        rotationItems: [item('a'), item('b'), item('c'), item('d'), item('e'), item('f'), item('g'), item('h')],
        progressCount: 2,
      } as Task;
      expect(isQuotaOnPace(rotation)).toBe(true);
      expect(isTaskVisible(rotation)).toBe(false);
      expect(isTaskVisible({ ...rotation, quotaAlwaysVisible: true })).toBe(true);
    });

    it('re-hides as soon as the next unit is logged', () => {
      const behind = { ...quotaTask, progressCount: 1 };
      expect(isTaskVisible(behind)).toBe(true);
      expect(isTaskVisible({ ...behind, progressCount: 2 })).toBe(false);
    });

    it('waits in Later while on pace', () => {
      expect(isTaskDeferred({ ...quotaTask, progressCount: 2 })).toBe(true);
    });

    it('still loses to its own date gate when due on a later day', () => {
      const tomorrow = {
        ...quotaTask,
        progressCount: 0, // behind pace, but not its day yet
        dueDate: new Date(2025, 5, 11, 12, 0, 0).toISOString(),
      };
      expect(isTaskVisible(tomorrow)).toBe(false);
    });

    it('an interval quota stays visible past target too — its count is arithmetic', () => {
      // Same treatment allowOvershoot gets, through the shared predicate: a
      // cadence has no finish line to have crossed, so reading as permanently
      // on pace the moment span ÷ interval is reached would take it off Today
      // for the rest of a run that is still running.
      const paced = { ...quotaTask, quotaIntervalMinutes: 20, progressCount: 8 };
      expect(isQuotaOnPace(paced)).toBe(false);
      expect(isTaskVisible(paced)).toBe(true);
      expect(quotaRidesOutTheDay(paced)).toBe(true);
    });

    it('a plain quota does not ride the day out', () => {
      expect(quotaRidesOutTheDay(quotaTask)).toBe(false);
    });

    it('allowOvershoot: stays visible/loggable past target, unlike a plain quota', () => {
      const atTarget = { ...quotaTask, allowOvershoot: true, progressCount: 8 };
      expect(isQuotaOnPace(atTarget)).toBe(false);
      expect(isTaskVisible(atTarget)).toBe(true);

      const overTarget = { ...atTarget, progressCount: 13 };
      expect(isQuotaOnPace(overTarget)).toBe(false);
      expect(isTaskVisible(overTarget)).toBe(true);
    });

    it('allowOvershoot: on-pace hiding below target is unchanged', () => {
      const onPace = { ...quotaTask, allowOvershoot: true, progressCount: 2 };
      expect(isQuotaOnPace(onPace)).toBe(true);
      expect(isTaskVisible(onPace)).toBe(false);
    });

    it('quotaAlwaysVisible: stays on Today while on pace, unlike a plain quota', () => {
      const onPace = { ...quotaTask, quotaAlwaysVisible: true, progressCount: 2 };
      // The pace math is unchanged — only the hide is opted out of.
      expect(isQuotaOnPace(onPace)).toBe(true);
      expect(isTaskVisible(onPace)).toBe(true);
    });

    it('quotaAlwaysVisible: behind-pace behavior is unchanged', () => {
      const behind = { ...quotaTask, quotaAlwaysVisible: true, progressCount: 1 };
      expect(isQuotaOnPace(behind)).toBe(false);
      expect(isTaskVisible(behind)).toBe(true);
    });

    it('quotaAlwaysVisible: still loses to its own date gate when due on a later day', () => {
      const tomorrow = {
        ...quotaTask,
        quotaAlwaysVisible: true,
        progressCount: 2,
        dueDate: new Date(2025, 5, 11, 12, 0, 0).toISOString(),
      };
      expect(isTaskVisible(tomorrow)).toBe(false);
    });
  });

  describe('quotaLeavesTodayAfterLog', () => {
    it('is true for the unit that puts a behind-pace task back on pace', () => {
      // 2 owed at 10:00: logging the 2nd catches up, so the row goes.
      expect(quotaLeavesTodayAfterLog({ ...quotaTask, progressCount: 1 })).toBe(true);
    });

    it('is false when the unit still leaves the task behind', () => {
      // Nothing logged at 15:00, where 4 are owed — one unit doesn't catch up.
      jest.setSystemTime(new Date(2025, 5, 10, 15, 0, 0));
      expect(quotaLeavesTodayAfterLog({ ...quotaTask, progressCount: 0 })).toBe(false);
    });

    it('is false for a task that is already hidden', () => {
      expect(quotaLeavesTodayAfterLog({ ...quotaTask, progressCount: 2 })).toBe(false);
    });

    it('is false for the unit that meets the target — that one completes it', () => {
      jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
      expect(quotaLeavesTodayAfterLog({ ...quotaTask, progressCount: 7 })).toBe(false);
    });

    it('is false for an ordinary task', () => {
      expect(quotaLeavesTodayAfterLog(baseTask)).toBe(false);
    });
  });

  describe('quotaNextDueAt', () => {
    it('is when the next unit falls due', () => {
      // 2 of 8 logged → a quarter of the way through an 08:00–22:00 span.
      expect(quotaNextDueAt({ ...quotaTask, progressCount: 2 })).toEqual(
        new Date(2025, 5, 10, 11, 30, 0)
      );
    });

    it('orders an on-pace quota in Later by that time', () => {
      expect(getVisibleAt({ ...quotaTask, progressCount: 2 })).toEqual(
        new Date(2025, 5, 10, 11, 30, 0)
      );
    });
  });

  describe('quotaNextDueLabel', () => {
    it('names the clock time for an on-pace target', () => {
      expect(quotaNextDueLabel({ ...quotaTask, progressCount: 2 })).toBe('at 11:30 AM');
    });

    it('is null while the target is behind pace, or not a target at all', () => {
      expect(quotaNextDueLabel({ ...quotaTask, progressCount: 1 })).toBeNull();
      expect(quotaNextDueLabel(baseTask)).toBeNull();
    });
  });

  describe('formatQuotaNextDue', () => {
    it('names the weekday when the next unit is on another day', () => {
      // Jun 12 2025 is a Thursday.
      expect(formatQuotaNextDue(new Date(2025, 5, 12, 9, 0, 0))).toBe('Thu');
    });
  });

  describe('isQuotaPartial', () => {
    it('is true for a day closed out short of its target', () => {
      expect(isQuotaPartial({ ...quotaTask, completed: true, progressCount: 5 })).toBe(true);
    });

    it('is false for a day that hit its target, and while still open', () => {
      expect(isQuotaPartial({ ...quotaTask, completed: true, progressCount: 8 })).toBe(false);
      expect(isQuotaPartial({ ...quotaTask, progressCount: 5 })).toBe(false);
    });

    it('is false for an ordinary completed task', () => {
      expect(isQuotaPartial({ ...baseTask, completed: true })).toBe(false);
    });
  });

  describe('isOnPaceQuota', () => {
    it('is true for a target held back only by your keeping up with it', () => {
      expect(isOnPaceQuota({ ...quotaTask, progressCount: 2 })).toBe(true);
    });

    it('is false while it is behind pace — that one is on Today already', () => {
      expect(isOnPaceQuota({ ...quotaTask, progressCount: 1 })).toBe(false);
    });

    it('is false when something other than pace is holding it back', () => {
      const tomorrow = { ...quotaTask, progressCount: 2, dueDate: new Date(2025, 5, 11, 12, 0, 0).toISOString() };
      expect(isOnPaceQuota(tomorrow)).toBe(false);

      const laterToday = { ...quotaTask, progressCount: 2, windowStart: '18:00' };
      expect(isOnPaceQuota(laterToday)).toBe(false);

      const deferred = { ...quotaTask, progressCount: 2, deferUntil: new Date(2025, 5, 12).toISOString() };
      expect(isOnPaceQuota(deferred)).toBe(false);
    });

    it('is false once the day is done with, and for an ordinary task', () => {
      expect(isOnPaceQuota({ ...quotaTask, progressCount: 8, completed: true })).toBe(false);
      expect(isOnPaceQuota({ ...quotaTask, progressCount: 2, archived: true })).toBe(false);
      expect(isOnPaceQuota(baseTask)).toBe(false);
    });

    it('is false for quotaAlwaysVisible — being on pace never keeps it off Today', () => {
      expect(isOnPaceQuota({ ...quotaTask, quotaAlwaysVisible: true, progressCount: 2 })).toBe(false);
    });
  });

  // NOW is Tue Jun 10 10:00, a day and a third into a week that starts Monday, so
  // 1 of 4 is on pace and 3 of 4 is well ahead of it.
  describe('quotaRestAfterLog', () => {
    const weekly: Task = {
      ...quotaTask,
      recurrenceType: 'weekly',
      quotaPeriod: 'week',
      targetCount: 4,
      progressCount: 3,
      quotaRestAfterLog: true,
    };

    it('hides for the rest of the day it was logged on once on pace', () => {
      const logged = { ...weekly, quotaLoggedDayKey: '2025-06-10' };
      expect(quotaRestsForToday(logged)).toBe(true);
      expect(isTaskVisible(logged)).toBe(false);
      expect(isTaskDeferred(logged)).toBe(true);
    });

    it('is back at the next day start, not when the next unit falls due', () => {
      const logged = { ...weekly, quotaLoggedDayKey: '2025-06-10' };
      expect(getVisibleAt(logged)).toEqual(new Date(2025, 5, 11, 0, 0, 0));
      // The next day, still ahead of pace and with nothing logged yet that day.
      jest.setSystemTime(new Date(2025, 5, 11, 9, 0, 0));
      expect(isQuotaOnPace(logged)).toBe(true);
      expect(isTaskVisible(logged)).toBe(true);
    });

    it('stays up on a day with no log, even while ahead of pace', () => {
      expect(isTaskVisible(weekly)).toBe(true);
      expect(isTaskVisible({ ...weekly, quotaLoggedDayKey: '2025-06-09' })).toBe(true);
    });

    it('stays up when the log leaves it behind pace', () => {
      const behind = { ...weekly, progressCount: 0, quotaLoggedDayKey: '2025-06-10' };
      expect(isQuotaOnPace(behind)).toBe(false);
      expect(isTaskVisible(behind)).toBe(true);
    });

    it('is off unless asked for, and quotaAlwaysVisible wins', () => {
      const logged = { ...weekly, quotaLoggedDayKey: '2025-06-10' };
      expect(quotaRestsForToday({ ...logged, quotaRestAfterLog: false })).toBe(false);
      // The ordinary pace hide still applies to it: ahead of pace, next unit days away.
      expect(isTaskVisible({ ...logged, quotaRestAfterLog: false })).toBe(false);
      expect(isTaskVisible({ ...logged, quotaAlwaysVisible: true })).toBe(true);
    });

    it('is for a weekly target only', () => {
      const daily = { ...quotaTask, quotaRestAfterLog: true, progressCount: 2, quotaLoggedDayKey: '2025-06-10' };
      expect(quotaRestsForToday(daily)).toBe(false);
    });

    it('sends the row off on the unit that catches it up to pace', () => {
      expect(quotaLeavesTodayAfterLog({ ...weekly, progressCount: 0 })).toBe(true);
    });
  });

  describe('isUpcomingToday for an on-pace target', () => {
    it('is true for a daily target whose next unit falls due later today', () => {
      expect(isUpcomingToday({ ...quotaTask, progressCount: 2 })).toBe(true);
    });

    // NOW is Tue Jun 10 10:00; the week runs Mon Jun 9 to Mon Jun 16, so 3 of 5
    // is ahead of pace and the fourth unit isn't owed until Friday.
    it('is false for a weekly target whose next unit falls due on another day', () => {
      const weekly: Task = {
        ...quotaTask,
        recurrenceType: 'weekly',
        quotaPeriod: 'week',
        targetCount: 5,
        progressCount: 3,
      };
      expect(isOnPaceQuota(weekly)).toBe(true);
      expect(isUpcomingToday(weekly)).toBe(false);
    });

    // 1 of 4 is on pace at Tue 10:00, and the second unit is owed Tue 18:00:
    // later today, so the row stays on Today rather than waiting in Later today.
    it('keeps a weekly target on Today when its next unit falls due later today', () => {
      const weekly: Task = {
        ...quotaTask,
        recurrenceType: 'weekly',
        quotaPeriod: 'week',
        targetCount: 4,
        progressCount: 1,
      };
      expect(quotaHidesWhenOnPace(weekly)).toBe(false);
      expect(isOnPaceQuota(weekly)).toBe(false);
      expect(isUpcomingToday(weekly)).toBe(false);
      expect(isTaskVisible(weekly)).toBe(true);
    });
  });

  describe('activeChainStepTitle / displayTitleFor', () => {
    const chainItems = [
      { id: 'c1', title: 'Stretch for five minutes', estimatedMinutes: null },
      { id: 'c2', title: 'Shower', estimatedMinutes: null },
      { id: 'c3', title: 'Brush teeth', estimatedMinutes: null },
    ];

    it('returns null when the task has no chain', () => {
      expect(activeChainStepTitle(baseTask)).toBeNull();
      expect(displayTitleFor(baseTask)).toBe(baseTask.title);
    });

    it('returns null for a single-item chain (indistinguishable from a plain task)', () => {
      const task = { ...baseTask, chainEnabled: true, chainItems: [chainItems[0]], chainIndex: 0 };
      expect(activeChainStepTitle(task)).toBeNull();
      expect(displayTitleFor(task)).toBe(task.title);
    });

    it('returns the active step title for a multi-step chain', () => {
      const task = { ...baseTask, chainEnabled: true, chainItems, chainIndex: 1 };
      expect(activeChainStepTitle(task)).toBe('Shower');
      expect(displayTitleFor(task)).toBe('Shower');
    });

    it('wraps the index via modulo, matching TaskItem\'s own indexing', () => {
      const task = { ...baseTask, chainEnabled: true, chainItems, chainIndex: 4 };
      expect(activeChainStepTitle(task)).toBe('Shower');
    });

    it('falls back to the task title once chainEnabled is off, even with items present', () => {
      const task = { ...baseTask, chainEnabled: false, chainItems, chainIndex: 1 };
      expect(activeChainStepTitle(task)).toBeNull();
      expect(displayTitleFor(task)).toBe(task.title);
    });
  });
});

describe('isDismissedToday', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is false with no stamp at all', () => {
    expect(isDismissedToday(null)).toBe(false);
  });

  it('is true for a stamp from earlier on the current logical day', () => {
    expect(isDismissedToday(new Date(2025, 5, 10, 8, 0, 0).toISOString())).toBe(true);
  });

  // The self-expiry the whole idiom rests on: nothing clears the stamp, it
  // simply stops matching once the day rolls over.
  it('is false for yesterday’s stamp', () => {
    expect(isDismissedToday(new Date(2025, 5, 9, 23, 59, 0).toISOString())).toBe(false);
  });

  it('respects a non-midnight day reset', () => {
    mockSettingsState.dayResetTime = '02:00';
    // 01:00 today is still "yesterday" under a 2am reset, so a stamp from then
    // belongs to the previous logical day and no longer suppresses anything.
    expect(isDismissedToday(new Date(2025, 5, 10, 1, 0, 0).toISOString())).toBe(false);
    expect(isDismissedToday(new Date(2025, 5, 10, 3, 0, 0).toISOString())).toBe(true);
    mockSettingsState.dayResetTime = '00:00';
  });
});

// ─── Waiting on (blockedById) ─────────────────────────────────────────────────

describe('blocking', () => {
  const blocker = { ...baseTask, id: 'blocker', title: 'Cancel the internet plan' };
  // Dated today, so "unblocked" and "visible" mean the same thing here — an
  // undated task stays off Today for its own reasons and would mask the gate.
  const waiter = {
    ...baseTask,
    id: 'waiter',
    title: 'Return the router',
    blockedById: 'blocker',
    dueDate: new Date(2025, 5, 10, 0, 0, 0).toISOString(),
  };
  const bareWaiter = { ...waiter, dueDate: null };

  // isTaskVisible resolves blockedById through the registry rather than an
  // argument, so each test points it at the table it wants.
  const withTasks = (tasks: Task[]) => registerTaskSource(() => tasks);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    registerTaskSource(null);
    jest.useRealTimers();
  });

  it('hides a blocked task from Today', () => {
    withTasks([blocker, waiter]);
    expect(isTaskBlocked(waiter)).toBe(true);
    expect(isTaskVisible(waiter)).toBe(false);
  });

  // #2087: the same hiding, with a person on the other end.
  it('hides a task waiting on somebody, and frees it when they go', () => {
    const gideon = {
      id: 'p1', name: 'Gideon', kind: 'individual' as const, nickname: '', notes: '', sortOrder: 1,
      archived: false, archivedAt: null, createdAt: NOW.toISOString(),
      birthdayMonth: null, birthdayDay: null, birthYear: null, birthdayTaskOptOut: false, birthdayGiftTaskOptOut: false, pinned: false,
      phoneNumber: null, email: null, linkUrl: null,
      cadenceDays: 0, nudgeOptIn: false, cadenceSetAt: null, reachOutDeclinedAt: null, reachOutOfferDeclinedAt: null, askAbout: '',
      backfillDismissedFields: [],
      groupId: null,
      location: null, faxNumber: null, address: null,
    };
    const chasing = {
      ...baseTask,
      id: 'chase',
      title: 'Photos from the trip',
      waitingOnPersonId: 'p1',
      dueDate: new Date(2025, 5, 10, 0, 0, 0).toISOString(),
    };
    withTasks([chasing]);

    registerPersonSource(() => [gideon]);
    expect(isTaskBlocked(chasing)).toBe(true);
    expect(isTaskVisible(chasing)).toBe(false);

    // Archived is an explicit "out of my way", and a stranded waiter is
    // invisible with nothing able to recover it — so the wait ends.
    registerPersonSource(() => [{ ...gideon, archived: true }]);
    expect(isTaskBlocked(chasing)).toBe(false);

    // Same for deleted.
    registerPersonSource(() => []);
    expect(isTaskBlocked(chasing)).toBe(false);
    registerPersonSource(null);
  });

  it('keeps a blocked task out of Later — it has no moment to sort by', () => {
    withTasks([blocker, waiter]);
    expect(isTaskDeferred(waiter)).toBe(false);
  });

  it('keeps a blocked task out of Inbox and Unscheduled', () => {
    // Bare enough to be an Inbox task, and organized enough to be Unscheduled,
    // if blocking weren't disqualifying in both.
    withTasks([blocker, bareWaiter]);
    expect(isInboxTask(bareWaiter)).toBe(false);
    expect(isUnscheduledTask({ ...bareWaiter, category: 'Work' })).toBe(false);
  });

  it('still lists an undated blocked task on the Waiting screen', () => {
    withTasks([blocker, bareWaiter]);
    expect(isWaitingTask(bareWaiter)).toBe(true);
  });

  it('puts it on the Waiting screen instead', () => {
    withTasks([blocker, waiter]);
    expect(isWaitingTask(waiter)).toBe(true);
  });

  it('surfaces the task the moment its blocker is completed — with nothing written', () => {
    withTasks([{ ...blocker, completed: true }, waiter]);
    expect(isTaskBlocked(waiter)).toBe(false);
    expect(isTaskVisible(waiter)).toBe(true);
    expect(isWaitingTask(waiter)).toBe(false);
  });

  it('re-blocks when the blocker is uncompleted from the Logbook', () => {
    withTasks([{ ...blocker, completed: true }, waiter]);
    expect(isTaskVisible(waiter)).toBe(true);
    withTasks([blocker, waiter]);
    expect(isTaskVisible(waiter)).toBe(false);
  });

  it('frees the waiter when the blocker is deleted rather than stranding it', () => {
    withTasks([waiter]);
    expect(isTaskBlocked(waiter)).toBe(false);
    expect(isTaskVisible(waiter)).toBe(true);
  });

  it('frees the waiter when the blocker is archived', () => {
    withTasks([{ ...blocker, archived: true }, waiter]);
    expect(isTaskBlocked(waiter)).toBe(false);
    expect(isTaskVisible(waiter)).toBe(true);
  });

  it('beats a due date — a blocked task due today still does not show', () => {
    withTasks([blocker, waiter]);
    expect(isTaskVisible(waiter)).toBe(false);
    expect(isWaitingTask(waiter)).toBe(true);
  });

  it('does not treat a completed or archived waiter as blocked', () => {
    withTasks([blocker, waiter]);
    expect(isTaskBlocked({ ...waiter, completed: true })).toBe(false);
    expect(isTaskBlocked({ ...waiter, archived: true })).toBe(false);
  });

  it('leaves ordinary tasks alone', () => {
    withTasks([blocker, waiter]);
    expect(isTaskBlocked(blocker)).toBe(false);
    expect(isTaskVisible({ ...blocker, dueDate: NOW.toISOString() })).toBe(true);
  });

  it('blocks nothing when no task source is registered', () => {
    registerTaskSource(null);
    expect(isTaskBlocked(waiter)).toBe(false);
  });
});

// ─── sameTimeSegments ────────────────────────────────────────────────────────

describe('sameTimeSegments', () => {
  it('matches equal sets', () => {
    expect(sameTimeSegments(['night'], ['night'])).toBe(true);
    expect(sameTimeSegments([], [])).toBe(true);
  });

  it('does not match different sets', () => {
    expect(sameTimeSegments(['evening'], ['night'])).toBe(false);
    expect(sameTimeSegments([], ['night'])).toBe(false);
    expect(sameTimeSegments(['morning', 'night'], ['night'])).toBe(false);
  });

  // parseTaskInput and the templates can produce several segments at once, and
  // nothing guarantees the order two equal sets were written in.
  it('ignores order', () => {
    expect(sameTimeSegments(['morning', 'night'], ['night', 'morning'])).toBe(true);
  });
});

// ─── currentTimeSegment ─────────────────────────────────────────────────────
// The mood log's own reader: not "is this task hidden" (getVisibleAt above)
// but "which slot is the clock in right now", for a generator holding several
// check-ins across one day.

describe('currentTimeSegment', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // 10:00 AM
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns null for an empty list', () => {
    expect(currentTimeSegment([])).toBeNull();
  });

  it('returns null when none of the segments have started yet', () => {
    expect(currentTimeSegment(['afternoon', 'evening'])).toBeNull();
  });

  it('returns the one segment that has started', () => {
    expect(currentTimeSegment(['morning', 'evening'])).toBe('morning');
  });

  it('returns the latest of several that have started, not the earliest', () => {
    // 10 AM: morning (06:00) has started, afternoon and evening have not.
    expect(currentTimeSegment(['morning', 'afternoon', 'evening'])).toBe('morning');
    jest.setSystemTime(new Date(2025, 5, 10, 19, 0, 0)); // 7 PM
    expect(currentTimeSegment(['morning', 'afternoon', 'evening'])).toBe('evening');
  });

  it('is order-insensitive, like sameTimeSegments', () => {
    jest.setSystemTime(new Date(2025, 5, 10, 19, 0, 0));
    expect(currentTimeSegment(['evening', 'afternoon', 'morning'])).toBe('evening');
  });
});

describe('timeSegmentThreshold', () => {
  it('returns the instant a segment starts on the current logical day', () => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    const t = timeSegmentThreshold('evening');
    expect(t.getHours()).toBe(18);
    expect(t.getMinutes()).toBe(0);
    expect(t.getDate()).toBe(10);
    jest.useRealTimers();
  });
});

// ─── Expiry during a nominated trip ────────────────────────────────────────
// The sweep runs before the pass that arms a trip's vacation mode and cannot
// be reordered after it, so expiry asks the away span itself. See the note on
// isVacationPauseInForce.

describe('isTaskExpired during a nominated away span', () => {
  const NOW_AWAY = new Date(2025, 5, 10, 10, 0, 0);

  const trip = (extra: Record<string, unknown> = {}) => ({
    id: 'trip',
    // 2025-06-08 to 2025-06-15, so NOW_AWAY sits inside it.
    awayStart: new Date(2025, 5, 8, 12, 0, 0).toISOString(),
    awayEnd: new Date(2025, 5, 15, 12, 0, 0).toISOString(),
    awayPauses: true,
    awayPauseDeclinedFor: null,
    archived: false,
    completed: false,
    ...extra,
  });

  // A task whose window closed two days ago, on a day inside the span.
  const closed = (over: Partial<Task> = {}): Task => ({
    ...baseTask,
    dueDate: new Date(2025, 5, 8, 0, 0, 0).toISOString(),
    windowStart: '07:00',
    windowEnd: '09:00',
    ...over,
  });

  let mockProjects: any[] = [];

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW_AWAY);
    mockProjects = [];
    registerAwayProjectSource(() => mockProjects);
    mockSettingsState.vacationMode = false;
  });

  afterEach(() => {
    jest.useRealTimers();
    registerAwayProjectSource(null);
    mockSettingsState.vacationMode = false;
  });

  it('expires a vacation-paused task with no trip in force', () => {
    expect(isTaskExpired(closed({ vacationPause: true }))).toBe(true);
  });

  it('spares a vacation-paused task while a nominated trip covers today', () => {
    mockProjects.push(trip());
    expect(isTaskExpired(closed({ vacationPause: true }))).toBe(false);
    // And so the delete never comes up, at any grace setting.
    expect(isTaskSweepable(closed({ vacationPause: true }), 0)).toBe(false);
  });

  it('still expires a task that was never vacation-paused', () => {
    // The span pauses what the user marked, not the whole app — the same
    // refusal to gate on the trip that the away cue makes in the day grids.
    mockProjects.push(trip());
    expect(isTaskExpired(closed({ vacationPause: false }))).toBe(true);
  });

  it('spares a task in a category set to hide on vacation', () => {
    mockProjects.push(trip());
    mockCategorySchedule({ ...workCategory, hideOnVacation: true });
    expect(isTaskExpired(closed({ category: 'Work', vacationPause: false }))).toBe(false);
    mockCategorySchedule(null);
  });

  it('does not spare anything for a trip that did not nominate a pause', () => {
    mockProjects.push(trip({ awayPauses: false }));
    expect(isTaskExpired(closed({ vacationPause: true }))).toBe(true);
  });

  it('does not spare anything once the trip is over', () => {
    mockProjects.push(trip({
      awayStart: new Date(2025, 4, 1, 12, 0, 0).toISOString(),
      awayEnd: new Date(2025, 4, 8, 12, 0, 0).toISOString(),
    }));
    expect(isTaskExpired(closed({ vacationPause: true }))).toBe(true);
  });

  it('honours a pause the user turned off for this trip', () => {
    const t = trip();
    mockProjects.push({ ...t, awayPauseDeclinedFor: t.awayStart });
    expect(isTaskExpired(closed({ vacationPause: true }))).toBe(true);
  });

  // The trip returns on the 15th, so its last day away is the 14th. At 02:00 on
  // the 15th under a 04:00 day start it is still the 14th, the same answer
  // checkAwayVacation gives by asking the logical day: the pause holds until
  // the day actually starts.
  it('keeps sparing a vacation-paused task until the day start on the morning the trip ends', () => {
    mockSettingsState.dayResetTime = '04:00';
    try {
      mockProjects.push(trip());
      jest.setSystemTime(new Date(2025, 5, 15, 2, 0, 0));
      expect(isTaskExpired(closed({ vacationPause: true }))).toBe(false);
      // Once the day has started and the 09:00 window has closed on it, the trip is over.
      jest.setSystemTime(new Date(2025, 5, 15, 10, 0, 0));
      expect(isTaskExpired(closed({ vacationPause: true }))).toBe(true);
    } finally {
      mockSettingsState.dayResetTime = '00:00';
    }
  });
});

// Clock times earlier than dayResetTime belong to the small hours at the end
// of the logical day (onLogicalDay). These pin the three places that placed
// one on the day start's own date instead, all under a 4 AM reset.
describe('a day start after midnight', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    mockSettingsState.dayResetTime = '04:00';
  });

  afterEach(() => {
    jest.useRealTimers();
    mockSettingsState.dayResetTime = '00:00';
    mockSettingsState.nightStart = '21:00';
    mockCategorySchedule(null);
  });

  // "03:00–05:00": the start rolls to tomorrow 03:00 and the end stays on
  // today's 05:00, so compared as raw minutes the window kept its end and
  // read as expired from 05:00 on, never visible once, and sweepable under
  // "Immediately". It is a window straddling the reset, which can't close on
  // this logical day, so it is open-ended from its start like "22:00–02:00".
  it('does not expire a per-task window that straddles the reset', () => {
    const task = { ...baseTask, dueDate: new Date(2025, 5, 10, 12, 0, 0).toISOString(), windowStart: '03:00', windowEnd: '05:00' };
    jest.setSystemTime(new Date(2025, 5, 10, 5, 30, 0));
    expect(isTaskExpired(task)).toBe(false);
    expect(isTaskSweepable(task, 0)).toBe(false);
    expect(isTaskVisible(task)).toBe(false);
    jest.setSystemTime(new Date(2025, 5, 11, 3, 30, 0)); // still logical June 10, inside the window
    expect(isTaskVisible(task)).toBe(true);
    expect(isTaskExpired(task)).toBe(false);
  });

  // The overnight window that was open-ended under a midnight reset does
  // close under this one: 02:00 lands after 22:00 on the logical day.
  it('closes an overnight window at its end when the reset makes it representable', () => {
    const task = { ...baseTask, dueDate: new Date(2025, 5, 10, 12, 0, 0).toISOString(), windowStart: '22:00', windowEnd: '02:00' };
    jest.setSystemTime(new Date(2025, 5, 10, 23, 0, 0));
    expect(isTaskVisible(task)).toBe(true);
    expect(isTaskExpired(task)).toBe(false);
    jest.setSystemTime(new Date(2025, 5, 11, 2, 30, 0)); // still logical June 10, past the end
    expect(isTaskExpired(task)).toBe(true);
  });

  // getVisibleAt copied the window's hours onto the deferred day's date, so a
  // 01:00 start on June 13 came out as June 13 01:00: a moment still inside
  // logical June 12, a full day before isTaskVisible first says yes.
  it('names the first instant isTaskVisible agrees with, for a window start before the reset', () => {
    const task = { ...baseTask, deferUntil: new Date(2025, 5, 13, 12, 0, 0).toISOString(), windowStart: '01:00' };
    expect(getVisibleAt(task)).toEqual(new Date(2025, 5, 14, 1, 0, 0));
    jest.setSystemTime(new Date(2025, 5, 13, 1, 0, 0));
    expect(isTaskVisible(task)).toBe(false);
    jest.setSystemTime(new Date(2025, 5, 14, 1, 0, 0));
    expect(isTaskVisible(task)).toBe(true);
  });

  it('does the same for a night segment that starts before the reset', () => {
    mockSettingsState.nightStart = '01:00';
    const task = { ...baseTask, dueDate: new Date(2025, 5, 13, 12, 0, 0).toISOString(), timeSegments: ['night' as const] };
    expect(getVisibleAt(task)).toEqual(new Date(2025, 5, 14, 1, 0, 0));
    jest.setSystemTime(new Date(2025, 5, 14, 1, 0, 0));
    expect(isTaskVisible(task)).toBe(true);
  });
});

describe('getVisibleAt with a category schedule', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW); // Tue June 10
    mockCategorySchedule(workCategory);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCategorySchedule(null);
  });

  // The candidates combine as the latest, and the category's next window used
  // to be walked from today: Saturday's day start (the due date) beat Friday's
  // window, so Later filed a Mon–Fri task due Saturday under Saturday, a day
  // it cannot appear on, and moved it to Monday only once Saturday came.
  it('names the first scheduled day on or after the due date, at the window start', () => {
    const task = { ...baseTask, category: 'Work', dueDate: new Date(2025, 5, 14, 12, 0, 0).toISOString() };
    expect(getVisibleAt(task)).toEqual(new Date(2025, 5, 16, 9, 0, 0));
    jest.setSystemTime(new Date(2025, 5, 14, 12, 0, 0));
    expect(isTaskVisible(task)).toBe(false);
    jest.setSystemTime(new Date(2025, 5, 16, 9, 0, 0));
    expect(isTaskVisible(task)).toBe(true);
  });

  it('keeps the task\'s own later start when it falls inside the window', () => {
    const task = { ...baseTask, category: 'Work', dueDate: new Date(2025, 5, 12, 12, 0, 0).toISOString(), windowStart: '10:00' };
    expect(getVisibleAt(task)).toEqual(new Date(2025, 5, 12, 10, 0, 0));
  });
});

// ─── a window that follows the sun ────────────────────────────────────────────

describe('a window bound that follows the sun', () => {
  const day = new Date(2025, 5, 10);
  // A place on the equator whose solar time matches this process's clock, so
  // sunset lands near 18:00 local in any zone the suite runs in.
  const longitude = ((-day.getTimezoneOffset() / 60) * 15 + 540) % 360 - 180;
  const here = { latitude: 0, longitude };
  const at = (hhmm: string, plusMinutes = 0) => {
    const [h, m] = hhmm.split(':').map(Number);
    return new Date(2025, 5, 10, h, m + plusMinutes, 0);
  };
  const dueToday = { ...baseTask, dueDate: new Date(2025, 5, 10, 12, 0, 0).toISOString() };

  beforeEach(() => {
    jest.useFakeTimers();
    mockSettingsState.sunLocation = here;
  });

  afterEach(() => {
    jest.useRealTimers();
    mockSettingsState.sunLocation = null;
  });

  it('opens at the resolved sunset, not at the clock time it was saved with', () => {
    const sunset = sunAnchorHHMM('sunset', day, here)!;
    // Saved weeks ago, when the stored fallback said 08:00.
    const task = { ...dueToday, windowStart: '08:00', windowStartSun: 'sunset' };
    jest.setSystemTime(at('12:00'));
    expect(isTaskVisible(task)).toBe(false);
    jest.setSystemTime(at(sunset, 1));
    expect(isTaskVisible(task)).toBe(true);
    expect(isTaskWindowActive(task)).toBe(true);
  });

  it('expires at the resolved bound, offset included', () => {
    const end = sunAnchorHHMM('sunset-30', day, here)!;
    const task = { ...dueToday, windowEnd: '23:00', windowEndSun: 'sunset-30' };
    jest.setSystemTime(at(end, -1));
    expect(isTaskExpired(task)).toBe(false);
    jest.setSystemTime(at(end, 1));
    expect(isTaskExpired(task)).toBe(true);
  });

  it('falls back to the stored clock time with no location saved', () => {
    mockSettingsState.sunLocation = null;
    const task = { ...dueToday, windowStart: '08:00', windowStartSun: 'sunset' };
    jest.setSystemTime(at('12:00'));
    expect(isTaskVisible(task)).toBe(true);
    expect(windowBoundsFor(task, day)).toEqual({ start: '08:00', end: null });
  });

  it('places a later day by that day\'s own sunset', () => {
    jest.setSystemTime(at('12:00'));
    const north = { latitude: 52, longitude };
    mockSettingsState.sunLocation = north;
    const later = new Date(2025, 11, 10);
    const task = {
      ...baseTask,
      dueDate: new Date(2025, 11, 10, 12, 0, 0).toISOString(),
      windowStart: sunAnchorHHMM('sunset', day, north)!,
      windowStartSun: 'sunset',
    };
    const [h, m] = sunAnchorHHMM('sunset', later, north)!.split(':').map(Number);
    expect(getVisibleAt(task)).toEqual(new Date(2025, 11, 10, h, m, 0));
  });

  it('uses a trip\'s destination on the days the trip covers, and home on the rest', () => {
    const away = { latitude: 60, longitude };
    registerAwayProjectSource(() => [{
      awayStart: new Date(2025, 5, 9, 12).toISOString(), awayEnd: new Date(2025, 5, 12, 12).toISOString(),
      awayPauses: false, awayPauseDeclinedFor: null, archived: false, completed: false,
      destinationLatitude: away.latitude, destinationLongitude: away.longitude,
    }]);
    try {
      expect(sunLocationOn(day)).toEqual(away);
      expect(windowBoundsFor({ ...dueToday, windowStart: '08:00', windowStartSun: 'sunset' }, day).start)
        .toBe(sunAnchorHHMM('sunset', day, away));
      expect(sunLocationOn(new Date(2025, 5, 13))).toEqual(here);
    } finally {
      registerAwayProjectSource(null);
    }
  });

  it('leaves a plain window untouched', () => {
    expect(windowBoundsFor({ ...baseTask, windowStart: '09:00', windowEnd: '17:00' }, day))
      .toEqual({ start: '09:00', end: '17:00' });
  });
});

describe('isPinnedOnToday', () => {
  const withTask = (o: Partial<Task>): Task => ({ ...baseTask, ...o });
  it('lights a pin-each-occurrence pin only while its occurrence is visible', () => {
    const later = withTask({ pinned: true, pinEachOccurrence: true, recurrenceType: 'daily', dueDate: new Date(2999, 0, 1, 9).toISOString() });
    const due = withTask({ pinned: true, pinEachOccurrence: true, recurrenceType: 'daily', dueDate: new Date(2020, 0, 1, 9).toISOString() });
    expect(isPinnedOnToday(later)).toBe(false);
    expect(isPinnedOnToday(due)).toBe(true);
  });

  it('keeps a manual pin lit regardless of its date', () => {
    expect(isPinnedOnToday(withTask({ pinned: true, dueDate: new Date(2999, 0, 1, 9).toISOString() }))).toBe(true);
  });

  it('is unlit when the task is not pinned', () => {
    expect(isPinnedOnToday(withTask({ pinned: false }))).toBe(false);
  });
});
