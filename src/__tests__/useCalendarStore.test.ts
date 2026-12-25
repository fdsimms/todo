import { useCalendarStore, vacationReturnCalendarIds } from '../store/useCalendarStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { dbGetSetting, dbSetSetting } from '../db/database';
import { addDays } from 'date-fns';
import { dayKeyOf } from '../utils/dateUtils';
import { fetchEvents } from '../utils/calendarSync';
import { isDemoModeActive } from '../utils/demoState';
import type { BusyEvent } from '../utils/calendarBusy';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));

jest.mock('../db/database', () => ({
  dbGetSetting: jest.fn().mockReturnValue(null),
  dbSetSetting: jest.fn(),
}));

jest.mock('../utils/calendarSync', () => ({
  fetchEvents: jest.fn(),
}));

jest.mock('../utils/demoState', () => ({
  isDemoModeActive: jest.fn().mockReturnValue(false),
}));

const event = (id: string, start = '2026-08-27T09:00:00.000Z'): BusyEvent =>
  ({ id, start, end: '2026-08-27T10:00:00.000Z', title: 'Standup', calendarId: 'cal-1' } as BusyEvent);

const readResult = (events: BusyEvent[] = [event('e-1')]) => ({
  events,
  perCalendar: { 'cal-1': { eventCount: events.length, ok: true } },
  calendarsById: { 'cal-1': { title: 'Work', color: '#000', readOnly: false } },
});

beforeEach(() => {
  jest.clearAllMocks();
  (dbGetSetting as jest.Mock).mockReturnValue(null);
  (isDemoModeActive as jest.Mock).mockReturnValue(false);
  useCalendarStore.setState({
    events: [], perCalendar: {}, calendarsById: {}, windowStart: null, windowEnd: null, loaded: false,
    readFailed: false,
    pastEvents: [], pastLoaded: false, pastReadAt: null, handledHistory: {}, handledLoaded: false,
    aheadEvents: [], aheadLoaded: false, aheadWindowEnd: null,
    gridEvents: [], gridCalendarsById: {}, gridLoaded: false, gridStart: null, gridEnd: null, gridUnread: false,
  });
  useSettingsStore.setState({
    calendarReadEnabled: true, calendarIds: ['cal-1'], dayResetTime: '00:00', calendarPeopleHistory: true,
    vacationMode: false, vacationHiddenCalendarIds: [], vacationEnd: null,
  });
});

