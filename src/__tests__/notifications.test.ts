import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { FocusSession, FocusStep, Task } from '../types';
import { nextAgendaTime } from '../utils/dailyAgenda';
import { useTransitStore } from '../store/useTransitStore';
import { ALARM_MAX_RINGS, ALARM_RING_INTERVAL_MINUTES, stepTimerAlarmUuid, taskAlarmUuid } from '../utils/alarmChain';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationCategoryAsync: jest.fn().mockResolvedValue(undefined),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn().mockResolvedValue(undefined),
  cancelAllScheduledNotificationsAsync: jest.fn().mockResolvedValue(undefined),
  getAllScheduledNotificationsAsync: jest.fn().mockResolvedValue([]),
  scheduleNotificationAsync: jest.fn().mockResolvedValue('test-id'),
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

// Off by default — most tests exercise the plain-notification path. Tests
// covering AlarmKit branching flip `mockAlarmKitAvailable` before importing
// behavior that reads it, and reset it in afterEach.
let mockAlarmKitAvailable = false;
jest.mock('todo-alarmkit-bridge', () => ({
  armNativeMissionBackups: jest.fn().mockResolvedValue(true),
  disarmNativeMissionBackups: jest.fn().mockResolvedValue(true),
  isAlarmKitAvailable: jest.fn(() => mockAlarmKitAvailable),
  requestAlarmAuthorization: jest.fn().mockResolvedValue('authorized'),
  scheduleNativeAlarm: jest.fn().mockResolvedValue(true),
  cancelNativeAlarm: jest.fn().mockResolvedValue(true),
}));
// A task's ringtone resolves to its installed file; this mock stands in for
// the install (alarmSoundDevice.ts needs expo-asset and the native bridge).
jest.mock('../utils/alarmSoundDevice', () => ({
  soundFileForAlarm: jest.fn(async (sound: string | null) => (sound === null ? null : `dundundun-${sound}.caf`)),
}));

// Mutable so the daily-agenda tests can drive the settings it reads. Safe to
// close over even though the import below is hoisted above this declaration:
// getState is only ever called from inside a scheduling function, never while
// the module is being imported.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockSettings: Record<string, any> = {};
const DEFAULT_MOCK_SETTINGS = {
  dayResetTime: '00:00',
  vacationMode: false,
  dailyAgendaEnabled: false,
  dailyAgendaTime: '08:00',
  kitchenEnabled: true,
  tripReminderEnabled: false,
  quietHoursStart: null,
  quietHoursEnd: null,
  calendarReadEnabled: false,
  reminderMeetingNudgeEnabled: true,
  activeHoursStart: '08:00',
  activeHoursEnd: '22:00',
  workMode: { enabled: false, categories: [], projectIds: [] },
};

// The place gate reads its stored fix from the database; its own rule is
// covered in placeGate.test.ts, so these tests see reminders as allowed.
// placeTrustedUntil is mutable for the one block that needs a fix to expire.
let mockPlaceTrustedUntil = Infinity;
jest.mock('../utils/placeGate', () => ({
  placeGateAllows: () => true,
  readPlaceFix: () => null,
  placeTrustedUntil: () => mockPlaceTrustedUntil,
}));

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCalendar: Record<string, any> = { events: [], loaded: false };
jest.mock('../store/useCalendarStore', () => ({
  useCalendarStore: { getState: () => mockCalendar },
}));

// The agenda's dinner and birthday lines (#3697). Mutable so the agenda block
// can plan a dinner or give somebody today's birthday; reset in beforeEach.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockMealPlan: { initialized: boolean; entries: any[] } = { initialized: true, entries: [] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockPeople: { people: any[] } = { people: [] };
jest.mock('../store/useMealPlanStore', () => ({
  useMealPlanStore: {
    getState: () => ({
      initialized: mockMealPlan.initialized,
      entriesForDayLive: (dayKey: string) => mockMealPlan.entries.filter(e => e.date === dayKey),
    }),
  },
}));
jest.mock('../store/useRecipeStore', () => ({
  useRecipeStore: { getState: () => ({ recipes: [] }) },
}));
jest.mock('../store/usePersonStore', () => ({
  usePersonStore: { getState: () => mockPeople },
}));

jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: { getState: () => ({ categories: [], getCategoryByName: () => null }) },
}));

import {
  requestNotificationPermissions,
  scheduleTaskReminder,
  cancelTaskReminder,
  rescheduleAllReminders,
  scheduleTimerAlarm,
  cancelTimerAlarm,
  rescheduleAllTimerAlarms,
  scheduleStepAlarm,
  cancelStepAlarm,
  scheduleFocusStepAlarm,
  cancelFocusStepAlarm,
  isRedundantInForeground,
  getNotificationPermission,
  upcomingReminders,
  pendingReminderStats,
  nonReminderSlots,
  MAX_PENDING_REMINDERS,
  scheduleDailyAgenda,
  cancelDailyAgenda,
  scheduleTransitHeadsUp,
  isWithinQuietHours,
  deferPastQuietHours,
  scheduleTripReminder,
  cancelTripReminder,
  rescheduleTripReminder,
  scheduleEventReminder,
  cancelEventReminder,
  rescheduleAllEventReminders,
  TASK_REMINDER_CATEGORY,
  scheduleQuotaNudges,
  cancelQuotaNudges,
  quotaNudgeTasks,
  MAX_QUOTA_NUDGES_AHEAD,
  NUDGE_EXTENSION_HEADROOM,
  planNudgeExtension,
  scheduleCompletionTimer,
  scheduleCheckIn,
  cancelCheckIn,
  CHECK_IN_CATEGORY,
  EXPERIMENT_NOTICE_PREFIX,
  experimentNoticeAt,
  syncExperimentNotices,
} from '../utils/notifications';
import { registerLockedProjectSource } from '../utils/projectLock';
import { scheduleNativeAlarm, cancelNativeAlarm, armNativeMissionBackups, disarmNativeMissionBackups } from 'todo-alarmkit-bridge';
import { setDemoModeActive } from '../utils/demoState';
import type { EventReminder } from '../utils/eventReminders';
import type { RecipeStepTimer, RestTimer, Shop } from '../types';

const FUTURE = new Date(Date.now() + 10 * 60 * 1000).toISOString();
const PAST   = new Date(Date.now() - 10 * 60 * 1000).toISOString();

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 'task-1',
  title: 'Test Task',
  notes: '',
  completed: false,
  completedAt: null,
  missedAt: null,
  autoScheduledAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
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
  sortOrder: 1,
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
  parentId: null,
  groupId: null,
  projectId: null,
  reminderTime: null,
  reminderKind: 'notification',
  reminderOffsetDays: null, reminderTracksVisibility: false, reminderTimeAnchor: 'wallClock', reminderUtcOffsetMinutes: null,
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
  category: null,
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
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  (Platform as any).OS = 'ios';
  for (const key of Object.keys(mockSettings)) delete mockSettings[key];
  Object.assign(mockSettings, DEFAULT_MOCK_SETTINGS);
  mockCalendar.events = [];
  mockCalendar.loaded = false;
  mockAlarmKitAvailable = false;
  mockMealPlan.initialized = true;
  mockMealPlan.entries = [];
  mockPeople.people = [];
});

// ─── requestNotificationPermissions ──────────────────────────────────────────

