import { isDemoModeActive } from '../utils/demoState';
import { useSettingsStore } from '../store/useSettingsStore';
import { eventCoordinate } from '../utils/calendarSync';
import { parsePlaceResults } from '../utils/places';
import { planSubwayRoute, subwayDayBit, type Coordinate, type SubwayRoute } from '../utils/subwayRoute';
import type { BusyEvent } from '../utils/calendarBusy';
import type { TravelOrigin } from '../utils/travelTasks';

/**
 * Which subway line a trip to an event would ride, for the open "Leave for X" row. The routing is
 * `planSubwayRoute`, on the phone and from bundled schedule data; this is the half that finds the two ends.
 *
 * **It rides `travelEstimates`, not a switch of its own,** because it reads and sends nothing that switch does
 * not already cover: the start is the saved place or the phone's position (the one MapKit reads for the
 * estimate), and the destination is the event's map pin, or Apple Maps' first match for the same address text
 * `estimateTravelTime` already sends. No MTA or other request is made. A change here that adds a request to
 * another service needs its own switch (Data flow in CLAUDE.md).
 *
 * Null, with no request and no read, for the switch off (or travel tasks off), demo mode, and an event with no
 * location; and null for every failure on the way (no position, no match for the address, no route by subway).
 * Every caller treats them alike: the row shows no route.
 */
export async function lookupSubwayRoute(
  event: Pick<BusyEvent, 'id' | 'location'>,
  departAt: Date,
  origin: TravelOrigin | null,
): Promise<SubwayRoute | null> {
  if (isDemoModeActive()) return null;
  const settings = useSettingsStore.getState();
  if (!settings.travelTasks || !settings.travelEstimates) return null;
  const address = (event.location ?? '').trim();
  if (!address) return null;
  try {
    // Required here, not imported: weatherLocation.ts pulls in react-native, which every module that
    // reaches this one through the task store would otherwise load at import time.
    const { getCurrentLocation } = require('../utils/weatherLocation') as typeof import('../utils/weatherLocation');
    const from: Coordinate | null = origin ?? (await getCurrentLocation({ accuracy: 'balanced' }));
    if (!from) return null;
    const to = (await eventCoordinate(event.id)) ?? (await firstMatch(address));
    if (!to) return null;
    return planSubwayRoute(from, to, subwayDayBit(departAt));
  } catch {
    return null;
  }
}

async function firstMatch(address: string): Promise<Coordinate | null> {
  const bridge = require('todo-eventkit-bridge') as typeof import('todo-eventkit-bridge');
  const first = parsePlaceResults(await bridge.searchPlacesRaw(address))[0];
  return first ? { latitude: first.latitude, longitude: first.longitude } : null;
}
