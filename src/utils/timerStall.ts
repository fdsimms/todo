/**
 * Notices that JS timers stopped while the app was open, so it can be read back
 * from the error log. The native side runs them itself within about half a
 * second (the RCTTiming hunk in patches/) and leaves a note saying so, which
 * `useTimerStallLog` logs too. A late heartbeat therefore means a stall that
 * the native side missed, or a long stretch of busy JavaScript.
 */

export const STALL_HEARTBEAT_MS = 5000;

// Well past the half second a stall the native side caught takes to recover from.
export const STALL_LATE_MS = 1800;

/** How late a heartbeat ran, in ms, when it was late enough to log. Null otherwise. */
export function stallLateness(lastAt: number, now: number): number | null {
  const late = now - lastAt - STALL_HEARTBEAT_MS;
  return late >= STALL_LATE_MS ? late : null;
}