describe('requestNotificationPermissions', () => {
  it('returns false on web without calling any Notifications API', async () => {
    (Platform as any).OS = 'web';
    const result = await requestNotificationPermissions();
    expect(result).toBe(false);
    expect(Notifications.getPermissionsAsync).not.toHaveBeenCalled();
  });

  it('returns true immediately when permission is already granted', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    const result = await requestNotificationPermissions();
    expect(result).toBe(true);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('requests permission when not yet granted and returns true if approved', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    const result = await requestNotificationPermissions();
    expect(result).toBe(true);
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('returns false when permission request is denied', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    expect(await requestNotificationPermissions()).toBe(false);
  });
});

// ─── scheduleTaskReminder ─────────────────────────────────────────────────────

describe('scheduleTaskReminder', () => {
  it('does nothing when task has no reminderTime', async () => {
    await scheduleTaskReminder(makeTask({ reminderTime: null }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
  });

  it('does nothing when task is completed', async () => {
    await scheduleTaskReminder(makeTask({ reminderTime: FUTURE, completed: true }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  // Withheld, not only paused: a task vacation mode is hiding is held the same
  // way a paused project's is, and used to buzz anyway.
  it('does nothing for a task vacation mode is hiding', async () => {
    mockSettings.vacationMode = true;
    try {
      await scheduleTaskReminder(makeTask({ reminderTime: FUTURE, vacationPause: true }));
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    } finally {
      mockSettings.vacationMode = false;
    }
  });

  it('schedules the same task once vacation mode is off', async () => {
    await scheduleTaskReminder(makeTask({ reminderTime: FUTURE, vacationPause: true }));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('does nothing when reminderTime is in the past', async () => {
    await scheduleTaskReminder(makeTask({ reminderTime: PAST }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels existing then schedules new notification for a future reminderTime', async () => {
    const task = makeTask({ id: 'task-abc', title: 'Meeting prep', reminderTime: FUTURE });
    await scheduleTaskReminder(task);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('task-abc');
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.identifier).toBe('task-abc');
    expect(arg.content.title).toBe('Meeting prep');
    expect(arg.content.data).toEqual({ taskId: 'task-abc' });
  });

  it('carries the task-reminder category, so Complete/Snooze actions show', async () => {
    await scheduleTaskReminder(makeTask({ id: 'task-cat', reminderTime: FUTURE }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.categoryIdentifier).toBe(TASK_REMINDER_CATEGORY);
  });

  it('breaks through a Focus — this is a moment the user asked to be interrupted for', async () => {
    await scheduleTaskReminder(makeTask({ id: 'task-level', reminderTime: FUTURE }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.interruptionLevel).toBe('timeSensitive');
  });

  it('falls back to "Task reminder" when title is empty', async () => {
    await scheduleTaskReminder(makeTask({ title: '', reminderTime: FUTURE }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.title).toBe('Task reminder');
  });

  it('uses notes as notification body', async () => {
    await scheduleTaskReminder(makeTask({ notes: 'Bring passport', reminderTime: FUTURE }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.body).toBe('Bring passport');
  });

  it('falls back to generic body when notes is empty', async () => {
    await scheduleTaskReminder(makeTask({ notes: '', reminderTime: FUTURE }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.body).toBe('You have a task coming up');
  });

  it('schedules a plain notification for reminderKind "alarm" when AlarmKit is unavailable', async () => {
    mockAlarmKitAvailable = false;
    await scheduleTaskReminder(makeTask({ reminderTime: FUTURE, reminderKind: 'alarm' }));
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('rings a task alarm with its ringtone', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({ id: 'toned', title: 'Wake up', reminderTime: FUTURE, reminderKind: 'alarm', alarmSound: 'chime' }));
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('toned', 0), new Date(FUTURE), 'Wake up', null, 'dundundun-chime.caf');
  });

  it('picks a task alarm’s ringtone from its pool, and keeps it when the reminder is scheduled again', async () => {
    mockAlarmKitAvailable = true;
    const ring = async (id: string) => {
      (scheduleNativeAlarm as jest.Mock).mockClear();
      await scheduleTaskReminder(makeTask({ id, reminderTime: FUTURE, reminderKind: 'alarm', alarmSound: 'chime', alarmSoundPool: ['chime', 'rise'] }));
      return (scheduleNativeAlarm as jest.Mock).mock.calls[0][4] as string;
    };
    const first = await ring('pool-a');
    expect(['dundundun-chime.caf', 'dundundun-rise.caf']).toContain(first);
    expect(await ring('pool-a')).toBe(first);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(await ring(`pool-${i}`));
    expect(seen.size).toBe(2);
  });

  it('schedules a native alarm instead of a notification when reminderKind is "alarm" and AlarmKit is available', async () => {
    mockAlarmKitAvailable = true;
    const task = makeTask({ id: 'task-alarm', title: 'Wake up', reminderTime: FUTURE, reminderKind: 'alarm' });
    await scheduleTaskReminder(task);
    // The derived UUID, not the bare task id: AlarmKit rejects a non-UUID id,
    // which is why passing 'task-alarm' straight through scheduled nothing.
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('task-alarm', 0), new Date(FUTURE), 'Wake up', null, null);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    // Still clears any stale plain notification left behind by a prior 'notification'-kind schedule.
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('task-alarm');
  });

  it('lays the backup rings after the first ring of a task alarm with a mission', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({
      id: 'pushy', title: 'Get up', reminderTime: FUTURE, reminderKind: 'alarm', alarmSound: 'chime',
      mission: { kind: 'pushups', count: 10 },
    }));
    expect(armNativeMissionBackups).toHaveBeenCalledWith(
      { key: 'task:pushy', kind: 'pushups', count: 10, title: 'Get up', buttonLabel: 'Pushups' },
      new Date(FUTURE), taskAlarmUuid('pushy', 0), 'dundundun-chime.caf');
  });

  it('takes the backup rings away from a task alarm without a mission, and from a cancelled reminder', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({ id: 'calm', reminderTime: FUTURE, reminderKind: 'alarm' }));
    await cancelTaskReminder('pushy');
    expect(armNativeMissionBackups).not.toHaveBeenCalled();
    expect(disarmNativeMissionBackups).toHaveBeenCalledWith('task:calm');
    expect(disarmNativeMissionBackups).toHaveBeenCalledWith('task:pushy');
  });

  it('schedules an alarm id AlarmKit can actually parse as a UUID', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({ id: 'm1a2b3c4d5e6f', reminderTime: FUTURE, reminderKind: 'alarm' }));
    const id = (scheduleNativeAlarm as jest.Mock).mock.calls[0][0];
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('rings a "persistent" reminder repeatedly, starting at the reminder time', async () => {
    mockAlarmKitAvailable = true;
    const task = makeTask({ id: 'nag', title: 'Take pills', reminderTime: FUTURE, reminderKind: 'persistent' });
    await scheduleTaskReminder(task);
    expect(scheduleNativeAlarm).toHaveBeenCalledTimes(ALARM_MAX_RINGS);

    const calls = (scheduleNativeAlarm as jest.Mock).mock.calls;
    expect(calls[0]).toEqual([taskAlarmUuid('nag', 0), new Date(FUTURE), 'Take pills', null, null]);
    // Each ring one interval after the last, under its own id.
    expect(calls[1][0]).toBe(taskAlarmUuid('nag', 1));
    expect(calls[1][1].getTime() - calls[0][1].getTime()).toBe(ALARM_RING_INTERVAL_MINUTES * 60 * 1000);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('rings a task with a mission once, carrying the mission so Stop brings it back', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({
      id: 'getup', title: 'Get up', reminderTime: FUTURE, reminderKind: 'persistent', mission: { kind: 'pushups', count: 20 },
    }));
    const calls = (scheduleNativeAlarm as jest.Mock).mock.calls;
    expect(calls.length).toBe(1);
    expect(calls[0][3]).toEqual({ key: 'task:getup', kind: 'pushups', count: 20, title: 'Get up', buttonLabel: 'Pushups' });
  });

  it('rings a "persistent" reminder once as a plain notification when AlarmKit is unavailable', async () => {
    mockAlarmKitAvailable = false;
    await scheduleTaskReminder(makeTask({ reminderTime: FUTURE, reminderKind: 'persistent' }));
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
    // Not twelve pushes five minutes apart — see ringCountFor.
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('clears the previous chain before laying down a new one', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({ id: 'nag', reminderTime: FUTURE, reminderKind: 'alarm' }));
    // Shrinking a chain to one ring must not strand rings 1..N-1.
    expect(cancelNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('nag', ALARM_MAX_RINGS - 1));
  });

  it('stops a persistent chain at the quiet-hours boundary rather than deferring the rest', async () => {
    mockAlarmKitAvailable = true;
    // Reminder lands 10 minutes before quiet hours open, so only rings at
    // +0 and +5 are outside the window.
    //
    // Tomorrow at 21:50, not today's: this needs a specific *clock* time, and
    // pinning one onto today's date puts it in the past for anyone running the
    // suite after 21:50 — `scheduleTaskReminder` drops a past reminder before
    // it lays down any rings, so the whole chain silently became zero and this
    // failed every evening.
    const base = new Date(Date.now() + 24 * 60 * 60 * 1000);
    base.setHours(21, 50, 0, 0);
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    await scheduleTaskReminder(
      makeTask({ id: 'nag', reminderTime: base.toISOString(), reminderKind: 'persistent' })
    );
    expect(scheduleNativeAlarm).toHaveBeenCalledTimes(2);
  });

  it('clears any stale native alarm when scheduling a plain notification', async () => {
    mockAlarmKitAvailable = true;
    await scheduleTaskReminder(makeTask({ id: 'task-1', reminderTime: FUTURE, reminderKind: 'notification' }));
    expect(cancelNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('task-1', 0));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});

// ─── scheduleCompletionTimer ──────────────────────────────────────────────────

describe('scheduleCompletionTimer', () => {
  it('does nothing when completionTimerMinutes is null', async () => {
    await scheduleCompletionTimer(makeTask({ completionTimerMinutes: null }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('uses completionTimerEndNote as the body when set', async () => {
    await scheduleCompletionTimer(
      makeTask({ completionTimerMinutes: 120, completionTimerNote: "Don't eat for 2 hours", completionTimerEndNote: 'You can eat now' })
    );
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.body).toBe('You can eat now');
  });

  it('does not use the countdown note as the end body', async () => {
    await scheduleCompletionTimer(
      makeTask({ title: 'Iron', completionTimerMinutes: 120, completionTimerNote: "Don't eat for 2 hours", completionTimerEndNote: null })
    );
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.body).not.toContain("Don't eat");
  });

  it('falls back to the generic body when no note is set', async () => {
    await scheduleCompletionTimer(
      makeTask({ title: 'Take iron pill', completionTimerMinutes: 120, completionTimerNote: null })
    );
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.body).toBe('“Take iron pill” timer is up.');
  });
});

// ─── scheduleCheckIn ──────────────────────────────────────────────────────────

describe('scheduleCheckIn', () => {
  const checkIn = {
    id: 'c1',
    sourceKind: 'medication' as const,
    sourceId: 'd1',
    subject: 'Aleve',
    about: 'headache',
    dueAt: FUTURE,
    dayKey: '2026-11-02',
    answer: null,
    answeredAt: null,
  };

  it('schedules the question with the answer buttons at the due time', async () => {
    await scheduleCheckIn(checkIn);
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.identifier).toBe('check-in-c1');
    expect(arg.content.title).toBe('Aleve check-in');
    expect(arg.content.body).toBe('Is your headache better, the same, or worse?');
    expect(arg.content.data).toEqual({ checkInId: 'c1' });
    expect(arg.content.categoryIdentifier).toBe(CHECK_IN_CATEGORY);
    expect(arg.trigger.date).toEqual(new Date(FUTURE));
  });

  it('schedules nothing for a time already past', async () => {
    await scheduleCheckIn({ ...checkIn, dueAt: new Date(Date.now() - 60000).toISOString() });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels by its own id', async () => {
    await cancelCheckIn('c1');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('check-in-c1');
  });

  it('does nothing in demo mode', async () => {
    setDemoModeActive(true);
    try {
      await scheduleCheckIn(checkIn);
      await cancelCheckIn('c1');
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
      expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    } finally {
      setDemoModeActive(false);
    }
  });
});

// ─── cancelTaskReminder ───────────────────────────────────────────────────────

describe('cancelTaskReminder', () => {
  it('calls cancelScheduledNotificationAsync with the task id', async () => {
    await cancelTaskReminder('my-task-id');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('my-task-id');
  });

  it('does not throw when the native call rejects', async () => {
    (Notifications.cancelScheduledNotificationAsync as jest.Mock).mockRejectedValueOnce(
      new Error('native error'),
    );
    await expect(cancelTaskReminder('task-1')).resolves.toBeUndefined();
  });

  it('cancels from both the notification and AlarmKit backends unconditionally', async () => {
    await cancelTaskReminder('my-task-id');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('my-task-id');
    expect(cancelNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('my-task-id', 0));
  });

  // This is what makes "rings until you complete it" terminate: completeTask
  // calls cancelTaskReminder with an id and nothing else, so the cancel has to
  // name every ring without knowing the reminder's kind.
  it('cancels every ring of a persistent chain, not just the first', async () => {
    await cancelTaskReminder('nag');
    for (let i = 0; i < ALARM_MAX_RINGS; i++) {
      expect(cancelNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('nag', i));
    }
  });

  it('does not throw when a native alarm cancel rejects mid-chain', async () => {
    (cancelNativeAlarm as jest.Mock).mockRejectedValueOnce(new Error('native error'));
    await expect(cancelTaskReminder('nag')).resolves.toBeUndefined();
  });
});

// ─── rescheduleAllReminders ───────────────────────────────────────────────────

describe('rescheduleAllReminders', () => {
  it('never blanket-cancels — every kind cancels on its own terms instead', async () => {
    const task = makeTask({ id: 'task-1', completed: true, reminderTime: FUTURE });
    await rescheduleAllReminders([task]);
    expect(Notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule a completed task', async () => {
    const task = makeTask({ id: 'task-1', completed: true, reminderTime: FUTURE });
    await rescheduleAllReminders([task]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  // A rebuild only schedules what is wanted, so a reminder that was pending
  // before vacation began (or before a project was paused) used to survive it
  // and fire, which is the thing both are meant to quiet.
  it('lets go of the reminder a task had pending once vacation mode withholds it', async () => {
    mockSettings.vacationMode = true;
    try {
      await rescheduleAllReminders([makeTask({ id: 'held', reminderTime: FUTURE, vacationPause: true })]);
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('held');
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    } finally {
      mockSettings.vacationMode = false;
    }
  });

  it('does not schedule a task with no reminderTime', async () => {
    const task = makeTask({ id: 'task-2', reminderTime: null });
    await rescheduleAllReminders([task]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule a task whose reminderTime is in the past', async () => {
    const task = makeTask({ id: 'task-3', reminderTime: PAST });
    await rescheduleAllReminders([task]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules reminder for a task with a future reminderTime', async () => {
    const task = makeTask({ id: 'task-4', reminderTime: FUTURE });
    await rescheduleAllReminders([task]);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('handles mixed tasks correctly', async () => {
    const tasks = [
      makeTask({ id: 'a', completed: true, reminderTime: FUTURE }),
      makeTask({ id: 'b', reminderTime: FUTURE }),
    ];
    await rescheduleAllReminders(tasks);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.identifier).toBe('b');
  });

  it('reschedules alarm-kind reminders through AlarmKit, uncapped and independent of the notification cap', async () => {
    mockAlarmKitAvailable = true;
    const alarmTasks = Array.from({ length: 70 }, (_, i) =>
      makeTask({
        id: `alarm-${i}`,
        reminderKind: 'alarm',
        reminderTime: new Date(Date.now() + (70 - i) * 60 * 1000).toISOString(),
      })
    );
    await rescheduleAllReminders(alarmTasks);
    expect(scheduleNativeAlarm).toHaveBeenCalledTimes(70);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('caps only notification-kind reminders, leaving alarm-kind reminders unaffected by the same rebuild', async () => {
    mockAlarmKitAvailable = true;
    const tasks = [
      ...Array.from({ length: 70 }, (_, i) =>
        makeTask({ id: `notif-${i}`, reminderTime: new Date(Date.now() + (70 - i) * 60 * 1000).toISOString() })
      ),
      makeTask({ id: 'alarm-1', reminderKind: 'alarm', reminderTime: FUTURE }),
    ];
    await rescheduleAllReminders(tasks);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(64);
    expect(scheduleNativeAlarm).toHaveBeenCalledTimes(1);
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(taskAlarmUuid('alarm-1', 0), new Date(FUTURE), expect.any(String), null, null);
  });

  it('schedules only the nearest MAX_PENDING_REMINDERS upcoming reminders, soonest first', async () => {
    const tasks = Array.from({ length: 70 }, (_, i) =>
      makeTask({
        id: `task-${i}`,
        reminderTime: new Date(Date.now() + (70 - i) * 60 * 1000).toISOString(),
      })
    );
    await rescheduleAllReminders(tasks);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(64);
    const scheduledIds = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(
      call => call[0].identifier
    );
    expect(scheduledIds).toContain('task-69');
    expect(scheduledIds).not.toContain('task-0');
  });

  it('handles an empty list without error', async () => {
    await expect(rescheduleAllReminders([])).resolves.toBeUndefined();
  });
});

// ─── timer alarms ───

describe('scheduleTimerAlarm', () => {
  beforeEach(() => jest.clearAllMocks());

  it('namespaces the identifier so it cannot collide with the task reminder', async () => {
    await scheduleTimerAlarm(
      makeTask({ id: 'task-1', timedMinutes: 15, timerStartedAt: new Date().toISOString() })
    );
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.identifier).toBe('timer:task-1');
    expect(call.identifier).not.toBe('task-1');
  });

  it('asks to log a unit, not to complete, when the countdown belongs to a target', async () => {
    const running = new Date().toISOString();
    await scheduleTimerAlarm(makeTask({ title: 'Meditate', timedMinutes: 10, targetCount: 3, timerStartedAt: running }));
    await scheduleTimerAlarm(makeTask({ title: 'Violin', timedMinutes: 10, timerStartedAt: running }));
    const calls = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls;
    expect(calls[0][0].content.body).toBe('Meditate is ready to log');
    expect(calls[1][0].content.body).toBe('Violin is ready to complete');
  });

  it('fires at the remaining time, not the full duration', async () => {
    // 15-minute target, 10 minutes already banked → 5 minutes left.
    await scheduleTimerAlarm(
      makeTask({
        id: 'task-1',
        timedMinutes: 15,
        timerElapsedSeconds: 10 * 60,
        healthMetric: null,
        healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null,
        timerStartedAt: new Date().toISOString(),
      })
    );
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    const msOut = new Date(call.trigger.date).getTime() - Date.now();
    expect(msOut).toBeGreaterThan(4.5 * 60 * 1000);
    expect(msOut).toBeLessThan(5.5 * 60 * 1000);
  });

  it('does not schedule for a task with no duration', async () => {
    await scheduleTimerAlarm(makeTask({ timerStartedAt: new Date().toISOString() }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule while the timer is paused', async () => {
    await scheduleTimerAlarm(makeTask({ timedMinutes: 15, timerElapsedSeconds: 60 }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule when the countdown has already run out', async () => {
    await scheduleTimerAlarm(
      makeTask({
        timedMinutes: 15,
        timerElapsedSeconds: 20 * 60,
        healthMetric: null,
        healthTarget: null, healthFollowGoal: false, completionTimerMinutes: null, completionTimerNote: null, completionTimerStartedAt: null, logHealthMetric: null, logHealthAmount: null, medicationName: null, medicationAmount: null, medicationUnit: null, logMealSlot: null,
        timerStartedAt: new Date().toISOString(),
      })
    );
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule for a completed or archived task', async () => {
    const running = { timedMinutes: 15, timerStartedAt: new Date().toISOString() };
    await scheduleTimerAlarm(makeTask({ ...running, completed: true }));
    await scheduleTimerAlarm(makeTask({ ...running, archived: true }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('breaks through a Focus — a countdown someone started and is waiting on', async () => {
    await scheduleTimerAlarm(
      makeTask({ id: 'task-1', timedMinutes: 15, timerStartedAt: new Date().toISOString() })
    );
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.interruptionLevel).toBe('timeSensitive');
  });
});

const makeShop = (overrides: Partial<Shop> = {}): Shop => ({
  id: 'shop-1',
  name: 'Costco',
  nameKey: 'costco',
  sortOrder: 0,
  createdAt: '2025-01-01T00:00:00.000Z',
  excludeFromSuggestions: false,
    receiptStyle: 'itemized' as const,
    aisles: null,
    aisleOrder: null,
  ...overrides,
});

describe('scheduleTripReminder', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not schedule when the setting is off', async () => {
    mockSettings.tripReminderEnabled = false;
    await scheduleTripReminder('Costco', new Date().toISOString());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules two hours out, naming the store, when the setting is on', async () => {
    mockSettings.tripReminderEnabled = true;
    const startedAt = new Date().toISOString();
    await scheduleTripReminder('Costco', startedAt);
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.identifier).toBe('active-trip-reminder');
    expect(call.content.body).toContain('Costco');
    const msOut = new Date(call.trigger.date).getTime() - Date.parse(startedAt);
    expect(msOut).toBe(2 * 60 * 60 * 1000);
  });

  it('is time-sensitive, because a passive one makes no banner or sound and goes unseen', async () => {
    mockSettings.tripReminderEnabled = true;
    await scheduleTripReminder('Costco', new Date().toISOString());
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.interruptionLevel).toBe('timeSensitive');
  });

  it('cancels rather than schedules once the two-hour mark has already passed', async () => {
    mockSettings.tripReminderEnabled = true;
    const startedAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    await scheduleTripReminder('Costco', startedAt);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('suppresses rather than defers a trigger landing in quiet hours', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 0, 1, 20, 30)); // 8:30pm
    mockSettings.tripReminderEnabled = true;
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    // Two hours out lands at 10:30pm — inside the window.
    await scheduleTripReminder('Costco', new Date().toISOString());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('always cancels the previous one first, whatever the setting', async () => {
    mockSettings.tripReminderEnabled = false;
    await scheduleTripReminder('Costco', new Date().toISOString());
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('active-trip-reminder');
  });
});

const makeEventReminder = (overrides: Partial<EventReminder> = {}): EventReminder => ({
  key: 'evt-1|2026-01-01T09:00:00.000Z',
  eventId: 'evt-1',
  // 30 minutes out with a 15-minute offset leaves the trigger itself 15
  // minutes in the future — comfortable headroom against real-clock drift
  // between building this fixture and the assertion running.
  eventStart: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  eventTitle: 'Standup',
  offsetMinutes: 15,
  ...overrides,
});

describe('scheduleEventReminder', () => {
  beforeEach(() => jest.clearAllMocks());

  it('schedules offsetMinutes before the event start, namespaced by key', async () => {
    const reminder = makeEventReminder({ eventStart: new Date(Date.now() + 20 * 60 * 1000).toISOString(), offsetMinutes: 5 });
    await scheduleEventReminder(reminder);
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.identifier).toBe(`event-reminder:${reminder.key}`);
    expect(call.content.title).toBe('Standup');
    const msBefore = Date.parse(reminder.eventStart) - new Date(call.trigger.date).getTime();
    expect(msBefore).toBe(5 * 60 * 1000);
  });

  it('always cancels the previous one first, by the same namespaced id', async () => {
    const reminder = makeEventReminder();
    await scheduleEventReminder(reminder);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(`event-reminder:${reminder.key}`);
  });

  it('breaks through a Focus — the user asked for this reminder at this exact moment', async () => {
    const reminder = makeEventReminder();
    await scheduleEventReminder(reminder);
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.interruptionLevel).toBe('timeSensitive');
  });

  it('does not schedule once the trigger moment has already passed', async () => {
    const reminder = makeEventReminder({ eventStart: new Date().toISOString(), offsetMinutes: 30 });
    await scheduleEventReminder(reminder);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('suppresses rather than defers a trigger landing in quiet hours', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 0, 1, 21, 50)); // 9:50pm
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    // 15 minutes before a 10:20pm meeting lands the trigger at 10:05pm —
    // inside the window, and still ahead of the 9:50pm "now" above.
    const eventStart = new Date(2026, 0, 1, 22, 20);
    const reminder = makeEventReminder({ eventStart: eventStart.toISOString(), offsetMinutes: 15 });
    await scheduleEventReminder(reminder);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});

describe('cancelEventReminder', () => {
  it('cancels by the namespaced id', async () => {
    jest.clearAllMocks();
    await cancelEventReminder('evt-1|2026-01-01T09:00:00.000Z');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('event-reminder:evt-1|2026-01-01T09:00:00.000Z');
  });
});

describe('rescheduleAllEventReminders', () => {
  it('schedules every reminder passed in', async () => {
    jest.clearAllMocks();
    const reminders = [makeEventReminder({ key: 'a' }), makeEventReminder({ key: 'b', eventId: 'evt-2' })];
    await rescheduleAllEventReminders(reminders);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });

  it('does nothing for an empty list', async () => {
    jest.clearAllMocks();
    await rescheduleAllEventReminders([]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});

describe('cancelTripReminder', () => {
  it('cancels the fixed identifier', async () => {
    jest.clearAllMocks();
    await cancelTripReminder();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('active-trip-reminder');
  });
});

describe('rescheduleTripReminder', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reschedules against a live trip', async () => {
    mockSettings.tripReminderEnabled = true;
    const costco = makeShop();
    const startedAt = new Date().toISOString();
    await rescheduleTripReminder(costco.id, startedAt, [costco]);
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.body).toContain('Costco');
  });

  it('cancels rather than schedules when there is no active trip', async () => {
    await rescheduleTripReminder(null, null, []);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('active-trip-reminder');
  });

  it('cancels rather than schedules when the trip has aged out', async () => {
    const costco = makeShop();
    const startedAt = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    await rescheduleTripReminder(costco.id, startedAt, [costco]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels rather than schedules when the shop no longer exists', async () => {
    const startedAt = new Date().toISOString();
    await rescheduleTripReminder('gone', startedAt, []);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});

// ─── quiet hours ────────────────────────────────────────────────────────────

describe('isWithinQuietHours', () => {
  const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m, 0, 0);

  it('is false when either bound is null (off)', () => {
    expect(isWithinQuietHours(at(23), null, '07:00')).toBe(false);
    expect(isWithinQuietHours(at(23), '22:00', null)).toBe(false);
    expect(isWithinQuietHours(at(23), null, null)).toBe(false);
  });

  it('is false for an equal start/end (zero-length window)', () => {
    expect(isWithinQuietHours(at(22), '22:00', '22:00')).toBe(false);
  });

  it('handles a same-day window normally', () => {
    expect(isWithinQuietHours(at(13, 30), '13:00', '15:00')).toBe(true);
    expect(isWithinQuietHours(at(12, 59), '13:00', '15:00')).toBe(false);
    expect(isWithinQuietHours(at(15, 0), '13:00', '15:00')).toBe(false); // end exclusive
  });

  it('treats an overnight window as inside on either side of midnight', () => {
    expect(isWithinQuietHours(at(23), '22:00', '07:00')).toBe(true);  // before midnight
    expect(isWithinQuietHours(at(3), '22:00', '07:00')).toBe(true);   // after midnight
    expect(isWithinQuietHours(at(12), '22:00', '07:00')).toBe(false); // broad daylight
    expect(isWithinQuietHours(at(7), '22:00', '07:00')).toBe(false);  // end exclusive
  });
});

describe('deferPastQuietHours', () => {
  it('passes a date outside the window through unchanged', () => {
    const date = new Date(2026, 0, 1, 12, 0);
    expect(deferPastQuietHours(date, '22:00', '07:00')).toBe(date);
  });

  it('passes a date through unchanged when quiet hours are off', () => {
    const date = new Date(2026, 0, 1, 3, 0);
    expect(deferPastQuietHours(date, null, null)).toBe(date);
  });

  it('defers to the same-day close for a same-day window', () => {
    const date = new Date(2026, 0, 1, 13, 30);
    const result = deferPastQuietHours(date, '13:00', '15:00');
    expect(result.toISOString()).toBe(new Date(2026, 0, 1, 15, 0).toISOString());
  });

  it('defers an overnight-window early-morning trigger to that same day\'s close', () => {
    const date = new Date(2026, 0, 2, 3, 0); // 3am, inside 22:00–07:00
    const result = deferPastQuietHours(date, '22:00', '07:00');
    expect(result.toISOString()).toBe(new Date(2026, 0, 2, 7, 0).toISOString());
  });

  it('defers an overnight-window before-midnight trigger to the next day\'s close', () => {
    const date = new Date(2026, 0, 1, 23, 0); // 11pm, inside 22:00–07:00
    const result = deferPastQuietHours(date, '22:00', '07:00');
    expect(result.toISOString()).toBe(new Date(2026, 0, 2, 7, 0).toISOString());
  });
});

describe('scheduleTaskReminder honors quiet hours by deferring', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('pushes a reminder landing in quiet hours out to the window close', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 22, 30)); // 10:30pm, inside 22:00–07:00
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    const reminderTime = new Date(2026, 0, 1, 23, 0).toISOString(); // 11pm — still inside
    await scheduleTaskReminder(makeTask({ id: 'quiet-1', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(2026, 0, 2, 7, 0).toISOString());
  });

  it('leaves a reminder outside quiet hours untouched', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    const reminderTime = new Date(2026, 0, 1, 9, 0).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'quiet-2', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(reminderTime).toISOString());
  });

  it('does nothing to the trigger when quiet hours are off', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 22, 30));
    const reminderTime = new Date(2026, 0, 1, 23, 0).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'quiet-3', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(reminderTime).toISOString());
  });

  it('also defers an AlarmKit alarm landing in quiet hours', async () => {
    mockAlarmKitAvailable = true;
    jest.setSystemTime(new Date(2026, 0, 1, 22, 30));
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    const reminderTime = new Date(2026, 0, 1, 23, 0).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'quiet-alarm', reminderTime, reminderKind: 'alarm' }));
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      taskAlarmUuid('quiet-alarm', 0), new Date(2026, 0, 2, 7, 0), expect.any(String), null, null
    );
  });
});

describe('scheduleTaskReminder nudges a reminder out of a meeting', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const meetingEvent = (start: Date, end: Date) => ({
    id: 'evt-1', title: 'Team sync', start: start.toISOString(), end: end.toISOString(),
    allDay: false, calendarId: 'cal', location: null, status: 'confirmed', availability: 'busy',
  });

  it('moves the trigger to the meeting\'s end when calendar read is on', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.calendarReadEnabled = true;
    mockCalendar.loaded = true;
    mockCalendar.events = [meetingEvent(new Date(2026, 0, 1, 9, 0), new Date(2026, 0, 1, 10, 0))];
    const reminderTime = new Date(2026, 0, 1, 9, 30).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'meeting-1', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(2026, 0, 1, 10, 0).toISOString());
  });

  it('leaves the trigger alone when calendar read is off', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.calendarReadEnabled = false;
    mockCalendar.loaded = true;
    mockCalendar.events = [meetingEvent(new Date(2026, 0, 1, 9, 0), new Date(2026, 0, 1, 10, 0))];
    const reminderTime = new Date(2026, 0, 1, 9, 30).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'meeting-2', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(reminderTime).toISOString());
  });

  it('leaves the trigger alone when the nudge setting itself is off', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.calendarReadEnabled = true;
    mockSettings.reminderMeetingNudgeEnabled = false;
    mockCalendar.loaded = true;
    mockCalendar.events = [meetingEvent(new Date(2026, 0, 1, 9, 0), new Date(2026, 0, 1, 10, 0))];
    const reminderTime = new Date(2026, 0, 1, 9, 30).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'meeting-2b', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(reminderTime).toISOString());
  });

  it('leaves the trigger alone when the calendar window failed to load', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.calendarReadEnabled = true;
    mockCalendar.loaded = false;
    mockCalendar.events = [meetingEvent(new Date(2026, 0, 1, 9, 0), new Date(2026, 0, 1, 10, 0))];
    const reminderTime = new Date(2026, 0, 1, 9, 30).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'meeting-3', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(reminderTime).toISOString());
  });

  it('applies the meeting nudge before deferring past quiet hours', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.calendarReadEnabled = true;
    mockSettings.quietHoursStart = '10:00';
    mockSettings.quietHoursEnd = '11:00';
    mockCalendar.loaded = true;
    // Meeting 9:30–10:15 pushes the reminder to 10:15, which now falls inside
    // quiet hours — the second defer has to see the nudged time, not the
    // original 9:45.
    mockCalendar.events = [meetingEvent(new Date(2026, 0, 1, 9, 30), new Date(2026, 0, 1, 10, 15))];
    const reminderTime = new Date(2026, 0, 1, 9, 45).toISOString();
    await scheduleTaskReminder(makeTask({ id: 'meeting-4', reminderTime }));
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.trigger.date.toISOString()).toBe(new Date(2026, 0, 1, 11, 0).toISOString());
  });
});

