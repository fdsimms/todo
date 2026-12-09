import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

/**
 * One event this device holds under a calendar server's id: its local id
 * (what expo-calendar calls the event's `id`), whether it is all-day, and the
 * local id of the calendar it sits in, null when EventKit gave none.
 */
export interface ExternalEventMatch {
  id: string;
  allDay: boolean;
  calendarId: string | null;
}

interface Subscription {
  remove(): void;
}

interface TodoEventKitBridgeNativeModule {
  isAvailable(): boolean;
  addListener?(event: 'onEventStoreChanged', listener: () => void): Subscription;
  externalIdentifiers(localIds: string[]): Promise<Record<string, string>>;
  eventsWithExternalIdentifier(externalId: string): Promise<unknown>;
  searchPlaces?(query: string, latitude: number | null, longitude: number | null): Promise<unknown>;
  setStructuredLocation?(eventId: string, title: string, latitude: number, longitude: number): Promise<boolean>;
  estimateTravelTime?(
    eventId: string,
    address: string,
    departAt: number,
    mode: string,
    originLatitude: number | null,
    originLongitude: number | null,
  ): Promise<number>;
  eventCoordinates?(eventIds: string[]): Promise<unknown>;
  schedulePlaceNotification?(
    id: string,
    taskId: string,
    title: string,
    body: string,
    latitude: number,
    longitude: number,
    radius: number,
    onEntry: boolean,
  ): Promise<boolean>;
  cancelPlaceNotifications?(ids: string[]): Promise<boolean>;
  pendingNotificationIds?(prefix: string): Promise<string[]>;
}

// requireNativeModule throws when the module isn't linked (Android, web,
// Expo Go, a build from before this module existed), so every entry point
// degrades to "no external ids" rather than throwing.
let nativeModule: TodoEventKitBridgeNativeModule | null = null;
if (Platform.OS === 'ios') {
  try {
    nativeModule = requireNativeModule<TodoEventKitBridgeNativeModule>('TodoEventKitBridge');
  } catch {
    nativeModule = null;
  }
}

/**
 * Called whenever the device's Calendar database changes (an event or reminder
 * added, edited or deleted, by anything). It says nothing about what changed:
 * the caller reads again. Returns the unsubscribe.
 *
 * Does nothing where the module isn't linked, and on a build from before this
 * event existed, so a caller keeps the foreground refresh it already had. Apple
 * does not document which event stores receive the notification, so a quiet
 * listener is not proof the calendar is quiet.
 */
export function addEventStoreChangeListener(listener: () => void): () => void {
  if (!nativeModule || typeof nativeModule.addListener !== 'function') return () => {};
  try {
    const subscription = nativeModule.addListener('onEventStoreChanged', () => listener());
    return () => subscription.remove();
  } catch {
    return () => {};
  }
}

export function isEventKitBridgeAvailable(): boolean {
  if (!nativeModule) return false;
  try {
    return nativeModule.isAvailable() === true;
  } catch {
    return false;
  }
}

/**
 * Each local EventKit id mapped to the calendar server's id for the same
 * event. Ids that don't resolve are left out; an empty map when the module is
 * missing or the call fails.
 */
export async function externalIdentifiers(localIds: string[]): Promise<Record<string, string>> {
  if (!nativeModule || localIds.length === 0) return {};
  try {
    const result = await nativeModule.externalIdentifiers(localIds);
    return result && typeof result === 'object' ? result : {};
  } catch (error) {
    console.warn('[todo-eventkit-bridge] native call failed; falling back to local ids', error);
    return {};
  }
}

/**
 * Every event this device holds under the calendar server's id `externalId`.
 * Several can match (a copy in another calendar, see the native doc comment),
 * so choosing one is the caller's job. Empty when nothing matches, and when
 * the module is missing, the call fails, or the build predates this function.
 */
export async function eventsWithExternalIdentifier(externalId: string): Promise<ExternalEventMatch[]> {
  if (!nativeModule || !externalId || typeof nativeModule.eventsWithExternalIdentifier !== 'function') return [];
  try {
    const result = await nativeModule.eventsWithExternalIdentifier(externalId);
    if (!Array.isArray(result)) return [];
    const matches: ExternalEventMatch[] = [];
    for (const raw of result) {
      if (!raw || typeof raw !== 'object') continue;
      const { id, allDay, calendarId } = raw as Record<string, unknown>;
      if (typeof id !== 'string' || !id) continue;
      matches.push({
        id,
        allDay: allDay === true,
        calendarId: typeof calendarId === 'string' && calendarId ? calendarId : null,
      });
    }
    return matches;
  } catch (error) {
    console.warn('[todo-eventkit-bridge] native lookup failed; treating it as no match', error);
    return [];
  }
}

/**
 * Apple Maps' places for a typed query, as the native call returns them (each
 * `{ name?, address?, latitude, longitude }`). Left unparsed here: the shape is
 * checked by `parsePlaceResults` in src/utils/places.ts, where it can be
 * tested. Empty when the module is missing, the build predates this function,
 * or the call fails. It sends the query to Apple, so it is only ever called
 * through `searchPlaces` in src/services/placeSearch.ts, behind its setting.
 * `near` biases the search to a region around that coordinate.
 */
