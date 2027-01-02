import type { Reminder } from 'expo-calendar/legacy';
import { fileElsewhere } from '../utils/reminderCaptureSinks';

const mockEnqueue = jest.fn();
const mockSaveEvent = jest.fn();
const mockFetchEvents = jest.fn();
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
});

describe('a food list', () => {
  const file = (over: Partial<Reminder>, slot: 'lunch' | null = null) =>
    fileElsewhere(reminder(over), { kind: 'meal', slot }, DRAINED);

  it('queues the meal at the time it was said', async () => {
    expect(await file({ title: 'Grilled cheese' })).toBe('done');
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
    expect(await file({ title: 'Soup' })).toBe('task');
  });
});

describe('an events list', () => {
  const file = (over: Partial<Reminder>) => fileElsewhere(reminder(over), { kind: 'event' }, DRAINED);
  const saved = () => mockSaveEvent.mock.calls[0][0];

  it('reads "tomorrow at 3pm" from the day it was said', async () => {
    expect(await file({ title: 'Dentist tomorrow at 3pm' })).toBe('done');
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
    expect(await file({ title: 'Dentist' })).toBe('task');
    expect(mockSaveEvent).not.toHaveBeenCalled();
  });

  it('files a task when the calendar save fails', async () => {
    mockSaveEvent.mockResolvedValue(null);
    expect(await file({ title: 'Dentist friday at 3pm' })).toBe('task');
  });

  it('does not write an event that is already there', async () => {
    mockFetchEvents.mockResolvedValue({ events: [{ title: 'Dentist', start: new Date(2026, 8, 16, 15, 0).toISOString() }] });
    expect(await file({ title: 'Dentist tomorrow at 3pm' })).toBe('done');
    expect(mockSaveEvent).not.toHaveBeenCalled();
  });
});
