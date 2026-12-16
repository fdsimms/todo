/**
 * What every tool says about a task id the replica doesn't hold.
 *
 * One message for reads and writes alike, because the two cases it separates
 * need different next steps: an id no device has sent (a typo, or a device not
 * syncing) and an id deleted here, whose copies a device last changed at or
 * before the deletion are refused on the way in (`remoteDeletionWins`). Only
 * the tombstone tells them apart.
 */
import type { TaskTombstone } from '../../src/db/database';
import { TOMBSTONE_RETENTION_DAYS } from '../../src/db/syncTracking';
import { HTTP_SYNC_SOURCE } from '../../src/utils/httpSyncTransport';

/** Who a tombstone says deleted the task, in words an agent can pass on. */
export function deletedBy(tombstone: TaskTombstone): string {
  if (tombstone.source === null) return 'this server (a change made through the MCP)';
  if (tombstone.source === HTTP_SYNC_SOURCE) return 'a device, through the sync server';
  return `a device, through ${tombstone.source}`;
}

/** The not-found message for `id`, naming the deletion when one is recorded. */
export function missingTaskMessage(id: string, tombstone: TaskTombstone | null): string {
  if (!tombstone) {
    return `No task with id ${id}, and no deletion of it is recorded here. Either no device has sent it, or it was deleted more than ${TOMBSTONE_RETENTION_DAYS} days ago.`;
  }
  return `No task with id ${id}. It was deleted at ${tombstone.deletedAt} by ${deletedBy(tombstone)}. A copy a device last changed at or before then is refused here, so it stays deleted even while a device still shows it.`;
}