describe('refresh', () => {
  it('reads the window and marks it loaded', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refresh();
    const state = useCalendarStore.getState();
    expect(state.loaded).toBe(true);
    expect(state.events.map(e => e.id)).toEqual(['e-1']);
    expect(state.perCalendar).toEqual({ 'cal-1': { eventCount: 1, ok: true } });
    expect(state.windowStart).not.toBeNull();
  });

  it('keeps the same arrays when a read finds what the last one found, and new ones when it differs', async () => {
    (fetchEvents as jest.Mock).mockImplementation(async () => readResult());
    await useCalendarStore.getState().refresh();
    const first = useCalendarStore.getState();
    await useCalendarStore.getState().refresh();
    const second = useCalendarStore.getState();
    expect(second.events).toBe(first.events);
    expect(second.calendarsById).toBe(first.calendarsById);
    expect(second.perCalendar).toBe(first.perCalendar);

    (fetchEvents as jest.Mock).mockImplementation(async () => readResult([event('e-1'), event('e-2')]));
    await useCalendarStore.getState().refresh();
    const third = useCalendarStore.getState();
    expect(third.events).not.toBe(first.events);
    expect(third.events.map(e => e.id)).toEqual(['e-1', 'e-2']);
  });

  it('clears everything when calendar reading is off, without reading', async () => {
    useSettingsStore.setState({ calendarReadEnabled: false });
    useCalendarStore.setState({ events: [event('stale')], loaded: true });
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).not.toHaveBeenCalled();
    const state = useCalendarStore.getState();
    expect(state.events).toEqual([]);
    expect(state.loaded).toBe(false);
  });

  // #1744: a read that keeps failing used to look exactly like one still in
  // flight ("Checking…" for ever), because both only ever set loaded: false.
  it('marks a failed read as failed, keeping what an earlier read left', async () => {
    (fetchEvents as jest.Mock).mockResolvedValueOnce(readResult());
    await useCalendarStore.getState().refresh();
    (fetchEvents as jest.Mock).mockResolvedValueOnce(null);
    await useCalendarStore.getState().refresh();
    const state = useCalendarStore.getState();
    expect(state.loaded).toBe(false);
    expect(state.readFailed).toBe(true);
    expect(state.events.map(e => e.id)).toEqual(['e-1']);
  });

  it('clears the failure once a read gets through again', async () => {
    useCalendarStore.setState({ readFailed: true });
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refresh();
    expect(useCalendarStore.getState().readFailed).toBe(false);
    expect(useCalendarStore.getState().loaded).toBe(true);
  });

  it('clears the failure when the read is turned off', async () => {
    useCalendarStore.setState({ readFailed: true });
    useSettingsStore.setState({ calendarReadEnabled: false });
    await useCalendarStore.getState().refresh();
    expect(useCalendarStore.getState().readFailed).toBe(false);
  });

  it('clears everything with no calendars chosen', async () => {
    useSettingsStore.setState({ calendarIds: [] });
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().loaded).toBe(false);
  });

  it('leaves out a calendar in vacationHiddenCalendarIds while vacation mode is on', async () => {
    useSettingsStore.setState({
      calendarIds: ['cal-1', 'cal-2'],
      vacationMode: true,
      vacationHiddenCalendarIds: ['cal-2'],
    });
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).toHaveBeenCalledWith(['cal-1'], expect.any(Date), expect.any(Date));
  });

  it('ignores vacationHiddenCalendarIds while vacation mode is off', async () => {
    useSettingsStore.setState({
      calendarIds: ['cal-1', 'cal-2'],
      vacationMode: false,
      vacationHiddenCalendarIds: ['cal-2'],
    });
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).toHaveBeenCalledWith(['cal-1', 'cal-2'], expect.any(Date), expect.any(Date));
  });

  it('clears everything when vacation mode hides every chosen calendar', async () => {
    useSettingsStore.setState({
      calendarIds: ['cal-1'],
      vacationMode: true,
      vacationHiddenCalendarIds: ['cal-1'],
    });
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().loaded).toBe(false);
  });

  // A failed read is not the same as an empty one — see the store's own doc
  // comment on `loaded`. Yesterday's window is a better answer than a
  // confident "nothing on".
  it('keeps the previous window on a failed read and only flips loaded off', async () => {
    (fetchEvents as jest.Mock).mockResolvedValueOnce(readResult([event('e-1')]));
    await useCalendarStore.getState().refresh();
    expect(useCalendarStore.getState().events).toHaveLength(1);

    (fetchEvents as jest.Mock).mockResolvedValueOnce(null);
    await useCalendarStore.getState().refresh();
    const state = useCalendarStore.getState();
    expect(state.loaded).toBe(false);
    expect(state.events).toHaveLength(1);
  });
});

describe('vacation return day', () => {
  const base = {
    vacationMode: true,
    calendarIds: ['cal-1', 'cal-2'],
    vacationHiddenCalendarIds: ['cal-2'],
    dayResetTime: '00:00',
  };

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 9, 11, 20, 10));
  });
  afterEach(() => jest.useRealTimers());

  it('names the hidden calendars when vacation ends tomorrow', () => {
    expect(vacationReturnCalendarIds({ ...base, vacationEnd: new Date(2026, 9, 12, 12).toISOString() }))
      .toEqual(['cal-2']);
  });

  it('names none when vacation ends later or already passed', () => {
    expect(vacationReturnCalendarIds({ ...base, vacationEnd: new Date(2026, 9, 14, 12).toISOString() })).toEqual([]);
    expect(vacationReturnCalendarIds({ ...base, vacationEnd: new Date(2026, 9, 11, 12).toISOString() })).toEqual([]);
  });

  it('names none with no end date, or with vacation off', () => {
    expect(vacationReturnCalendarIds({ ...base, vacationEnd: null })).toEqual([]);
    expect(vacationReturnCalendarIds({
      ...base, vacationMode: false, vacationEnd: new Date(2026, 9, 12, 12).toISOString(),
    })).toEqual([]);
  });

  it('reads the hidden calendar for tomorrow only, apart from events', async () => {
    useSettingsStore.setState({
      ...base, vacationEnd: new Date(2026, 9, 12, 12).toISOString(),
    });
    (fetchEvents as jest.Mock)
      .mockResolvedValueOnce(readResult([event('e-1')]))
      .mockResolvedValueOnce(readResult([event('held')]));
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).toHaveBeenNthCalledWith(2, ['cal-2'], new Date(2026, 9, 12), new Date(2026, 9, 13));
    const state = useCalendarStore.getState();
    expect(state.events.map(e => e.id)).toEqual(['e-1']);
    expect(state.vacationReturnEvents.map(e => e.id)).toEqual(['held']);
  });
});

