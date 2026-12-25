import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';
import { addDays } from 'date-fns/addDays';
import { dbGetSetting, dbSetSetting } from '../db/database';
import type { BusyEvent } from '../utils/calendarBusy';
import { fetchEvents, type CalendarInfo, type CalendarReadStatus } from '../utils/calendarSync';
import { isDemoModeActive } from '../utils/demoState';
import { FOLLOW_UP_AHEAD_DAYS, FOLLOW_UP_LOOKBACK_DAYS, needsFollowUpWindow } from '../utils/eventTasks';
import { moodTagOfferWindow } from '../utils/moodEventTagOffers';
import {
  shouldReadPastCalendar,
  pastWindowStart,
  parseHandledHistoryEvents,
  pruneHandledHistoryEvents,
  serializeHandledHistoryEvents,
  type HandledHistoryEvents,
} from '../utils/calendarHistory';
import { dayKeyOf, getDayStart } from '../utils/dateUtils';
import { useSettingsStore } from './useSettingsStore';
import { spansDays } from '../utils/tripEvents';
import { createRefreshGuard } from '../utils/refreshGuard';
import { createCoalescedTrigger, onEventStoreChanged } from '../utils/eventStoreChanges';
import { withExternalEventIds } from '../utils/calendarEventLink';
import { applyCalendarColors } from '../utils/calendarColors';

/**
 * A rolling window of the device calendar, held in memory.
 *
 * **No event here is persisted, and that's the design.** The calendar is not
 * this app's data — it's another app's, read on demand — so there is no table,
 * no migration and no reconcile. Caching it into SQLite would create a second
 * copy that goes stale silently and has to be invalidated by something, and
 * expo-calendar gives us no change notification to invalidate it with (there is
 * no `EKEventStoreChanged` bridge in expo-calendar, so `todo-eventkit-bridge`
 * supplies one). A window in memory, refreshed on foreground and when the
 * Calendar database says it changed, has exactly one failure mode — being a few
 * seconds or minutes old — and it is the same one the Reminders import already
 * lives with.
 *
 * The one thing that *is* persisted is `handledHistory`, and it is the other
 * side of that line rather than an exception to it: which history offers the
 * user has answered is the user's own data, not the calendar's, and losing it
 * on relaunch would mean re-offering everything they already turned down.
 */

/**
 * How far ahead to read.
 *
 * Two weeks, because that's the horizon of the questions being asked: what's
 * on today, and which of the next several days has room for a task that's being
 * pushed. Reading a year to answer those means paying for a year of events on
 * every foreground and holding them for a screen that shows one day.
 */
export const CALENDAR_WINDOW_DAYS = 14;

/**
 * How long a burst of Calendar-database changes is gathered before the window
 * is read again. One edit in the Calendar app can post several notifications
 * in quick succession; a second is enough for them to land and short enough
 * that the screen catches up before anyone notices it was behind.
 */
export const CALENDAR_CHANGE_COALESCE_MS = 1000;

/**
 * How far ahead the trip read reaches. A trip is planned weeks out, past the
 * fortnight above, and this read keeps only events spanning days
 * (`spansDays`), so it holds a handful of rows however busy the calendar is.
 */
export const TRIP_WINDOW_DAYS = 90;

/**
 * Where the record of answered history offers lives.
 *
 * The settings table rather than a column or a store slice, beside
 * `remindersImportHandled` and for the same reasons: no screen renders it, and
 * a Zustand slice for it would be state nothing subscribes to. Read through
 * once and written through on change, so a screen never goes back to SQLite per
 * row. `calendarHistory.ts` owns its shape and its pruning.
 */
const HANDLED_HISTORY_KEY = 'calendarHistoryHandled';

