/**
 * The HTTP SyncTransport: a payload store the user runs themselves (#2367).
 *
 * The second transport, and the reason there is a plural at all. CloudKit
 * carries phone to phone and cannot carry phone to anywhere else: its private
 * database is reachable outside an Apple platform only through a browser
 * sign-in whose token expires, which is no use to a server nobody is sitting
 * at. This one exists so a replica can be a peer. See docs/arch/mcp-server.md.
 *
 * It does not replace CloudKit and must not. `syncEngine` keys its cursors by
 * transport name, so the two run side by side with independent positions, and a
 * user with no server keeps exactly the sync they had.
 *
 * **The store is deliberately dumb.** Append an opaque string, read back the
 * ones after a cursor. It never parses a payload, which is what keeps the merge
 * rules on the devices where they are tested, and means the box holding the
 * data needs no idea what a task is.
 */
import { isDemoModeActive } from './demoState';
import type { PullResult, SyncTransport } from './syncEngine';
import type { PrivateLogKind, ServerSharing } from '../db/syncTracking';
import { readHeldLogs, readLogCheck, readLogRemoval, type LogCheck, type LogRemoval } from './serverLogs';

export const HTTP_SYNC_SOURCE = 'server';

/** How long the server may take to start answering before it counts as a failure. */
export const SYNC_REQUEST_TIMEOUT_MS = 20_000;

/**
 * How long reading the answer may take once it has started.
 *
 * Separate from the wait above, and longer: a page of payloads can be most of
 * `DEFAULT_PULL_MAX_CHARS` (16 MB), which on a slow phone connection takes far
 * longer than a server takes to start replying, and a page that times out is
 * retried whole, so too short a limit would never get past it. It still has to
 * exist. The wait above used to end the moment headers arrived, so a body that
 * never finished left the sync, and everything queued behind it, waiting for
 * ever.
 */
export const SYNC_BODY_TIMEOUT_MS = 120_000;

export interface HttpSyncConfig {
  /** Origin of the payload store, e.g. `https://sync.example.com`. */
  url: string;
  /** The bearer token the store was configured with. */
  token: string;
}

/**
 * Whether the user has configured this at all.
 *
 * Both halves or neither: a URL with no token cannot authenticate and a token
 * with no URL has nowhere to go, so "configured" is the one state worth having.
 * This is also the feature's opt-in, the same way a pasted API key is the
 * opt-in for the AI features rather than a switch beside them. A separate
 * toggle that also had to be on would be one more way for it to look broken.
 */
export function isHttpSyncConfigured(config: Partial<HttpSyncConfig> | null): config is HttpSyncConfig {
  return !!config?.url?.trim() && !!config?.token?.trim();
}

