import { create } from 'zustand';
import type { BusyEvent } from '../utils/calendarBusy';
import {
  type HiddenEvent,
  hiddenEventKey,
  hiddenEventFromEvent,
  hiddenSeriesFromEvent,
  hiddenSeriesKey,
  isEventHidden,
  pruneStaleHiddenEvents,
} from '../utils/hiddenEvents';
import { dbGetSetting, dbSetSetting } from '../db/database';
import { keepUnchanged } from '../utils/structuralSharing';

const SETTINGS_KEY = 'hidden_calendar_events';

function load(): Record<string, HiddenEvent> {
  const raw = dbGetSetting(SETTINGS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persist(hiddenByKey: Record<string, HiddenEvent>): void {
  dbSetSetting(SETTINGS_KEY, JSON.stringify(hiddenByKey));
}

interface HiddenEventsState {
  hiddenByKey: Record<string, HiddenEvent>;
  loaded: boolean;
  /** Loads the persisted map and drops anything for an occurrence that's over. */
  initialize: () => void;
  isHidden: (event: Pick<BusyEvent, 'id' | 'start'>) => boolean;
  /** `scope` 'series' hides every event of a repeating series, until shown again. */
  hideEvent: (event: BusyEvent, scope?: 'this' | 'series') => void;
  unhideEvent: (event: Pick<BusyEvent, 'id' | 'start'>) => void;
}

export const useHiddenEventsStore = create<HiddenEventsState>((set, get) => ({
  hiddenByKey: {},
  loaded: false,

  initialize: () => {
    const pruned = pruneStaleHiddenEvents(load(), new Date());
    persist(pruned);
    set(state => keepUnchanged(state, { hiddenByKey: pruned, loaded: true }));
  },

  isHidden: event => isEventHidden(get().hiddenByKey, event),

  hideEvent: (event, scope = 'this') => {
    const hidden = scope === 'series' ? hiddenSeriesFromEvent(event) : hiddenEventFromEvent(event);
    const hiddenByKey = { ...get().hiddenByKey, [hidden.key]: hidden };
    persist(hiddenByKey);
    set({ hiddenByKey });
  },

  // Shows the occurrence again, and the whole series when it was hidden as one.
  unhideEvent: event => {
    if (!isEventHidden(get().hiddenByKey, event)) return;
    const hiddenByKey = { ...get().hiddenByKey };
    delete hiddenByKey[hiddenEventKey(event)];
    delete hiddenByKey[hiddenSeriesKey(event.id)];
    persist(hiddenByKey);
    set({ hiddenByKey });
  },
}));