export async function searchPlacesRaw(
  query: string,
  near: { latitude: number; longitude: number } | null = null,
): Promise<unknown[]> {
  if (!nativeModule || typeof nativeModule.searchPlaces !== 'function') return [];
  try {
    let result: unknown;
    try {
      result = await nativeModule.searchPlaces(query, near?.latitude ?? null, near?.longitude ?? null);
    } catch (error) {
      // A build that predates the region argument takes the query alone.
      if (!near) throw error;
      result = await (nativeModule.searchPlaces as unknown as (q: string) => Promise<unknown>)(query);
    }
    return Array.isArray(result) ? result : [];
  } catch (error) {
    console.warn('[todo-eventkit-bridge] place search failed', error);
    return [];
  }
}

/**
 * Gives a saved event a structured location (title plus coordinate), so
 * Calendar can draw its map and estimate travel time. False when the module is
 * missing, the build predates this function, or the write fails; the event
 * itself is already saved either way.
 */
export async function setStructuredLocation(
  eventId: string,
  title: string,
  latitude: number,
  longitude: number
): Promise<boolean> {
  if (!nativeModule || typeof nativeModule.setStructuredLocation !== 'function') return false;
  try {
    return (await nativeModule.setStructuredLocation(eventId, title, latitude, longitude)) === true;
  } catch (error) {
    console.warn('[todo-eventkit-bridge] structured location write failed', error);
    return false;
  }
}

/**
 * Minutes to travel to an event's place, leaving at `departAt`, from Apple
 * Maps. The trip starts at `origin` when one is given and at the phone's
 * current position otherwise. Null for every failure (module
 * missing, an older build, no permission, nothing found, no route). Only ever
 * called through `estimateTravelMinutes` in src/services/travelTime.ts, behind
 * its setting, since it sends the address and the position to Apple.
 */
export async function estimateTravelTime(
  eventId: string,
  address: string,
  departAt: Date,
  mode: 'driving' | 'transit' | 'walking',
  origin: { latitude: number; longitude: number } | null = null
): Promise<number | null> {
  if (!nativeModule || typeof nativeModule.estimateTravelTime !== 'function') return null;
  try {
    const minutes = await nativeModule.estimateTravelTime(
      eventId,
      address,
      departAt.getTime(),
      mode,
      origin?.latitude ?? null,
      origin?.longitude ?? null,
    );
    return typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
  } catch (error) {
    console.warn('[todo-eventkit-bridge] travel estimate failed', error);
    return null;
  }
}

/**
 * The map pin (structured location coordinate) of each event that has one, by
 * event id, unvalidated: `eventCoordinate` in src/utils/calendarSync.ts checks
 * the shape. Empty when the module is missing, the build predates this
 * function, or the call fails.
 */
export async function eventCoordinatesRaw(eventIds: string[]): Promise<Record<string, unknown>> {
  if (!nativeModule || eventIds.length === 0 || typeof nativeModule.eventCoordinates !== 'function') return {};
  try {
    const result = await nativeModule.eventCoordinates(eventIds);
    return result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
  } catch (error) {
    console.warn('[todo-eventkit-bridge] event coordinate read failed', error);
    return {};
  }
}

/** Whether this build can schedule a reminder at a place. False on an older build, Android and web. */
export function canSchedulePlaceNotifications(): boolean {
  return !!nativeModule && typeof nativeModule.schedulePlaceNotification === 'function';
}

/**
 * Schedules a one-shot reminder for arriving at (`onEntry`) or leaving a circle
 * around a place. False when it couldn't be scheduled, including on a build
 * without the function.
 */
export async function schedulePlaceNotification(input: {
  id: string;
  taskId: string;
  title: string;
  body: string;
  latitude: number;
  longitude: number;
  radius: number;
  onEntry: boolean;
}): Promise<boolean> {
  if (!nativeModule || typeof nativeModule.schedulePlaceNotification !== 'function') return false;
  try {
    return (await nativeModule.schedulePlaceNotification(
      input.id, input.taskId, input.title, input.body, input.latitude, input.longitude, input.radius, input.onEntry,
    )) === true;
  } catch (error) {
    console.warn('[todo-eventkit-bridge] place notification failed', error);
    return false;
  }
}

export async function cancelPlaceNotifications(ids: string[]): Promise<void> {
  if (!nativeModule || typeof nativeModule.cancelPlaceNotifications !== 'function' || ids.length === 0) return;
  try {
    await nativeModule.cancelPlaceNotifications(ids);
  } catch {
    // Nothing to do: a reminder left pending fires once and is gone.
  }
}

/** The pending notification ids starting with `prefix`, or [] where the build can't say. */
export async function pendingNotificationIds(prefix: string): Promise<string[]> {
  if (!nativeModule || typeof nativeModule.pendingNotificationIds !== 'function') return [];
  try {
    const ids = await nativeModule.pendingNotificationIds(prefix);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
