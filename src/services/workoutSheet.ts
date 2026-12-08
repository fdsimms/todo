import { dbGetSetting, dbGetWorkoutSession, dbGetWorkoutSets, dbSetSetting } from '../db/database';
import { useSettingsStore } from '../store/useSettingsStore';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { useWorkoutSheetStore } from '../store/useWorkoutSheetStore';
import { isDemoModeActive } from '../utils/demoState';
import { WORKOUT_SHEET_TOKEN_SECURE_KEY, loadSecureKey } from '../utils/secureApiKey';
import { workoutSheetPayload, type WorkoutSheetPayload } from '../utils/workoutSheet';
import {
  WORKOUT_SHEET_PENDING_SETTING,
  parsePending,
  withPending,
  withoutPending,
  workoutSheetUrlProblem,
} from '../utils/workoutSheetQueue';

/**
 * Finished workouts to the person's own Google Sheet, for a trainer who keeps
 * their log there (docs/arch/workouts.md, "Sending workouts to a trainer's
 * sheet").
 *
 * **The far end is a small Apps Script the person deploys on the sheet**
 * (`docs/workout-sheet/Code.gs`), which runs as the sheet's owner. That is why
 * this app holds no Google sign-in and no API key: the address of the deployed
 * script, plus a token the script checks, are all it takes to add rows. The
 * address is a setting (`workoutSheetUrl`); the token is in the keychain.
 *
 * **Off until turned on, and inert without both.** `workoutSheetEnabled` ships
 * off, and nothing is sent without an address Google issued
 * (`workoutSheetUrlProblem`) and a token. What goes is the workout's rows
 * (`workoutSheetPayload`) and the token; nothing else from this app.
 *
 * **A workout is held until it is sent.** The ids waiting are a device-local
 * setting, so being offline at the gym costs nothing: the send is retried on
 * the next launch or foreground, and a failure never reaches the person as an
 * alert. A send is idempotent (the script replaces a workout's rows by their
 * key), so a retry after a reply that was lost doesn't duplicate anything.
 *
 * **Demo mode sends nothing and queues nothing.** The database is a throwaway
 * full of invented sessions, and these rows would land in the real sheet.
 */

/** A slow answer means a later retry, not a wait: Apps Script cold starts take a few seconds. */
const REQUEST_TIMEOUT_MS = 20_000;

/** Why a send failed, in terms Settings can say something about. */
export type WorkoutSheetProblem = 'unauthorized' | 'unavailable' | 'rejected';

export type WorkoutSheetSend =
  | { ok: true }
  | { ok: false; problem: WorkoutSheetProblem; detail: string | null };

/** The script's reply: `{ ok: true }`, or `{ ok: false, error: 'unauthorized' | 'bad request' | ..., detail? }`. */
function readReply(body: unknown): WorkoutSheetSend {
  const b = body as { ok?: unknown; error?: unknown; detail?: unknown } | null;
  if (b && b.ok === true) return { ok: true };
  const detail = typeof b?.detail === 'string' ? b.detail : null;
  if (b && b.error === 'unauthorized') return { ok: false, problem: 'unauthorized', detail };
  // A reply that isn't the script's at all (Google's sign-in page, an error page) means the deployment isn't open to this request.
  return { ok: false, problem: b && typeof b.error === 'string' ? 'rejected' : 'unavailable', detail };
}

/**
 * One send. The body is plain text holding JSON, which Apps Script reads from
 * `e.postData.contents`; it can't read a request header, so the token rides in
 * the body. Google answers a script's POST with a redirect to the result, which
 * `fetch` follows.
 */
export async function postWorkoutSheet(url: string, token: string, payload: WorkoutSheetPayload): Promise<WorkoutSheetSend> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token, ...payload }),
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
    if (!response.ok) return { ok: false, problem: 'unavailable', detail: null };
    return readReply(body);
  } finally {
    clearTimeout(timeout);
  }
}

/** Whether sending is switched on and has an address; the token is checked where it is read. */
export function workoutSheetConfigured(): boolean {
  if (isDemoModeActive()) return false;
  const s = useSettingsStore.getState();
  return s.workoutSheetEnabled && workoutSheetUrlProblem(s.workoutSheetUrl) === null;
}

const readPending = () => parsePending(dbGetSetting(WORKOUT_SHEET_PENDING_SETTING));
function writePending(ids: readonly string[]): void {
  dbSetSetting(WORKOUT_SHEET_PENDING_SETTING, JSON.stringify(ids));
  useWorkoutSheetStore.getState().setWaiting(ids.length);
}

/** Loads how many workouts are waiting, for Settings. */
export function refreshWorkoutSheetWaiting(): void {
  useWorkoutSheetStore.getState().setWaiting(readPending().length);
}

let flushing = false;

/**
 * Sends what is waiting, oldest first, and stops at the first failure so the
 * order is kept. A workout that has since been deleted, or has nothing done in
 * it, is dropped from the list rather than retried forever.
 */
export async function flushWorkoutSheet(): Promise<void> {
  if (flushing || !workoutSheetConfigured()) return;
  const pendingAtStart = readPending();
  if (pendingAtStart.length === 0) return;
  flushing = true;
  try {
    const token = await loadSecureKey(WORKOUT_SHEET_TOKEN_SECURE_KEY);
    if (!token) {
      useWorkoutSheetStore.getState().setHasToken(false);
      return;
    }
    const url = useSettingsStore.getState().workoutSheetUrl;
    const unit = useSettingsStore.getState().workoutUnit;
    for (const id of pendingAtStart) {
      // Read again each time: the demo switch, the setting or the list can change between sends.
      if (!workoutSheetConfigured()) return;
      const session = dbGetWorkoutSession(id);
      const payload = session
        ? workoutSheetPayload(session, dbGetWorkoutSets(id), useWorkoutStore.getState().exercises, unit, useSettingsStore.getState().workoutDistanceUnit)
        : null;
      if (!payload) {
        writePending(withoutPending(readPending(), id));
        continue;
      }
      const result = await postWorkoutSheet(url, token, payload);
      if (!result.ok) {
        useWorkoutSheetStore.getState().setProblem(result.problem, result.detail);
        return;
      }
      writePending(withoutPending(readPending(), id));
      useWorkoutSheetStore.getState().sent(new Date().toISOString());
    }
  } finally {
    flushing = false;
  }
}

/**
 * Puts a finished workout in line and tries to send it now. 'off' when sending
 * isn't switched on and set up (nothing is queued then, so the callers
 * (finishing, the watch's arrival, logging a past workout, the workout page's
 * Send again) need no check of their own), 'sent' when its rows went out, and
 * 'waiting' when it is held for a retry.
 */
export async function queueWorkoutSheet(sessionId: string): Promise<'sent' | 'waiting' | 'off'> {
  if (!workoutSheetConfigured()) return 'off';
  writePending(withPending(readPending(), sessionId));
  await flushWorkoutSheet();
  return readPending().includes(sessionId) ? 'waiting' : 'sent';
}
