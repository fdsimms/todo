import type { Reminder } from 'expo-calendar/legacy';
import { fileElsewhere } from '../utils/reminderCaptureSinks';

const mockEnqueue = jest.fn();
const mockSaveEvent = jest.fn();
const mockFetchEvents = jest.fn();
const mockRecordDose = jest.fn();
const mockAddMood = jest.fn();
const mockComplete = jest.fn();
const mockLogUnit = jest.fn();
let mockDoseLogs: Record<string, unknown>[];
let mockMoodLogs: Record<string, unknown>[];
let mockTasks: Record<string, unknown>[];
let mockSettings: Record<string, unknown>;

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));
jest.mock('../store/usePendingEstimateStore', () => ({
  usePendingEstimateStore: { getState: () => ({ initialized: true, enqueue: mockEnqueue }) },
}));
jest.mock('../store/useEventPeopleStore', () => ({
  useEventPeopleStore: { getState: () => ({ saveEvent: mockSaveEvent }) },
}));
jest.mock('../store/usePersonStore', () => ({
  usePersonStore: { getState: () => ({ people: [] }) },
  displayNameOf: () => '',
}));
jest.mock('../utils/peopleRegistry', () => ({
  groupMentionTokens: () => [],
}));
jest.mock('../utils/calendarSync', () => ({
  listWritableCalendars: async () => [{ id: 'cal', title: 'Home' }],
  fetchEvents: (...args: unknown[]) => mockFetchEvents(...args),
}));
jest.mock('../utils/quickEventDefaults', () => ({
  readQuickEventDefaults: () => ({ calendarId: null, alertMinutes: null, availability: 'busy' }),
}));
jest.mock('../store/useMedicationStore', () => ({
  useMedicationStore: {
    getState: () => ({ initialized: true, logs: mockDoseLogs, registered: ['Ibuprofen'], settings: {} }),
  },
}));
jest.mock('../store/useMoodStore', () => ({
  useMoodStore: { getState: () => ({ initialized: true, logs: mockMoodLogs, addLog: mockAddMood }) },
}));
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: {
    getState: () => ({ tasks: mockTasks, completeTask: mockComplete, logQuotaUnit: mockLogUnit }),
  },
}));
jest.mock('../utils/doseRecording', () => ({ recordDose: (...args: unknown[]) => mockRecordDose(...args) }));
jest.mock('../utils/medicationSettings', () => ({ prefsFor: () => ({}), defaultUsualDose: () => null }));
jest.mock('../utils/namedTaskRows', () => ({
  taskRows: () => mockTasks.filter(t => !t.completed).map(t => ({ id: t.id, name: t.title, task: t })),
}));
jest.mock('../utils/visibilityUtils', () => ({
  displayTitleFor: (t: { title: string }) => t.title,
  isQuotaTask: (t: { targetCount?: number }) => !!t.targetCount,
}));
jest.mock('../utils/widgetQuietTaps', () => ({
  widgetTapNeedsAppReason: (t: { needsApp?: boolean }) => (t.needsApp ? 'question' : null),
}));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: () => false }));

// A Tuesday evening, dictated then and drained two days later.
const SAID = new Date(2026, 8, 15, 19, 40);
const DRAINED = new Date(2026, 8, 17, 9, 0);

function reminder(over: Partial<Reminder>): Reminder {
  return { id: 'r', completed: false, creationDate: SAID.toISOString(), ...over };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSettings = {
    dayResetTime: '00:00',
    anthropicApiKey: 'key',
    aiFeatureConfig: { nutritionEstimate: { enabled: true } },
  };
  mockEnqueue.mockReturnValue('queued');
  mockSaveEvent.mockResolvedValue({ id: 'e', calendarId: 'cal' });
  mockFetchEvents.mockResolvedValue({ events: [] });
  mockDoseLogs = [];
  mockMoodLogs = [];
  mockTasks = [];
  mockRecordDose.mockReturnValue({ id: 'd' });
  mockAddMood.mockReturnValue({ id: 'm' });
  mockComplete.mockImplementation((id: string) => {
    mockTasks = mockTasks.map(t => (t.id === id ? { ...t, completed: true } : t));
  });
});

describe('a food list', () => {
  const file = (over: Partial<Reminder>, slot: 'lunch' | null = null) =>
    fileElsewhere(reminder(over), { kind: 'meal', slot }, DRAINED);

  it('queues the meal at the time it was said', async () => {
    expect(await file({ title: 'Grilled cheese' })).toEqual({ filed: true });
    expect(mockEnqueue).toHaveBeenCalledWith({ description: 'Grilled cheese', slot: 'dinner', at: SAID, context: [] });
  });

  it('keeps a pinned meal', async () => {
    await file({ title: 'Soup' }, 'lunch');
    expect(mockEnqueue.mock.calls[0][0].slot).toBe('lunch');
  });

  it.each([
    ['there is no key', () => { mockSettings.anthropicApiKey = ''; }],
    ['estimates are off', () => { mockSettings.aiFeatureConfig = { nutritionEstimate: { enabled: false } }; }],
    ['the queue is full', () => { mockEnqueue.mockReturnValue('full'); }],
  ])('files a task instead when %s', async (_, arrange) => {
    arrange();
    expect(await file({ title: 'Soup' })).toMatchObject({ filed: false });
  });
});

