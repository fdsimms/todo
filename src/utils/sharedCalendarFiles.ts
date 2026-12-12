import { Alert } from 'react-native';
import type { ExtractedCalendarEvent } from '../services/aiSuggestions';
import { useSharedEventStore } from '../store/useSharedEventStore';
import { isDemoModeActive } from './demoState';
import { looksLikeIcs, parseIcs } from './icsParse';
import { widgetBridge } from './widgetBridge';

/**
 * The app's side of a calendar (`.ics`) file coming in from outside: opened in
 * dundundun from a browser's download or Files ("Open in…"), or saved by the
 * share extension (`SharedCalendarQueue.swift`). Both end in the same place: the
 * events go to `useSharedEventStore`, and Today opens each in the event card.
 *
 * Nothing is written here. The card is the review step, and saving it is the
 * only thing that reaches the calendar, so a file shared in by mistake costs a
 * Cancel.
 */

/** Whether `url` is a calendar file the system handed to the app (a `file://` link ending in `.ics`). */
export function isCalendarFileUrl(url: string): boolean {
  return /^file:\/\/[^?#]*\.ics(?:[?#].*)?$/i.test(url);
}

/** The events in calendar-file text, or none when the text isn't a calendar. */
export function eventsFromCalendarText(text: string): ExtractedCalendarEvent[] {
  return looksLikeIcs(text) ? parseIcs(text) : [];
}

/**
 * Reads the file at `url` and queues its events for Today. Resolves to how many
 * it queued; zero for an unreadable or empty file, which the caller says
 * aloud rather than opening nothing.
 */
export async function queueCalendarFileUrl(url: string): Promise<number> {
  if (isDemoModeActive()) return 0;
  try {
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    const events = eventsFromCalendarText(await new File(url).text());
    useSharedEventStore.getState().add(events);
    return events.length;
  } catch {
    return 0;
  }
}

/**
 * Reads and clears the files the share extension saved, and queues their events.
 * A no-op in demo mode and on a build without the native function, both of which
 * `widgetBridge()` already answers with null.
 */
export async function drainSharedCalendarFiles(): Promise<number> {
  const bridge = widgetBridge();
  if (!bridge?.drainSharedCalendarFiles) return 0;
  try {
    const events = (await bridge.drainSharedCalendarFiles()).flatMap(eventsFromCalendarText);
    useSharedEventStore.getState().add(events);
    return events.length;
  } catch {
    return 0;
  }
}

/**
 * A calendar file the person opened in the app: queues its events and lands on
 * Today, or says so when there was nothing in it to add.
 */
export async function openCalendarFileUrl(url: string, landOnToday: () => void): Promise<void> {
  if (isDemoModeActive()) {
    landOnToday();
    return;
  }
  if ((await queueCalendarFileUrl(url)) > 0) {
    landOnToday();
    return;
  }
  Alert.alert(
    'Couldn’t read that calendar file',
    'It has no events with a date. Add the event from the site again, or enter it by hand.',
  );
}
