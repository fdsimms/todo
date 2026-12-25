import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

/**
 * Runs a Health read on every visit to a screen, and says whether one has come
 * back yet this session, whatever it found.
 *
 * Until one has, a null series is "not read yet" rather than "nothing there".
 * A read that throws, or that has no bridge to ask, still counts as answered,
 * so an empty state can't be stuck behind "Reading Health…".
 *
 * On every visit, not only the first: the screen stays mounted for the
 * session, so what a scale, a cuff or a watch sent to Health while the app was
 * open would never show otherwise. The store's reads guard themselves against
 * overlapping.
 */
export function useReadOnFocus(enabled: boolean, read: () => Promise<unknown>): boolean {
  const [answered, setAnswered] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (enabled) void read().finally(() => setAnswered(true));
    }, [enabled, read]),
  );
  return answered;
}