describe('vacation return day with every calendar hidden', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 9, 11, 20, 10));
    useSettingsStore.setState({
      calendarIds: ['cal-1'],
      vacationMode: true,
      vacationHiddenCalendarIds: ['cal-1'],
      vacationEnd: new Date(2026, 9, 12, 12).toISOString(),
    });
  });
  afterEach(() => jest.useRealTimers());

  it('still reads tomorrow, and counts it as the whole answer without marking the window loaded', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult([event('held')]));
    await useCalendarStore.getState().refresh();
    expect(fetchEvents).toHaveBeenCalledTimes(1);
    expect(fetchEvents).toHaveBeenCalledWith(['cal-1'], new Date(2026, 9, 12), new Date(2026, 9, 13));
    const state = useCalendarStore.getState();
    expect(state.events).toEqual([]);
    expect(state.loaded).toBe(false);
    expect(state.vacationReturnEvents.map(e => e.id)).toEqual(['held']);
    expect(state.vacationReturnLoaded).toBe(true);
  });

  it('is not loaded when that read fails', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(null);
    await useCalendarStore.getState().refresh();
    expect(useCalendarStore.getState().vacationReturnLoaded).toBe(false);
  });
});

describe('clear', () => {
  it('drops the live window but keeps the answered-history record', () => {
    useCalendarStore.setState({
      events: [event('e-1')], loaded: true, pastEvents: [event('e-2')], pastLoaded: true,
      handledHistory: { 'e-1': '2026-08-01' }, handledLoaded: true,
    });
    useCalendarStore.getState().clear();
    const state = useCalendarStore.getState();
    expect(state.events).toEqual([]);
    expect(state.loaded).toBe(false);
    expect(state.pastEvents).toEqual([]);
    expect(state.pastLoaded).toBe(false);
    expect(state.handledHistory).toEqual({ 'e-1': '2026-08-01' });
    expect(state.handledLoaded).toBe(true);
  });
});

describe('refreshAhead', () => {
  const trip = { ...event('trip'), allDay: true, status: 'confirmed', start: '2026-10-19T00:00:00.000Z', end: '2026-10-26T00:00:00.000Z' } as BusyEvent;
  const standup = { ...event('standup'), status: 'confirmed' } as BusyEvent;

  it('reads ninety days and keeps only events spanning days', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult([standup, trip]));
    await useCalendarStore.getState().refreshAhead();
    const state = useCalendarStore.getState();
    expect(state.aheadLoaded).toBe(true);
    expect(state.aheadEvents.map(e => e.id)).toEqual(['trip']);
    const [, start, end] = (fetchEvents as jest.Mock).mock.calls[0];
    expect(Math.round((end.getTime() - start.getTime()) / 86_400_000)).toBe(90);
    // The fortnight window is a different read and stays untouched.
    expect(state.events).toEqual([]);
  });

  it('reads nothing in demo mode', async () => {
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    useCalendarStore.setState({ aheadEvents: [trip], aheadLoaded: true });
    await useCalendarStore.getState().refreshAhead();
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().aheadEvents).toEqual([]);
  });

  // The calendar screen reads this on every return to it, and EventKit hands
  // back fresh objects each time.
  it('keeps the trips it holds when a re-read finds the same ones', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult([trip]));
    await useCalendarStore.getState().refreshAhead();
    const held = useCalendarStore.getState().aheadEvents;

    (fetchEvents as jest.Mock).mockResolvedValue(readResult([{ ...trip }]));
    await useCalendarStore.getState().refreshAhead();
    expect(useCalendarStore.getState().aheadEvents).toBe(held);

    (fetchEvents as jest.Mock).mockResolvedValue(readResult([{ ...trip, title: 'Lisbon' }]));
    await useCalendarStore.getState().refreshAhead();
    expect(useCalendarStore.getState().aheadEvents).not.toBe(held);
    expect(useCalendarStore.getState().aheadEvents[0].title).toBe('Lisbon');
  });

  it('keeps the last trips when a read fails, but says so', async () => {
    useCalendarStore.setState({ aheadEvents: [trip], aheadLoaded: true });
    (fetchEvents as jest.Mock).mockResolvedValue(null);
    await useCalendarStore.getState().refreshAhead();
    expect(useCalendarStore.getState().aheadLoaded).toBe(false);
    expect(useCalendarStore.getState().aheadEvents).toEqual([trip]);
  });
});