interface CalendarState {
  /** Every event in the window, unfiltered — `calendarBusy` owns what counts. */
  events: BusyEvent[];
  /**
   * How the last read went, per calendar (#1744) — keyed by calendar id, one
   * entry per calendar `fetchEvents` actually attempted. See
   * `CalendarReadStatus` for what each entry says; a calendar with no entry
   * here was never asked about this pass (not chosen, or gone from the
   * device — `loaded`/the missing-calendar check in Settings cover that).
   */
  perCalendar: Record<string, CalendarReadStatus>;
  /**
   * Title and color for every calendar the last read actually touched, keyed
   * by id — what an event row needs to name and color its source.
   * Same lifetime as `perCalendar`: filled by `refresh`, dropped by `clear`.
   */
  calendarsById: Record<string, CalendarInfo>;
  /** Start of the window the events were read for; null before the first read. */
  windowStart: string | null;
  windowEnd: string | null;
  /**
   * Whether the last read succeeded. **Not the same as `events` being empty**:
   * an empty day and a calendar we couldn't open both look like `[]`, and only
   * one of them means the day is free. Anything that would tell the user
   * something about their day has to check this first.
   *
   * This is the *whole-read* outcome (permission gone, `getCalendarsAsync`
   * itself failing) — a read that reaches individual calendars but fails on
   * one of them still sets this true, since every other calendar's events are
   * genuinely current; `perCalendar` is where that partial failure shows up.
   */
  loaded: boolean;
  /**
   * The last whole read failed, as opposed to not having finished yet. Both
   * leave `loaded` false, and Settings has to tell them apart (#1744):
   * "Checking…" for ever is what a read that keeps failing used to look like.
   * Cleared by the next read that gets through, and by turning the read off.
   * When it's set, `events` and `perCalendar` are whatever an earlier read
   * left, so nothing should present them as current.
   */
  readFailed: boolean;
  refresh: () => Promise<void>;
  /**
   * An event this app just wrote, put into the window at once rather than
   * after the re-read that follows the write. Only into a window that loaded,
   * and only for a calendar the window reads (a picked calendar, not hidden by
   * vacation) on a day it covers, so it can't show what the read wouldn't.
   * The re-read replaces the window whole, so a repeat's later occurrences and
   * the server id arrive with it.
   */
  noteEventSaved: (event: BusyEvent) => void;
  /**
   * Tomorrow's events from the calendars vacation mode is hiding, held only
   * while vacation ends tomorrow. Read by the "Review tomorrow's calendar" task
   * and nothing else: the hiding keeps work out of the days you're away, and
   * knowing what waits on the day you're back is not that. Kept out of `events`
   * on purpose, since every other reader of that would start showing them.
   */
  vacationReturnEvents: BusyEvent[];
  /**
   * True only when vacation hides every calendar that was picked and the
   * return-day read above succeeded, which makes that read the complete answer
   * for tomorrow. Stands in for `loaded` in the review task alone; `loaded`
   * itself stays false, since nothing else is being read.
   */
  vacationReturnLoaded: boolean;
  /**
   * The past window, and it is a **separate window on purpose** rather than a
   * widening of the one above. That one is refreshed on every foreground to
   * answer questions Today asks; nothing on Today asks about last month, so
   * paying for a quarter of events on every foreground would be a cost with no
   * reader. This one is fetched only when somebody opens a person's screen —
   * see `docs/arch/people.md`, where the whole feature is a pull surface.
   */
  pastEvents: BusyEvent[];
  /** Same distinction `loaded` draws: an empty quarter and a failed read differ. */
  pastLoaded: boolean;
  /** ISO of when the past window was last read; null before the first one. */
  pastReadAt: string | null;
  /**
   * Which history offers have been answered — accepted or dismissed, since both
   * mean "don't ask again". Hydrated from the settings table on first use.
   */
  handledHistory: HandledHistoryEvents;
  /** Whether the record has been read back off the settings table yet. */
  handledLoaded: boolean;
  refreshPast: () => Promise<void>;
  /**
   * The trip window: events spanning days, from today to `TRIP_WINDOW_DAYS`
   * out, for the event sheet's "Make this a trip". A **separate read** for the
   * reason the past one is: nothing on Today asks about next month, so the
   * fortnight read on every foreground doesn't widen for it. Fetched when the
   * Calendar screen is focused, the one place a far day's events are shown.
   */
  aheadEvents: BusyEvent[];
  aheadLoaded: boolean;
  /** End of the window `aheadEvents` covers; null before the first read. */
  aheadWindowEnd: string | null;
  refreshAhead: () => Promise<void>;
  /**
   * The grid window: every event over the days the Calendar screen has on
   * show (a month's 42 cells), for its event dots and agenda past the
   * fortnight. A **separate read** for the reason the others are: only that
   * screen draws a far day's meetings, so it reads them when it is shown
   * rather than widening the read every foreground pays for. `gridStart` and
   * `gridEnd` say which days it answers for, and only those count as known.
   */
  gridEvents: BusyEvent[];
  gridCalendarsById: Record<string, CalendarInfo>;
  gridLoaded: boolean;
  gridStart: string | null;
  gridEnd: string | null;
  /**
   * The last try at the grid read is over and there was nothing to show for it:
   * it failed, or there was nothing to read. While this is false, a day the
   * grid doesn't cover yet is on its way rather than unreadable.
   */
  gridUnread: boolean;
  refreshGrid: (start: Date, end: Date) => Promise<void>;
  /**
   * The follow-up window: a week back and `FOLLOW_UP_AHEAD_DAYS` ahead, for the
   * event rules that fire after an event ends and may stand down when another
   * is booked. A **separate read** for the reason the other two are: Today's
   * fortnight reaches neither an event that ended days ago nor one booked
   * months out, and widening it would charge every foreground for one rule.
   * Read only while such a rule is enabled (see `needsFollowUpWindow`).
   */
  followUpEvents: BusyEvent[];
  followUpLoaded: boolean;
  refreshFollowUp: () => Promise<void>;
  /**
   * Two weeks either side of today, for the Calendar keywords sheet to offer
   * event names as mood tags (`moodEventTagOffers.ts`). A **separate read** for
   * the reason the others are, fetched only while that sheet is open.
   */
  recentEvents: BusyEvent[];
  recentLoaded: boolean;
  refreshRecent: () => Promise<void>;
  /** Records one answer, and persists the pruned record. */
  markHistoryHandled: (key: string, dayKey: string) => void;
  /** Drops everything — used when the feature is switched off. */
  clear: () => void;
}

