import { placeLocationText, placeRowTitle, type PlaceResult } from './places';
import { addSavedPlace, savedPlaceKey, savedPlaceNameTaken, type SavedPlace } from './savedPlaces';
import type { TravelCustomOrigin } from './travelTasks';

/** An Apple Maps result as an event's starting address: the row's title, the full address and the pin. */
export function customOriginFromPlace(place: PlaceResult): TravelCustomOrigin {
  return {
    name: placeRowTitle(place),
    text: placeLocationText(place),
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

/**
 * Why `name` can't be saved as a place for this address, or null when it can.
 * Asked on every keystroke and again on Use, from the same functions the save
 * refuses on, so the sheet never accepts a name `saveOriginAsPlace` would drop.
 */
export function originPlaceNameRefusal(places: readonly SavedPlace[], address: TravelCustomOrigin, name: string): string | null {
  if (!name.trim()) return null;
  if (savedPlaceNameTaken(places, null, name)) return 'That name is taken.';
  const next = addSavedPlace(places, { name, text: address.text, place: address });
  const kept = next.some(p => savedPlaceKey(p.name) === savedPlaceKey(name));
  return kept ? null : 'Too many saved places. Remove one in Settings, under Calendar, to save another.';
}

/**
 * The list with this address saved as a place named `name`, and the new
 * place's id, or null when the name is refused. The address keeps its pin, so
 * the place can be a starting point.
 */
export function saveOriginAsPlace(
  places: readonly SavedPlace[],
  address: TravelCustomOrigin,
  name: string,
): { places: SavedPlace[]; id: string } | null {
  if (originPlaceNameRefusal(places, address, name) !== null || !name.trim()) return null;
  const next = addSavedPlace(places, { name, text: address.text, place: address });
  const saved = next.find(p => savedPlaceKey(p.name) === savedPlaceKey(name));
  return saved ? { places: next, id: saved.id } : null;
}