describe('scheduleTimerAlarm honors quiet hours by suppressing', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('does not schedule when the countdown would end inside quiet hours', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 22, 50)); // 10 minutes from 23:00
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    await scheduleTimerAlarm(
      makeTask({
        id: 'timer-quiet',
        timedMinutes: 10,
        timerStartedAt: new Date(2026, 0, 1, 22, 50).toISOString(),
      })
    );
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules normally when the countdown ends outside quiet hours', async () => {
    jest.setSystemTime(new Date(2026, 0, 1, 8, 0));
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '07:00';
    await scheduleTimerAlarm(
      makeTask({
        id: 'timer-not-quiet',
        timedMinutes: 10,
        timerStartedAt: new Date(2026, 0, 1, 8, 0).toISOString(),
      })
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});

describe('cancelTimerAlarm', () => {
  beforeEach(() => jest.clearAllMocks());

  it('cancels the namespaced id, leaving the task reminder alone', async () => {
    await cancelTimerAlarm('task-1');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('timer:task-1');
  });
});

describe('rescheduleAllTimerAlarms', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sweeps every timer: alarm actually pending, including ones for tasks not passed in', async () => {
    // Simulates the OS still holding an alarm from the previous session for a
    // task that's since been deleted — rescheduleAllTimerAlarms has no fixed
    // id to cancel it by, unlike the daily agenda or trip reminder, so it has
    // to find it rather than assume the task list alone accounts for it.
    (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValueOnce([
      { identifier: 'timer:gone-task' },
      { identifier: 'timer:task-1' },
      { identifier: 'daily-agenda' },
      { identifier: 'not-a-timer-id' },
    ]);
    await rescheduleAllTimerAlarms([]);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('timer:gone-task');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('timer:task-1');
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalledWith('daily-agenda');
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalledWith('not-a-timer-id');
  });

  it('reschedules a running timer from the task list', async () => {
    const task = makeTask({ id: 'task-1', timedMinutes: 15, timerStartedAt: new Date().toISOString() });
    await rescheduleAllTimerAlarms([task]);
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.identifier).toBe('timer:task-1');
  });
});