describe('an events list', () => {
  const file = (over: Partial<Reminder>) => fileElsewhere(reminder(over), { kind: 'event' }, DRAINED);
  const saved = () => mockSaveEvent.mock.calls[0][0];

  it('reads "tomorrow at 3pm" from the day it was said', async () => {
    expect(await file({ title: 'Dentist tomorrow at 3pm' })).toEqual({ filed: true });
    expect(saved().title).toBe('Dentist');
    expect(saved().start).toEqual(new Date(2026, 8, 16, 15, 0));
    expect(saved().allDay).toBe(false);
  });

  it('uses the due date Siri set on the reminder', async () => {
    await file({ title: 'Dentist', dueDate: new Date(2026, 8, 18, 10, 30).toISOString() });
    expect(saved().start).toEqual(new Date(2026, 8, 18, 10, 30));
  });

  it('saves a day with no time as all day', async () => {
    await file({ title: 'Book fair friday' });
    expect(saved().allDay).toBe(true);
    expect(saved().start).toEqual(new Date(2026, 8, 18));
    expect(saved().end).toEqual(new Date(2026, 8, 19));
  });

  it('files a task when no day or time is named', async () => {
    expect(await file({ title: 'Dentist' })).toMatchObject({ filed: false });
    expect(mockSaveEvent).not.toHaveBeenCalled();
  });

  it('files a task when the calendar save fails', async () => {
    mockSaveEvent.mockResolvedValue(null);
    expect(await file({ title: 'Dentist friday at 3pm' })).toMatchObject({ filed: false });
  });

  it('does not write an event that is already there', async () => {
    mockFetchEvents.mockResolvedValue({ events: [{ title: 'Dentist', start: new Date(2026, 8, 16, 15, 0).toISOString() }] });
    expect(await file({ title: 'Dentist tomorrow at 3pm' })).toEqual({ filed: true });
    expect(mockSaveEvent).not.toHaveBeenCalled();
  });
});

const into = (kind: 'dose' | 'done' | 'mood' | 'symptom', title: string) =>
  fileElsewhere(reminder({ title }), { kind }, DRAINED);

describe('a medications list', () => {
  it('records a known medication at the time it was said', async () => {
    expect(await into('dose', 'ibuprofen')).toEqual({ filed: true });
    expect(mockRecordDose.mock.calls[0][0]).toMatchObject({ name: 'Ibuprofen', at: SAID });
  });

  it('records a new one when an amount is said', async () => {
    await into('dose', 'melatonin 3 mg');
    expect(mockRecordDose.mock.calls[0][0]).toMatchObject({ name: 'melatonin', amount: 3, unit: 'mg' });
  });

  it('files an unknown name with no amount as a task', async () => {
    expect(await into('dose', 'the thing')).toMatchObject({ filed: false });
    expect(mockRecordDose).not.toHaveBeenCalled();
  });

  it('does not record one reminder twice', async () => {
    await into('dose', 'ibuprofen');
    mockDoseLogs = [{ id: mockRecordDose.mock.calls[0][0].id, name: 'Ibuprofen', takenAt: SAID.toISOString() }];
    expect(await into('dose', 'ibuprofen')).toEqual({ filed: true });
    expect(mockRecordDose).toHaveBeenCalledTimes(1);
  });
});

describe('a check-off list', () => {
  const task = (id: string, title: string, over = {}) => ({ id, title, completed: false, progressCount: 0, ...over });

  it('checks off the one task by that name, as of when it was said', async () => {
    mockTasks = [task('1', 'Fold laundry')];
    expect(await into('done', 'laundry')).toEqual({ filed: true });
    expect(mockComplete).toHaveBeenCalledWith('1', { completedAt: SAID.toISOString() });
  });

  it.each([
    ['none matches', [task('1', 'Dishes')]],
    ['several match', [task('1', 'Fold laundry'), task('2', 'Wash laundry')]],
    ['it needs the app', [task('1', 'Laundry', { needsApp: true })]],
  ])('files a task when %s', async (_, tasks) => {
    mockTasks = tasks;
    expect(await into('done', 'laundry')).toMatchObject({ filed: false });
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it('does not finish the next occurrence of one already checked off', async () => {
    mockTasks = [
      task('1', 'Laundry', { completed: true, completedAt: SAID.toISOString() }),
      task('2', 'Laundry'),
    ];
    expect(await into('done', 'laundry')).toEqual({ filed: true });
    expect(mockComplete).not.toHaveBeenCalled();
  });
});

describe('a mood list', () => {
  it.each([['good', 4, null], ['Very low, long day', 1, 'long day'], ['3 out of 5', 3, null]])(
    'reads %s', async (title, level, note) => {
      expect(await into('mood', title as string)).toEqual({ filed: true });
      expect(mockAddMood.mock.calls[0].slice(0, 3)).toEqual([level, [], note]);
    },
  );

  it('files anything else as a task', async () => {
    expect(await into('mood', 'goodness knows')).toMatchObject({ filed: false });
    expect(mockAddMood).not.toHaveBeenCalled();
  });
});

describe('a symptoms list', () => {
  it('logs each with the severity said', async () => {
    expect(await into('symptom', 'severe headache and nausea 2')).toEqual({ filed: true });
    expect(mockAddMood.mock.calls[0][1]).toEqual([
      { name: 'headache', severity: 3 },
      { name: 'nausea', severity: 1, rating: 2 },
    ]);
  });

  it('never chooses a severity', async () => {
    expect(await into('symptom', 'severe headache and nausea')).toMatchObject({ filed: false });
    expect(mockAddMood).not.toHaveBeenCalled();
  });
});
