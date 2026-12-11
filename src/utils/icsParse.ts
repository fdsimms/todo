import type { ExtractedCalendarEvent } from '../services/aiSuggestions';

/**
 * Reads the events out of an iCalendar (`.ics`) file, which is what a
 * wedding site's or a ticket's "Add to calendar" button hands over.
 *
 * Pure, and it reads only what `ExtractedCalendarEvent` can carry: a title,
 * when it starts and ends, a place and a note. The result goes through the same
 * `eventImportQuickSeed` as an event read off a screenshot, so it is reviewed in
 * the app's own event card before anything reaches the calendar.
 *
 * **A time is converted to this phone's clock, not copied.** A `…Z` time is UTC,
 * and one with a `TZID` is wall-clock time in that zone. Both are turned into
 * the instant they name and then read back in local time, so a 4 PM Eastern
 * wedding opened on a phone set to Pacific shows 1 PM, which is what the
 * calendar will show too. A `TZID` the runtime doesn't know is read as local
 * time rather than refused. A time with neither (floating) is local by
 * definition.
 *
 * **Not read: repeats.** A repeating event comes through as its first
 * occurrence only. A cancelled event (`STATUS:CANCELLED`) is skipped.
 */

/** Joins a folded line (a CRLF followed by a space or tab continues the one above). */
function unfold(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += raw.slice(1);
    } else {
      out.push(raw);
    }
  }
  return out;
}

/** Undoes iCalendar's text escapes (`\n`, `\,`, `\;`, `\\`). */
function unescapeText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

interface Property {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** `DTSTART;TZID=America/New_York:20261212T160000` → name, params and value. */
function parseLine(line: string): Property | null {
  const colon = findValueColon(line);
  if (colon < 0) return null;
  const [name, ...rawParams] = line.slice(0, colon).split(';');
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

/** The colon that ends the name and parameters, skipping one inside a quoted parameter value. */
function findValueColon(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) return i;
  }
  return -1;
}

interface Stamp {
  /** Local calendar fields for the instant, or the date alone for an all-day value. */
  date: string;
  time: string | null;
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

function localStamp(d: Date): Stamp {
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

/** The instant a wall-clock time in `tzid` names, or null when the runtime doesn't know the zone. */
function instantInZone(
  y: number, mo: number, d: number, h: number, mi: number, tzid: string,
): Date | null {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tzid, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    });
    const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi);
    // What the zone's wall clock reads at that UTC instant tells its offset; one
    // correction pass settles it except across the hour a clock change skips.
    const offsetAt = (utcMs: number): number => {
      const parts: Record<string, number> = {};
      for (const p of fmt.formatToParts(new Date(utcMs))) {
        if (p.type !== 'literal') parts[p.type] = Number(p.value);
      }
      return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - utcMs;
    };
    const first = wallAsUtc - offsetAt(wallAsUtc);
    return new Date(wallAsUtc - offsetAt(first));
  } catch {
    return null;
  }
}

/** A `DTSTART`/`DTEND` value as local fields, or null when it isn't a date. */
function readStamp(prop: Property): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(prop.value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (m[4] === undefined || prop.params.VALUE === 'DATE') {
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: null };
  }
  const [h, mi] = [Number(m[4]), Number(m[5])];
  if (m[7]) return localStamp(new Date(Date.UTC(y, mo - 1, d, h, mi)));
  const tzid = prop.params.TZID;
  const zoned = tzid ? instantInZone(y, mo, d, h, mi, tzid) : null;
  return localStamp(zoned ?? new Date(y, mo - 1, d, h, mi));
}

/** The day before a `YYYY-MM-DD` key (an all-day end is exclusive in the file). */
function dayBefore(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const prev = new Date(y, m - 1, d - 1);
  return `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-${pad(prev.getDate())}`;
}

/** Every event in the file, in file order. Empty when the text isn't a calendar. */
export function parseIcs(text: string): ExtractedCalendarEvent[] {
  const events: ExtractedCalendarEvent[] = [];
  let current: Property[] | null = null;
  for (const line of unfold(text)) {
    const upper = line.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') { current = []; continue; }
    if (upper === 'END:VEVENT') {
      const event = current ? eventFrom(current) : null;
      if (event) events.push(event);
      current = null;
      continue;
    }
    if (!current) continue;
    const prop = parseLine(line);
    if (prop) current.push(prop);
  }
  return events;
}

function eventFrom(props: Property[]): ExtractedCalendarEvent | null {
  const get = (name: string) => props.find(p => p.name === name);
  if (get('STATUS')?.value.trim().toUpperCase() === 'CANCELLED') return null;
  const startProp = get('DTSTART');
  const start = startProp ? readStamp(startProp) : null;
  if (!start) return null;
  const endProp = get('DTEND');
  const end = endProp ? readStamp(endProp) : null;

  const allDay = start.time === null;
  let endDate: string | null = null;
  let endTime: string | null = null;
  if (end) {
    if (allDay) {
      // The file's all-day end is the morning after the last day.
      const last = end.time === null ? dayBefore(end.date) : end.date;
      endDate = last > start.date ? last : null;
    } else if (end.time !== null) {
      endDate = end.date !== start.date ? end.date : null;
      endTime = end.time;
    }
  }

  const title = unescapeText(get('SUMMARY')?.value ?? '').trim();
  const location = unescapeText(get('LOCATION')?.value ?? '').trim();
  const description = unescapeText(get('DESCRIPTION')?.value ?? '').trim();
  const url = (get('URL')?.value ?? '').trim();
  const notes = [description, url && !description.includes(url) ? url : ''].filter(Boolean).join('\n');

  return {
    title: title || 'Event',
    date: start.date,
    time: start.time,
    location,
    notes,
    endDate,
    endTime,
  };
}

/** Whether `text` looks like a calendar file, for a caller deciding if a share is one. */
export function looksLikeIcs(text: string): boolean {
  return /^\s*BEGIN:VCALENDAR/i.test(text);
}