// ─── upcomingReminders / pendingReminderStats ────────────────────────────────

describe('upcomingReminders', () => {
  const NOW = new Date('2026-06-10T12:00:00.000Z');
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();

  it('keeps only future reminders on live tasks', () => {
    const tasks = [
      makeTask({ id: 'keep', reminderTime: at(10) }),
      makeTask({ id: 'no-reminder', reminderTime: null }),
      makeTask({ id: 'past', reminderTime: at(-10) }),
      makeTask({ id: 'done', reminderTime: at(10), completed: true }),
      makeTask({ id: 'archived', reminderTime: at(10), archived: true }),
    ];
    expect(upcomingReminders(tasks, NOW).map(t => t.id)).toEqual(['keep']);
  });

  it('sorts soonest first, since that is the order the cap keeps', () => {
    const tasks = [
      makeTask({ id: 'later', reminderTime: at(120) }),
      makeTask({ id: 'soonest', reminderTime: at(5) }),
      makeTask({ id: 'middle', reminderTime: at(60) }),
    ];
    expect(upcomingReminders(tasks, NOW).map(t => t.id)).toEqual(['soonest', 'middle', 'later']);
  });

  it('is uncapped — the cap is applied by the caller, so the count stays honest', () => {
    const tasks = Array.from({ length: MAX_PENDING_REMINDERS + 10 }, (_, i) =>
      makeTask({ id: `t${i}`, reminderTime: at(i + 1) }));
    expect(upcomingReminders(tasks, NOW)).toHaveLength(MAX_PENDING_REMINDERS + 10);
  });

  it('returns nothing for an empty list', () => {
    expect(upcomingReminders([], NOW)).toEqual([]);
  });
});

describe('pendingReminderStats', () => {
  const NOW = new Date('2026-06-10T12:00:00.000Z');
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
  const nUpcoming = (n: number) =>
    Array.from({ length: n }, (_, i) => makeTask({ id: `t${i}`, reminderTime: at(i + 1) }));

  it('drops nothing while under the cap', () => {
    expect(pendingReminderStats(nUpcoming(3), NOW)).toEqual({ wanted: 3, scheduled: 3, dropped: 0 });
  });

  it('drops nothing at exactly the cap', () => {
    expect(pendingReminderStats(nUpcoming(MAX_PENDING_REMINDERS), NOW)).toEqual({
      wanted: MAX_PENDING_REMINDERS,
      scheduled: MAX_PENDING_REMINDERS,
      dropped: 0,
    });
  });

  it('reports the overflow past the cap — the reminders that will never fire', () => {
    expect(pendingReminderStats(nUpcoming(MAX_PENDING_REMINDERS + 16), NOW)).toEqual({
      wanted: MAX_PENDING_REMINDERS + 16,
      scheduled: MAX_PENDING_REMINDERS,
      dropped: 16,
    });
  });

  it('counts only what would actually be scheduled, not every task with a date', () => {
    const tasks = [
      ...nUpcoming(2),
      makeTask({ id: 'past', reminderTime: at(-1) }),
      makeTask({ id: 'done', reminderTime: at(5), completed: true }),
      makeTask({ id: 'none', reminderTime: null }),
    ];
    expect(pendingReminderStats(tasks, NOW)).toEqual({ wanted: 2, scheduled: 2, dropped: 0 });
  });

  it('is all zeroes with nothing scheduled', () => {
    expect(pendingReminderStats([], NOW)).toEqual({ wanted: 0, scheduled: 0, dropped: 0 });
  });

  it('excludes alarm-kind reminders from the notification cap when AlarmKit is available', () => {
    mockAlarmKitAvailable = true;
    const tasks = [
      ...nUpcoming(2),
      makeTask({ id: 'alarm-1', reminderKind: 'alarm', reminderTime: at(3) }),
      makeTask({ id: 'alarm-2', reminderKind: 'alarm', reminderTime: at(4) }),
    ];
    expect(pendingReminderStats(tasks, NOW)).toEqual({ wanted: 2, scheduled: 2, dropped: 0 });
  });

  it('counts alarm-kind reminders against the cap when AlarmKit is unavailable (they fall back to notifications)', () => {
    mockAlarmKitAvailable = false;
    const tasks = [
      ...nUpcoming(2),
      makeTask({ id: 'alarm-1', reminderKind: 'alarm', reminderTime: at(3) }),
    ];
    expect(pendingReminderStats(tasks, NOW)).toEqual({ wanted: 3, scheduled: 3, dropped: 0 });
  });
});

// ─── getNotificationPermission ───────────────────────────────────────────────

describe('getNotificationPermission', () => {
  it('reports granted', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true, status: 'granted' });
    expect(await getNotificationPermission()).toBe('granted');
  });

  it('reports undetermined before the OS prompt has been shown', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: false, status: 'undetermined', canAskAgain: true,
    });
    expect(await getNotificationPermission()).toBe('undetermined');
  });

  it('reports denied once the prompt is spent — the case only system Settings can undo', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: false, status: 'denied', canAskAgain: false,
    });
    expect(await getNotificationPermission()).toBe('denied');
  });

  it('treats a still-askable non-granted state as undetermined, not denied', async () => {
    // Offering "Open Settings" for a permission the app can still ask for
    // itself would send the user on a detour it doesn't need.
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: false, status: 'denied', canAskAgain: true,
    });
    expect(await getNotificationPermission()).toBe('undetermined');
  });

  it('reports unsupported on web without touching the Notifications API', async () => {
    (Platform as any).OS = 'web';
    expect(await getNotificationPermission()).toBe('unsupported');
    expect(Notifications.getPermissionsAsync).not.toHaveBeenCalled();
  });
});

// ─── subway heads-up ──────────────────────────────────────────────────────────

const headsUpCall = () =>
  (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls
    .map(c => c[0])
    .find(a => a.identifier === 'transit-heads-up');

describe('scheduleTransitHeadsUp', () => {
  // The notice covers the logical day after the one it is sent on, so the
  // fixture is dated off the same send time and not off today.
  const sendAt = () => nextAgendaTime(new Date(), '21:00');
  const leaveRow = (): Task => {
    const sent = sendAt();
    const start = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() + 1, 8, 30);
    const leave = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() + 1, 8, 0);
    return makeTask({
      id: 'leave-1',
      title: 'Leave for Dentist',
      generatedKind: 'travel',
      generatedSourceId: `Dentist|${start.toISOString()}`,
      reminderTime: leave.toISOString(),
    });
  };
  const plannedF = {
    id: 'lmm:planned_work:9', routeIds: ['F'], effect: 'rerouted' as const,
    planned: true, periods: [], headline: 'G replaces F in Brooklyn.',
  };
  const readFeed = (...alerts: typeof plannedF[]) =>
    useTransitStore.setState({ snapshot: { alerts, fetchedAt: new Date().toISOString() } });

  beforeEach(() => {
    Object.assign(mockSettings, {
      transitHeadsUp: true, transitAlerts: true, transitLines: ['F'],
      transitHeadsUpTime: '21:00', transitHeadsUpMorningOnly: false, use24HourTime: false,
    });
    useTransitStore.setState({ snapshot: null });
  });

  it('schedules one notice at the chosen time, under a fixed id', async () => {
    readFeed(plannedF);
    await scheduleTransitHeadsUp([leaveRow()]);
    const call = headsUpCall();
    expect(call.trigger.date.getHours()).toBe(21);
    expect(call.trigger.date.getMinutes()).toBe(0);
    expect(call.content.title).toBe('Subway changes tomorrow');
    expect(call.content.body).toBe('Leave for Dentist at 8:00 AM\nF rerouted\nG replaces F in Brooklyn.');
    expect(call.content.data).toEqual({ transitHeadsUp: true });
    expect(call.content.interruptionLevel).toBe('active');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('transit-heads-up');
  });

  it('leaves a pending notice alone until the feed has been read', async () => {
    // A cold start has no snapshot; rebuilding from nothing must not erase the
    // notice a foreground session scheduled earlier.
    await scheduleTransitHeadsUp([leaveRow()]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels the pending notice once the feed says nothing affects the trips', async () => {
    readFeed();
    await scheduleTransitHeadsUp([leaveRow()]);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('transit-heads-up');
    expect(headsUpCall()).toBeUndefined();
  });

  it('cancels and schedules nothing when it is switched off, or has no lines', async () => {
    readFeed(plannedF);
    mockSettings.transitHeadsUp = false;
    await scheduleTransitHeadsUp([leaveRow()]);
    mockSettings.transitHeadsUp = true;
    mockSettings.transitLines = [];
    await scheduleTransitHeadsUp([leaveRow()]);
    expect(headsUpCall()).toBeUndefined();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('transit-heads-up');
  });

  it('honors the morning-only option', async () => {
    readFeed(plannedF);
    mockSettings.transitHeadsUpMorningOnly = true;
    const evening = leaveRow();
    const start = new Date(+new Date(evening.reminderTime!) + 10 * 3600_000);
    await scheduleTransitHeadsUp([{
      ...evening,
      generatedSourceId: `Dinner|${start.toISOString()}`,
      reminderTime: start.toISOString(),
    }]);
    expect(headsUpCall()).toBeUndefined();
  });

  it('says today when quiet hours hold it past midnight into the day it is about', async () => {
    readFeed(plannedF);
    // 21:00 falls inside 20:00 to 07:00, so it is held to the morning of the trip.
    mockSettings.quietHoursStart = '20:00';
    mockSettings.quietHoursEnd = '07:00';
    await scheduleTransitHeadsUp([leaveRow()]);
    const call = headsUpCall();
    expect(call.trigger.date.getHours()).toBe(7);
    expect(call.content.title).toBe('Subway changes today');
  });

  it('reserves a budget slot while a notice may be pending, and none once it has nothing to say', () => {
    // Feed not read yet: an earlier session may have left one pending.
    expect(nonReminderSlots([leaveRow()]).transitHeadsUp).toBe(1);
    readFeed(plannedF);
    const slots = nonReminderSlots([leaveRow()]);
    expect(slots.transitHeadsUp).toBe(1);
    expect(slots.total).toBe(1);
    readFeed();
    expect(nonReminderSlots([leaveRow()]).transitHeadsUp).toBe(0);
    mockSettings.transitHeadsUp = false;
    readFeed(plannedF);
    expect(nonReminderSlots([leaveRow()]).transitHeadsUp).toBe(0);
  });
});

// ─── daily agenda ─────────────────────────────────────────────────────────────

