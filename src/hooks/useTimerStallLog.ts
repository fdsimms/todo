import { useEffect } from 'react';
import { AppState } from 'react-native';
import { takeTimerStallNote } from '../utils/deviceMetrics';
import { logError } from '../utils/errorLog';
import { STALL_HEARTBEAT_MS, stallLateness } from '../utils/timerStall';

/**
 * Logs a heartbeat that ran late while the app stayed in front, and the note the
 * native side leaves when it has to run timers without the display link. See
 * utils/timerStall.ts. The interval is longer than a second on purpose: a
 * shorter one keeps the display link running and would hide the stall.
 */
export function useTimerStallLog(): void {
  useEffect(() => {
    // Null while the app isn't in front, where timers are meant to stop.
    let lastAt: number | null = AppState.currentState === 'active' ? Date.now() : null;
    const subscription = AppState.addEventListener('change', state => {
      lastAt = state === 'active' ? Date.now() : null;
    });
    const interval = setInterval(() => {
      const note = takeTimerStallNote();
      if (note) logError('timer-stall', `The display link stopped (${note})`);
      if (lastAt === null) return;
      const now = Date.now();
      const late = stallLateness(lastAt, now);
      lastAt = now;
      if (late !== null) {
        logError('timer-stall', `A timer ran ${(late / 1000).toFixed(1)}s late while the app was open`);
      }
    }, STALL_HEARTBEAT_MS);
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, []);
}