describe('refreshGrid', () => {
  const start = new Date(2026, 10, 1);
  const end = new Date(2026, 11, 13);

  it('reads exactly the days asked for, with their calendars', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refreshGrid(start, end);
    const state = useCalendarStore.getState();
    expect(fetchEvents).toHaveBeenCalledWith(['cal-1'], start, end);
    expect(state.gridLoaded).toBe(true);
    expect(state.gridEvents.map(e => e.id)).toEqual(['e-1']);
    expect(state.gridCalendarsById).toEqual({ 'cal-1': { title: 'Work', color: '#000', readOnly: false } });
    expect(state.gridStart).toBe(start.toISOString());
    expect(state.gridEnd).toBe(end.toISOString());
    // The fortnight window is a different read and stays untouched.
    expect(state.events).toEqual([]);
  });

  it('leaves out calendars vacation mode is hiding', async () => {
    useSettingsStore.setState({ calendarIds: ['cal-1', 'cal-2'], vacationMode: true, vacationHiddenCalendarIds: ['cal-2'] });
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refreshGrid(start, end);
    expect((fetchEvents as jest.Mock).mock.calls[0][0]).toEqual(['cal-1']);
  });

  it('reads nothing in demo mode or with reading off, and drops what it held', async () => {
    useCalendarStore.setState({ gridEvents: [event('stale')], gridLoaded: true });
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    await useCalendarStore.getState().refreshGrid(start, end);
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().gridEvents).toEqual([]);
    expect(useCalendarStore.getState().gridStart).toBeNull();
  });

  it('keeps the same array when a re-read finds the same events', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult([event('a')]));
    await useCalendarStore.getState().refreshGrid(start, end);
    const held = useCalendarStore.getState().gridEvents;
    (fetchEvents as jest.Mock).mockResolvedValue(readResult([{ ...event('a') }]));
    await useCalendarStore.getState().refreshGrid(start, end);
    expect(useCalendarStore.getState().gridEvents).toBe(held);
  });

  it('answers only for the last range asked for when two reads overlap', async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    (fetchEvents as jest.Mock)
      .mockImplementationOnce(() => new Promise(r => { resolveFirst = r; }))
      .mockResolvedValueOnce(readResult([event('december')]));
    const first = useCalendarStore.getState().refreshGrid(start, end);
    await useCalendarStore.getState().refreshGrid(end, new Date(2027, 0, 20));
    resolveFirst(readResult([event('november')]));
    await first;
    expect(useCalendarStore.getState().gridEvents.map(e => e.id)).toEqual(['december']);
  });

  it('keeps the last events when a read fails, but says so', async () => {
    useCalendarStore.setState({ gridEvents: [event('a')], gridLoaded: true });
    (fetchEvents as jest.Mock).mockResolvedValue(null);
    await useCalendarStore.getState().refreshGrid(start, end);
    expect(useCalendarStore.getState().gridLoaded).toBe(false);
    expect(useCalendarStore.getState().gridEvents.map(e => e.id)).toEqual(['a']);
  });

  it('says a day is unread only once the read is over with nothing to show', async () => {
    let finish: (result: unknown) => void = () => {};
    (fetchEvents as jest.Mock).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const failing = useCalendarStore.getState().refreshGrid(start, end);
    expect(useCalendarStore.getState().gridUnread).toBe(false);
    finish(null);
    await failing;
    expect(useCalendarStore.getState().gridUnread).toBe(true);

    // The next try takes it back while it runs, and for good once it works.
    (fetchEvents as jest.Mock).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const working = useCalendarStore.getState().refreshGrid(start, end);
    expect(useCalendarStore.getState().gridUnread).toBe(false);
    finish(readResult());
    await working;
    expect(useCalendarStore.getState().gridUnread).toBe(false);
  });
});