const agendaCall = () =>
  (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls
    .map(c => c[0])
    .find(a => a.identifier === 'daily-agenda');

// Dated onto whichever day the next agenda actually covers — today's if the
// send time is still ahead, otherwise tomorrow's. Anchoring the fixture to
// `new Date()` instead made these pass or fail depending on what time of day
// the suite ran: after the send time the agenda covers tomorrow, and a task
// due today is correctly reported as overdue rather than due.
const dueOnAgendaDay = (overrides: Partial<Task> = {}) =>
  makeTask({
    id: 'due-then',
    dueDate: nextAgendaTime(new Date(), mockSettings.dailyAgendaTime).toISOString(),
    ...overrides,
  });

describe('scheduleDailyAgenda', () => {
  it('schedules nothing while the setting is off', async () => {
    mockSettings.dailyAgendaEnabled = false;
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('always clears the pending one first, so turning it off cancels', async () => {
    mockSettings.dailyAgendaEnabled = false;
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('daily-agenda');
  });

  it('schedules under a fixed id so it replaces rather than stacks', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    const agendaCalls = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls
      .filter(c => c[0].identifier === 'daily-agenda');
    expect(agendaCalls).toHaveLength(2);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('daily-agenda');
  });

  it('titles it Today and puts the counts in the body', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    const arg = agendaCall();
    expect(arg.content.title).toBe('Today');
    expect(arg.content.body).toBe('1 due');
    // The spoken line rides along so a tap can read it out without recounting
    // against a store that may not have loaded yet. It is the spoken wording,
    // not the written body: the comma in "1 due, 2 carried over" is a mark
    // that only exists on a screen.
    expect(arg.content.data).toEqual({ dailyAgenda: true, agendaSpoken: 'Today: 1 task due.' });
  });

  it('adds the day’s dinner and birthdays under the counts (#3697)', async () => {
    mockSettings.dailyAgendaEnabled = true;
    const day = nextAgendaTime(new Date(), mockSettings.dailyAgendaTime);
    const dayKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    mockMealPlan.entries = [{ id: 'm', date: dayKey, slot: 'dinner', recipeId: null, title: 'Chicken tacos', sortOrder: 0, cookedAt: null }];
    mockPeople.people = [{ id: 'p', name: 'Gideon', nickname: '', archived: false, birthdayMonth: day.getMonth() + 1, birthdayDay: day.getDate() }];
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    expect(agendaCall().content.body).toBe('1 due\nDinner: Chicken tacos\nGideon’s birthday');
  });

  it('leaves dinner out with the kitchen switched off, and fires for a birthday alone', async () => {
    mockSettings.dailyAgendaEnabled = true;
    mockSettings.kitchenEnabled = false;
    const day = nextAgendaTime(new Date(), mockSettings.dailyAgendaTime);
    const dayKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    mockMealPlan.entries = [{ id: 'm', date: dayKey, slot: 'dinner', recipeId: null, title: 'Chicken tacos', sortOrder: 0, cookedAt: null }];
    mockPeople.people = [{ id: 'p', name: 'Gideon', nickname: '', archived: false, birthdayMonth: day.getMonth() + 1, birthdayDay: day.getDate() }];
    await scheduleDailyAgenda([]);
    expect(agendaCall().content.body).toBe('Gideon’s birthday');
  });

  // The agenda was the one scheduled notification quiet hours didn't cover, and
  // the defaults walk straight into it: "Match my awake hours" writes 22:00 to
  // 08:00 and the agenda's own default is 08:00, clearing the window by a
  // minute. Anything earlier fired inside it.
  it('waits for quiet hours to end rather than firing inside them', async () => {
    mockSettings.dailyAgendaEnabled = true;
    mockSettings.dailyAgendaTime = '06:30';
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '08:00';
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    const when: Date = agendaCall().trigger.date;
    expect(when.getHours()).toBe(8);
    expect(when.getMinutes()).toBe(0);
  });

  it('leaves a send time outside the window where the user put it', async () => {
    mockSettings.dailyAgendaEnabled = true;
    mockSettings.dailyAgendaTime = '09:15';
    mockSettings.quietHoursStart = '22:00';
    mockSettings.quietHoursEnd = '08:00';
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    const when: Date = agendaCall().trigger.date;
    expect(when.getHours()).toBe(9);
    expect(when.getMinutes()).toBe(15);
  });

  it('lands in the notification list without lighting the screen', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    expect(agendaCall().content.interruptionLevel).toBe('passive');
  });

  // The feature's central rule: no notification on a day with nothing on it.
  it('schedules nothing when the day is empty', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await scheduleDailyAgenda([makeTask({ dueDate: null })]);
    expect(agendaCall()).toBeUndefined();
  });

  it('schedules nothing when every dated task is already done', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await scheduleDailyAgenda([dueOnAgendaDay({ completed: true })]);
    expect(agendaCall()).toBeUndefined();
  });

  it('schedules for a future moment', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    expect(agendaCall().trigger.date.getTime()).toBeGreaterThan(Date.now());
  });

  it('leaves a vacation-paused task out of the count while vacation mode is on', async () => {
    mockSettings.dailyAgendaEnabled = true;
    mockSettings.vacationMode = true;
    await scheduleDailyAgenda([dueOnAgendaDay({ id: 'paused', vacationPause: true })]);
    // Its only task is hidden, so there is nothing to report.
    expect(agendaCall()).toBeUndefined();
  });

  it('counts the same task once vacation mode is off', async () => {
    mockSettings.dailyAgendaEnabled = true;
    mockSettings.vacationMode = false;
    await scheduleDailyAgenda([dueOnAgendaDay({ id: 'paused', vacationPause: true })]);
    expect(agendaCall()?.content.body).toBe('1 due');
  });

  it('handles an empty task list without error', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await expect(scheduleDailyAgenda([])).resolves.toBeUndefined();
  });
});

describe('cancelDailyAgenda', () => {
  it('cancels the namespaced id, leaving task reminders alone', async () => {
    await cancelDailyAgenda();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('daily-agenda');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
  });
});

// The daily agenda is scheduled on every full resync, under its own fixed id
// — cancelled and replaced by scheduleDailyAgenda itself, independent of
// every other kind rescheduleAllReminders rebuilds.
describe('rescheduleAllReminders restores the agenda it just cancelled', () => {
  it('reschedules the agenda on every resync', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await rescheduleAllReminders([dueOnAgendaDay()]);
    expect(Notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(agendaCall()).toBeDefined();
  });

  it('does not resurrect the agenda when the setting is off', async () => {
    mockSettings.dailyAgendaEnabled = false;
    await rescheduleAllReminders([dueOnAgendaDay()]);
    expect(agendaCall()).toBeUndefined();
  });

  it('schedules the agenda alongside reminders rather than instead of them', async () => {
    mockSettings.dailyAgendaEnabled = true;
    await rescheduleAllReminders([dueOnAgendaDay({ id: 'with-reminder', reminderTime: FUTURE })]);
    const ids = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0].identifier);
    expect(ids).toContain('with-reminder');
    expect(ids).toContain('daily-agenda');
  });
});

// The trip reminder is rebuilt under its own fixed id on every full resync —
// omitted entirely (the shape every existing call above uses), it's simply
// left cancelled, which is right for all of them since none is mid-trip.
describe('rescheduleAllReminders restores the trip reminder it just cancelled', () => {
  it('reschedules a live trip on every resync', async () => {
    mockSettings.tripReminderEnabled = true;
    const costco = makeShop();
    const startedAt = new Date().toISOString();
    await rescheduleAllReminders([], { shopId: costco.id, startedAt, shops: [costco] });
    const ids = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0].identifier);
    expect(ids).toContain('active-trip-reminder');
  });

  it('leaves it cancelled when no trip info is passed', async () => {
    await rescheduleAllReminders([]);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('active-trip-reminder');
  });
});

// Cancelled and rescheduled by their own `event-reminder:<key>` id — omitted
// entirely, same as trip info, it's simply left cancelled.
describe('rescheduleAllReminders restores event reminders it just cancelled', () => {
  it('reschedules every event reminder passed in, on every resync', async () => {
    const reminder = makeEventReminder();
    await rescheduleAllReminders([], undefined, [reminder]);
    const ids = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0].identifier);
    expect(ids).toContain(`event-reminder:${reminder.key}`);
  });

  it('schedules nothing extra when none are passed', async () => {
    await rescheduleAllReminders([]);
    const ids = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0].identifier);
    expect(ids.some(id => id.startsWith('event-reminder:'))).toBe(false);
  });
});

// ─── demo mode ────────────────────────────────────────────────────────────
//
// A demo task is seeded through the normal addTask action, which schedules a
// real device notification or AlarmKit alarm for any reminder it's given —
// but a demo task only ever lives in the scratch database demo mode swaps
// back out, so an alarm scheduled for one would keep ringing on the device
// with no task left in the app that can reference it. isDemoModeActive() is
// what stops it from ever being scheduled in the first place.

