import type { Task } from '../types';
import { generatedSourceOf } from './generatedTasks';

/**
 * The Recordmendations generator's rules: the person's own Recordmendations
 * server says, for each of their groups, whether today's album has arrived
 * and whether they have answered it, and whether a pick is theirs to line up.
 * This writes one task for each and decides nothing. `src/utils/frankiTasks.ts`
 * is the sibling that reads another app's server; the server side is
 * `server/src/status.ts` in fdsimms/recordmendations.
 *
 * - **Listen** (`listen:<day>:<group>`): "Recordmendations: <album>", written
 *   once the album has arrived, ready (never completed for them) once they have
 *   rated it or written a note. The tap stays a person's.
 * - **Pick** (`pick:<day>:<group>`): "Line up an album for Brittany" or "Your
 *   turn to pick in <club>", written while a pick is theirs, ready once
 *   something is lined up.
 * - **Each is written once a day**: its source id names the day and the group,
 *   and the reconcile passes `blocksOnFinished` and `blocksOnDeleted`, so one
 *   checked off or swiped away stays gone on every device (the finished row and
 *   the deletion record both sync), and **yesterday's goes** at the first pass
 *   of the new day. The day is Recordmendations' own album day
 *   (`dayKey`), which follows the person's drop hour there, so this never
 *   decides which day an album belongs to.
 */

export interface RecordmendationsToday {
  /** 'album', 'episode' or 'video'. */
  kind: string;
  title: string;
  artist: string;
  from: string;
  /** Rated (in a group that uses ratings) or noted. */
  done: boolean;
  /** Opens the album in the person's own app, as the server worked it out; empty from a server that sends none. */
  url: string;
}

export interface RecordmendationsPick {
  /** The person they pick for, when it's two people sending each other albums; null for a club. */
  forName: string | null;
  club: boolean;
}

export interface RecordmendationsGroup {
  id: string;
  name: string;
  today: RecordmendationsToday | null;
  pick: RecordmendationsPick | null;
}

/** One read of the server. */
export interface RecordmendationsSnapshot {
  /** When the read landed (ISO). */
  fetchedAt: string;
  /** Recordmendations' own album day (YYYY-MM-DD) these answers are for. */
  dayKey: string;
  groups: RecordmendationsGroup[];
}

export type RecordmendationsTaskKind = 'listen' | 'pick';

export const RECORDMENDATIONS_LINK = 'recordmendations://';

/** The listen task's link: the album in their own service or podcast app, else Recordmendations itself. */
export function recordmendationsListenLink(today: Pick<RecordmendationsToday, 'url'>): string {
  return today.url || RECORDMENDATIONS_LINK;
}
const LISTEN_PREFIX = 'listen:';
const PICK_PREFIX = 'pick:';

/**
 * The status address for what the person typed: the server's address
 * ("api.recordmendations.com") or the route's own. A bare host gets its
 * https://. Null when there's nothing to read from. The one reader of
 * `recordmendationsServer`, so Settings and the fetch can't disagree on it.
 */
export function recordmendationsStatusUrl(typed: string | null | undefined): string | null {
  let base = (typed ?? '').trim();
  if (!base) return null;
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
  base = base.replace(/\/+$/, '').replace(/\/status$/i, '');
  return `${base}/status`;
}

export function recordmendationsListenSourceId(dayKey: string, groupId: string): string {
  return `${LISTEN_PREFIX}${dayKey}:${groupId}`;
}

export function recordmendationsPickSourceId(dayKey: string, groupId: string): string {
  return `${PICK_PREFIX}${dayKey}:${groupId}`;
}

type Row = Pick<Task, 'generatedKind' | 'generatedSourceId'>;

function parts(task: Row): { kind: RecordmendationsTaskKind; dayKey: string; groupId: string } | null {
  const sourceId = generatedSourceOf(task, 'recordmendations');
  if (!sourceId) return null;
  const kind = sourceId.startsWith(LISTEN_PREFIX) ? 'listen' : sourceId.startsWith(PICK_PREFIX) ? 'pick' : null;
  if (!kind) return null;
  const [dayKey, ...rest] = sourceId.slice(kind.length + 1).split(':');
  const groupId = rest.join(':');
  return dayKey && groupId ? { kind, dayKey, groupId } : null;
}

export const recordmendationsTaskKind = (task: Row) => parts(task)?.kind ?? null;
export const recordmendationsTaskDayKey = (task: Row) => parts(task)?.dayKey ?? null;
export const recordmendationsTaskGroupId = (task: Row) => parts(task)?.groupId ?? null;

// ==== titles ====

const KIND_WORD: Record<string, string> = { album: 'album', episode: 'episode', video: 'pick' };

/** "Recordmendations: In Rainbows by Radiohead". */
export function recordmendationsListenTitle(today: Pick<RecordmendationsToday, 'title' | 'artist'>): string {
  return `Recordmendations: ${today.title} by ${today.artist}`;
}

export function recordmendationsPickTitle(group: Pick<RecordmendationsGroup, 'name'>, pick: RecordmendationsPick): string {
  return pick.forName ? `Line up an album for ${pick.forName}` : `Your turn to pick in ${group.name}`;
}

/** The word for what a group's pick is, for a hint. */
export function recordmendationsKindWord(kind: string): string {
  return KIND_WORD[kind] ?? 'pick';
}

// ==== pills ====

export interface RecordmendationsPills {
  /** Who sent today's album, for the listen row. */
  from: string | null;
  /** The group's name, when the person is in more than one and so needs it to tell the rows apart. */
  group: string | null;
}

const NO_PILLS: RecordmendationsPills = { from: null, group: null };

/**
 * The pills under a listen row. A pick row gets none: its title already names
 * the person or the club. The group shows only when the read lists more than
 * one, since the server doesn't say which are two-person groups and a lone
 * group's name says nothing the row doesn't. Empty without a read, and for a
 * row of another day than the one read.
 */
export function recordmendationsRowPills(task: Row, snapshot: RecordmendationsSnapshot | null): RecordmendationsPills {
  const p = parts(task);
  if (!snapshot || !p || p.kind !== 'listen' || p.dayKey !== snapshot.dayKey) return NO_PILLS;
  const group = snapshot.groups.find(g => g.id === p.groupId);
  if (!group?.today) return NO_PILLS;
  return {
    from: group.today.from.trim() || null,
    group: snapshot.groups.length > 1 && group.name.trim() ? group.name.trim() : null,
  };
}

// ==== readiness ====

/**
 * Whether the ask is already met, so the row reads ready and stays for a
 * person to tick: the album answered, or the pick lined up. False without a
 * read, and for a task of another day than the one read.
 */
export function isRecordmendationsTaskReady(task: Row, snapshot: RecordmendationsSnapshot | null): boolean {
  const p = parts(task);
  if (!snapshot || !p || p.dayKey !== snapshot.dayKey) return false;
  const group = snapshot.groups.find(g => g.id === p.groupId);
  if (!group) return false;
  return p.kind === 'listen' ? !!group.today?.done : group.pick === null;
}

/** What a switched-on generator with no server or key still needs, for Settings. */
export function recordmendationsSetupNeeded(server: string, hasKey: boolean): boolean {
  return !recordmendationsStatusUrl(server) || !hasKey;
}