describe('refreshPast', () => {
  it('reads the past window when the gate allows it', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(readResult([event('e-old')]));
    await useCalendarStore.getState().refreshPast();
    const state = useCalendarStore.getState();
    expect(state.pastLoaded).toBe(true);
    expect(state.pastEvents.map(e => e.id)).toEqual(['e-old']);
    expect(state.pastReadAt).not.toBeNull();
  });

  it('clears the past window when the person-history setting is off', async () => {
    useSettingsStore.setState({ calendarPeopleHistory: false });
    useCalendarStore.setState({ pastEvents: [event('stale')], pastLoaded: true });
    await useCalendarStore.getState().refreshPast();
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().pastEvents).toEqual([]);
  });

  it('clears the past window during demo mode, even with the setting on', async () => {
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    await useCalendarStore.getState().refreshPast();
    expect(fetchEvents).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().pastLoaded).toBe(false);
  });

  it('marks pastLoaded false on a failed read', async () => {
    (fetchEvents as jest.Mock).mockResolvedValue(null);
    await useCalendarStore.getState().refreshPast();
    expect(useCalendarStore.getState().pastLoaded).toBe(false);
  });
});

describe('markHistoryHandled', () => {
  // Relative to today: a fixed date ages out of the past window the store prunes to,
  // and the window edge moves with the time zone (CI runs in UTC+14).
  const answered = dayKeyOf(addDays(new Date(), -20));
  const earlier = dayKeyOf(addDays(new Date(), -27));

  it('hydrates from the settings table once, records the answer, and persists it', () => {
    // Relative to today: a fixed date ages out of the past window the store prunes to.
    const recent = dayKeyOf(addDays(new Date(), -7));
    (dbGetSetting as jest.Mock).mockReturnValue(JSON.stringify({ 'e-old': recent }));
    useCalendarStore.getState().markHistoryHandled('e-1', answered);
    const state = useCalendarStore.getState();
    expect(state.handledLoaded).toBe(true);
    expect(state.handledHistory['e-1']).toBe(answered);
    expect(state.handledHistory['e-old']).toBe(recent);
    expect(dbSetSetting).toHaveBeenCalledWith('calendarHistoryHandled', expect.any(String));
  });

  it('does not re-hydrate once the record is already loaded', () => {
    useCalendarStore.setState({ handledHistory: { 'e-1': earlier }, handledLoaded: true });
    useCalendarStore.getState().markHistoryHandled('e-2', answered);
    expect(dbGetSetting).not.toHaveBeenCalled();
    expect(useCalendarStore.getState().handledHistory).toEqual({
      'e-1': earlier,
      'e-2': answered,
    });
  });

  it('keeps the in-memory record even if persisting throws', () => {
    (dbSetSetting as jest.Mock).mockImplementation(() => { throw new Error('disk full'); });
    expect(() => useCalendarStore.getState().markHistoryHandled('e-1', answered)).not.toThrow();
    expect(useCalendarStore.getState().handledHistory['e-1']).toBe(answered);
  });
});

/**
 * Reads that overlap, and reads that outlive the switch that started them.
 *
 * This store has the most triggers of the four that read from outside the app:
 * the initial mount, the settings subscription and the foreground listener all
 * call `refresh`, and they routinely fire together. See `refreshGuard.ts`.
 */
