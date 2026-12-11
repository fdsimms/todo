import { create } from 'zustand';
import type { ExtractedCalendarEvent } from '../services/aiSuggestions';

/**
 * Events read from a calendar (`.ics`) file that came in from outside the app,
 * waiting for Today to open them one at a time in the event card: a file opened
 * in dundundun from a browser or Files (`deepLinks.ts`), or one the share
 * extension saved (`useSharedCalendarFiles`).
 *
 * Memory only. The event card opens as soon as Today sees them, and a file that
 * was opened on purpose and then lost to a force-quit is one more tap on the
 * site's button, so nothing here is worth persisting.
 */
interface SharedEventState {
  events: ExtractedCalendarEvent[];
  add: (events: ExtractedCalendarEvent[]) => void;
  /** Hands over everything waiting and empties the queue. */
  take: () => ExtractedCalendarEvent[];
}

export const useSharedEventStore = create<SharedEventState>((set, get) => ({
  events: [],
  add: events => {
    if (events.length === 0) return;
    set(state => ({ events: [...state.events, ...events] }));
  },
  take: () => {
    const events = get().events;
    if (events.length > 0) set({ events: [] });
    return events;
  },
}));
