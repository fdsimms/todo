import type { CalendarRequest } from '../../src/types';
import type { AlarmProposalInput, CalendarRequestInput, Replica } from './replica';
import { requestAsChanged, requestEventIsOver } from '../../src/utils/calendarRequests';

/**
 * Asking the phone to put an event on the calendar. This server cannot reach a
 * calendar, so `request_calendar_event` writes a synced request and the one
 * device chosen in Settings writes the event when the request arrives
 * (`src/utils/calendarRequestDrain.ts`), then stamps the outcome back onto the
 * row. `list_calendar_requests` is how the outcome is read here. See
 * docs/arch/mcp-server.md.
 *
 * Times are read in the person's own zone: the process adopts the phone's zone
 * after every sync (timeZone.ts), so a bare `2026-10-06T14:00` is 2 PM where
 * they are, and a value with an offset is taken as given.
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_TITLE = 200;
/** Longer than any appointment, short enough to catch an end typed in the wrong month. */
const MAX_TIMED_SPAN_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ALL_DAY_DAYS = 31;

export interface CalendarRequestToolInput {
  title: string;
  start: string;
  end?: string;
  location?: string | null;
  notes?: string | null;
}

/** Local midnight of a `YYYY-MM-DD`, or null if it isn't a real day. */
function localDay(value: string): Date | null {
  const m = DAY.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

function addLocalDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * The tool's input as the row it becomes. A bare date makes an all-day event
 * (with `end` as the last day, inclusive); a date and time makes a timed one
 * (with `end` defaulting to an hour later). Refuses anything already over,
 * since the phone would only refuse it later with less to say, by the phone's
 * own rule (`requestEventIsOver`): an all-day event for the person's today is
 * not over between midnight and their `dayResetTime`.
 */
export function parseCalendarRequest(
  input: CalendarRequestToolInput,
  now = new Date(),
  dayResetTime?: string,
): CalendarRequestInput {
  const title = input.title.trim();
  if (!title) throw new Error('An event needs a title.');
  if (title.length > MAX_TITLE) throw new Error(`Keep the title under ${MAX_TITLE} characters.`);

  const firstDay = localDay(input.start);
  if (!firstDay && DAY.test(input.start)) throw new Error(`"${input.start}" is not a date.`);
  let start: Date;
  let end: Date;
  if (firstDay) {
    const lastDay = input.end === undefined ? firstDay : localDay(input.end);
    if (!lastDay) throw new Error('For an all-day event, give end as the last day, YYYY-MM-DD.');
    if (lastDay < firstDay) throw new Error('The last day is before the first.');
    start = firstDay;
    end = addLocalDays(lastDay, 1);
    if ((end.getTime() - start.getTime()) / 86400000 > MAX_ALL_DAY_DAYS + 1) {
      throw new Error(`An all-day event can run at most ${MAX_ALL_DAY_DAYS} days.`);
    }
  } else {
    start = new Date(input.start);
    if (Number.isNaN(start.getTime())) {
      throw new Error(`"${input.start}" is not a date or time. Use YYYY-MM-DD for an all-day event, or YYYY-MM-DDTHH:MM.`);
    }
    if (input.end !== undefined && DAY.test(input.end)) {
      throw new Error('A timed event ends at a time: give end as YYYY-MM-DDTHH:MM.');
    }
    end = input.end === undefined ? new Date(start.getTime() + 60 * 60 * 1000) : new Date(input.end);
    if (Number.isNaN(end.getTime())) throw new Error(`"${input.end}" is not a time. Use YYYY-MM-DDTHH:MM.`);
    if (end <= start) throw new Error('The event has to end after it starts.');
    if (end.getTime() - start.getTime() > MAX_TIMED_SPAN_MS) {
      throw new Error('That event runs over a week. Check the end, or make it an all-day event.');
    }
  }
  if (requestEventIsOver({ allDay: !!firstDay, endAt: end.toISOString() }, now, dayResetTime)) {
    throw new Error('That event is already over.');
  }

  return {
    title,
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    allDay: !!firstDay,
    location: blankToNull(input.location),
    notes: blankToNull(input.notes),
  };
}

export interface SerializedCalendarRequest {
  id: string;
  title: string;
  /** YYYY-MM-DD for an all-day event, else an ISO instant. */
  start: string;
  /** For an all-day event, the last day (inclusive). */
  end: string;
  allDay: boolean;
  location?: string;
  notes?: string;
  status: CalendarRequest['status'];
  failureReason?: string;
  requestedAt: string;
  resolvedAt?: string;
  /** Present on a change: what it does to the event the request named in `changes` wrote. */
  change?: 'update' | 'delete';
  /** The request whose event this changes. */
  changes?: string;
  /** Present on a suggestion about a task rather than an event: what it would set up on it. */
  taskAction?: 'deadline_on_calendar' | 'alarm';
  taskId?: string;
  /** For an alarm: when it rings (ISO), and whether it repeats until the task is done. */
  alarmAt?: string;
  ring?: 'alarm' | 'persistent';
  /** Present on a suggestion for a new alarm of its own: when it rings, and the focus session it offers. */
  newAlarm?: { time: string; days: string[]; focusSession?: string };
}

export function serializeCalendarRequest(r: CalendarRequest): SerializedCalendarRequest {
  if (r.kind === 'new_alarm') {
    const alarm = r.payload?.alarm;
    return {
      id: r.id,
      title: r.title,
      start: '',
      end: '',
      allDay: false,
      status: r.status,
      ...(r.failureReason ? { failureReason: r.failureReason } : {}),
      requestedAt: r.createdAt,
      ...(r.resolvedAt ? { resolvedAt: r.resolvedAt } : {}),
      newAlarm: {
        time: `${String(alarm?.hour ?? 0).padStart(2, '0')}:${String(alarm?.minute ?? 0).padStart(2, '0')}`,
        days: (alarm?.repeatDays ?? []).map(d => WEEKDAYS[d]),
        ...(r.payload?.savedFocus ? { focusSession: r.payload.savedFocus.name } : {}),
      },
    };
  }
  if (r.kind === 'task_deadline' || r.kind === 'task_alarm') {
    return {
      id: r.id,
      title: r.title,
      start: '',
      end: '',
      allDay: false,
      status: r.status,
      ...(r.failureReason ? { failureReason: r.failureReason } : {}),
      requestedAt: r.createdAt,
      ...(r.resolvedAt ? { resolvedAt: r.resolvedAt } : {}),
      taskAction: r.kind === 'task_alarm' ? 'alarm' : 'deadline_on_calendar',
      ...(r.taskId ? { taskId: r.taskId } : {}),
      ...(r.payload?.alarmAt ? { alarmAt: r.payload.alarmAt } : {}),
      ...(r.payload?.ringKind ? { ring: r.payload.ringKind } : {}),
    };
  }
  if (r.action === 'update' || r.action === 'delete') {
    const c = r.changes ?? {};
    return {
      id: r.id,
      title: r.title,
      start: c.startAt ?? '',
      end: c.endAt ?? '',
      allDay: c.allDay ?? r.allDay,
      ...(c.location ? { location: c.location } : {}),
      ...(c.notes ? { notes: c.notes } : {}),
      status: r.status,
      ...(r.failureReason ? { failureReason: r.failureReason } : {}),
      requestedAt: r.createdAt,
      ...(r.resolvedAt ? { resolvedAt: r.resolvedAt } : {}),
      change: r.action,
      ...(r.targetRequestId ? { changes: r.targetRequestId } : {}),
    };
  }
  const start = new Date(r.startAt);
  const end = new Date(r.endAt);
  return {
    id: r.id,
    title: r.title,
    start: r.allDay ? dayKey(start) : r.startAt,
    end: r.allDay ? dayKey(addLocalDays(end, -1)) : r.endAt,
    allDay: r.allDay,
    ...(r.location ? { location: r.location } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
    status: r.status,
    ...(r.failureReason ? { failureReason: r.failureReason } : {}),
    requestedAt: r.createdAt,
    ...(r.resolvedAt ? { resolvedAt: r.resolvedAt } : {}),
  };
}

const PROPOSED_NOTE =
  'Not on the calendar, and not queued: the person has asked to approve these first, so it is a card in their Inbox until they tap Add to calendar (or Skip). Say it is waiting for their tap, not added. Check list_calendar_requests before telling them it landed, and cancel_calendar_request takes it back.';

const TASK_PROPOSED_NOTE =
  'A card in the person\'s Inbox, waiting for their tap. Nothing is changed on the task until they accept it, and it only takes effect on their phone, so say it is suggested, not set. Check list_calendar_requests for the outcome.';

const ALARM_PROPOSED_NOTE =
  'A card in the person\'s Inbox, waiting for their tap. The alarm and its focus session are made on their phone only when they accept, and it needs a phone that supports system alarms, so say it is suggested, not set. Check list_calendar_requests for the outcome.';

const PENDING_NOTE =
  'Queued, not on the calendar yet. The phone set to add these writes it the next time it syncs (when the app is opened, or in the background). Check list_calendar_requests for the outcome rather than saying it was added.';

const noteFor = (r: CalendarRequest) => (r.status === 'proposed' ? PROPOSED_NOTE : PENDING_NOTE);

export function requestCalendarEvent(replica: Replica, input: CalendarRequestToolInput) {
  const request = replica.requestCalendarEvent(parseCalendarRequest(input, new Date(), replica.settings().dayResetTime));
  return { request: serializeCalendarRequest(request), note: noteFor(request) };
}

export interface TaskActionToolInput {
  taskId: string;
  action: 'deadline_on_calendar' | 'alarm';
  /** For an alarm: YYYY-MM-DDTHH:MM in the person's time zone. */
  at?: string;
  /** For an alarm: `persistent` repeats every 5 minutes until the task is done. */
  ring?: 'alarm' | 'persistent';
}

/**
 * Suggest, never set, a device-side change on a task. The two actions are the
 * ones the phone applies when the person taps the Inbox card; neither is
 * writable through update_task, which is why they go this way.
 */
export function proposeTaskDeviceAction(replica: Replica, input: TaskActionToolInput, now = new Date()) {
  if (input.action === 'deadline_on_calendar') {
    if (input.at !== undefined || input.ring !== undefined) throw new Error('Putting a deadline on the calendar takes only the task.');
    const request = replica.proposeTaskAction({ kind: 'task_deadline', taskId: input.taskId });
    return { request: serializeCalendarRequest(request), note: TASK_PROPOSED_NOTE };
  }
  if (!input.at) throw new Error('An alarm needs at: YYYY-MM-DDTHH:MM in their time zone.');
  if (DAY.test(input.at)) throw new Error('An alarm rings at a time: give at as YYYY-MM-DDTHH:MM.');
  const at = new Date(input.at);
  if (Number.isNaN(at.getTime())) throw new Error(`"${input.at}" is not a time. Use YYYY-MM-DDTHH:MM.`);
  if (at <= now) throw new Error('That time has already passed.');
  const request = replica.proposeTaskAction({ kind: 'task_alarm', taskId: input.taskId, alarmAt: at.toISOString(), ringKind: input.ring ?? 'alarm' });
  return { request: serializeCalendarRequest(request), note: TASK_PROPOSED_NOTE };
}

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export interface AlarmToolInput {
  /** HH:MM, 24-hour, in their time zone. */
  time: string;
  /** Days it repeats on. Empty or absent rings once, the next time the clock reads that time. */
  days?: (typeof WEEKDAYS)[number][];
  label?: string;
  /** The saved focus session the alarm offers once it is turned off. Reused if they already have one by this name. */
  focusName?: string;
  /** What a new session draws tasks from. Default any task. */
  focusTasksFrom?: 'category' | 'project' | 'tag';
  /** A category name, a project's title or id, or a tag. Required with focusTasksFrom. */
  focusValue?: string;
  /** Time available for a new session, 15 to 480. Absent is no limit. */
  focusMinutes?: number;
}

const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/**
 * Suggest, never set, a new alarm that offers a saved focus session when it is
 * turned off. Alarms and saved sessions live only on the phone, so this is a
 * card for the person's tap, and the phone that is tapped makes both. A focus
 * session they already have under focusName is used as it is, and the rule
 * given here only makes a new one.
 */
export function proposeAlarm(replica: Replica, input: AlarmToolInput) {
  const m = CLOCK.exec(input.time.trim());
  if (!m) throw new Error(`"${input.time}" is not a time. Use HH:MM, 24-hour.`);
  const repeatDays = [...new Set((input.days ?? []).map(d => WEEKDAYS.indexOf(d)))].sort((a, b) => a - b);
  const label = (input.label ?? '').trim();
  let savedFocus: AlarmProposalInput['savedFocus'] = null;
  if (input.focusName !== undefined && input.focusName.trim() === '') throw new Error('focusName is empty. Name the focus session, or leave it out for a plain alarm.');
  if (input.focusName !== undefined) {
    savedFocus = { name: input.focusName.trim(), filter: { kind: 'all' }, windowMinutes: null };
    if (input.focusTasksFrom) {
      const value = (input.focusValue ?? '').trim();
      if (!value) throw new Error(`focusTasksFrom ${input.focusTasksFrom} needs focusValue: a ${input.focusTasksFrom === 'project' ? 'project title or id' : input.focusTasksFrom === 'category' ? 'category name' : 'tag'}.`);
      savedFocus.filter = { kind: input.focusTasksFrom, value: resolveFocusValue(replica, input.focusTasksFrom, value) };
    } else if (input.focusValue !== undefined) {
      throw new Error('focusValue needs focusTasksFrom: category, project or tag.');
    }
    if (input.focusMinutes !== undefined) {
      if (!Number.isFinite(input.focusMinutes) || input.focusMinutes < 15 || input.focusMinutes > 480) throw new Error('focusMinutes is 15 to 480, or leave it out for no limit.');
      savedFocus.windowMinutes = Math.round(input.focusMinutes);
    }
  } else if (input.focusTasksFrom || input.focusValue !== undefined || input.focusMinutes !== undefined) {
    throw new Error('The focus fields need focusName. Name the session, or leave them out.');
  }
  const request = replica.proposeAlarm({ label, hour: Number(m[1]), minute: Number(m[2]), repeatDays, savedFocus });
  return { request: serializeCalendarRequest(request), note: ALARM_PROPOSED_NOTE };
}

/** The value a saved session's filter stores: a category or tag as named, a project by its id. */
function resolveFocusValue(replica: Replica, kind: 'category' | 'project' | 'tag', value: string): string {
  const same = (a: string) => a.trim().toLowerCase() === value.toLowerCase();
  if (kind === 'project') {
    const project = replica.projects().find(p => p.id === value || same(p.title));
    if (!project) throw new Error(`No project "${value}". list_projects gives their names and ids.`);
    return project.id;
  }
  if (kind === 'category') {
    const category = replica.categories().find(c => same(c.name));
    if (!category) throw new Error(`No category "${value}". get_overview lists their categories.`);
    return category.name;
  }
  const tag = replica.tagRegistry().find(same);
  if (!tag) throw new Error(`No tag "${value}". get_overview lists their tags.`);
  return tag;
}

export function listCalendarRequests(replica: Replica, input: { status?: CalendarRequest['status'] }) {
  const requests = replica.calendarRequests()
    .filter(r => !input.status || r.status === input.status)
    .reverse()
    .map(serializeCalendarRequest);
  return {
    deviceSetToAddThem: replica.settings().calendarRequestsOn,
    requests,
    ...(requests.length === 0 ? { note: 'Answered requests are kept for 30 days.' } : {}),
  };
}

export function cancelCalendarRequest(replica: Replica, input: { id: string }) {
  return { cancelled: serializeCalendarRequest(replica.cancelCalendarRequest(input.id)) };
}

export interface CalendarChangeInput {
  /** The request that added the event (list_calendar_requests). */
  requestId: string;
  delete?: boolean;
  title?: string;
  start?: string;
  end?: string;
  location?: string | null;
  notes?: string | null;
}

/** The last day of an all-day event moved to `start`, which covers as many days as it did. */
function lastDayFrom(start: string, event: CalendarRequest): string | undefined {
  const first = localDay(start);
  // Rounded, since a clock change in between makes the hours uneven.
  const days = Math.round((new Date(event.endAt).getTime() - new Date(event.startAt).getTime()) / 86400000);
  return first ? dayKey(addLocalDays(first, Math.max(1, days) - 1)) : undefined;
}

/**
 * Ask the phone to change or remove an event an earlier request added. New
 * times are checked the way a new request's are, against the event as the
 * changes so far leave it, so a moved start keeps the length the event had.
 */
export function changeCalendarEvent(replica: Replica, input: CalendarChangeInput) {
  const target = replica.calendarRequests().find(r => r.id === input.requestId);
  if (!target) throw new Error(`No calendar request with id ${input.requestId}. list_calendar_requests lists them.`);
  const { requestId, delete: del, ...fields } = input;
  if (del) {
    if (Object.keys(fields).length > 0) throw new Error('A delete takes nothing else.');
    const request = replica.requestCalendarChange(requestId, { delete: true });
    return { request: serializeCalendarRequest(request), note: noteFor(request) };
  }
  if (Object.keys(fields).length === 0) throw new Error('Nothing to change: give title, start, end, location or notes, or delete: true.');
  // As the changes since have left it, so a title change after a move doesn't
  // put a later "start 30 min later" back on the first day.
  const now = requestAsChanged(target, replica.calendarRequests());
  const was = serializeCalendarRequest(now);
  let startAt: string | undefined;
  let endAt: string | undefined;
  let allDay: boolean | undefined;
  if (fields.start !== undefined || fields.end !== undefined) {
    // A new start with no end keeps the event's length.
    const length = new Date(now.endAt).getTime() - new Date(now.startAt).getTime();
    const start = fields.start ?? was.start;
    const end = fields.end ?? (
      fields.start === undefined ? was.end
        : !DAY.test(start) ? new Date(new Date(start).getTime() + length).toISOString()
          : now.allDay ? lastDayFrom(start, now) : undefined
    );
    const parsed = parseCalendarRequest(
      { title: fields.title ?? now.title, start, ...(end !== undefined ? { end } : {}) },
      new Date(),
      replica.settings().dayResetTime,
    );
    startAt = parsed.startAt;
    endAt = parsed.endAt;
    allDay = parsed.allDay;
  }
  const title = fields.title?.trim();
  if (fields.title !== undefined && !title) throw new Error('An event needs a title.');
  const changes = {
    ...(title ? { title } : {}),
    ...(startAt !== undefined ? { startAt, endAt, allDay } : {}),
    ...(fields.location !== undefined ? { location: blankToNull(fields.location) } : {}),
    ...(fields.notes !== undefined ? { notes: blankToNull(fields.notes) } : {}),
  };
  const request = replica.requestCalendarChange(requestId, { changes });
  return { request: serializeCalendarRequest(request), note: noteFor(request) };
}