describe('a read that is no longer the current one', () => {
  const deferredRead = () => {
    let release: (v: unknown) => void = () => {};
    (fetchEvents as jest.Mock).mockReturnValueOnce(
      new Promise(resolve => {
        release = resolve;
      })
    );
    return { release: (v: unknown) => release(v) };
  };

  it('does not put the events back after the feature was switched off', async () => {
    const first = deferredRead();
    const inFlight = useCalendarStore.getState().refresh();
    useCalendarStore.getState().clear();
    first.release(readResult());
    await inFlight;

    const state = useCalendarStore.getState();
    expect(state.events).toEqual([]);
    expect(state.loaded).toBe(false);
    expect(state.windowStart).toBeNull();
  });

  // Same race as above, but the branch that has to win is `refresh()`'s own
  // early return rather than `clear()` — no calendars left to read, reached
  // while an earlier refresh is still in flight. That branch didn't used to
  // invalidate the guard at all, so the earlier read's late result silently
  // overwrote this intentional clear.
  it('does not let a stale read overwrite refresh() clearing itself when no calendars are left to read', async () => {
    const first = deferredRead();
    const inFlight = useCalendarStore.getState().refresh();

    useSettingsStore.setState({ calendarIds: [] });
    await useCalendarStore.getState().refresh();

    first.release(readResult());
    await inFlight;

    const state = useCalendarStore.getState();
    expect(state.events).toEqual([]);
    expect(state.calendarsById).toEqual({});
    expect(state.loaded).toBe(false);
  });

  it('does not put the past window back either', async () => {
    const first = deferredRead();
    const inFlight = useCalendarStore.getState().refreshPast();
    useCalendarStore.getState().clear();
    first.release(readResult());
    await inFlight;

    expect(useCalendarStore.getState().pastEvents).toEqual([]);
    expect(useCalendarStore.getState().pastLoaded).toBe(false);
  });

  // Two refreshes in flight over different windows: the one that started last
  // is the one asking the current question, so it is the one that wins however
  // the two resolve.
  it('lets the later of two overlapping reads win', async () => {
    const first = deferredRead();
    const stale = useCalendarStore.getState().refresh();

    (fetchEvents as jest.Mock).mockResolvedValue(readResult([event('current')]));
    await useCalendarStore.getState().refresh();

    first.release(readResult([event('stale')]));
    await stale;

    expect(useCalendarStore.getState().events.map(e => e.id)).toEqual(['current']);
  });

  // A failed read leaves the previous window in place rather than blanking it,
  // but only while it is still the read anyone is waiting on.
  it('does not blank a newer window with an older read failing', async () => {
    const first = deferredRead();
    const stale = useCalendarStore.getState().refresh();

    (fetchEvents as jest.Mock).mockResolvedValue(readResult([event('current')]));
    await useCalendarStore.getState().refresh();

    first.release(null);
    await stale;

    expect(useCalendarStore.getState().loaded).toBe(true);
  });

  it('lets the next read write normally after a clear', async () => {
    useCalendarStore.getState().clear();
    (fetchEvents as jest.Mock).mockResolvedValue(readResult());
    await useCalendarStore.getState().refresh();
    expect(useCalendarStore.getState().loaded).toBe(true);
  });
});

describe('noteEventSaved', () => {
  const saved = {
    id: 'new-1', title: 'Dentist', start: '2026-10-26T15:00:00.000Z', end: '2026-10-26T16:00:00.000Z',
    allDay: false, calendarId: 'cal-1', location: null, status: 'confirmed', availability: 'busy',
  };
  const loadedWindow = () => useCalendarStore.setState({
    loaded: true, windowStart: '2026-10-25T00:00:00.000Z', windowEnd: '2026-11-08T00:00:00.000Z',
  });

  it('puts an event this app wrote into a loaded window at once', () => {
    loadedWindow();
    useCalendarStore.getState().noteEventSaved(saved);
    expect(useCalendarStore.getState().events).toEqual([saved]);
  });

  it('adds nothing the read itself would not show', () => {
    // Not loaded yet.
    useCalendarStore.getState().noteEventSaved(saved);
    expect(useCalendarStore.getState().events).toEqual([]);

    loadedWindow();
    // A calendar the window doesn't read.
    useCalendarStore.getState().noteEventSaved({ ...saved, calendarId: 'cal-2' });
    // A day past the window.
    useCalendarStore.getState().noteEventSaved({ ...saved, start: '2026-11-20T15:00:00.000Z', end: '2026-11-20T16:00:00.000Z' });
    // A calendar vacation is hiding.
    useSettingsStore.setState({ vacationMode: true, vacationHiddenCalendarIds: ['cal-1'] });
    useCalendarStore.getState().noteEventSaved(saved);
    expect(useCalendarStore.getState().events).toEqual([]);
  });

  it('does not add an event twice', () => {
    loadedWindow();
    useCalendarStore.getState().noteEventSaved(saved);
    useCalendarStore.getState().noteEventSaved(saved);
    expect(useCalendarStore.getState().events).toHaveLength(1);
  });
});