describe('demo mode suppresses scheduling', () => {
  afterEach(() => setDemoModeActive(false));

  it('does not schedule a plain task reminder', async () => {
    setDemoModeActive(true);
    await scheduleTaskReminder(makeTask({ reminderTime: FUTURE }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule a persistent "ring until done" AlarmKit chain', async () => {
    mockAlarmKitAvailable = true;
    setDemoModeActive(true);
    await scheduleTaskReminder(makeTask({ reminderTime: FUTURE, reminderKind: 'persistent' }));
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
  });

  it('does not schedule a timer alarm', async () => {
    setDemoModeActive(true);
    await scheduleTimerAlarm(
      makeTask({ id: 'timer-demo', timedMinutes: 15, timerStartedAt: new Date().toISOString() })
    );
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('does not schedule the daily agenda', async () => {
    mockSettings.dailyAgendaEnabled = true;
    setDemoModeActive(true);
    await scheduleDailyAgenda([dueOnAgendaDay()]);
    expect(agendaCall()).toBeUndefined();
  });

  it('does not schedule a calendar-event reminder', async () => {
    setDemoModeActive(true);
    await scheduleEventReminder(makeEventReminder());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  // docs/arch/away-dates.md leans on this: a demo trip can arm vacation mode,
  // and the full reschedule that follows must not cancel the real per-task
  // reminders the device is still holding. The two fixed-id summaries (daily
  // agenda, trip reminder) are withdrawn rather than left announcing the real
  // database's counts, and the reschedule on leaving demo mode lays them back.
  it('schedules nothing and cancels no task reminder on a full reschedule', async () => {
    setDemoModeActive(true);
    jest.clearAllMocks();
    await rescheduleAllReminders([makeTask({ id: 'real', reminderTime: FUTURE })]);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(Notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    const cancelled = (Notifications.cancelScheduledNotificationAsync as jest.Mock).mock.calls.map(c => c[0]);
    expect(cancelled).toEqual(['daily-agenda', 'active-trip-reminder']);
  });

  it('resumes scheduling normally once demo mode is cleared', async () => {
    setDemoModeActive(true);
    await scheduleTaskReminder(makeTask({ id: 'during-demo', reminderTime: FUTURE }));
    setDemoModeActive(false);
    await scheduleTaskReminder(makeTask({ id: 'after-demo', reminderTime: FUTURE }));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(
      (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0].identifier
    ).toBe('after-demo');
  });
});

// ─── Cooking step timers ─────────────────────────────────────────────────────

const makeStepTimer = (overrides: Partial<RecipeStepTimer> = {}): RecipeStepTimer => ({
  kind: 'recipe',
  id: 'st1',
  recipeId: 'r1',
  stepId: 's2',
  recipeName: 'Sticky, Spicy Tempeh',
  stepLabel: 'Step 2 of 3',
  durationSeconds: 7 * 60,
  startedAt: new Date().toISOString(),
  elapsedSeconds: 0,
  createdAt: new Date().toISOString(),
  ...overrides,
});

describe('scheduleStepAlarm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAlarmKitAvailable = false;
    Object.assign(mockSettings, DEFAULT_MOCK_SETTINGS);
  });

  afterEach(() => {
    setDemoModeActive(false);
    mockAlarmKitAvailable = false;
  });

  it('schedules against what is left, not the full length', async () => {
    await scheduleStepAlarm(makeStepTimer({ elapsedSeconds: 120 }));
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    const ringsIn = (call.trigger.date as Date).getTime() - Date.now();
    expect(Math.round(ringsIn / 1000)).toBe(5 * 60);
  });

  it('names the dish and the step', async () => {
    await scheduleStepAlarm(makeStepTimer());
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.title).toBe('Sticky, Spicy Tempeh');
    expect(call.content.body).toBe('Step 2 of 3: your 7m timer is up.');
    expect(call.content.data).toEqual({ stepTimerId: 'st1', recipeId: 'r1' });
  });

  it('breaks through a Focus — someone at the stove needs this the moment it fires', async () => {
    await scheduleStepAlarm(makeStepTimer());
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.interruptionLevel).toBe('timeSensitive');
  });

  it('schedules nothing for a paused timer', async () => {
    await scheduleStepAlarm(makeStepTimer({ startedAt: null, elapsedSeconds: 60 }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules nothing for a timer that has already rung', async () => {
    await scheduleStepAlarm(makeStepTimer({ elapsedSeconds: 8 * 60 }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels whatever was pending before scheduling, so a nudge replaces rather than stacks', async () => {
    await scheduleStepAlarm(makeStepTimer());
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('step-timer:st1');
    expect(cancelNativeAlarm).toHaveBeenCalledWith(stepTimerAlarmUuid('st1'));
  });

  it('rings inside quiet hours, unlike a task timer or a focus step', async () => {
    // Deliberate divergence: this countdown was started seconds ago by
    // somebody standing at a stove — see scheduleStepAlarm's own note.
    Object.assign(mockSettings, { quietHoursStart: '00:00', quietHoursEnd: '23:59' });
    await scheduleStepAlarm(makeStepTimer());
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalled();
  });

  it('rings as a native alarm where AlarmKit can deliver one', async () => {
    mockAlarmKitAvailable = true;
    await scheduleStepAlarm(makeStepTimer());
    expect(scheduleNativeAlarm).toHaveBeenCalledWith(
      stepTimerAlarmUuid('st1'),
      expect.any(Date),
      'Sticky, Spicy Tempeh: Step 2 of 3'
    );
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  describe('a repeating timer', () => {
    // Every 30 minutes, expecting 5, one minute in.
    const repeating = (overrides: Partial<RecipeStepTimer> = {}) => makeStepTimer({
      durationSeconds: 30 * 60,
      repeatTarget: 5,
      stepExcerpt: '…add 1 cup hot water every 30 minutes',
      elapsedSeconds: 60,
      ...overrides,
    });

    it('arms only the round that is running', async () => {
      await scheduleStepAlarm(repeating());
      const calls = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0]);
      expect(calls).toHaveLength(1);
      expect(calls[0].identifier).toBe('step-timer:st1');
      expect(Math.round((calls[0].trigger.date.getTime() - Date.now()) / 60000)).toBe(29);
    });

    it('says which round it is, so a locked phone tells the cook where they are', async () => {
      await scheduleStepAlarm(repeating());
      const first = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
      expect(first.content.body).toBe('…add 1 cup hot water every 30 minutes: 1 of 5.');
    });

    it('numbers on from the round it is on', async () => {
      await scheduleStepAlarm(repeating({ round: 3 }));
      const first = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
      expect(first.content.body).toContain('3 of 5');
    });

    it('arms one native alarm where AlarmKit can deliver it', async () => {
      mockAlarmKitAvailable = true;
      await scheduleStepAlarm(repeating());
      expect(scheduleNativeAlarm).toHaveBeenCalledTimes(1);
      expect(scheduleNativeAlarm).toHaveBeenCalledWith(
        stepTimerAlarmUuid('st1', 0),
        expect.any(Date),
        'Sticky, Spicy Tempeh: …add 1 cup hot water every 30 minutes (1 of 5)'
      );
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });

    it('cancels every slot an earlier build could have armed before laying the new one down', async () => {
      await scheduleStepAlarm(repeating());
      for (const slot of [0, 1, 11]) {
        expect(cancelNativeAlarm).toHaveBeenCalledWith(stepTimerAlarmUuid('st1', slot));
      }
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('step-timer:st1#11');
    });

    it('schedules nothing while paused', async () => {
      await scheduleStepAlarm(repeating({ startedAt: null }));
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });

    it('keeps the slot-0 ids a timer that rings once has always used', () => {
      expect(stepTimerAlarmUuid('st1')).toBe(stepTimerAlarmUuid('st1', 0));
      expect(stepTimerAlarmUuid('st1', 1)).not.toBe(stepTimerAlarmUuid('st1', 0));
    });
  });

  it('schedules nothing in demo mode', async () => {
    setDemoModeActive(true);
    await scheduleStepAlarm(makeStepTimer());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(scheduleNativeAlarm).not.toHaveBeenCalled();
  });

  describe('a workout rest', () => {
    const makeRest = (overrides: Partial<RestTimer> = {}): RestTimer => ({
      kind: 'rest',
      id: 'rt1',
      sessionId: 'w1',
      exerciseId: 'lib:barbell-bench-press',
      sessionTitle: 'Push A',
      label: 'After set 2 of Barbell bench press',
      durationSeconds: 150,
      startedAt: new Date().toISOString(),
      elapsedSeconds: 0,
      createdAt: new Date().toISOString(),
      ...overrides,
    });

    it('rings as a plain notification, never an AlarmKit alarm', async () => {
      mockAlarmKitAvailable = true;
      await scheduleStepAlarm(makeRest());
      expect(scheduleNativeAlarm).not.toHaveBeenCalled();
      const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
      expect(call.identifier).toBe('step-timer:rt1');
      expect(call.content.title).toBe('Rest is over');
      expect(call.content.body).toBe('Push A: time for your next set.');
      expect(call.content.data).toEqual({ restTimerId: 'rt1', workoutSessionId: 'w1' });
      expect(Math.round(((call.trigger.date as Date).getTime() - Date.now()) / 1000)).toBe(150);
    });

    it('schedules nothing inside quiet hours, the opposite of a recipe timer', async () => {
      // Pinned to midday: the 00:00 to 23:59 window leaves out minute 23:59.
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 0, 1, 12, 0));
      try {
        Object.assign(mockSettings, { quietHoursStart: '00:00', quietHoursEnd: '23:59' });
        await scheduleStepAlarm(makeRest());
      } finally {
        jest.useRealTimers();
      }
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
      // Still cancels what was pending, so a rest moved into quiet hours goes quiet.
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('step-timer:rt1');
    });

    it('schedules nothing in demo mode', async () => {
      setDemoModeActive(true);
      await scheduleStepAlarm(makeRest());
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    });
  });

  it('cancels in both backends without being told which one was used', async () => {
    await cancelStepAlarm('st1');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('step-timer:st1');
    expect(cancelNativeAlarm).toHaveBeenCalledWith(stepTimerAlarmUuid('st1'));
  });

  it('gives a step timer and a task the same id different alarm uuids', () => {
    expect(stepTimerAlarmUuid('x')).not.toBe(taskAlarmUuid('x'));
  });
});

describe('isRedundantInForeground', () => {
  it('silences a focus step chime while the app is open', () => {
    expect(isRedundantInForeground({ focusSessionId: 's1' }, true)).toBe(true);
  });

  it('lets the chime through when the app is not in front', () => {
    expect(isRedundantInForeground({ focusSessionId: 's1' }, false)).toBe(false);
  });

  it('silences a rest timer notification while the app is open, not when it is away', () => {
    expect(isRedundantInForeground({ restTimerId: 'r1', workoutSessionId: 's1' }, true)).toBe(true);
    expect(isRedundantInForeground({ restTimerId: 'r1', workoutSessionId: 's1' }, false)).toBe(false);
  });

  it('silences a look-away countdown\'s end chime while the app is open, not when it is away', () => {
    expect(isRedundantInForeground({ lookAwayEnd: true }, true)).toBe(true);
    expect(isRedundantInForeground({ lookAwayEnd: true }, false)).toBe(false);
  });

  it('leaves every other notification alone', () => {
    expect(isRedundantInForeground({ taskId: 't1' }, true)).toBe(false);
    expect(isRedundantInForeground(null, true)).toBe(false);
    expect(isRedundantInForeground(undefined, true)).toBe(false);
  });
});

describe('scheduleFocusStepAlarm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockSettings, DEFAULT_MOCK_SETTINGS);
  });

  afterEach(() => setDemoModeActive(false));

  const workStep = (overrides: Partial<FocusStep> = {}): FocusStep => ({
    kind: 'work',
    taskId: 't1',
    minutes: 25,
    part: 1,
    partCount: 1,
    long: false,
    ...overrides,
  });

  const restStep = (overrides: Partial<FocusStep> = {}): FocusStep => ({
    kind: 'rest',
    taskId: null,
    minutes: 5,
    part: 1,
    partCount: 1,
    long: false,
    ...overrides,
  });

  const makeSession = (steps: FocusStep[], stepIndex = 0): FocusSession => ({
    id: 'session1',
    startedAt: new Date().toISOString(),
    steps,
    stepIndex,
    stepStartedAt: new Date().toISOString(),
    stepElapsedSeconds: 0,
    completedTaskIds: [],
    stepLog: [],
    hideTimers: false,
  });

  it('mentions a break when one actually follows', async () => {
    await scheduleFocusStepAlarm(makeSession([workStep(), restStep()], 0));
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.body).toBe('That stretch is done. Take your break.');
  });

  it('says nothing about a break when the plan has none, like a no-breaks session', async () => {
    await scheduleFocusStepAlarm(makeSession([workStep()], 0));
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.body).toBe('That stretch is done.');
  });

  it('says nothing about a break when the next step is another task, not a rest', async () => {
    await scheduleFocusStepAlarm(makeSession([workStep(), workStep({ taskId: 't2' })], 0));
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.body).toBe('That stretch is done.');
  });

  it('still tells you to get back to it once a break ends', async () => {
    await scheduleFocusStepAlarm(makeSession([workStep(), restStep()], 1));
    const call = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.content.title).toBe('Break’s over');
    expect(call.content.body).toBe('Back to it.');
  });

  it('schedules nothing once the session is finished', async () => {
    await scheduleFocusStepAlarm(makeSession([workStep()], 1));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules nothing for a paused session', async () => {
    await scheduleFocusStepAlarm({ ...makeSession([workStep()]), stepStartedAt: null });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels whatever was pending, and a null session just cancels', async () => {
    await scheduleFocusStepAlarm(null);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('focus-step');
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels via cancelFocusStepAlarm directly', async () => {
    await cancelFocusStepAlarm();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('focus-step');
  });
});

