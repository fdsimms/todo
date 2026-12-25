import {
  requestEventIsOver,
  changeRequestProblem,
  eventFieldsForChange,
  requestAsChanged,
  CALENDAR_REQUEST_RETENTION_DAYS,
  eventFieldsForRequest,
  isCalendarRequestWriter,
  planCalendarRequestDrain,
} from '../utils/calendarRequests';
import type { CalendarRequest } from '../types';

const NOW = new Date(2026, 9, 5, 12);

function request(over: Partial<CalendarRequest> = {}): CalendarRequest {
  return {
    id: 'r1',
    title: 'Dentist',
    startAt: new Date(2026, 9, 8, 15).toISOString(),
    endAt: new Date(2026, 9, 8, 16).toISOString(),
    allDay: false,
    location: null,
    notes: null,
    status: 'pending',
    failureReason: null,
    eventExternalId: null,
    resolvedAt: null,
    createdAt: new Date(2026, 9, 5, 9).toISOString(),
    ...over,
  };
}

describe('isCalendarRequestWriter', () => {
  it('is this device only when the synced writer names it', () => {
    expect(isCalendarRequestWriter('me', 'me')).toBe(true);
    expect(isCalendarRequestWriter('other', 'me')).toBe(false);
  });

  it('is nobody when nobody is set', () => {
    expect(isCalendarRequestWriter(null, 'me')).toBe(false);
    expect(isCalendarRequestWriter('', '')).toBe(false);
  });
});

describe('planCalendarRequestDrain', () => {
  it('writes a pending request that is still ahead', () => {
    const plan = planCalendarRequestDrain([request()], NOW);
    expect(plan.write.map(r => r.id)).toEqual(['r1']);
    expect(plan.expire).toEqual([]);
  });

  it('writes one that has started but not ended', () => {
    const r = request({ startAt: new Date(2026, 9, 5, 11).toISOString(), endAt: new Date(2026, 9, 5, 13).toISOString() });
    expect(planCalendarRequestDrain([r], NOW).write).toHaveLength(1);
  });

  it('expires a pending request that is already over instead of writing it into the past', () => {
    const r = request({ endAt: new Date(2026, 9, 5, 12).toISOString() });
    const plan = planCalendarRequestDrain([r], NOW);
    expect(plan.write).toEqual([]);
    expect(plan.expire.map(x => x.id)).toEqual(['r1']);
  });

  it('expires a request whose end cannot be read', () => {
    expect(planCalendarRequestDrain([request({ endAt: 'nonsense' })], NOW).expire).toHaveLength(1);
  });

  it('leaves answered requests alone until the retention window passes', () => {
    const day = 24 * 60 * 60 * 1000;
    const recent = request({ id: 'recent', status: 'written', resolvedAt: new Date(NOW.getTime() - day).toISOString() });
    const old = request({
      id: 'old',
      status: 'failed',
      resolvedAt: new Date(NOW.getTime() - (CALENDAR_REQUEST_RETENTION_DAYS + 1) * day).toISOString(),
    });
    const plan = planCalendarRequestDrain([recent, old], NOW);
    expect(plan.write).toEqual([]);
    expect(plan.expire).toEqual([]);
    expect(plan.purge).toEqual(['old']);
  });

  it('never purges a pending request, however old', () => {
    const r = request({ createdAt: new Date(2025, 0, 1).toISOString(), endAt: new Date(2027, 0, 1).toISOString() });
    expect(planCalendarRequestDrain([r], NOW).purge).toEqual([]);
  });
});

describe('eventFieldsForRequest', () => {
  it('writes exactly what was asked, into the chosen calendar', () => {
    const fields = eventFieldsForRequest(request({ location: 'Main St', notes: 'Bring forms', allDay: false }), 'cal-1');
    expect(fields).toEqual({
      title: 'Dentist',
      start: new Date(2026, 9, 8, 15),
      end: new Date(2026, 9, 8, 16),
      allDay: false,
      location: 'Main St',
      notes: 'Bring forms',
      calendarId: 'cal-1',
    });
  });

  it('leaves out an empty location and notes', () => {
    const fields = eventFieldsForRequest(request(), null);
    expect(fields).not.toHaveProperty('location');
    expect(fields).not.toHaveProperty('notes');
    expect(fields.calendarId).toBeNull();
  });
});

