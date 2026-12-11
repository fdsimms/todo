import { parseIcs, looksLikeIcs } from '../utils/icsParse';
import { eventImportCreateFields } from '../utils/calendarEventImport';

const wrap = (body: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\n${body}\r\nEND:VCALENDAR\r\n`;

describe('parseIcs', () => {
  it('reads a TZID event as the same wall-clock time when this zone is that zone', () => {
    const [e] = parseIcs(wrap([
      'BEGIN:VEVENT',
      'SUMMARY:Ceremony\\, Cocktail Hour\\, and Reception',
      'DTSTART;TZID=America/New_York:20261212T160000',
      'DTEND;TZID=America/New_York:20261212T210000',
      'LOCATION:The Wintergarden\\, 1 Bausch and Lomb Pl\\, Rochester\\, NY 14604',
      'END:VEVENT',
    ].join('\r\n')));
    expect(e.title).toBe('Ceremony, Cocktail Hour, and Reception');
    expect(e.location).toBe('The Wintergarden, 1 Bausch and Lomb Pl, Rochester, NY 14604');
    // Converted to the test machine's zone: compare against the instant, not a literal.
    const expectedStart = new Date(Date.UTC(2026, 11, 12, 21, 0));
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(e.date).toBe(`${expectedStart.getFullYear()}-${pad(expectedStart.getMonth() + 1)}-${pad(expectedStart.getDate())}`);
    expect(e.time).toBe(`${pad(expectedStart.getHours())}:${pad(expectedStart.getMinutes())}`);
    const expectedEnd = new Date(Date.UTC(2026, 11, 13, 2, 0));
    expect(e.endTime).toBe(`${pad(expectedEnd.getHours())}:${pad(expectedEnd.getMinutes())}`);
  });

  it('converts a UTC time to local fields', () => {
    const [e] = parseIcs(wrap('BEGIN:VEVENT\r\nSUMMARY:X\r\nDTSTART:20261212T210000Z\r\nEND:VEVENT'));
    const d = new Date(Date.UTC(2026, 11, 12, 21, 0));
    expect(e.time).toBe(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  });

  it('reads a floating time as local', () => {
    const [e] = parseIcs(wrap('BEGIN:VEVENT\r\nSUMMARY:X\r\nDTSTART:20261212T160000\r\nDTEND:20261212T210000\r\nEND:VEVENT'));
    expect([e.date, e.time, e.endDate, e.endTime]).toEqual(['2026-12-12', '16:00', null, '21:00']);
  });

  it('treats a date-only start as all day and makes the exclusive end inclusive', () => {
    const [one] = parseIcs(wrap('BEGIN:VEVENT\r\nSUMMARY:Birthday\r\nDTSTART;VALUE=DATE:20261212\r\nDTEND;VALUE=DATE:20261213\r\nEND:VEVENT'));
    expect([one.date, one.time, one.endDate]).toEqual(['2026-12-12', null, null]);
    const [trip] = parseIcs(wrap('BEGIN:VEVENT\r\nSUMMARY:Trip\r\nDTSTART;VALUE=DATE:20261230\r\nDTEND;VALUE=DATE:20270103\r\nEND:VEVENT'));
    expect(trip.endDate).toBe('2027-01-02');
  });

  it('unfolds long lines and unescapes notes', () => {
    const [e] = parseIcs(wrap([
      'BEGIN:VEVENT', 'SUMMARY:Dinner', 'DTSTART:20261212T160000',
      'DESCRIPTION:Bring a gift\\nRSVP by Dec 1 for the long',
      ' folded part', 'URL:https://example.com/rsvp', 'END:VEVENT',
    ].join('\r\n')));
    expect(e.notes).toBe('Bring a gift\nRSVP by Dec 1 for the longfolded part\nhttps://example.com/rsvp');
  });

  it('reads several events, skips cancelled and dateless ones, and ignores non-calendars', () => {
    const events = parseIcs(wrap([
      'BEGIN:VEVENT', 'SUMMARY:A', 'DTSTART:20261212T100000', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:B', 'DTSTART:20261213T100000', 'STATUS:CANCELLED', 'END:VEVENT',
      'BEGIN:VEVENT', 'SUMMARY:C', 'END:VEVENT',
      'BEGIN:VEVENT', 'DTSTART:20261214T100000', 'END:VEVENT',
    ].join('\r\n')));
    expect(events.map(e => e.title)).toEqual(['A', 'Event']);
    expect(parseIcs('not a calendar')).toEqual([]);
    expect(looksLikeIcs(wrap(''))).toBe(true);
    expect(looksLikeIcs('hello')).toBe(false);
  });

  it('falls back to local time for a TZID the runtime does not know', () => {
    const [e] = parseIcs(wrap('BEGIN:VEVENT\r\nSUMMARY:X\r\nDTSTART;TZID=Not/AZone:20261212T160000\r\nEND:VEVENT'));
    expect([e.date, e.time]).toEqual(['2026-12-12', '16:00']);
  });
});

describe('eventImportCreateFields with a stated end', () => {
  const base = { title: 'T', location: '', notes: '' };
  it('uses the stated end instead of the one-hour default', () => {
    const f = eventImportCreateFields({ ...base, date: '2026-12-12', time: '16:00', endTime: '21:00' })!;
    expect(f.end).toEqual(new Date(2026, 11, 12, 21, 0));
  });
  it('spans a multi-day timed event', () => {
    const f = eventImportCreateFields({ ...base, date: '2026-12-12', time: '16:00', endDate: '2026-12-13', endTime: '01:00' })!;
    expect(f.end).toEqual(new Date(2026, 11, 13, 1, 0));
  });
  it('covers the whole last day of a multi-day all-day event', () => {
    const f = eventImportCreateFields({ ...base, date: '2026-12-30', time: null, endDate: '2027-01-02' })!;
    expect(f.end).toEqual(new Date(2027, 0, 3));
  });
  it('ignores an end that is not after the start', () => {
    const f = eventImportCreateFields({ ...base, date: '2026-12-12', time: '16:00', endTime: '15:00' })!;
    expect(f.end).toEqual(new Date(2026, 11, 12, 17, 0));
  });
});