describe('scheduleQuotaNudges', () => {
  const paced = (overrides: Partial<Task> = {}): Task =>
    makeTask({
      id: 'eyes',
      title: 'Look 20 feet away',
      notes: 'Rest your eyes for 20 seconds.',
      targetCount: 24,
      quotaIntervalMinutes: 20,
      quotaReminders: true,
      windowStart: '09:00',
      windowEnd: '17:00',
      recurrenceType: 'daily',
      ...overrides,
    });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 7, 26, 9, 5, 0));
  });

  afterEach(() => {
    jest.useRealTimers();
    setDemoModeActive(false);
  });

  it('lays down the next few instants, not the whole day', () => {
    // A run at this cadence wants 24 of them and iOS holds 64 requests in
    // total: handing one task a third of the device budget would silently
    // starve the reminders on real tasks.
    return scheduleQuotaNudges(paced()).then(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(MAX_QUOTA_NUDGES_AHEAD);
    });
  });

  // Finishing a target writes the row for its next day, which is nudged at once.
  it('waits for the day the row is for', async () => {
    await scheduleQuotaNudges(paced({ dueDate: new Date(2026, 7, 27, 12).toISOString() }));
    const dates = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(([arg]) => arg.trigger.date as Date);
    expect(dates[0]).toEqual(new Date(2026, 7, 27, 9, 0, 0));

    (Notifications.scheduleNotificationAsync as jest.Mock).mockClear();
    await scheduleQuotaNudges(paced({ dueDate: new Date(2026, 7, 26, 12).toISOString(), deferUntil: new Date(2026, 7, 28).toISOString() }));
    expect((Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0].trigger.date).toEqual(new Date(2026, 7, 28, 9, 0, 0));

    // One left over from yesterday is still owed today.
    (Notifications.scheduleNotificationAsync as jest.Mock).mockClear();
    await scheduleQuotaNudges(paced({ dueDate: new Date(2026, 7, 25, 12).toISOString() }));
    expect((Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0].trigger.date).toEqual(new Date(2026, 7, 26, 9, 20, 0));
  });

  it('carries the look-away countdown on each nudge, and only when the task has one', async () => {
    await scheduleQuotaNudges(paced({ quotaCountdownSeconds: 20 }));
    const withCountdown = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(([arg]) => arg.content.data);
    expect(withCountdown.length).toBeGreaterThan(0);
    for (const data of withCountdown) expect(data).toEqual({ taskId: 'eyes', quotaNudge: true, countdownSeconds: 20 });

    (Notifications.scheduleNotificationAsync as jest.Mock).mockClear();
    await scheduleQuotaNudges(paced());
    for (const [arg] of (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls) {
      expect(arg.content.data).toEqual({ taskId: 'eyes', quotaNudge: true });
    }
  });

  it('fires at the grid the pace ramp owes units at', async () => {
    await scheduleQuotaNudges(paced());
    const dates = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(
      ([arg]) => arg.trigger.date as Date
    );
    expect(dates[0]).toEqual(new Date(2026, 7, 26, 9, 20, 0));
    expect(dates[1]).toEqual(new Date(2026, 7, 26, 9, 40, 0));
  });

  it('is a generated pacing nudge, not a moment the user asked to be interrupted for', async () => {
    await scheduleQuotaNudges(paced());
    const arg = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(arg.content.interruptionLevel).toBe('passive');
  });

  it('starts from a hand-started run rather than the window', async () => {
    jest.setSystemTime(new Date(2026, 7, 26, 10, 30, 0));
    await scheduleQuotaNudges(paced({
      quotaStartedAt: new Date(2026, 7, 26, 10, 30, 0).toISOString(),
      targetCount: 19,
    }));
    const first = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0].trigger.date;
    // 6.5 hours over 19 units is 20 minutes and change, so the first lands
    // roughly one interval past the start rather than back at 09:00.
    expect(first.getHours()).toBe(10);
    expect(first.getMinutes()).toBeGreaterThanOrEqual(50);
  });

  it('carries the notes, which is where the instruction lives', async () => {
    await scheduleQuotaNudges(paced());
    const { content } = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(content.title).toBe('Look 20 feet away');
    expect(content.body).toBe('Rest your eyes for 20 seconds.');
  });

  it('schedules nothing when the toggle is off', async () => {
    await scheduleQuotaNudges(paced({ quotaReminders: false }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules nothing for a completed or archived run', async () => {
    await scheduleQuotaNudges(paced({ completed: true }));
    await scheduleQuotaNudges(paced({ archived: true }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules nothing once the run is over', async () => {
    jest.setSystemTime(new Date(2026, 7, 26, 17, 30, 0));
    await scheduleQuotaNudges(paced());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules nothing in demo mode', async () => {
    // A notification is a side effect on the device, not on the scratch
    // database demo mode swaps back out.
    setDemoModeActive(true);
    await scheduleQuotaNudges(paced());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('drops instants inside quiet hours rather than deferring them', async () => {
    // Deferring would stack the rest of the run onto the window's close and
    // deliver six at once — the same call scheduleTimerAlarm makes.
    mockSettings.quietHoursStart = '09:30';
    mockSettings.quietHoursEnd = '10:30';
    await scheduleQuotaNudges(paced());
    const dates = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(
      ([arg]) => arg.trigger.date as Date
    );
    expect(dates.every(d => d < new Date(2026, 7, 26, 9, 30, 0) || d >= new Date(2026, 7, 26, 10, 30, 0))).toBe(true);
    mockSettings.quietHoursStart = null;
    mockSettings.quietHoursEnd = null;
  });

  it('cancels what it had before laying down a new set', async () => {
    await scheduleQuotaNudges(paced());
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('pace:eyes:0');
  });
});

describe('cancelQuotaNudges', () => {
  it('names every id a run could be holding', async () => {
    await cancelQuotaNudges('eyes');
    for (let i = 0; i < MAX_QUOTA_NUDGES_AHEAD; i++) {
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(`pace:eyes:${i}`);
    }
  });
});

describe('quotaNudgeTasks', () => {
  const paced = (overrides: Partial<Task> = {}) =>
    makeTask({ targetCount: 24, quotaReminders: true, ...overrides });

  it('names the tasks wanting nudges', () => {
    expect(quotaNudgeTasks([paced({ id: 'a' })]).map(t => t.id)).toEqual(['a']);
  });

  it('skips tasks with the toggle off, completed, archived, or not a target', () => {
    expect(quotaNudgeTasks([
      paced({ id: 'off', quotaReminders: false }),
      paced({ id: 'done', completed: true }),
      paced({ id: 'filed', archived: true }),
      paced({ id: 'plain', targetCount: null }),
    ])).toEqual([]);
  });
});

// ─── nonReminderSlots ─────────────────────────────────────────────────────────

// The 64-slot budget as a whole, rather than the two kinds of it that used to
// be counted. Every case below was a slot the old arithmetic got wrong: either
// reserved and never spent (a nudge that quiet hours drops, a run part-way
// through its day, a task hidden for a vacation), or spent and never reserved
// (timer alarms, the agenda, the trip reminder, event reminders — all four
// scheduled *after* the reminders had already been given the whole cap).
describe('nonReminderSlots', () => {
  const paced = (overrides: Partial<Task> = {}): Task =>
    makeTask({
      id: 'eyes',
      title: 'Look 20 feet away',
      targetCount: 24,
      quotaIntervalMinutes: 20,
      quotaReminders: true,
      windowStart: '09:00',
      windowEnd: '17:00',
      recurrenceType: 'daily',
      ...overrides,
    });

  // 09:05 inside an 09:00–17:00 window: the grid is every 20 minutes, so the
  // next six instants are 09:20 through 11:00.
  const NOW = new Date(2026, 7, 26, 9, 5, 0);

  // The clock is pinned rather than only passed in: a timer's remaining time
  // and the fixtures built from `new Date()` (the agenda's due date, a trip's
  // start) read the real one, so a floating clock would put them on a different
  // day from the `now` under test.
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it('charges a nudging run for the instants it will actually schedule', () => {
    expect(nonReminderSlots([paced()], NOW).nudges).toBe(MAX_QUOTA_NUDGES_AHEAD);
  });

  it('charges only the instants that survive quiet hours', () => {
    // 09:30–12:00 quiet swallows every instant but the first (09:20). The flat
    // reserve charged six regardless, so five reminders were dropped to make
    // room for nudges that were never scheduled.
    mockSettings.quietHoursStart = '09:30';
    mockSettings.quietHoursEnd = '12:00';
    expect(nonReminderSlots([paced()], NOW).nudges).toBe(1);
  });

  it('charges nothing for a run whose window has already closed', () => {
    expect(nonReminderSlots([paced()], new Date(2026, 7, 26, 18, 0, 0)).nudges).toBe(0);
  });

  it('charges nothing for a run hidden by vacation mode, which quotaNudgeTasks still names', () => {
    mockSettings.vacationMode = true;
    const away = paced({ vacationPause: true });
    // The discrepancy in one assertion: the rebuild list still holds it (it
    // filters on the toggle and the target, not on visibility), but
    // scheduleQuotaNudges refuses it — so a flat per-task reserve charged six
    // slots for a task that schedules none.
    expect(quotaNudgeTasks([away])).toHaveLength(1);
    expect(nonReminderSlots([away], NOW).nudges).toBe(0);
  });

  it('counts a running timer alarm', () => {
    const running = makeTask({
      id: 'stew', timedMinutes: 15, timerStartedAt: NOW.toISOString(),
    });
    expect(nonReminderSlots([running], NOW).timerAlarms).toBe(1);
  });

  it('does not count a timer that is paused, finished, or silenced by quiet hours', () => {
    const paused = makeTask({ id: 'paused', timedMinutes: 15, timerStartedAt: null });
    const done = makeTask({
      id: 'done', timedMinutes: 15, timerStartedAt: NOW.toISOString(), completed: true,
    });
    expect(nonReminderSlots([paused, done], NOW).timerAlarms).toBe(0);

    mockSettings.quietHoursStart = '09:00';
    mockSettings.quietHoursEnd = '12:00';
    const quiet = makeTask({
      id: 'quiet', timedMinutes: 15, timerStartedAt: NOW.toISOString(),
    });
    expect(nonReminderSlots([quiet], NOW).timerAlarms).toBe(0);
  });

  it('counts the daily agenda only when it has something to say', () => {
    mockSettings.dailyAgendaEnabled = true;
    expect(nonReminderSlots([dueOnAgendaDay()]).dailyAgenda).toBe(1);
    // Nothing dated for the morning it covers, so nothing is scheduled and
    // nothing should be reserved.
    expect(nonReminderSlots([]).dailyAgenda).toBe(0);
    mockSettings.dailyAgendaEnabled = false;
    expect(nonReminderSlots([dueOnAgendaDay()]).dailyAgenda).toBe(0);
  });

  it('counts a live trip reminder, and nothing for a trip that has expired', () => {
    mockSettings.tripReminderEnabled = true;
    const costco = makeShop();
    const startedAt = new Date().toISOString();
    const live = { shopId: costco.id, startedAt, shops: [costco] };
    expect(nonReminderSlots([], new Date(), { trip: live }).tripReminder).toBe(1);

    // Past the two-hour mark, so scheduleTripReminder cancels instead.
    const stale = {
      shopId: costco.id,
      startedAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
      shops: [costco],
    };
    expect(nonReminderSlots([], new Date(), { trip: stale }).tripReminder).toBe(0);
    expect(nonReminderSlots([], new Date(), {}).tripReminder).toBe(0);
  });

  it('counts the event reminders that will actually fire', () => {
    const soon = makeEventReminder({ key: 'a' });
    const gone = makeEventReminder({ key: 'b', eventStart: new Date().toISOString(), offsetMinutes: 30 });
    expect(
      nonReminderSlots([], new Date(), { eventReminders: [soon, gone] }).eventReminders
    ).toBe(1);
  });

  it('totals every kind, which is what the reminders do not get', () => {
    mockSettings.dailyAgendaEnabled = true;
    const running = makeTask({ id: 'stew', timedMinutes: 15, timerStartedAt: NOW.toISOString() });
    const slots = nonReminderSlots([paced(), running, dueOnAgendaDay()], NOW, {
      eventReminders: [makeEventReminder()],
    });
    expect(slots.total).toBe(
      slots.nudges + slots.timerAlarms + slots.dailyAgenda + slots.tripReminder + slots.eventReminders
    );
    expect(slots.total).toBe(MAX_QUOTA_NUDGES_AHEAD + 1 + 1 + 0 + 1);
  });
});

// ─── the budget the whole queue shares ───────────────────────────────────────

describe('pendingReminderStats counts the whole queue', () => {
  const NOW = new Date(2026, 7, 26, 9, 5, 0);
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
  const nUpcoming = (n: number) =>
    Array.from({ length: n }, (_, i) => makeTask({ id: `t${i}`, reminderTime: at(i + 1) }));

  // Same reason as the block above: the timer and agenda fixtures read the
  // real clock, so it has to be the one being asked about.
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it('gives reminders back the slots a quiet-hours nudge run never spends', () => {
    mockSettings.quietHoursStart = '09:30';
    mockSettings.quietHoursEnd = '12:00';
    const paced = makeTask({
      id: 'eyes', targetCount: 24, quotaIntervalMinutes: 20, quotaReminders: true,
      windowStart: '09:00', windowEnd: '17:00', recurrenceType: 'daily',
    });
    // One nudge is really scheduled, so 63 reminders fit. The flat reserve of
    // MAX_QUOTA_NUDGES_AHEAD said 58.
    const stats = pendingReminderStats([...nUpcoming(MAX_PENDING_REMINDERS), paced], NOW);
    expect(stats.scheduled).toBe(MAX_PENDING_REMINDERS - 1);
    expect(stats.dropped).toBe(1);
  });

  it('reports the reminders a timer alarm and an agenda push out of the queue', () => {
    mockSettings.dailyAgendaEnabled = true;
    const running = makeTask({ id: 'stew', timedMinutes: 15, timerStartedAt: NOW.toISOString() });
    const stats = pendingReminderStats(
      [...nUpcoming(MAX_PENDING_REMINDERS), running, dueOnAgendaDay()],
      NOW
    );
    // Both kinds used to be scheduled after the reminders had been handed the
    // whole cap, so Settings reported nothing dropped while two requests were
    // going over it.
    expect(stats.scheduled).toBe(MAX_PENDING_REMINDERS - 2);
    expect(stats.dropped).toBe(2);
  });

  it('counts an active trip and event reminders when the caller passes them', () => {
    mockSettings.tripReminderEnabled = true;
    const costco = makeShop();
    const stats = pendingReminderStats(nUpcoming(MAX_PENDING_REMINDERS), NOW, {
      trip: { shopId: costco.id, startedAt: new Date().toISOString(), shops: [costco] },
      eventReminders: [makeEventReminder({ key: 'a' }), makeEventReminder({ key: 'b' })],
    });
    expect(stats.dropped).toBe(3);
  });
});

describe('rescheduleAllReminders leaves room for the rest of the queue', () => {
  const NOW = new Date(2026, 7, 26, 9, 5, 0);
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it('stops short of the cap so the agenda and a timer alarm still fit', async () => {
    mockSettings.dailyAgendaEnabled = true;
    const reminders = Array.from({ length: MAX_PENDING_REMINDERS }, (_, i) =>
      makeTask({ id: `t${i}`, reminderTime: at(i + 1) })
    );
    const running = makeTask({ id: 'stew', timedMinutes: 15, timerStartedAt: NOW.toISOString() });
    await rescheduleAllReminders([...reminders, running, dueOnAgendaDay()]);

    const scheduled = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls
      .map(([arg]) => arg.identifier as string);
    // The whole queue fits inside the cap, rather than the reminders taking all
    // 64 and the other kinds going over it.
    expect(scheduled).toHaveLength(MAX_PENDING_REMINDERS);
    expect(scheduled).toContain('timer:stew');
    expect(scheduled).toContain('daily-agenda');
    // `/^t\d+$/` rather than a `t` prefix: the timer alarm's own id is
    // `timer:stew`, which a prefix match would count as a reminder.
    expect(scheduled.filter(id => /^t\d+$/.test(id))).toHaveLength(MAX_PENDING_REMINDERS - 2);
  });
});

// ─── pace runs and the queue's spare slots (#2203) ───────────────────────────

// Six nudges ahead meant a phone left alone for two hours stopped nudging after
// the sixth. The rebuild now hands a run whatever the reminders leave, and the
// cases below are the two halves of that promise: a run gets the room nothing
// else wanted, and nothing else loses a slot it had.
//
// Each block uses its own task ids, because the reach a rebuild plans outlives
// it (it's what a per-task reschedule between rebuilds reuses) and the
// scheduleQuotaNudges block above asserts the floor for `eyes`.
describe('pace runs share the queue\'s spare slots', () => {
  const NOW = new Date(2026, 7, 26, 9, 5, 0);
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
  const paced = (id: string, overrides: Partial<Task> = {}): Task =>
    makeTask({
      id,
      title: id,
      targetCount: 24,
      quotaIntervalMinutes: 20,
      quotaReminders: true,
      windowStart: '09:00',
      windowEnd: '17:00',
      recurrenceType: 'daily',
      ...overrides,
    });
  const reminders = (n: number) =>
    Array.from({ length: n }, (_, i) => makeTask({ id: `t${i}`, reminderTime: at(i + 1) }));
  const scheduledIds = () =>
    (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(([arg]) => arg.identifier as string);
  const nudgeTimes = (taskId: string) =>
    (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls
      .filter(([arg]) => (arg.identifier as string).startsWith(`pace:${taskId}:`))
      .map(([arg]) => arg.trigger.date as Date);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
    mockPlaceTrustedUntil = Infinity;
  });

  it('carries a lone run through the rest of its day when the queue is quiet', async () => {
    await rescheduleAllReminders([paced('walk')]);
    const times = nudgeTimes('walk');
    // Every 20 minutes from 09:20 to the window's close: the whole run, where
    // the floor alone stopped at 11:00.
    expect(times.length).toBeGreaterThan(MAX_QUOTA_NUDGES_AHEAD);
    expect(times[0]).toEqual(new Date(2026, 7, 26, 9, 20, 0));
    expect(times[times.length - 1] <= new Date(2026, 7, 26, 17, 0, 0)).toBe(true);
    expect(times[times.length - 1] >= new Date(2026, 7, 26, 16, 40, 0)).toBe(true);
  });

  it('gives the reminders every slot they had, and the run only its floor, on a full queue', async () => {
    await rescheduleAllReminders([...reminders(MAX_PENDING_REMINDERS), paced('walk')]);
    expect(nudgeTimes('walk')).toHaveLength(MAX_QUOTA_NUDGES_AHEAD);
    expect(scheduledIds().filter(id => /^t\d+$/.test(id))).toHaveLength(
      MAX_PENDING_REMINDERS - MAX_QUOTA_NUDGES_AHEAD
    );
  });

  it('stops short of the cap by the headroom kept for what is scheduled between rebuilds', async () => {
    // Three slots free once the floor, the reminders and the headroom are paid.
    const n = MAX_PENDING_REMINDERS - NUDGE_EXTENSION_HEADROOM - MAX_QUOTA_NUDGES_AHEAD - 3;
    await rescheduleAllReminders([...reminders(n), paced('walk')]);
    expect(nudgeTimes('walk')).toHaveLength(MAX_QUOTA_NUDGES_AHEAD + 3);
    expect(scheduledIds()).toHaveLength(MAX_PENDING_REMINDERS - NUDGE_EXTENSION_HEADROOM);
  });

  it('lets a per-task reschedule keep the reach the last rebuild gave it', async () => {
    // An edit to the run's title between rebuilds reschedules it alone, and
    // cutting it back to six there would reopen the gap until the next rebuild.
    await rescheduleAllReminders([paced('stretch')]);
    const extended = nudgeTimes('stretch').length;
    expect(extended).toBeGreaterThan(MAX_QUOTA_NUDGES_AHEAD);

    (Notifications.scheduleNotificationAsync as jest.Mock).mockClear();
    await scheduleQuotaNudges(paced('stretch', { title: 'Stretch' }));
    expect(nudgeTimes('stretch')).toHaveLength(extended);
  });

  it('takes the reach back when a later rebuild finds the queue crowded', async () => {
    await rescheduleAllReminders([paced('stretch')]);
    await rescheduleAllReminders([...reminders(MAX_PENDING_REMINDERS), paced('stretch')]);

    (Notifications.scheduleNotificationAsync as jest.Mock).mockClear();
    await scheduleQuotaNudges(paced('stretch'));
    expect(nudgeTimes('stretch')).toHaveLength(MAX_QUOTA_NUDGES_AHEAD);
  });

  it('never schedules a place-limited run past the fix it was allowed on', async () => {
    // A run at an hourly cadence: six nudges reach six hours out, long after
    // the fix that let them be scheduled has stopped vouching for anything.
    mockPlaceTrustedUntil = +new Date(2026, 7, 26, 9, 50, 0);
    await scheduleQuotaNudges(paced('office'));
    expect(nudgeTimes('office')).toEqual([
      new Date(2026, 7, 26, 9, 20, 0),
      new Date(2026, 7, 26, 9, 40, 0),
    ]);
  });
});

describe('planNudgeExtension', () => {
  const NOW = new Date(2026, 7, 26, 9, 5, 0);
  const paced = (id: string, overrides: Partial<Task> = {}): Task =>
    makeTask({
      id,
      targetCount: 24,
      quotaIntervalMinutes: 20,
      quotaReminders: true,
      windowStart: '09:00',
      windowEnd: '17:00',
      recurrenceType: 'daily',
      ...overrides,
    });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it('extends nothing without slack', () => {
    expect(planNudgeExtension([paced('a')], NOW, 0).size).toBe(0);
    expect(planNudgeExtension([paced('a')], NOW, -5).size).toBe(0);
  });

  it('hands the slack to whichever nudges fire next, across runs', () => {
    // Two runs on the same grid: four spare slots are 11:20 and 11:40 for
    // each, rather than four more for one run while the other stops at 11:00.
    const plan = planNudgeExtension([paced('a'), paced('b')], NOW, 4);
    expect(plan.get('a')).toBe(MAX_QUOTA_NUDGES_AHEAD + 2);
    expect(plan.get('b')).toBe(MAX_QUOTA_NUDGES_AHEAD + 2);
  });

  it('favours the run whose next nudge is sooner', () => {
    // Twelve over the same eight hours is every 40 minutes, so its seventh
    // nudge is hours after the 20-minute run's.
    const plan = planNudgeExtension([paced('fast'), paced('slow', { targetCount: 12 })], NOW, 2);
    expect(plan.get('fast')).toBe(MAX_QUOTA_NUDGES_AHEAD + 2);
    expect(plan.has('slow')).toBe(false);
  });

  it('spends nothing on positions quiet hours will drop', () => {
    // 11:30 onward is quiet, so 11:20 is the only extra the run can use, and
    // a hundred spare slots still buy exactly one.
    mockSettings.quietHoursStart = '11:30';
    mockSettings.quietHoursEnd = '23:00';
    const plan = planNudgeExtension([paced('a')], NOW, 100);
    expect(plan.get('a')).toBe(MAX_QUOTA_NUDGES_AHEAD + 1);
  });

  it('extends no run that schedules nothing', () => {
    expect(planNudgeExtension([paced('a', { quotaReminders: false })], NOW, 50).size).toBe(0);
    expect(planNudgeExtension([paced('a')], new Date(2026, 7, 26, 18, 0, 0), 50).size).toBe(0);
  });
});

describe('cancelQuotaNudges sweeps an extended run', () => {
  it('cancels positions past the floor by prefix, and only this run\'s', async () => {
    (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValueOnce([
      { identifier: 'pace:walk:14' },
      { identifier: 'pace:walk2:9' },
      { identifier: 'walk' },
    ]);
    await cancelQuotaNudges('walk');
    const cancelled = (Notifications.cancelScheduledNotificationAsync as jest.Mock).mock.calls.map(([id]) => id);
    expect(cancelled).toContain('pace:walk:14');
    expect(cancelled).toContain('pace:walk:0');
    expect(cancelled).not.toContain('pace:walk2:9');
    expect(cancelled).not.toContain('walk');
  });

  it('still names the floor when the pending list cannot be read', async () => {
    (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockRejectedValueOnce(new Error('nope'));
    await cancelQuotaNudges('walk');
    for (let i = 0; i < MAX_QUOTA_NUDGES_AHEAD; i++) {
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(`pace:walk:${i}`);
    }
  });
});

// ─── a task in a locked project ───────────────────────────────────────────────
//
// Everything below lands on the lock screen, where Face ID can't be asked, so
// none of it may name or quote the task (docs/arch/app-lock.md).

describe('a task in a locked project', () => {
  const SECRET_TITLE = 'Surprise party for Sam';
  const SECRET_NOTE = 'Cake order 44';
  const locked = (overrides: Partial<Task> = {}): Task =>
    makeTask({ projectId: 'secret', title: SECRET_TITLE, notes: SECRET_NOTE, ...overrides });
  const sentText = (): string =>
    JSON.stringify((Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0].content));
  const sentCount = (): number => (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.length;

  beforeEach(() => registerLockedProjectSource(() => ['secret']));
  afterEach(() => {
    registerLockedProjectSource(() => []);
    jest.useRealTimers();
  });

  it('is announced without its title or notes in a plain reminder', async () => {
    await scheduleTaskReminder(locked({ reminderTime: FUTURE }));
    expect(sentCount()).toBeGreaterThan(0);
    expect(sentText()).not.toContain(SECRET_TITLE);
    expect(sentText()).not.toContain(SECRET_NOTE);
  });

  it('is not named or quoted when its completion timer goes off', async () => {
    await scheduleCompletionTimer(locked({ completionTimerMinutes: 30, completionTimerNote: 'Check the oven for Sam' }));
    expect(sentCount()).toBe(1);
    expect(sentText()).not.toContain(SECRET_TITLE);
    expect(sentText()).not.toContain('Sam');
  });

  it('is not named when its countdown ends', async () => {
    await scheduleTimerAlarm(locked({ timedMinutes: 15, timerStartedAt: new Date().toISOString() }));
    expect(sentCount()).toBe(1);
    expect(sentText()).not.toContain(SECRET_TITLE);
    await scheduleTimerAlarm(locked({ timedMinutes: 15, targetCount: 3, timerStartedAt: new Date().toISOString() }));
    expect(sentText()).not.toContain(SECRET_TITLE);
  });

  it('is not named or quoted in a pace nudge', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 7, 26, 9, 5, 0));
    await scheduleQuotaNudges(locked({
      targetCount: 24, quotaIntervalMinutes: 20, quotaReminders: true,
      windowStart: '09:00', windowEnd: '17:00', recurrenceType: 'daily',
    }));
    expect(sentCount()).toBeGreaterThan(0);
    expect(sentText()).not.toContain(SECRET_TITLE);
    expect(sentText()).not.toContain(SECRET_NOTE);
  });

  it('still names a task whose project is not locked', async () => {
    await scheduleCompletionTimer(makeTask({ projectId: 'open', title: SECRET_TITLE, completionTimerMinutes: 30 }));
    expect(sentText()).toContain(SECRET_TITLE);
  });
});

describe('experiment finish notices', () => {
  const noonOf = (key: string) => new Date(`${key}T12:00:00`).toISOString();
  const experiment = (id: string, start: string, end: string) => ({
    id, label: `Experiment ${id}`, startDate: noonOf(start), endDate: noonOf(end),
    days: null,
    startedAt: null,
    symptoms: [], note: null, createdAt: '2026-10-01T09:00:00',
  });
  const placement = { dayResetTime: '00:00', activeHoursStart: '08:00', quietHoursStart: null, quietHoursEnd: null };

  beforeEach(() => jest.clearAllMocks());

  it('lands at the start of active hours on the day after the last day', () => {
    const at = experimentNoticeAt(experiment('a', '2026-11-01', '2026-11-28'), new Date('2026-11-10T09:00:00'), placement);
    expect(at).toEqual(new Date('2026-11-29T08:00:00'));
  });

  it('is pushed past quiet hours and keeps a clock time before the day reset on that logical day', () => {
    const quiet = experimentNoticeAt(experiment('a', '2026-11-01', '2026-11-28'), new Date('2026-11-10T09:00:00'),
      { ...placement, quietHoursStart: '22:00', quietHoursEnd: '09:30' });
    expect(quiet).toEqual(new Date('2026-11-29T09:30:00'));
    const lateReset = experimentNoticeAt(experiment('a', '2026-11-01', '2026-11-28'), new Date('2026-11-10T09:00:00'),
      { ...placement, dayResetTime: '10:00' });
    // 08:00 is before a 10:00 reset, so it belongs to the end of that logical day.
    expect(lateReset).toEqual(new Date('2026-11-30T08:00:00'));
  });

  it('is null once that moment has passed', () => {
    expect(experimentNoticeAt(experiment('a', '2026-11-01', '2026-11-28'), new Date('2026-11-29T08:30:00'), placement)).toBeNull();
  });

  it('schedules the ones still to finish, with the id the tap opens, and cancels its own strays', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-10T09:00:00'));
    try {
      (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValueOnce([
        { identifier: `${EXPERIMENT_NOTICE_PREFIX}deleted` },
        { identifier: `${EXPERIMENT_NOTICE_PREFIX}running` },
        { identifier: 'task-1' },
      ]);
      await syncExperimentNotices([
        experiment('running', '2026-11-01', '2026-11-28'),
        experiment('done', '2026-10-01', '2026-10-14'),
      ]);
      const scheduled = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0]);
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0].identifier).toBe(`${EXPERIMENT_NOTICE_PREFIX}running`);
      expect(scheduled[0].content.data).toEqual({ experimentId: 'running' });
      expect(scheduled[0].content.body).toMatch(/^Experiment running is over\./);
      const cancelled = (Notifications.cancelScheduledNotificationAsync as jest.Mock).mock.calls.map(c => c[0]);
      expect(cancelled).toContain(`${EXPERIMENT_NOTICE_PREFIX}deleted`);
      expect(cancelled).not.toContain('task-1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('does nothing in demo mode', async () => {
    setDemoModeActive(true);
    try {
      await syncExperimentNotices([experiment('a', '2099-01-01', '2099-01-28')]);
      expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
      expect(Notifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    } finally {
      setDemoModeActive(false);
    }
  });
});

// Work mode (utils/workMode.ts) stops a hidden task's reminders on this device. It
// sits beside isWithheld at every scheduling point, and the rebuild's cancel loop is
// what takes back one that was already pending when the mode came on.
describe('Work mode silences reminders for tasks outside the picks', () => {
  const workOnly = () => {
    mockSettings.workMode = { enabled: true, categories: ['Work'], projectIds: [] };
  };

  it('schedules a reminder for a picked category and not for another', async () => {
    workOnly();
    await scheduleTaskReminder(makeTask({ id: 'w', category: 'Work', reminderTime: FUTURE }));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    jest.clearAllMocks();
    await scheduleTaskReminder(makeTask({ id: 'h', category: 'Health', reminderTime: FUTURE }));
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('still schedules a task filed under nothing', async () => {
    workOnly();
    await scheduleTaskReminder(makeTask({ id: 'bare', reminderTime: FUTURE }));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('leaves a silenced task out of the upcoming reminders', () => {
    workOnly();
    const tasks = [
      makeTask({ id: 'w', category: 'Work', reminderTime: FUTURE }),
      makeTask({ id: 'h', category: 'Health', reminderTime: FUTURE }),
    ];
    expect(upcomingReminders(tasks).map(t => t.id)).toEqual(['w']);
  });

  it('cancels a reminder already pending for a task the mode now hides', async () => {
    workOnly();
    jest.clearAllMocks();
    await rescheduleAllReminders([
      makeTask({ id: 'w', category: 'Work', reminderTime: FUTURE }),
      makeTask({ id: 'h', category: 'Health', reminderTime: FUTURE }),
    ]);
    const cancelled = (Notifications.cancelScheduledNotificationAsync as jest.Mock).mock.calls.map(c => c[0]);
    expect(cancelled).toContain('h');
    // A reminder that is kept replaces itself by id, so only the hidden one is left
    // with nothing scheduled behind its cancel.
    const scheduled = (Notifications.scheduleNotificationAsync as jest.Mock).mock.calls.map(c => c[0].identifier);
    expect(scheduled).toEqual(['w']);
  });

  it('schedules everything again when the mode is off', async () => {
    mockSettings.workMode = { enabled: false, categories: ['Work'], projectIds: [] };
    await scheduleTaskReminder(makeTask({ id: 'h', category: 'Health', reminderTime: FUTURE }));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});
