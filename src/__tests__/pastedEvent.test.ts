import { looksLikeEventBlock, pastedEventFill, pastedReadOutcome } from '../utils/pastedEvent';
import type { ExtractedCalendarEvent } from '../services/aiSuggestions';

const event = (fields: Partial<ExtractedCalendarEvent> = {}): ExtractedCalendarEvent => ({
  title: 'Dinner at Marigold',
  date: '2027-01-08',
  time: '19:30',
  location: '12 Elm Park West, Springfield',
  notes: 'Party of 4',
  ...fields,
});

describe('looksLikeEventBlock', () => {
  it('takes a confirmation with a written date', () => {
    expect(looksLikeEventBlock('Your table at Marigold, Friday Jan 8 at 7:30 PM. Party of 4.')).toBe(true);
  });

  it('leaves a short line to quick add', () => {
    expect(looksLikeEventBlock('lunch with Sam jan 8 12p')).toBe(false);
  });

  it('leaves a long text with no written date', () => {
    expect(looksLikeEventBlock('remember to ask Sam about the thing we talked about on Friday')).toBe(false);
  });
});

describe('pastedEventFill', () => {
  it('keeps the usual length when no end is stated', () => {
    expect(pastedEventFill(event())).toEqual({
      title: 'Dinner at Marigold',
      start: new Date(2027, 0, 8, 19, 30),
      allDay: false,
      durationMinutes: null,
      allDayDays: 1,
      location: '12 Elm Park West, Springfield',
      notes: 'Party of 4',
    });
  });

  it('takes a stated end as the length', () => {
    expect(pastedEventFill(event({ endTime: '21:00' }))?.durationMinutes).toBe(90);
  });

  it('counts the days of an all-day stay', () => {
    const fill = pastedEventFill(event({ time: null, endDate: '2027-01-10' }));
    expect(fill).toMatchObject({ allDay: true, allDayDays: 3, durationMinutes: null });
  });

  it('is null with no date', () => {
    expect(pastedEventFill(event({ date: null }))).toBeNull();
  });
});

describe('pastedReadOutcome', () => {
  it('fills one event with nothing to add', () => {
    expect(pastedReadOutcome([event()])).toMatchObject({ fill: { title: 'Dinner at Marigold' }, note: null });
  });

  it('fills the first dated event and says how many there were', () => {
    const outcome = pastedReadOutcome([event({ title: 'Undated', date: null }), event({ title: 'Flight' })]);
    expect(outcome).toMatchObject({ fill: { title: 'Flight' }, note: 'The text had 2 events. This is the first one.' });
  });

  it('says so when there is no event, or none with a date', () => {
    expect(pastedReadOutcome([])).toEqual({ fill: null, message: 'No event found in that text.' });
    expect(pastedReadOutcome([event({ date: null })])).toEqual({ fill: null, message: 'No date found in that text.' });
  });
});
