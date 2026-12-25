import { useEffect, useRef, useState } from 'react';
import { searchPlaces } from '../services/placeSearch';
import { PLACE_QUERY_MIN_LENGTH, PLACE_SUGGESTION_LIMIT, type PlaceResult } from '../utils/places';
import { useSettingsStore } from '../store/useSettingsStore';

const PLACE_SEARCH_DEBOUNCE_MS = 350;

/**
 * Apple Maps suggestions for a place being typed into a plain text field.
 *
 * Debounced, and checked against the query once the answer is back: a slow
 * answer for an older query must not replace the list for the current one.
 * `searchPlaces` owns the privacy rules (the `placeSuggestionsEnabled` switch,
 * demo mode), so with the switch off this stays empty and `enabled` tells the
 * caller to offer the switch. `active` is false while nothing should be looked
 * up, such as right after a suggestion was picked.
 */
export function usePlaceSuggestions(query: string, active: boolean): {
  results: PlaceResult[];
  enabled: boolean;
  wanted: boolean;
  /** An answer for what's typed now is still on its way, the pause before asking included. */
  searching: boolean;
} {
  const enabled = useSettingsStore(s => s.placeSuggestionsEnabled);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [answered, setAnswered] = useState<string | null>(null);
  const queryRef = useRef('');
  const trimmed = query.trim();
  const wanted = active && trimmed.length >= PLACE_QUERY_MIN_LENGTH;

  useEffect(() => {
    queryRef.current = trimmed;
    if (!enabled || !wanted) {
      setResults([]);
      setAnswered(null);
      return;
    }
    const timer = setTimeout(() => {
      void searchPlaces(trimmed).then(found => {
        if (queryRef.current !== trimmed) return;
        setResults(found.slice(0, PLACE_SUGGESTION_LIMIT));
        setAnswered(trimmed);
      });
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [enabled, wanted, trimmed]);

  return { results, enabled, wanted, searching: enabled && wanted && answered !== trimmed };
}
