jest.mock('../store/useSettingsStore', () => ({ useSettingsStore: { getState: () => ({ use24HourTime: false, dayResetTime: '04:00' }) } }));
import { eventMatches, matchRanges, searchCalendarEvents } from '../utils/calendarSearch';
import type { BusyEvent } from '../utils/calendarBusy';

const ev = (id: string, title: string, start: string, end: string, location: string | null = null): BusyEvent => ({
  id, title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: false,
  calendarId: 'c', location, status: 'confirmed', availability: 'busy',
});
const now = new Date('2026-11-11T12:00');
const events = [
  ev('a', 'Provider Expert Call', '2026-11-05T12:30', '2026-11-05T13:00'),
  ev('b', 'Provider Expert Call', '2026-11-12T12:30', '2026-11-12T13:00'),
  ev('c', 'Dentist', '2026-11-12T09:00', '2026-11-12T10:00', 'Provider Street'),
  ev('d', 'Running now', '2026-11-11T11:00', '2026-11-11T13:00'),
];

describe('eventMatches', () => {
  it('needs every word in the title or location', () => {
    expect(eventMatches(events[0], 'expert prov')).toBe(true);
    expect(eventMatches(events[0], 'expert dentist')).toBe(false);
    expect(eventMatches(events[2], 'street')).toBe(true);
  });
  it('matches nothing for a blank query', () => {
    expect(eventMatches(events[0], '  ')).toBe(false);
  });
});

describe('matchRanges', () => {
  it('merges overlapping words', () => {
    expect(matchRanges('Provider Call', 'prov provi call')).toEqual([[0, 5], [9, 13]]);
  });
});

describe('searchCalendarEvents', () => {
  const none = () => false;
  it('upcoming is soonest first and includes an event still running', () => {
    const days = searchCalendarEvents(events, 'provider', 'upcoming', now, none);
    expect(days.map(d => d.events.map(e => e.id))).toEqual([['c', 'b']]);
    expect(searchCalendarEvents(events, 'running', 'upcoming', now, none)[0].events[0].id).toBe('d');
  });
  it('past is most recent first and groups by day', () => {
    expect(searchCalendarEvents(events, 'provider', 'past', now, none).map(d => d.events[0].id)).toEqual(['a']);
  });
  it('all keeps both sides and skips hidden events', () => {
    expect(searchCalendarEvents(events, 'expert', 'all', now, none).flatMap(d => d.events.map(e => e.id))).toEqual(['a', 'b']);
    expect(searchCalendarEvents(events, 'expert', 'all', now, e => e.id === 'a').flatMap(d => d.events.map(e => e.id))).toEqual(['b']);
  });
});