// Two windows read independently, so a guard each. See refreshGuard.ts: this
// store had no in-flight protection at all, and it is the one with the most
// triggers — the initial mount, the settings subscription and the foreground
// listener all call `refresh`, and they routinely fire together. Two reads over
// different windows could otherwise interleave their writes, and a read still
// in flight when the feature was switched off would put the events back after
// `clear` had dropped them.
/** Whether a re-read came back with exactly the events already held. */
export function sameBusyEvents(held: readonly BusyEvent[], read: readonly BusyEvent[]): boolean {
  if (held.length !== read.length) return false;
  return held.every((e, i) => e === read[i] || JSON.stringify(e) === JSON.stringify(read[i]));
}

/**
 * The calendars whose events for tomorrow the review task may still read: the
 * ones vacation mode is hiding, but only when vacation ends tomorrow. Vacation
 * turns off when its end date's day begins (`checkVacationExpiry`), so that
 * day is the first one back.
 */
export function vacationReturnCalendarIds(s: {
  vacationMode: boolean;
  vacationEnd: string | null;
  calendarIds: readonly string[];
  vacationHiddenCalendarIds: readonly string[];
  dayResetTime: string;
}): string[] {
  if (!s.vacationMode || !s.vacationEnd) return [];
  const endKey = dayKeyOf(getDayStart(new Date(s.vacationEnd), s.dayResetTime));
  const tomorrowKey = dayKeyOf(addDays(getDayStart(new Date(), s.dayResetTime), 1));
  if (endKey !== tomorrowKey) return [];
  return s.calendarIds.filter(id => s.vacationHiddenCalendarIds.includes(id));
}

