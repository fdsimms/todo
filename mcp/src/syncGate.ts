/**
 * When the replica syncs with the payload store, and that it never does so
 * twice at once.
 *
 * Every tool call refreshes the replica before it answers, throttled, so a
 * question asked after the phone changed something gets the new answer (see
 * `fresh`). Writes push straight after they land (see `afterWrite`). Both go
 * through one queue, because two runs at once is the race `runSyncAll` runs
 * its transports in sequence to avoid: one run's apply lands between the
 * other's push and its cursor advance, and that change is pushed straight
 * back. A catch-up longer than the throttle (a first sync, a backlog of recipe
 * photos) used to let the next tool call start a second run beside it.
 *
 * Kept out of server.ts so it runs in the repo's jest: that file imports the
 * MCP SDK and is the one place in mcp/ that can hold no logic.
 */

export interface SyncGate {
  /**
   * Before a read: wait out a run already going, which is the freshness the
   * read wants, or start one if the last began longer ago than the throttle.
   * Either wait ends at `readWaitMs`, and the read answers from what is there.
   */
  fresh(): Promise<void>;
  /**
   * After a write: queue a run behind any in flight. Joining that run instead
   * would miss the write, since it read the database before the write existed.
   * Waits at most `writeWaitMs`. Resolves `sent` when the push finished in
   * time, `failed` when it finished without sending, and `pending` when it is
   * still running. The write is already in the replica in all three, so the
   * caller answers instead of holding the request open until a client gives up.
   */
  afterWrite(): Promise<PushOutcome>;
  /**
   * Runs `work` with no sync beside it: behind any run in flight, with every
   * later one behind it. For work a half-finished sync would undo (a run that
   * has already read rows puts them back after they were deleted). It may call
   * the sync itself, since nothing else is running one.
   */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
}

export type PushOutcome = 'sent' | 'pending' | 'failed';

/**
 * Why a run that resolved didn't send, or null when it did. `runSync` reports a
 * failure in its result instead of throwing, so a run that resolved is not one
 * that sent. A `problem` with `pushed` set is a pull that failed after the push.
 */
function unsentReason(result: unknown): string | null {
  const { problem, pushed } = (result ?? {}) as { problem?: string | null; pushed?: boolean };
  return problem && !pushed ? problem : null;
}

/**
 * How long a read waits for a sync before answering from the database as it
 * stands. A sync that never finished used to hold every read behind it for
 * ever, so one stuck request froze every tool. Writes still queue behind the
 * run in flight, since what they push depends on its order.
 */
export const READ_WAIT_MS = 20_000;

/**
 * How long a write waits for its push before answering. Under the 30s a
 * connector allows for a whole call, which the sync before the write (up to
 * READ_WAIT_MS) and a preview can already have spent some of.
 */
export const WRITE_WAIT_MS = 10_000;

export function createSyncGate(
  sync: () => Promise<unknown>,
  throttleMs: number,
  now: () => number = Date.now,
  onError: (e: unknown) => void = () => {},
  readWaitMs: number = READ_WAIT_MS,
  onSlow: () => void = () => {},
  writeWaitMs: number = WRITE_WAIT_MS,
  onSlowPush: () => void = () => {}
): SyncGate {
  let lastStartedAt: number | null = null;
  let inFlight: Promise<boolean> | null = null;

  // Resolves false when the run didn't send what it had.
  const queue = (): Promise<boolean> => {
    const run = (inFlight ?? Promise.resolve()).then(async () => {
      lastStartedAt = now();
      try {
        const problem = unsentReason(await sync());
        if (problem === null) return true;
        onError(new Error(problem));
        return false;
      } catch (e) {
        // Swallowed on purpose: a store that is down should mean slightly
        // stale answers, not no answers.
        onError(e);
        return false;
      }
    });
    inFlight = run;
    void run.then(() => {
      if (inFlight === run) inFlight = null;
    });
    return run;
  };

  // The run itself carries on; only this read stops waiting for it.
  const atMost = (run: Promise<unknown>): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<void>(resolve => {
      timer = setTimeout(() => {
        onSlow();
        resolve();
      }, readWaitMs);
    });
    return Promise.race([run.then(() => {}), gaveUp]).finally(() => clearTimeout(timer));
  };

  return {
    exclusive<T>(work: () => Promise<T>): Promise<T> {
      const run = (inFlight ?? Promise.resolve()).then(work);
      // What waits behind this only needs to know it ended, not how.
      const ended = run.then(() => true, () => false);
      inFlight = ended;
      void ended.then(() => {
        if (inFlight === ended) inFlight = null;
      });
      return run;
    },
    fresh() {
      if (inFlight) return atMost(inFlight);
      if (lastStartedAt !== null && now() - lastStartedAt <= throttleMs) return Promise.resolve();
      return atMost(queue());
    },
    async afterWrite() {
      const run = queue();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const gaveUp = new Promise<'pending'>(resolve => {
        timer = setTimeout(() => {
          onSlowPush();
          resolve('pending');
        }, writeWaitMs);
      });
      try {
        return await Promise.race([run.then((ok): PushOutcome => (ok ? 'sent' : 'failed')), gaveUp]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
