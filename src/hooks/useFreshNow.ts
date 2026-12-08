import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * The current time as a Date, re-read every `intervalMs` while `enabled` and
 * again the moment the app comes back to the foreground.
 *
 * JS timers don't run while the app is backgrounded, so a bare
 * `setInterval(() => setNow(new Date()), ...)` leaves a countdown showing its
 * pre-background value until the next tick comes round. Use this for a screen
 * or card whose text is derived from the clock and that keeps its own interval.
 */
export function useFreshNow(intervalMs: number, enabled = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), intervalMs);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') setNow(new Date());
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [intervalMs, enabled]);
  return now;
}
