/**
 * Removing the health logs or the journal from the sync server: what the phone
 * and the server say to each other, and what the phone says to the person.
 *
 * Only the server's copy goes. The rows are deleted there without a deletion
 * record (mcp/src/privateLogs.ts), since one would travel and delete them on
 * every device. The requests are in `httpSyncTransport.ts`, and
 * `useServerLogsStore` runs them.
 */
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import type { PrivateLogKind, ServerSharing } from '../db/syncTracking';

/** A row the server holds: its table, its key as a tombstone would name it, and its stamp. */
export type HeldRow = [table: string, key: string, updatedAt: string | null];

/** Another device whose switch is still on, by when it last sent anything. */
export interface StillShared {
  status: 'shared';
  lastSyncedAt: string;
}

/** What the server answers when asked what it holds of one group. */
export type LogCheck =
  | { status: 'held'; rows: HeldRow[]; token: string }
  | { status: 'none' }
  | StillShared;

/** What it answers when asked to remove them. `changed` means they are not the rows `token` was for. */
export type LogRemoval = { status: 'removed' } | { status: 'changed' } | StillShared;

/**
 * How long after its last sync a device still counts as sharing. Its report
 * stays on the server for good, and an app that was deleted or a phone that was
 * replaced never turns its own off, so without a limit it would block the
 * removal for ever.
 */
export const SHARING_DEVICE_DAYS = 14;

/**
 * The server's answers, read defensively for the reason `readPullBody` is. One
 * that can't be read throws: guessing at what a server holds, or at whether it
 * deleted something, is worse than saying it couldn't be told.
 */
export function readHeldLogs(body: unknown): ServerSharing {
  const raw = (body ?? {}) as Partial<ServerSharing>;
  if (typeof raw.healthLogs !== 'boolean' || typeof raw.journal !== 'boolean') throw new Error(UNREADABLE);
  return { healthLogs: raw.healthLogs, journal: raw.journal };
}

export function readLogCheck(body: unknown): LogCheck {
  const raw = (body ?? {}) as { status?: unknown; rows?: unknown; token?: unknown; lastSyncedAt?: unknown };
  if (raw.status === 'none') return { status: 'none' };
  if (raw.status === 'shared' && typeof raw.lastSyncedAt === 'string') return { status: 'shared', lastSyncedAt: raw.lastSyncedAt };
  if (raw.status === 'held' && typeof raw.token === 'string' && Array.isArray(raw.rows)) {
    return { status: 'held', rows: raw.rows as HeldRow[], token: raw.token };
  }
  throw new Error(UNREADABLE);
}

export function readLogRemoval(body: unknown): LogRemoval {
  const raw = (body ?? {}) as { status?: unknown; lastSyncedAt?: unknown };
  if (raw.status === 'removed' || raw.status === 'changed') return { status: raw.status };
  if (raw.status === 'shared' && typeof raw.lastSyncedAt === 'string') return { status: 'shared', lastSyncedAt: raw.lastSyncedAt };
  throw new Error(UNREADABLE);
}

const UNREADABLE = 'The sync server sent an answer this version of the app can’t read.';

interface GroupCopy {
  /** As the switch is labelled. */
  switchLabel: string;
  /** The group in the middle of a sentence. */
  name: string;
  /** What it covers, as the subject of one. */
  covers: string;
}

const COPY: Record<PrivateLogKind, GroupCopy> = {
  healthLogs: {
    switchLabel: 'Include health logs',
    name: 'health logs',
    covers: 'Your mood, medication and food logs, symptom details, workouts, milestones and experiments',
  },
  journal: {
    switchLabel: 'Include journal, dreams and notes',
    name: 'journal, dreams and notes',
    covers: 'Your journal entries, dreams and notes',
  },
};

export const removeLogsLabel = (kind: PrivateLogKind): string => `Remove ${COPY[kind].name} from the server`;

/** The confirmation. `onlyThere` is how many entries this device doesn't have, or has an older copy of. */
export function confirmRemoval(kind: PrivateLogKind, onlyThere: number): { title: string; body: string } {
  const stay = onlyThere === 0
    ? 'They stay on this device.'
    : `They stay on this device, except ${onlyThere} that ${onlyThere === 1 ? 'is' : 'are'} only on the server. ${onlyThere === 1 ? 'That one' : 'Those'} can’t be brought back.`;
  return {
    title: `Remove ${COPY[kind].name} from the sync server?`,
    body: `${COPY[kind].covers} are deleted from the server, so Claude can’t read them. ${stay} A device that hasn’t downloaded them yet won’t get them. The server’s backups may hold them for a few more days.`,
  };
}

export const removalFailedTitle = (kind: PrivateLogKind): string => `Couldn’t remove the ${COPY[kind].name}`;

/** Why another device stops the removal, and the way past it whether or not that device still exists. */
export function stillSharedMessage(kind: PrivateLogKind, lastSyncedAt: string): string {
  const last = parseISO(lastSyncedAt);
  const free = new Date(last.getFullYear(), last.getMonth(), last.getDate() + SHARING_DEVICE_DAYS + 1);
  return `Another device still sends its ${COPY[kind].name} to the server. It last synced on ${format(last, 'MMMM d')}. Turn off ${COPY[kind].switchLabel} on that device, then try again. If you don’t use it anymore, try again on ${format(free, 'MMMM d')}.`;
}

export const nothingHeldMessage = (kind: PrivateLogKind): string => `The sync server doesn’t hold your ${COPY[kind].name}.`;

export const REMOVAL_CHANGED = 'The entries on the server changed in the meantime. Try again.';

export const STILL_SYNCING = 'A sync is still running. Try again in a few minutes.';
