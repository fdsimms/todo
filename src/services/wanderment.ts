/**
 * The person's own Wanderment, over the network: signing in and the trips it keeps in step
 * (`/api/connected` in fdsimms/trip-planner). What crosses over is decided by `utils/wandermentSync.ts`.
 *
 * **The switch is being connected**, which ships off: nothing is sent until the person taps Connect in Settings, and
 * Disconnect drops the sign-in. It's OAuth with PKCE, so no password or key is typed here: Wanderment asks in the browser
 * and sends back `dundundun://wanderment`. The tokens live in the keychain. What goes out is the titles, days and
 * done-ness of the tasks in a project paired with a trip, never their notes or subtasks.
 *
 * The native modules are required where used, for `secureApiKey.ts`'s reason: the stores load in Jest and the MCP server.
 */

import { isDemoModeActive } from '../utils/demoState';
import { REDIRECT_URI, type WandermentTrip, type WandermentTripTask } from '../utils/wandermentSync';

const SIGN_IN_KEY = 'wandermentSignIn';
const PENDING_KEY = 'wandermentPending';
const REQUEST_TIMEOUT_MS = 15_000;

const secureStore = (): typeof import('expo-secure-store') => require('expo-secure-store');
const expoCrypto = (): typeof import('expo-crypto') => require('expo-crypto');

interface SignIn { server: string; clientId: string; access: string; refresh: string; expiresAt: number }
interface Pending { server: string; clientId: string; verifier: string; state: string }

export interface WandermentTripCard { id: string; title: string; startsOn: string | null; endsOn: string | null }

/** `signedOut`: the sign-in no longer works and the person has to connect again. */
export class WandermentError extends Error {
  constructor(readonly problem: 'signedOut' | 'conflict' | 'unavailable') {
    super(problem);
  }
}