const windowGuard = createRefreshGuard();
const pastGuard = createRefreshGuard();
const aheadGuard = createRefreshGuard();
const gridGuard = createRefreshGuard();
const followUpGuard = createRefreshGuard();
const recentGuard = createRefreshGuard();

/** Whether two reads of the calendar hold the same values (they are plain data from the device). */
function sameRead(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export const useCalendarStore = create<CalendarState>((set, get) => ({
  events: [],
  vacationReturnEvents: [],
  vacationReturnLoaded: false,
  perCalendar: {},
  calendarsById: {},
  windowStart: null,
  windowEnd: null,
  loaded: false,
  readFailed: false,
  pastEvents: [],
  pastLoaded: false,
  pastReadAt: null,
  aheadEvents: [],
  aheadLoaded: false,
  aheadWindowEnd: null,
  gridEvents: [],
  gridCalendarsById: {},
  gridLoaded: false,
  gridStart: null,
  gridEnd: null,
  gridUnread: false,
  followUpEvents: [],
  followUpLoaded: false,
  recentEvents: [],
  recentLoaded: false,
  handledHistory: {},
  handledLoaded: false,

  noteEventSaved(event) {
    const { loaded, windowStart, windowEnd, events } = get();
    if (!loaded || !windowStart || !windowEnd) return;
    const { calendarIds, vacationMode, vacationHiddenCalendarIds } = useSettingsStore.getState();
    const readIds = vacationMode
      ? calendarIds.filter(id => !vacationHiddenCalendarIds.includes(id))
      : calendarIds;
    if (!readIds.includes(event.calendarId)) return;
    if (Date.parse(event.end) <= Date.parse(windowStart) || Date.parse(event.start) >= Date.parse(windowEnd)) return;
    if (events.some(e => e.id === event.id)) return;
    // Appended, as the read appends each calendar's events: readers order them.
    set({ events: [...events, event] });
  },

  async refresh() {
    const { calendarReadEnabled, calendarIds, vacationMode, vacationHiddenCalendarIds, vacationEnd, dayResetTime } =
      useSettingsStore.getState();
    // While on vacation, a calendar picked here can still be left out of the
    // read — a work calendar you want gone for the trip without un-picking
    // it for good. Off vacation, every picked calendar reads exactly as
    // before; vacationHiddenCalendarIds is never consulted at all.
    const readIds = vacationMode
      ? calendarIds.filter(id => !vacationHiddenCalendarIds.includes(id))
      : calendarIds;
    // Anchored on the logical day rather than midnight, so a 2 AM day reset
    // reads "today" the way every other list in the app does.
    const start = getDayStart(new Date(), dayResetTime);
    const end = addDays(start, CALENDAR_WINDOW_DAYS);
    // The return day's events from the hidden calendars: a second, one-day
    // read, so `events` stays exactly what the hiding promises.
    const returnIds = vacationReturnCalendarIds({
      vacationMode, vacationEnd, calendarIds, vacationHiddenCalendarIds, dayResetTime,
    });
    const tomorrow = addDays(start, 1);
    if (!calendarReadEnabled || readIds.length === 0 || Platform.OS !== 'ios') {
      // Same rule `clear()` follows: this write must invalidate the guard too,
      // or a normal refresh already in flight (started before this branch ran)
      // has no way to know it's now stale, and its late result overwrites this
      // intentional clear with whatever it read before the read was cleared.
      windowGuard.invalidate();
      set({
        events: [], vacationReturnEvents: [], vacationReturnLoaded: false, perCalendar: {}, calendarsById: {},
        windowStart: null, windowEnd: null, loaded: false, readFailed: false,
      });
      // Vacation hides every calendar that was picked, so the one-day read is
      // the whole answer for tomorrow and the review task has nothing else to
      // wait for. `loaded` stays false: Today and the busy checks still see no
      // calendar, which is what the hiding promises.
      if (calendarReadEnabled && Platform.OS === 'ios' && returnIds.length > 0) {
        const guardToken = windowGuard.begin();
        const held = await fetchEvents(returnIds, tomorrow, addDays(tomorrow, 1));
        if (!windowGuard.isCurrent(guardToken) || held === null) return;
        set({ vacationReturnEvents: held.events, vacationReturnLoaded: true });
      }
      return;
    }
    const token = windowGuard.begin();
    const result = await fetchEvents(readIds, start, end);
    if (!windowGuard.isCurrent(token)) return;
    let vacationReturnEvents: BusyEvent[] = [];
    if (result !== null && returnIds.length > 0) {
      const held = await fetchEvents(returnIds, tomorrow, addDays(tomorrow, 1));
      if (!windowGuard.isCurrent(token)) return;
      vacationReturnEvents = held?.events ?? [];
    }
    if (result === null) {
      // A failed read leaves the previous window (and per-calendar status) in
      // place rather than blanking it: yesterday's answer is better than a
      // confident "nothing on", and `loaded` already says whether to trust it.
      set({ loaded: false, readFailed: true });
      return;
    }
    // The server ids, so an event task or a "Leave for X" written for one of
    // these is keyed the same on every device (see eventOccurrenceKeys).
    const events = await withExternalEventIds(result.events);
    if (!windowGuard.isCurrent(token)) return;
    // A read that found what the last one found keeps the last one's arrays.
    // This runs on every return to the app and every calendar change on the
    // phone, nearly always with nothing new, and fresh arrays re-rendered Today
    // and re-ran every sync that follows the events (event tasks, travel,
    // wake-up, the Leave activity, the widget) to reach the same answer.
    const before = get();
    // The person's own colors go on here, where a read lands, so every reader
    // of `calendarsById` (screens, month dots, the widget) shows them.
    const shownCalendars = applyCalendarColors(result.calendarsById, useSettingsStore.getState().calendarColors);
    set({
      events: sameRead(before.events, events) ? before.events : events,
      vacationReturnEvents,
      vacationReturnLoaded: false,
      perCalendar: sameRead(before.perCalendar, result.perCalendar) ? before.perCalendar : result.perCalendar,
      calendarsById: sameRead(before.calendarsById, shownCalendars) ? before.calendarsById : shownCalendars,
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
      loaded: true,
      readFailed: false,
    });
  },

  async refreshPast() {
    const { calendarReadEnabled, calendarPeopleHistory, calendarIds } = useSettingsStore.getState();
    // Demo mode is in the gate, not beside it — see `shouldReadPastCalendar`
    // for why this reader is gated where the other four aren't. `enterDemoMode`
    // deliberately doesn't re-initialize the settings store, so the real
    // calendar settings are still in memory inside a demo.
    if (!shouldReadPastCalendar({
      calendarReadEnabled,
      calendarPeopleHistory,
      calendarCount: calendarIds.length,
      demoActive: isDemoModeActive(),
      ios: Platform.OS === 'ios',
    })) {
      set({ pastEvents: [], pastLoaded: false, pastReadAt: null });
      return;
    }

    // Hydrated here rather than at store creation: the settings table is not
    // open until the app has initialized, and this is the first moment anything
    // wants the record. Pruned on the way in, so a record only ever shrinks
    // while the app sits idle.
    const now = new Date();
    hydrateHandled(set, get, dayKeyOf(pastWindowStart(now)));

    // Deliberately to `now` rather than to the end of the day: an event later
    // today has not happened, and history is only ever about what has.
    const token = pastGuard.begin();
    const result = await fetchEvents(calendarIds, pastWindowStart(now), now);
    if (!pastGuard.isCurrent(token)) return;
    if (result === null) {
      set({ pastLoaded: false });
      return;
    }
    set({ pastEvents: result.events, pastLoaded: true, pastReadAt: now.toISOString() });
  },

  async refreshAhead() {
    const { calendarReadEnabled, calendarIds, vacationMode, vacationHiddenCalendarIds, dayResetTime } =
      useSettingsStore.getState();
    // The same calendars the fortnight read uses, vacation filter included.
    const readIds = vacationMode
      ? calendarIds.filter(id => !vacationHiddenCalendarIds.includes(id))
      : calendarIds;
    // Demo mode in the gate, as `refreshPast` has it: this read is only ever
    // shown, and a demo shown somebody's real trips is the leak that rule is for.
    if (!calendarReadEnabled || readIds.length === 0 || Platform.OS !== 'ios' || isDemoModeActive()) {
      aheadGuard.invalidate();
      set({ aheadEvents: [], aheadLoaded: false, aheadWindowEnd: null });
      return;
    }
    const start = getDayStart(new Date(), dayResetTime);
    const end = addDays(start, TRIP_WINDOW_DAYS);
    const token = aheadGuard.begin();
    const result = await fetchEvents(readIds, start, end);
    if (!aheadGuard.isCurrent(token)) return;
    if (result === null) {
      set({ aheadLoaded: false });
      return;
    }
    const aheadEvents = result.events.filter(spansDays);
    const aheadWindowEnd = end.toISOString();
    const held = get();
    // The calendar screen calls this on every return to it, and a fresh array
    // of the same events re-rendered the screen and rebuilt every day's
    // timeline for nothing.
    if (held.aheadLoaded && held.aheadWindowEnd === aheadWindowEnd && sameBusyEvents(held.aheadEvents, aheadEvents)) return;
    set({ aheadEvents, aheadLoaded: true, aheadWindowEnd });
  },

  async refreshGrid(start, end) {
    const { calendarReadEnabled, calendarIds, vacationMode, vacationHiddenCalendarIds } =
      useSettingsStore.getState();
    // The same calendars the fortnight read uses, vacation filter included.
    const readIds = vacationMode
      ? calendarIds.filter(id => !vacationHiddenCalendarIds.includes(id))
      : calendarIds;
    // Demo mode in the gate, as `refreshAhead` has it: this read is only ever shown.
    if (!calendarReadEnabled || readIds.length === 0 || Platform.OS !== 'ios' || isDemoModeActive()) {
      gridGuard.invalidate();
      set({ gridEvents: [], gridCalendarsById: {}, gridLoaded: false, gridStart: null, gridEnd: null, gridUnread: true });
      return;
    }
    const token = gridGuard.begin();
    if (get().gridUnread) set({ gridUnread: false });
    const result = await fetchEvents(readIds, start, end);
    if (!gridGuard.isCurrent(token)) return;
    if (result === null) {
      set({ gridLoaded: false, gridUnread: true });
      return;
    }
    const gridStart = start.toISOString();
    const gridEnd = end.toISOString();
    const held = get();
    const shownCalendars = applyCalendarColors(result.calendarsById, useSettingsStore.getState().calendarColors);
    // Called on every return to the screen and every change to the main
    // window; a fresh array of the same events would rebuild every cell. A
    // calendar whose color changed is not the same read, though.
    if (held.gridLoaded && held.gridStart === gridStart && held.gridEnd === gridEnd
      && sameBusyEvents(held.gridEvents, result.events)
      && sameRead(held.gridCalendarsById, shownCalendars)) return;
    set({
      gridEvents: result.events,
      gridCalendarsById: shownCalendars,
      gridLoaded: true,
      gridStart,
      gridEnd,
    });
  },

  async refreshFollowUp() {
    const settings = useSettingsStore.getState();
    const readIds = settings.vacationMode
      ? settings.calendarIds.filter(id => !settings.vacationHiddenCalendarIds.includes(id))
      : settings.calendarIds;
    // Demo mode is in the gate, as `refreshAhead` has it: the sweep this feeds
    // writes tasks, and a demo must not write them from somebody's real calendar.
    if (
      !settings.calendarReadEnabled || readIds.length === 0 || Platform.OS !== 'ios'
      || isDemoModeActive() || !needsFollowUpWindow(settings.eventTasks, settings.eventRules)
    ) {
      followUpGuard.invalidate();
      set({ followUpEvents: [], followUpLoaded: false });
      return;
    }
    const today = getDayStart(new Date(), settings.dayResetTime);
    const token = followUpGuard.begin();
    const result = await fetchEvents(
      readIds,
      addDays(today, -FOLLOW_UP_LOOKBACK_DAYS),
      addDays(today, FOLLOW_UP_AHEAD_DAYS),
    );
    if (!followUpGuard.isCurrent(token)) return;
    if (result === null) {
      set({ followUpLoaded: false });
      return;
    }
    // Server ids for the reason `refresh` attaches them.
    const followUpEvents = await withExternalEventIds(result.events);
    if (!followUpGuard.isCurrent(token)) return;
    // `useEventTaskSync` re-runs the sweep when this lands; it can't be called
    // from here, since `useTaskStore` imports this store.
    set({ followUpEvents, followUpLoaded: true });
  },

  async refreshRecent() {
    const settings = useSettingsStore.getState();
    // Demo mode in the gate: a rule made from an offer is written to settings,
    // and a demo must not turn somebody's real calendar into one.
    if (
      !settings.calendarReadEnabled || settings.calendarIds.length === 0
      || Platform.OS !== 'ios' || isDemoModeActive()
    ) {
      recentGuard.invalidate();
      set({ recentEvents: [], recentLoaded: false });
      return;
    }
    const { start, end } = moodTagOfferWindow(new Date(), settings.dayResetTime);
    const token = recentGuard.begin();
    const result = await fetchEvents(settings.calendarIds, start, end);
    if (!recentGuard.isCurrent(token)) return;
    if (result === null) {
      set({ recentLoaded: false });
      return;
    }
    set({ recentEvents: result.events, recentLoaded: true });
  },

  markHistoryHandled(key, dayKey) {
    const floorDayKey = dayKeyOf(pastWindowStart(new Date()));
    // Guarded rather than assumed: a mark can only follow a successful
    // `refreshPast`, but hydrating an already-hydrated record costs nothing
    // and reading a stale empty one would drop every earlier answer.
    hydrateHandled(set, get, floorDayKey);
    const next = pruneHandledHistoryEvents(
      { ...get().handledHistory, [key]: dayKey },
      floorDayKey
    );
    set({ handledHistory: next });
    try {
      dbSetSetting(HANDLED_HISTORY_KEY, serializeHandledHistoryEvents(next));
    } catch {
      // The in-memory copy still holds, so this session behaves; only
      // durability is lost, and the cost of losing it is being asked once more.
    }
  },

  // `handledHistory` (and `handledLoaded` with it) is deliberately **not** cleared. Switching calendar
  // reading off and back on must not hand back every offer the user already
  // turned down; the answers are theirs, where the events are the calendar's.
  clear() {
    windowGuard.invalidate();
    pastGuard.invalidate();
    aheadGuard.invalidate();
    gridGuard.invalidate();
    followUpGuard.invalidate();
    recentGuard.invalidate();
    set({
      events: [], vacationReturnEvents: [], vacationReturnLoaded: false, perCalendar: {}, calendarsById: {}, windowStart: null, windowEnd: null, loaded: false, readFailed: false,
      pastEvents: [], pastLoaded: false, pastReadAt: null,
      aheadEvents: [], aheadLoaded: false, aheadWindowEnd: null,
      gridEvents: [], gridCalendarsById: {}, gridLoaded: false, gridStart: null, gridEnd: null, gridUnread: false,
      followUpEvents: [], followUpLoaded: false,
      recentEvents: [], recentLoaded: false,
    });
  },
}));

/**
 * Reads the answered-offers record back off the settings table, once.
 *
 * A record we can't read is a record we don't have — the same call
 * `remindersImportSync` makes about its own, and for the same reason: the cost
 * is being asked once more about events already answered, where throwing would
 * mean a person's screen that renders nothing ever again.
 */
function hydrateHandled(
  set: (partial: Partial<CalendarState>) => void,
  get: () => CalendarState,
  floorDayKey: string
): void {
  if (get().handledLoaded) return;
  let raw: string | null = null;
  try {
    raw = dbGetSetting(HANDLED_HISTORY_KEY);
  } catch {
    raw = null;
  }
  set({
    handledHistory: pruneHandledHistoryEvents(parseHandledHistoryEvents(raw), floorDayKey),
    handledLoaded: true,
  });
}

/**
 * Keeps the window current. Call once from the root component.
 *
 * Four triggers, none of which is a poll: the cold start, a settings change,
 * coming back to the app, and the Calendar database changing while the app is
 * open (`onEventStoreChanged`). The last is the newest, and it is an addition
 * to the foreground read rather than a replacement: Apple does not say which
 * event stores are told of a change, so a build where it never fires still
 * refreshes the way it always did.
 *
 * The window also goes stale by *sitting there* — it's anchored on the day it
 * was read, so an app left open overnight would answer questions about
 * yesterday. The foreground refresh covers that in practice (a phone that
 * hasn't been backgrounded since yesterday is not the case worth engineering
 * for), and `windowStart` is on the state for a reader that wants to check.
 */
function refreshWindows(): void {
  const store = useCalendarStore.getState();
  store.refresh();
  store.refreshFollowUp();
}

export function useCalendarSync(): void {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;

    // Guarded on `initialized` because settings load in an effect of their own
    // and this one can win the race — the same guard the reminders drain has.
    if (useSettingsStore.getState().initialized) {
      if (useSettingsStore.getState().calendarReadEnabled) refreshWindows();
    }

    const unsubscribe = useSettingsStore.subscribe((state, prev) => {
      if (
        state.initialized !== prev.initialized ||
        state.calendarReadEnabled !== prev.calendarReadEnabled ||
        state.calendarIds !== prev.calendarIds ||
        // The window is anchored on the logical day, so moving the reset moves
        // which day "today" is.
        state.dayResetTime !== prev.dayResetTime
      ) {
        if (state.calendarReadEnabled) refreshWindows();
        else useCalendarStore.getState().clear();
      } else if (state.calendarColors !== prev.calendarColors) {
        // The stored colors have already replaced the device's, so a reset
        // can't be undone in place: read again, which is cheap and only runs
        // when someone taps a swatch.
        if (state.calendarReadEnabled) refreshWindows();
      } else if (
        // Turning follow-up rules on or off, or editing one, changes whether
        // the wider window is wanted at all.
        state.eventTasks !== prev.eventTasks || state.eventRules !== prev.eventRules
      ) {
        useCalendarStore.getState().refreshFollowUp();
      }
    });

    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && useSettingsStore.getState().calendarReadEnabled) refreshWindows();
    });

    // A change made while the app is open: the Calendar app edited, a sync
    // landing, or this app's own write. The notification says nothing about
    // what changed, so this reads the same window the foreground does. Read
    // only, so it cannot feed itself: a read posts no notification. A burst of
    // them is one read, and only while the app is in front and the read is on.
    const changed = createCoalescedTrigger(() => {
      if (AppState.currentState !== 'active') return;
      if (useSettingsStore.getState().calendarReadEnabled) refreshWindows();
    }, CALENDAR_CHANGE_COALESCE_MS);
    const stopListening = onEventStoreChanged(() => changed.fire());

    return () => {
      unsubscribe();
      subscription.remove();
      stopListening();
      changed.cancel();
    };
  }, []);
}
