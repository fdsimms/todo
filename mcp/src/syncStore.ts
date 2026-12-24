/**
 * The payload store: append an opaque string, read back the ones after a
 * cursor. That is the entire product.
 *
 * It is what lets a replica be a sync peer (#2367, phase 1). CloudKit carries
 * phone to phone and cannot carry phone to a server, so this is the second
 * destination `httpSyncTransport` speaks to — see docs/arch/mcp-server.md for
 * why a second transport rather than a replacement.
 *
 * ## It never parses a payload, and that is the design
 *
 * A payload is a serialised `SyncPayload` and this file does not know that. The
 * merge rules, the echo filter and the tombstone semantics all live on the
 * devices, in `syncMerge.ts`, where they are tested without a network. Teaching
 * the store what a task is would put a second, untested copy of that reasoning
 * on the one machine nobody is looking at, and would make every schema change a
 * deployment. An opaque blob makes the store outlive the schema.
 *
 * It also means the box holding somebody's entire database cannot read it
 * without deserialising it itself, which is not encryption and is not nothing.
 *
 * The one thing that edits what is stored is `rewrite`, for a person asking for
 * their logs to be taken off the server (privateLogs.ts). It is handed the text
 * to look for and a function from one payload to another, so what a payload
 * means is still decided outside this file.
 *
 * ## The cursor is the sequence number, as a string
 *
 * `syncEngine` stores a cursor verbatim and never interprets it, so a store is
 * free to pick its own. An autoincrement rowid is the obvious one: monotonic,
 * gapless enough, and `WHERE seq > ?` is the whole pull query. It is returned
 * as a string because that is the type the engine's cursor is, and converting
 * at the boundary beats a number that has to be re-parsed on every pull.
 */
import BetterSqlite3 from 'better-sqlite3';

/** What a pull hands back, shaped as `httpSyncTransport` expects to read it. */
export interface PullPage {
  payloads: string[];
  /** Null when nothing new, which leaves the caller's stored cursor alone. */
  cursor: string | null;
}

export interface SyncStore {
  push(payload: string): void;
  pull(since: string | null, limit?: number, maxChars?: number): PullPage;
  /** Drops payloads older than the horizon. Returns how many went. */
  prune(olderThanDays: number, now?: Date): number;
  count(): number;
  /** The newest payload's position, 0 when there is none. */
  latestSeq(): number;
  /** Whether any payload after position `after` contains any of `texts`, exactly as stored. */
  holdsAny(texts: readonly string[], after?: number): boolean;
  /** When the newest payload containing `text` arrived, looking back to `since` (ISO), or null. */
  lastArrival(text: string, since: string): string | null;
  /**
   * Replaces each payload containing any of `texts` with what `edit` returns
   * for it, all of them or none. Each keeps its position, so no device's cursor
   * moves and nothing is skipped or sent twice. The text replaced is
   * overwritten in the file, not only unlinked. Returns how many changed.
   */
  rewrite(texts: readonly string[], edit: (payload: string) => string): number;
}

/**
 * How many payloads one pull may return.
 *
 * A device that has been off for a month asks for everything at once, and the
 * whole backlog in one response is a request big enough to time out on a phone
 * on cellular. Paging is free here because the engine already advances its
 * cursor per batch and comes back: a short page is not a partial sync, it is a
 * sync that finishes next time.
 */
export const DEFAULT_PULL_LIMIT = 200;

/**
 * How much payload text one pull may return, however few payloads that is.
 *
 * The count above was enough while every payload was a batch of rows. A
 * payload can now carry recipe photos (#2704), up to about 6 MB each, so 200
 * of them is a response nobody's phone finishes downloading, which is the
 * failure the count exists to avoid. A page always holds at least one
 * payload, so a single large one still gets through; it just comes alone.
 */
export const DEFAULT_PULL_MAX_CHARS = 16_000_000;

/**
 * How long a payload is kept.
 *
 * Matched to the app's own `TOMBSTONE_RETENTION_DAYS` (90) rather than picked
 * independently, because the two bound the same thing: a device away longer
 * than the tombstone window already needs a full reconcile rather than a
 * catch-up, so keeping payloads past that point preserves changes whose
 * deletions have already been forgotten. Pruning on a *shorter* horizon than
 * the app's would be the real hazard, and this is the line that stops somebody
 * setting one casually.
 */
export const DEFAULT_RETENTION_DAYS = 90;

