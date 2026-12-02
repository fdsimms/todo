/**
 * Whether the passes a day going by owes (the quota rollover, the expiry sweep,
 * the generators) have to wait for a sync before they run.
 *
 * Those passes write synced rows, and every write is stamped "edited now"
 * (`tasks_sync_stamp_update`). The merge keeps whichever copy of a row was
 * stamped last (`remoteRowWins`), so a device that was away for days and ran
 * them on its own stale rows before syncing beat every peer's real history: its
 * closing of an occurrence the phone had completed days ago reopened it, and
 * the successor it spawned forked the chain, so each habit arrived on the phone
 * two or three times over. Pulling first means the passes act on what the other
 * devices already did, and there is nothing stale left for them to stamp.
 *
 * The test is "hasn't synced since this logical day began", which is exactly
 * when another device could already have run today's rollover. A device that
 * synced this morning has nothing to fear from its own passes. A device with no
 * destination has no peer to beat.
 *
 * The wait has a ceiling (`CATCH_UP_SYNC_TIMEOUT_MS`): a device that's offline
 * still has to roll its day over, so past it the passes run on what is here.
 */
export function catchUpWaitsForSync(input: {
  /** A destination is set up and syncing (iCloud on, or a server that isn't held). */
  syncing: boolean;
  /** When the last sync finished without error, ISO, or null for never. */
  lastSyncedAt: string | null;
  /** The start of the current logical day (`getCurrentDayStartMs`). */
  dayStartMs: number;
}): boolean {
  if (!input.syncing) return false;
  if (input.lastSyncedAt === null) return true;
  const at = Date.parse(input.lastSyncedAt);
  return !Number.isFinite(at) || at < input.dayStartMs;
}

/** How long the catch-up passes wait for that sync before running anyway. */
export const CATCH_UP_SYNC_TIMEOUT_MS = 8_000;