async function read<T>(key: string): Promise<T | null> {
  try {
    const raw = await secureStore().getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function request(url: string, init: { method: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; body: unknown }> {
  if (isDemoModeActive()) throw new WandermentError('unavailable');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    // Cast for the reason httpSyncTransport.ts gives: mcp/ typechecks against Node's fetch.
    const response = await fetch(url, { ...init, signal: controller.signal as unknown as RequestInit['signal'] });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return { status: response.status, body };
  } catch {
    throw new WandermentError('unavailable');
  } finally {
    clearTimeout(timeout);
  }
}

const json = (method: string, body: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const base64Url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomSecret = () => Array.from(expoCrypto().getRandomBytes(32), b => b.toString(16).padStart(2, '0')).join('');

/** Registers with the server and returns the page to open in the browser. */
export async function beginWandermentSignIn(server: string): Promise<string> {
  const registered = await request(`${server}/oauth/register`, json('POST', { client_name: 'dundundun', redirect_uris: [REDIRECT_URI] }));
  const clientId = (registered.body as { client_id?: unknown } | null)?.client_id;
  if (typeof clientId !== 'string') throw new WandermentError('unavailable');
  const crypto = expoCrypto();
  const pending: Pending = { server, clientId, verifier: randomSecret(), state: randomSecret() };
  const challenge = base64Url(await crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256, pending.verifier, { encoding: crypto.CryptoEncoding.BASE64 }));
  // Kept, not held in memory: iOS may close the app while the browser is up.
  await secureStore().setItemAsync(PENDING_KEY, JSON.stringify(pending));
  const query = Object.entries({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT_URI, state: pending.state,
    code_challenge: challenge, code_challenge_method: 'S256',
  }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${server}/oauth/authorize?${query}`;
}

async function tokens(server: string, form: Record<string, string>, clientId: string): Promise<SignIn> {
  const answer = await request(`${server}/oauth/token`, json('POST', { ...form, client_id: clientId }));
  const t = answer.body as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown } | null;
  if (answer.status === 400 || answer.status === 401) throw new WandermentError('signedOut');
  if (typeof t?.access_token !== 'string' || typeof t.refresh_token !== 'string') throw new WandermentError('unavailable');
  const seconds = typeof t.expires_in === 'number' ? t.expires_in : 3600;
  const signIn: SignIn = { server, clientId, access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + seconds * 1000 };
  await secureStore().setItemAsync(SIGN_IN_KEY, JSON.stringify(signIn));
  return signIn;
}

/** The browser came back. 'ignored' when it isn't an answer to the sign-in that was started. */
export async function finishWandermentSignIn(url: string): Promise<'connected' | 'declined' | 'ignored'> {
  const pending = await read<Pending>(PENDING_KEY);
  if (!pending) return 'ignored';
  const params = new Map(
    (url.split('?')[1] ?? '').split('&').map(pair => {
      const [k, v = ''] = pair.split('=');
      return [k, decodeURIComponent(v.replace(/\+/g, ' '))] as const;
    }),
  );
  if (params.get('state') !== pending.state) return 'ignored';
  await secureStore().deleteItemAsync(PENDING_KEY);
  const code = params.get('code');
  if (!code) return 'declined';
  await tokens(pending.server, { grant_type: 'authorization_code', code, code_verifier: pending.verifier, redirect_uri: REDIRECT_URI }, pending.clientId);
  return 'connected';
}

export async function hasWandermentSignIn(): Promise<boolean> {
  return (await read<SignIn>(SIGN_IN_KEY)) !== null;
}

export async function forgetWandermentSignIn(): Promise<void> {
  await secureStore().deleteItemAsync(SIGN_IN_KEY);
  await secureStore().deleteItemAsync(PENDING_KEY);
}

// One refresh at a time: the server takes each refresh token once.
let refreshing: Promise<SignIn> | null = null;

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  let signIn = await read<SignIn>(SIGN_IN_KEY);
  if (!signIn) throw new WandermentError('signedOut');
  if (signIn.expiresAt - Date.now() < 60_000) {
    const { server, refresh, clientId } = signIn;
    refreshing ??= tokens(server, { grant_type: 'refresh_token', refresh_token: refresh }, clientId).finally(() => { refreshing = null; });
    signIn = await refreshing;
  }
  const answer = await request(`${signIn.server}${path}`, {
    method,
    headers: { Authorization: `Bearer ${signIn.access}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (answer.status === 401) throw new WandermentError('signedOut');
  if (answer.status === 409) throw new WandermentError('conflict');
  if (answer.status >= 300) throw new WandermentError('unavailable');
  return answer.body;
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const day = (v: unknown) => (isDay(v) ? v : null);

export async function fetchWandermentTrips(): Promise<WandermentTripCard[]> {
  const body = (await call('GET', '/api/connected/trips')) as { trips?: unknown } | null;
  if (!body || !Array.isArray(body.trips)) throw new WandermentError('unavailable');
  return body.trips.flatMap((t: Record<string, unknown>) =>
    typeof t?.id === 'string' && typeof t.title === 'string' ? [{ id: t.id, title: t.title, startsOn: day(t.startsOn), endsOn: day(t.endsOn) }] : []);
}

export async function fetchWandermentTrip(tripId: string, today: string, keys: string[]): Promise<WandermentTrip> {
  const body = (await call('POST', `/api/connected/trips/${encodeURIComponent(tripId)}`, { today, keys })) as Partial<WandermentTrip> | null;
  // A short answer would read as everything having been removed, so it's refused whole.
  const whole = body && typeof body.rev === 'number' && Array.isArray(body.todos) && Array.isArray(body.tasks) && body.settled
    && body.tasks.every((t: Partial<WandermentTripTask>) => typeof t.key === 'string' && typeof t.title === 'string' && typeof t.path === 'string')
    && body.todos.every(t => typeof t.title === 'string' && (typeof t.id === 'string' || typeof t.ref === 'string'));
  if (!whole) throw new WandermentError('unavailable');
  return body as WandermentTrip;
}

export async function saveWandermentTrip(tripId: string, payload: unknown): Promise<void> {
  await call('PUT', `/api/connected/trips/${encodeURIComponent(tripId)}`, payload);
}

export async function unpairWandermentTrip(tripId: string): Promise<void> {
  await call('DELETE', `/api/connected/trips/${encodeURIComponent(tripId)}`);
}