export function openSyncStore(filePath: string): SyncStore {
  const db = new BetterSqlite3(filePath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS payloads (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const insert = db.prepare('INSERT INTO payloads (payload, created_at) VALUES (?, ?)');
  const selectSince = db.prepare(
    'SELECT seq, payload FROM payloads WHERE seq > ? ORDER BY seq ASC LIMIT ?'
  );
  const deleteOld = db.prepare('DELETE FROM payloads WHERE created_at < ?');
  const countAll = db.prepare('SELECT COUNT(*) AS n FROM payloads');
  const maxSeq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM payloads');
  const newestWith = db.prepare(
    'SELECT created_at FROM payloads WHERE created_at >= ? AND instr(payload, ?) > 0 ORDER BY seq DESC LIMIT 1'
  );
  const containing = (texts: readonly string[]) => texts.map(() => 'instr(payload, ?) > 0').join(' OR ');

  return {
    push(payload: string): void {
      insert.run(payload, new Date().toISOString());
    },

    pull(since: string | null, limit = DEFAULT_PULL_LIMIT, maxChars = DEFAULT_PULL_MAX_CHARS): PullPage {
      const rows = takeWithinBudget(
        selectSince.iterate(parseCursor(since), limit) as IterableIterator<PayloadRow>,
        maxChars
      );
      if (rows.length === 0) return { payloads: [], cursor: null };

      return {
        payloads: rows.map(r => r.payload),
        // The last row of *this page*, not the table's maximum. Advancing past
        // rows that were not returned is the one way to lose a change here.
        cursor: String(rows[rows.length - 1].seq),
      };
    },

    prune(olderThanDays: number, now = new Date()): number {
      const cutoff = new Date(now.getTime() - olderThanDays * 24 * 60 * 60 * 1000);
      return deleteOld.run(cutoff.toISOString()).changes;
    },

    count: () => (countAll.get() as { n: number }).n,

    latestSeq: () => (maxSeq.get() as { n: number }).n,

    holdsAny(texts: readonly string[], after = 0): boolean {
      if (texts.length === 0) return false;
      return db.prepare(`SELECT 1 FROM payloads WHERE seq > ? AND (${containing(texts)}) LIMIT 1`).get(after, ...texts) !== undefined;
    },

    lastArrival(text: string, since: string): string | null {
      return (newestWith.get(since, text) as { created_at: string } | undefined)?.created_at ?? null;
    },

    rewrite(texts: readonly string[], edit: (payload: string) => string): number {
      if (texts.length === 0) return 0;
      // The positions first and the payloads one at a time: three months of
      // them read at once is more memory than the machine has.
      const seqs = db.prepare(`SELECT seq FROM payloads WHERE ${containing(texts)}`).pluck().all(...texts) as number[];
      const read = db.prepare('SELECT payload FROM payloads WHERE seq = ?').pluck();
      const write = db.prepare('UPDATE payloads SET payload = ? WHERE seq = ?');
      const secureDelete = db.pragma('secure_delete', { simple: true });
      db.pragma('secure_delete = ON');
      try {
        let changed = 0;
        db.transaction(() => {
          for (const seq of seqs) {
            const before = read.get(seq) as string;
            const after = edit(before);
            if (after === before) continue;
            write.run(after, seq);
            changed++;
          }
        })();
        // The log beside the file still holds the old text until this.
        if (changed > 0) db.pragma('wal_checkpoint(TRUNCATE)');
        return changed;
      } finally {
        db.pragma(`secure_delete = ${secureDelete}`);
      }
    },
  };
}

interface PayloadRow {
  seq: number;
  payload: string;
}

/**
 * The rows of one page: from the front, until the next would take the page past
 * `maxChars`. Always at least one, so a payload larger than the whole budget
 * still gets through, alone.
 *
 * Takes an iterator and stops pulling from it at the budget, which is the
 * point. The store used to `.all()` up to the count limit and only then apply
 * the budget, and a page of recipe-photo payloads read that way is over a
 * gigabyte: more memory than the machine has, read synchronously, so the
 * server answered nothing while it ground.
 */
export function takeWithinBudget(rows: Iterable<PayloadRow>, maxChars: number): PayloadRow[] {
  const taken: PayloadRow[] = [];
  let chars = 0;
  for (const row of rows) {
    if (taken.length > 0 && chars + row.payload.length > maxChars) break;
    taken.push(row);
    chars += row.payload.length;
  }
  return taken;
}

/**
 * A cursor from the wire, as a sequence number.
 *
 * Anything unreadable reads as 0, which replays everything the store still
 * holds rather than skipping it. That is the safe direction and it is cheap:
 * applying a payload twice is a no-op by `syncMerge`'s tie rule, while skipping
 * one loses an edit permanently. A device sending nonsense gets a slow sync,
 * not a wrong one.
 */
export function parseCursor(since: string | null): number {
  if (since === null) return 0;
  const n = Number.parseInt(since, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
