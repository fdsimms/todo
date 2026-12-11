import { useSettingsStore } from '../store/useSettingsStore';
import { useTravelTimeStore } from '../store/useTravelTimeStore';
import { TRAVEL_ORIGIN_CUSTOM, TRAVEL_SKIP_KEY, type TravelCustomOrigin, type TravelEventPref, type TravelMode } from './travelTasks';

const NO_PREF: TravelEventPref = { mode: null, arriveEarlyMinutes: null, originPlaceId: null, skip: false };

/**
 * Writes one event's way of getting there from a "Leave for X" row: the same
 * preference the event card's "Getting there" chip writes, so the row can
 * change it without a trip through the Calendar screen. `key` is the picker's
 * (`'default'`, a mode, or `TRAVEL_SKIP_KEY`). The other fields of the
 * preference stay as they were, as they do on the card, and choosing a mode
 * again after skipping brings the task back.
 */
export function setTravelModeForEvent(eventId: string, sourceId: string | null, key: string): void {
  const settings = useSettingsStore.getState();
  const pref = settings.travelEventPrefs[eventId] ?? NO_PREF;
  const skip = key === TRAVEL_SKIP_KEY;
  const mode = skip ? pref.mode : key === 'default' ? null : (key as TravelMode);
  // The held estimate is re-filed first: the preference write wakes the sweep,
  // which would otherwise find none for the new mode and ask Apple Maps again.
  if (!skip && mode && sourceId) useTravelTimeStore.getState().switchMode(sourceId, mode);
  settings.setTravelEventPref(eventId, { ...pref, mode, skip });
}

/**
 * Writes how early one event should be arrived at from a "Leave for X" row: the
 * same `arriveEarlyMinutes` the quick event sheet's "Arrive" chip writes. `key`
 * is the picker's (`'default'` for null, which follows the Settings default, or
 * the minutes as a string). The mode and the rest of the preference stay as they
 * were, and the write wakes the sweep, which moves the reminder.
 */
export function setArriveEarlyForEvent(eventId: string, key: string): void {
  const settings = useSettingsStore.getState();
  const pref = settings.travelEventPrefs[eventId] ?? NO_PREF;
  settings.setTravelEventPref(eventId, { ...pref, arriveEarlyMinutes: key === 'default' ? null : Number(key) });
}

/**
 * Writes where one event's trip starts from a "Leave for X" row: the same
 * `originPlaceId` the quick event sheet's "Start from" chip writes. `key` is the
 * picker's (`'default'` for null, which follows Settings, `TRAVEL_ORIGIN_PHONE`,
 * a saved place's id, or `TRAVEL_ORIGIN_CUSTOM`). The rest of the preference
 * stays as it was, and the write wakes the sweep, which asks Apple Maps again
 * for the new starting point.
 *
 * `custom` is the address picked for this event alone. It is stored only while
 * the pick is `TRAVEL_ORIGIN_CUSTOM`, so choosing anything else drops it, and
 * choosing the custom row again without a new address keeps the one it had.
 */
export function setTravelOriginForEvent(eventId: string, key: string, custom: TravelCustomOrigin | null = null): void {
  const settings = useSettingsStore.getState();
  const { originCustom: held, ...pref } = settings.travelEventPrefs[eventId] ?? NO_PREF;
  const address = key === TRAVEL_ORIGIN_CUSTOM ? custom ?? held : undefined;
  settings.setTravelEventPref(eventId, {
    ...pref,
    originPlaceId: key === 'default' ? null : key,
    ...(address ? { originCustom: address } : {}),
  });
}
