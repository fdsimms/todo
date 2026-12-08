import { isDemoModeActive } from '../utils/demoState';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  recordmendationsStatusUrl,
  type RecordmendationsGroup,
  type RecordmendationsSnapshot,
} from '../utils/recordmendationsTasks';

/**
 * The person's own Recordmendations server, over the network: for each group,
 * today's album and whether it's answered, and whether a pick is theirs
 * (`GET /status` in fdsimms/recordmendations). `services/franki.ts` is the
 * sibling.
 *
 * **It needs the server's address and a status key** the person made in
 * Recordmendations' Settings, which opens that one route and nothing else. The
 * address is a setting (`recordmendationsServer`); the key lives in the
 * keychain (`RECORDMENDATIONS_KEY_SECURE_KEY`). The generator's own switch
 * (`recordmendationsTasks`, off by default) gates every read, so there is no
 * traffic until somebody turns this on and gives it both. What is sent is the
 * key and a plain GET; nothing from this app goes with it. Nothing is stored:
 * the snapshot lives in `useRecordmendationsStore`'s memory.
 */

const REQUEST_TIMEOUT_MS = 15_000;

export type RecordmendationsProblem = 'unauthorized' | 'notFound' | 'unavailable';

export type RecordmendationsRead =
  | { ok: true; snapshot: RecordmendationsSnapshot }
  | { ok: false; problem: RecordmendationsProblem; detail: string | null };

function groupFrom(item: unknown): RecordmendationsGroup | null {
  const g = item as { id?: unknown; name?: unknown; today?: unknown; pick?: unknown } | null;
  if (!g || typeof g.id !== 'string' || !g.id || typeof g.name !== 'string') return null;
  const t = g.today as { kind?: unknown; title?: unknown; artist?: unknown; from?: unknown; done?: unknown; url?: unknown } | null;
  const p = g.pick as { forName?: unknown; club?: unknown } | null;
  return {
    id: g.id,
    name: g.name,
    today: t && typeof t.title === 'string' && typeof t.artist === 'string'
      ? {
          kind: typeof t.kind === 'string' ? t.kind : 'album',
          title: t.title,
          artist: t.artist,
          from: typeof t.from === 'string' ? t.from : '',
          done: t.done === true,
          url: typeof t.url === 'string' && /^https?:\/\//i.test(t.url) ? t.url : '',
        }
      : null,
    pick: p && typeof p === 'object'
      ? { forName: typeof p.forName === 'string' ? p.forName : null, club: p.club === true }
      : null,
  };
}

/** The status route's answer as a snapshot. Null when the body isn't a status at all. */
export function recordmendationsSnapshotFrom(body: unknown, fetchedAt: string): RecordmendationsSnapshot | null {
  const b = body as { dayKey?: unknown; groups?: unknown } | null;
  if (!b || typeof b.dayKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.dayKey) || !Array.isArray(b.groups)) return null;
  const seen = new Set<string>();
  const groups: RecordmendationsGroup[] = [];
  for (const item of b.groups) {
    const g = groupFrom(item);
    if (!g || seen.has(g.id)) continue;
    seen.add(g.id);
    groups.push(g);
  }
  return { fetchedAt, dayKey: b.dayKey, groups };
}

function problemForStatus(status: number): RecordmendationsProblem {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404) return 'notFound';
  return 'unavailable';
}

/**
 * One read of the server. Null when it didn't try (the switch is off, demo
 * mode, no address or no key); `{ ok: false }` when it tried and the server or
 * the network said no, with the reason.
 */
export async function fetchRecordmendations(token: string): Promise<RecordmendationsRead | null> {
  if (isDemoModeActive()) return null;
  const settings = useSettingsStore.getState();
  if (!settings.recordmendationsTasks) return null;
  const url = recordmendationsStatusUrl(settings.recordmendationsServer);
  if (!url || !token) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        // Cast for the reason httpSyncTransport.ts gives: mcp/ typechecks against Node's fetch.
        signal: controller.signal as unknown as RequestInit['signal'],
      });
    } catch {
      return { ok: false, problem: 'unavailable', detail: null };
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      const error = (body as { error?: unknown } | null)?.error;
      return {
        ok: false,
        problem: problemForStatus(response.status),
        detail: typeof error === 'string' && response.status !== 401 ? error : null,
      };
    }
    const snapshot = recordmendationsSnapshotFrom(body, new Date().toISOString());
    return snapshot ? { ok: true, snapshot } : { ok: false, problem: 'unavailable', detail: null };
  } finally {
    clearTimeout(timeout);
  }
}