describe('a change to an event an earlier request wrote', () => {
  const written = request({ id: 'r1', status: 'written', eventExternalId: 'ext-1', title: 'Dentist' });

  it('is planned as a change, not expired, despite the epoch dates an older build expires it by', () => {
    const change = request({ id: 'c1', action: 'delete', targetRequestId: 'r1', startAt: new Date(0).toISOString(), endAt: new Date(0).toISOString() });
    const plan = planCalendarRequestDrain([written, change], new Date());
    expect(plan.change.map(r => r.id)).toEqual(['c1']);
    expect(plan.expire).toEqual([]);
  });

  it('needs a target that wrote its event and kept the server id', () => {
    const change = request({ action: 'update', targetRequestId: 'r1', changes: { title: 'Dentist (moved)' } });
    expect(changeRequestProblem(change, written)).toBeNull();
    expect(changeRequestProblem(change, null)).toMatch(/never written/);
    expect(changeRequestProblem(change, { ...written, status: 'pending' })).toMatch(/never written/);
    expect(changeRequestProblem({ ...change, changes: null }, written)).toMatch(/nothing to change/);
  });

  // Laid over the request that made the event, a title change put an event the
  // person had moved back where it started and cleared its place and alerts.
  it('lays only what it names over the event as it is now', () => {
    const event = {
      title: 'Dentist', start: new Date(2026, 9, 7, 15), end: new Date(2026, 9, 7, 16), allDay: false,
      location: '12 High St', notes: 'Bring the form', url: null, alertOffset: -60, alarms: [{ relativeOffset: -60 }],
      availability: 'free' as const, calendarId: 'cal-home', recurring: false, editable: true,
    };
    const fields = eventFieldsForChange(event, { title: 'Dentist (moved)' });
    expect(fields).toEqual({
      title: 'Dentist (moved)', start: event.start, end: event.end, allDay: false,
      location: '12 High St', availability: 'free', calendarId: 'cal-home',
    });
    // Cleared, not skipped, when the change says so.
    expect(eventFieldsForChange(event, { location: null, notes: null })).toMatchObject({ location: '', notes: '' });
  });

  it('counts the changes asked for since, oldest first, and not the ones that failed', () => {
    const at = (h: number) => new Date(2026, 9, 6, h).toISOString();
    const change = (id: string, minute: number, over: Partial<CalendarRequest>) => request({
      id, action: 'update', targetRequestId: 'r1', status: 'written', createdAt: new Date(2026, 9, 1, 9, minute).toISOString(), ...over,
    });
    const now = requestAsChanged(written, [
      change('c3', 3, { changes: { title: 'Never happened' }, status: 'failed' }),
      change('c2', 2, { changes: { startAt: at(14), endAt: at(15), allDay: false }, status: 'pending' }),
      change('c1', 1, { changes: { title: 'Dentist (moved)', startAt: at(9), endAt: at(10), allDay: false } }),
      change('cx', 4, { changes: { title: 'Another event' }, targetRequestId: 'r2' }),
    ]);
    expect(now).toMatchObject({ id: 'r1', title: 'Dentist (moved)', startAt: at(14), endAt: at(15) });
  });
});

// Read on the clock, an all-day event for the person's today ended at calendar
// midnight, so between midnight and their reset it was over before it started.
describe('requestEventIsOver', () => {
  const allDay = (day: Date) => ({
    allDay: true,
    endAt: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).toISOString(),
  });
  const nov1 = new Date(2026, 10, 1);
  const at130 = new Date(2026, 10, 2, 1, 30);

  it('keeps an all-day event for the logical today alive until the day resets', () => {
    expect(requestEventIsOver(allDay(nov1), at130, '04:00')).toBe(false);
    expect(requestEventIsOver(allDay(nov1), new Date(2026, 10, 2, 4, 30), '04:00')).toBe(true);
    // With the reset at midnight it ends with the day, as it always did.
    expect(requestEventIsOver(allDay(nov1), at130)).toBe(true);
  });

  it('judges a timed event on the clock, whatever the reset', () => {
    const timed = { allDay: false, endAt: new Date(2026, 10, 2, 1, 0).toISOString() };
    expect(requestEventIsOver(timed, at130, '04:00')).toBe(true);
  });

  it('writes a pending all-day request for the logical today rather than expiring it', () => {
    const r = request({ status: 'pending', allDay: true, startAt: nov1.toISOString(), endAt: allDay(nov1).endAt });
    expect(planCalendarRequestDrain([r], at130, '04:00').write).toHaveLength(1);
  });
});
