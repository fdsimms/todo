/**
 * Notices that JS timers stopped while the app was open, so it can be read back
 * from the error log. The native side restarts them (the RCTTiming hunk in
 * patches/); this is the only record that it had to.
 */

export const STALL_HEARTBEAT_MS = 5000;

// The native check restarts a timer once it is 2 seconds overdue, so a smaller
// threshold than this would sit above what a recovered stall looks like.
export const STALL_LATE_MS = 1800;

/** How late a heartbeat ran, in ms, when it was late enough to log. Null otherwise. */
export function stallLateness(lastAt: number, now: number): number | null {
  const late = now - lastAt - STALL_HEARTBEAT_MS;
  return late >= STALL_LATE_MS ? late : null;
}
