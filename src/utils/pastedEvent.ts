import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { differenceInMinutes } from 'date-fns/differenceInMinutes';
import type { ExtractedCalendarEvent } from '../services/aiSuggestions';
import { eventImportQuickSeed } from './calendarEventImport';
import { hasWrittenDate } from './eventTextParse';

/**
 * What a block of text pasted into a new event's line does to the card. A
 * labeled listing is read on the phone (`readLabeledEvent`); this is the rest:
 * whether an unlabeled one goes to Claude, and what comes of the answer.
 */

/** Shorter than this is a line quick add reads itself ("lunch with Sam jan 8 12p"). */
const EVENT_BLOCK_MIN_CHARS = 40;

/** Whether a paste with no labels is worth sending to Claude: more than a line, with a date written in it. */
export function looksLikeEventBlock(text: string): boolean {
  return text.trim().length >= EVENT_BLOCK_MIN_CHARS && hasWrittenDate(text);
}

export interface PastedEventFill {
  title: string;
  start: Date;
  allDay: boolean;
  /** Null unless the text stated an end, so the card keeps its usual length. */
  durationMinutes: number | null;
  allDayDays: number;
  location: string | null;
  notes: string | null;
}

/** The card's fields for a read event, or null when it has no date to go on. */
export function pastedEventFill(event: ExtractedCalendarEvent): PastedEventFill | null {
  const seed = eventImportQuickSeed(event);
  if (!seed?.start) return null;
  const allDay = seed.allDay === true;
  return {
    title: seed.title ?? '',
    start: seed.start,
    allDay,
    durationMinutes: !allDay && event.endTime && seed.end ? differenceInMinutes(seed.end, seed.start) : null,
    allDayDays: allDay && seed.end ? Math.max(1, differenceInCalendarDays(seed.end, seed.start)) : 1,
    location: seed.location ?? null,
    notes: seed.notes ?? null,
  };
}

export type PastedReadOutcome =
  | { fill: PastedEventFill; note: string | null }
  | { fill: null; message: string };

/**
 * What Claude's answer amounts to. The card holds one event, so a text with
 * several fills the first one that has a date and says how many there were.
 */
export function pastedReadOutcome(events: ExtractedCalendarEvent[]): PastedReadOutcome {
  if (events.length === 0) return { fill: null, message: 'No event found in that text.' };
  const fill = events.map(pastedEventFill).find((f): f is PastedEventFill => f !== null);
  if (!fill) return { fill: null, message: 'No date found in that text.' };
  return {
    fill,
    note: events.length > 1 ? `The text had ${events.length} events. This is the first one.` : null,
  };
}