/** Trailing slashes are the ordinary paste error, and they double up in the path. */
function origin(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * Statuses that mean the server was not there to take the request, which is
 * what Fly's proxy answers while the machine restarts after a deploy. The app
 * never saw the request, so sending it again cannot double a push. A 504 is
 * left out: the server may have started on it.
 */
const RESTARTING_STATUSES = new Set([502, 503]);

/** How long to wait before the one retry; a restart is a few seconds, not milliseconds. */
export const SYNC_RETRY_DELAY_MS = 4_000;

/** An error that carries the response status, so `request` can tell a restart from a refusal. */
type StatusError = Error & { status?: number };

/**
 * One request, tried again once if the server was restarting.
 *
 * Without this a deploy (the MCP server redeploys on most merges to `main`)
 * put "Sync problem" on Today for a restart that was over by the time anyone
 * read it. A second 502 is a real outage and still surfaces.
 */
async function request<T>(
  config: HttpSyncConfig,
  path: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
  waitMs: number = SYNC_REQUEST_TIMEOUT_MS
): Promise<T> {
  try {
    return await requestOnce(config, path, init, read, waitMs);
  } catch (e) {
    const status = (e as StatusError | null)?.status;
    if (status === undefined || !RESTARTING_STATUSES.has(status)) throw e;
    await new Promise(resolve => setTimeout(resolve, SYNC_RETRY_DELAY_MS));
    return requestOnce(config, path, init, read, waitMs);
  }
}

async function requestOnce<T>(
  config: HttpSyncConfig,
  path: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
  waitMs: number
): Promise<T> {
  // AbortSignal.timeout would be tidier and is not in every RN runtime this
  // ships to, so the controller is spelled out.
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), waitMs);

  try {
    const response = await fetch(`${origin(config.url)}${path}`, {
      ...init,
      // Cast because this file is typechecked by two programs with different
      // libs: the app's (React Native's `AbortSignal`) and `mcp/`'s (Node's
      // global one), which disagree on `onabort`'s nullability. The value is
      // the runtime's own controller either way, so the cast is to whichever
      // type the program compiling it already believes in.
      signal: controller.signal as unknown as RequestInit['signal'],
      headers: {
        ...init.headers,
        'content-type': 'application/json',
        authorization: `Bearer ${config.token}`,
      },
    });

    if (!response.ok) {
      // The status is worth surfacing because the two common ones mean
      // different things to the person reading the settings row: 401 is a token
      // to fix, anything 5xx is a server to restart.
      const error: StatusError = new Error(
        response.status === 401
          ? 'The sync server rejected this token.'
          : `The sync server returned ${response.status}.`
      );
      error.status = response.status;
      throw error;
    }
    // Read inside the same abort, so a body that stalls fails like a server
    // that never answered instead of hanging the sync.
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), SYNC_BODY_TIMEOUT_MS);
    return await read(response);
  } catch (e) {
    // Our own timer aborted the request. Expo's native fetch reports that as
    // `fetch failed: FetchRequestCanceledException...`, never an `AbortError`,
    // so the signal is the reliable test, not the error's name.
    if (controller.signal.aborted || (e instanceof Error && e.name === 'AbortError')) {
      throw new Error('The sync server did not respond.');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Demo mode is checked here as well as in `runSync`.
 *
 * `isSyncableDatabase` already refuses a demo database before a transport is
 * reached, so this is defence in depth rather than the only guard — which is
 * the rule for anything in this app that reaches past SQLite, because the cost
 * of being wrong is somebody's invented seed data landing on their real
 * devices. It no-ops rather than throwing: a refusal is not an error to report.
 */
export function httpSyncTransport(config: HttpSyncConfig): SyncTransport {
  return {
    name: HTTP_SYNC_SOURCE,

    async push(payload: string): Promise<void> {
      if (isDemoModeActive()) return;
      await request(config, '/sync/push', { method: 'POST', body: JSON.stringify({ payload }) }, async () => {});
    },

    async pull(since: string | null): Promise<PullResult> {
      if (isDemoModeActive()) return { payloads: [], cursor: null };

      const query = since === null ? '' : `?since=${encodeURIComponent(since)}`;
      const body = await request(config, `/sync/pull${query}`, { method: 'GET' }, r => r.json() as Promise<unknown>);
      return readPullBody(body);
    },
  };
}

/**
 * How long the server may take over a check or a removal. It reads everything
 * waiting in its store first, and a removal goes through three months of
 * payloads, so the ordinary wait would give up on work that was going fine.
 */
export const SERVER_LOGS_TIMEOUT_MS = 120_000;

/** What the sync server holds of the health logs and the journal. Null in demo mode. */
export async function fetchHeldLogs(config: HttpSyncConfig): Promise<ServerSharing | null> {
  if (isDemoModeActive()) return null;
  return readHeldLogs(await request(config, '/sync/logs', { method: 'GET' }, r => r.json() as Promise<unknown>));
}

function postLogs(config: HttpSyncConfig, path: string, body: { kind: PrivateLogKind; deviceId: string; token?: string }): Promise<unknown> {
  // Not a quiet no-op like the transport's: the caller is waiting to say what happened.
  if (isDemoModeActive()) throw new Error('Demo mode doesn’t reach the sync server.');
  return request(config, path, { method: 'POST', body: JSON.stringify(body) }, r => r.json() as Promise<unknown>, SERVER_LOGS_TIMEOUT_MS);
}

/** Lists the rows a removal would delete, or says why it can't happen. Deletes nothing. */
export async function checkServerLogs(config: HttpSyncConfig, kind: PrivateLogKind, deviceId: string): Promise<LogCheck> {
  return readLogCheck(await postLogs(config, '/sync/logs/check', { kind, deviceId }));
}

/** Deletes the server's copy of the rows `token` was given for. No device loses anything. */
export async function removeServerLogs(config: HttpSyncConfig, kind: PrivateLogKind, deviceId: string, token: string): Promise<LogRemoval> {
  return readLogRemoval(await postLogs(config, '/sync/logs/remove', { kind, deviceId, token }));
}

/**
 * Parse a pull response defensively.
 *
 * Exported for its test rather than for a second caller: a store the user runs
 * is a store that can be half-upgraded or behind a proxy that rewrites bodies,
 * and the failure this avoids is a `cursor` of the wrong type being stored
 * verbatim and then handed back for ever. A malformed body reads as "nothing
 * new", which retries the same window rather than skipping it.
 */
export function readPullBody(body: unknown): PullResult {
  if (!body || typeof body !== 'object') return { payloads: [], cursor: null };
  const raw = body as { payloads?: unknown; cursor?: unknown };

  const payloads = Array.isArray(raw.payloads)
    ? raw.payloads.filter((p): p is string => typeof p === 'string')
    : [];
  const cursor = typeof raw.cursor === 'string' && raw.cursor !== '' ? raw.cursor : null;

  return { payloads, cursor };
}
