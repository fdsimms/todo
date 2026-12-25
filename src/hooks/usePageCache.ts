import { useMemo, useRef } from 'react';
import { sameData } from '../utils/sameData';

/**
 * Builds each page's data once and hands the same object back while it says the
 * same thing, so the memoized page drawn from it isn't drawn again.
 *
 * `compute` has to be a `useCallback` naming everything it reads: a new one is
 * what starts the cache over. A rebuild that comes out equal to what a page had
 * (`sameData`) keeps the old object, which is the common case on the Calendar:
 * a calendar read landing just after a turn replaces every event with an
 * identical copy.
 */
export function usePageCache<T>(compute: (key: string) => T): (key: string) => T {
  const last = useRef(new Map<string, T>());
  return useMemo(() => {
    const before = last.current;
    const now = new Map<string, T>();
    last.current = now;
    return (key: string) => {
      const held = now.get(key);
      if (held !== undefined) return held;
      const next = compute(key);
      const was = before.get(key);
      const kept = was !== undefined && sameData(was, next) ? was : next;
      now.set(key, kept);
      return kept;
    };
  }, [compute]);
}

/** The value itself, or the one from an earlier render while the two say the same thing (`sameData`). */
export function useKept<T>(value: T): T {
  const kept = useRef(value);
  if (kept.current !== value && !sameData(kept.current, value)) kept.current = value;
  return kept.current;
}
