/**
 * Sync state, and the one place a sync is ever started (#1551).
 *
 * Thin on purpose. Everything that decides what happens is already tested
 * elsewhere — the merge rules in utils/syncMerge, the loop in utils/syncEngine,
 * the transport in utils/cloudKitTransport. What lives here is the state a
 * screen can render and the guard against two syncs running at once.
 *
 * **Opt-in, and off by default.** This is the only feature in the app that
 * sends user data anywhere except the one AI call, so it does nothing at all
 * until the user turns it on. The flag is a settings row (`syncEnabled`),
 * which is deliberately *not* on the allowlist of settings that sync — a
 * device must not be able to switch the feature on for another one.
 */
import { create } from 'zustand';
import { CATCH_UP_SYNC_TIMEOUT_MS, catchUpWaitsForSync } from '../utils/catchUpSync';
import { getCurrentDayStartMs } from '../utils/dateUtils';
import { isDemoModeActive } from '../utils/demoState';
import {
  dbEraseForSyncJoin,
  dbGetDeviceId,
  dbGetSetting,
  dbGetSyncCursor,
  dbHasLocalChangesSince,
  dbHasOwnSyncData,
  dbSetSetting,
  dbSetSyncCursor,
} from '../db/database';
import {
  PRIVATE_LOG_GROUPS, SERVER_SHARING_KEY_PREFIX, serverSharingKey, type PrivateLogKind, type ServerSharing,
  SYNC_ENABLED_SETTING,
} from '../db/syncTracking';
import { CLOUDKIT_SOURCE, cloudKitTransport, cloudKitUnavailableReason, isCloudKitSyncAvailable } from '../utils/cloudKitTransport';
import { HTTP_SYNC_SOURCE, httpSyncTransport, isHttpSyncConfigured } from '../utils/httpSyncTransport';
import {
  loadSecureKey,
  makeSecureKeyReadableWhileLocked,
  saveSecureKey,
  SYNC_TOKEN_READABLE_LOCKED_SETTING,
  SYNC_TOKEN_SECURE_KEY,
} from '../utils/secureApiKey';
import { databaseSyncLocal } from '../utils/syncLocal';
import { deleteUnreferencedImages, recipeImagePaths } from '../utils/recipeImageSync';
import {
  joinAfterErasing,
  pushCursorKey,
  runSyncAll,
  summarizeRuns,
  type SyncSummary,
  type SyncTransport,
  type SyncWithholding,
} from '../utils/syncEngine';
import { describeApply, type ApplyReport } from '../utils/syncMerge';
import { logError } from '../utils/errorLog';

const LAST_SYNCED_KEY = 'syncLastSyncedAt';
const SERVER_URL_KEY = 'syncServerUrl';
export const SERVER_HEALTH_LOGS_KEY = 'syncServerHealthLogs';
/**
 * Where the server's push cursor has to go back to before health logs are
 * next sent. Absent means from the very start, which is the default: off
 * since the first sync, so nothing was ever sent. `NOTHING_OWED` means they
 * are on and caught up.
 */
export const SERVER_HEALTH_RESEND_KEY = 'syncServerHealthResendFrom';
export const NOTHING_OWED = 'none';
/** The journal's own switch and resend mark, the same pair as the health logs'. */
export const SERVER_JOURNAL_KEY = 'syncServerJournal';
export const SERVER_JOURNAL_RESEND_KEY = 'syncServerJournalResendFrom';

/** A push cursor older than every row, so a rewind to it resends everything. */
export const SYNC_EPOCH = '1970-01-01T00:00:00.000Z';

/**
 * What a transport may not send, given which of the two private groups this
 * device has switched on for it. iCloud passes neither, so it never gets
 * either (see HEALTH_SYNC_TABLES); undefined when nothing is held back.
 */
export function withholdingFor(opts: { healthLogs: boolean; journal: boolean }): SyncWithholding | undefined {
  const held = (Object.keys(PRIVATE_LOG_GROUPS) as PrivateLogKind[]).filter(kind => !opts[kind]).map(kind => PRIVATE_LOG_GROUPS[kind]);
  const tables = held.flatMap(group => group.tables);
  const settingKeys = held.flatMap(group => group.settingKeys);
  return tables.length + settingKeys.length > 0 ? { tables, settingKeys } : undefined;
}

/**
 * Write this device's report of its two switches (`SERVER_SHARING_KEY_PREFIX`),
 * so the MCP server can tell a log that isn't sent from one that is empty.
 * Only when it differs from what is stored: rewriting it on every launch would
 * restamp the row and send it again for nothing.
 */
export function reportServerSharing(sharing: ServerSharing): void {
  const key = serverSharingKey(dbGetDeviceId());
  const value = JSON.stringify({ healthLogs: sharing.healthLogs, journal: sharing.journal });
  if (dbGetSetting(key) !== value) dbSetSetting(key, value);
}

/**
 * Turning health logs off: remember where the server's cursor stood.
 *
 * A withheld row is refused rather than left pending, so the cursor moves past
 * it like any other, and turning the switch back on has to rewind to here (see
 * `settleHealthLogResend`). An existing mark is kept, since an earlier one
 * covers more. Safe to run mid-sync: a run in flight can only move the cursor
 * forward past this mark, which makes the eventual resend larger, never short.
 */
export function markHealthLogsWithheld(resendKey: string = SERVER_HEALTH_RESEND_KEY): void {
  if (dbGetSetting(resendKey) !== NOTHING_OWED) return;
  dbSetSetting(resendKey, dbGetSyncCursor(pushCursorKey(HTTP_SYNC_SOURCE)) ?? SYNC_EPOCH);
}

/**
 * With health logs on, rewind the server's cursor to whatever is owed.
 *
 * Run at the start of a sync, under its lock, never from the switch itself: a
 * run already pushing writes its own `until` over the cursor when it lands, and
 * would undo a rewind made while it was in the air, losing every log written
 * while the switch was off. Only ever moves the cursor back; a server never
 * synced has no cursor and reads everything anyway.
 *
 * The resend repeats rows the server already has. Applying a row twice is a
 * no-op under `remoteRowWins`' tie rule, so that costs bandwidth and nothing
 * else.
 */
export function settleHealthLogResend(resendKey: string = SERVER_HEALTH_RESEND_KEY): void {
  const owed = dbGetSetting(resendKey);
  if (owed === NOTHING_OWED) return;

  const key = pushCursorKey(HTTP_SYNC_SOURCE);
  const from = owed || SYNC_EPOCH;
  const current = dbGetSyncCursor(key);
  if (current !== null && from < current) dbSetSyncCursor(key, from);
  dbSetSetting(resendKey, NOTHING_OWED);
}

/**
 * The sync server holds nothing of a group, so nothing counts as sent: turning
 * its switch back on has to send all of it, not only what was written since the
 * switch went off. Only moves a mark that is there, so a switch that is on is
 * left alone. A device that didn't do the removing gets here too, from the
 * server's own answer (`useServerLogsStore`).
 */
export function markNothingSent(kind: PrivateLogKind): void {
  const key = kind === 'healthLogs' ? SERVER_HEALTH_RESEND_KEY : SERVER_JOURNAL_RESEND_KEY;
  const mark = dbGetSetting(key);
  if (mark && mark !== NOTHING_OWED && mark !== SYNC_EPOCH) dbSetSetting(key, SYNC_EPOCH);
}

/**
 * When this device last sent the sync server everything. Device-local: it is not
 * on the synced-settings list, and means nothing to a peer.
 */
export const SERVER_SNAPSHOT_SENT_KEY = 'syncServerSnapshotSentAt';
/** About how often the whole database is sent again. The server keeps 90 days. */
export const SERVER_SNAPSHOT_EVERY_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Send the sync server everything again about every 30 days.
 *
 * The server prunes payloads older than 90 days (mcp/src/syncStore.ts), and the
 * push cursor only moves forward, so a row nobody has edited since the first
 * sync was held by one payload that is later forgotten. A phone or replica that
 * joins afterwards receives only the rows edited recently, and the older
 * recipes, people, templates and settings never arrive, with nothing to say so.
 * A full resend inside the window keeps a complete copy on the server.
 *
 * Rewinds the push cursor to the very start, as the health-log resend does, at
 * the start of a sync and under its lock. The rows repeat what the server has,
 * which applying twice makes a no-op, so the cost is bandwidth for the rows only
 * (recipe images are tracked separately and are not sent again). A server never
 * pushed to has no cursor and reads everything anyway, so that case only starts
 * the clock. A device that has pushed but never recorded this (every install
 * before it existed) is due now, since the window may already have forgotten
 * rows. The rewind stands until a push succeeds, so a failed run is not lost.
 */
export function settleServerSnapshot(now: Date = new Date()): void {
  const key = pushCursorKey(HTTP_SYNC_SOURCE);
  const last = dbGetSetting(SERVER_SNAPSHOT_SENT_KEY);
  if (dbGetSyncCursor(key) === null) {
    if (!last) dbSetSetting(SERVER_SNAPSHOT_SENT_KEY, now.toISOString());
    return;
  }
  const lastMs = last ? Date.parse(last) : NaN;
  if (Number.isFinite(lastMs) && now.getTime() - lastMs < SERVER_SNAPSHOT_EVERY_MS) return;
  dbSetSyncCursor(key, SYNC_EPOCH);
  dbSetSetting(SERVER_SNAPSHOT_SENT_KEY, now.toISOString());
}

export type SyncPhase = 'idle' | 'syncing';

/** Where a device joins sync: iCloud, or a sync server the person runs. */
export type SyncDestination = 'icloud' | 'server';

/** How `eraseAndJoin` ended. Only `joined` erased anything. */
export type EraseAndJoinOutcome =
  | { status: 'joined' }
  /** The destination holds nothing yet. */
  | { status: 'nothing-to-join' }
  | { status: 'failed'; reason: string };

/**
 * Set once this device has chosen what happens to its data on joining sync
 * (`keepAndJoin` or `eraseAndJoin`), so it is asked once, not once per
 * destination. Device-local: never synced, never in a backup.
 */
export const JOIN_DECIDED_KEY = 'syncJoinDecided';

function sourceOf(destination: SyncDestination): string {
  return destination === 'icloud' ? CLOUDKIT_SOURCE : HTTP_SYNC_SOURCE;
}

/**
 * Whether joining `destination` has to ask first what happens to this
 * device's data: it has never synced there, has not answered already, and
 * holds something a person entered. Sync is two-way with no device in
 * charge, so a device joining with data of its own sends it to every other
 * device, and this is the one moment it can choose not to. A device that has
 * synced is already a peer, and an empty one has nothing to send.
 */
export function joinChoiceNeeded(destination: SyncDestination): boolean {
  const source = sourceOf(destination);
  return dbGetSetting(JOIN_DECIDED_KEY) !== '1'
    && dbGetSyncCursor(pushCursorKey(source)) === null
    && dbGetSyncCursor(`${source}:pull`) === null
    && dbHasOwnSyncData();
}

/** What `eraseAndJoin`'s caller is handed: the calendar events the erased rows held. */
export type ErasedEvents = Pick<ApplyReport, 'removedMealEvents' | 'removedTaskEvents'>;

interface SyncState {
  initialized: boolean;
  enabled: boolean;
  /** False when the build has no native module — not when iCloud is signed out. */
  supported: boolean;
  phase: SyncPhase;
  /** ISO timestamp of the last sync that completed without error. */
  lastSyncedAt: string | null;
  /** Why the last attempt failed, or why sync can't run. Null when fine. */
  problem: string | null;
  /**
   * The `problem` text the person dismissed from Today's banner. In memory
   * only, so a problem that is still there after a relaunch is shown again,
   * and a different problem shows even in the same session (`selectSyncBannerProblem`).
   * Matched on the whole text, so a problem's sentence must not carry detail
   * that changes between syncs (a record id, a raw error): that goes to the
   * error log instead (`describeImageProblem`).
   */
  dismissedProblem: string | null;
  /** Hides Today's banner for the current problem. Settings still shows it. */
  dismissProblem: () => void;
  /** What the last successful sync brought in, for the status line. */
  lastSummary: string | null;
  /**
   * Bumped whenever a sync writes recipe photos to this device (#2704). A photo
   * can arrive in a sync that changes no row, and then nothing else re-renders
   * a recipe still showing that its photo isn't here, so the recipe screens
   * read this to look again.
   */
  recipeImagesVersion: number;

  /**
   * The payload store's origin, or '' for none. Its token lives in the
   * keychain, never here and never in the settings table — it is a credential,
   * and `secureApiKey.ts` is where this app puts those.
   */
  serverUrl: string;
  /** Whether a token is stored, which is all a settings row may say about one. */
  hasServerToken: boolean;
  /**
   * Whether the mood, medication, food and workout logs go to the sync server. Off by
   * default, and per device like the server address itself. iCloud never gets
   * them either way (see HEALTH_SYNC_TABLES).
   */
  serverHealthLogs: boolean;
  /**
   * Whether journal entries and dreams go to the sync server, and so to the
   * MCP server reading it. Its own switch, off by default and per device
   * (see JOURNAL_SYNC_TABLES); iCloud never gets them either way.
   */
  serverJournal: boolean;
  /**
   * A sync server is set up, but this device hasn't chosen what happens to
   * its own data yet (`joinChoiceNeeded`), so nothing is sent to it until it
   * does. The Settings row that asks reads this.
   */
  serverHeld: boolean;

  initialize: () => void;
  setEnabled: (enabled: boolean) => Promise<void>;
  /**
   * Joins `destination` keeping this device's data, which is merged with the
   * other devices' and sent to them, and records the choice.
   */
  keepAndJoin: (destination: SyncDestination) => Promise<void>;
  /**
   * Erases this device and joins `destination` holding only what is there,
   * so nothing that was only here is sent anywhere. Also how a device already
   * syncing replaces its data. `afterErase` runs straight after the erase,
   * before anything is awaited, and is where the caller reloads the stores,
   * drops every undo history and deletes the calendar events it is handed.
   */
  eraseAndJoin: (destination: SyncDestination, afterErase: (erased: ErasedEvents) => void) => Promise<EraseAndJoinOutcome>;
  setServerUrl: (url: string) => void;
  setServerToken: (token: string) => Promise<boolean>;
  setServerHealthLogs: (on: boolean) => void;
  setServerJournal: (on: boolean) => void;
  /** Runs a sync if one isn't already running. Safe to call on every foreground. */
  syncNow: () => Promise<SyncSummary | null>;
}

/**
 * The transports this device is set up for, in the order they run.
 *
 * iCloud first because it is the one most users have and the one whose failure
 * is most likely to be transient; a server the user runs is the one they can go
 * and restart. Neither depends on the other, and either may be absent.
 */
type SyncConfig = { enabled: boolean; serverUrl: string; serverHealthLogs: boolean; serverJournal: boolean };

/**
 * iCloud, which never gets the health logs or the journal (see
 * HEALTH_SYNC_TABLES), nor the sharing reports, every device's: they are for
 * the server, and a phone relays rows it pulled from one transport to the other.
 */
function iCloudTransport(): SyncTransport {
  const withhold = withholdingFor({ healthLogs: false, journal: false })!;
  return { ...cloudKitTransport(), withhold: { ...withhold, settingKeyPrefixes: [SERVER_SHARING_KEY_PREFIX] } };
}

/**
 * The sync server's transport, holding back what this device hasn't switched
 * on for it. Deletions from those tables still go: entries sent while a switch
 * was on stay on the server after it is turned off, and deleting one here has
 * to delete that copy too. No recipe photos: nothing on the server reads one, and a store
 * full of them is what a replica and every other device then has to page
 * through. iCloud still carries them between Apple devices.
 */
function serverTransport(config: { url: string; token: string }, state: SyncConfig): SyncTransport {
  const server = { ...httpSyncTransport(config), sendsImages: false };
  const withhold = withholdingFor({ healthLogs: state.serverHealthLogs, journal: state.serverJournal });
  return withhold ? { ...server, withhold: { ...withhold, sendsDeletions: true } } : server;
}

async function configuredTransports(state: SyncConfig): Promise<SyncTransport[]> {
  const transports: SyncTransport[] = [];
  if (state.enabled && isCloudKitSyncAvailable()) transports.push(iCloudTransport());

  const token = await loadSecureKey(SYNC_TOKEN_SECURE_KEY);
  const config = { url: state.serverUrl, token };
  // Held until this device has said what happens to its data (serverHeld).
  // iCloud needs no such check: its switch only turns on once that's asked.
  if (isHttpSyncConfigured(config) && !joinChoiceNeeded('server')) transports.push(serverTransport(config, state));

  return transports;
}

// See syncNow: claimed synchronously, so two calls can't both reach runSyncAll.
let syncInFlight = false;
// When the claim above was taken, or null when whoever holds it must not be
// abandoned (`eraseAndJoin`, which deletes rows). Read only by `syncNow`.
let syncClaimedAt: number | null = null;
// Which claim is current. A run that was abandoned (below) finishes later and
// must not release, or overwrite the phase of, the run that replaced it.
let syncClaimId = 0;
/**
 * How long a sync may hold the claim before the next `syncNow` stops waiting
 * for it. Every request the HTTP transport makes gives up after
 * `SYNC_REQUEST_TIMEOUT_MS`, but a CloudKit call has no timeout of its own, and
 * iOS can suspend the app mid-call so that it never answers. Without this the
 * claim is held for the rest of the process: the foreground return, the
 * 15-second tick and the unsent-changes probe all see a sync "running" and
 * return, and only a cold start clears it. Generous on purpose, since a run
 * abandoned while it is merely slow overlaps the one that replaces it.
 */
export const SYNC_CLAIM_STALE_MS = 3 * 60_000;
// A sync asked for while one was running. That run may already have read its
// push window, so an edit that prompted the ask would otherwise wait for the
// next tick; the running call goes round once more instead.
let syncAgain = false;
/** Rounds one `syncNow` call may run back to back, so a steady stream of asks can't hold it forever. */
const MAX_SYNC_ROUNDS = 3;
// The call that holds the claim, so `whenSyncIdle` can wait for its rounds.
let currentRun: Promise<SyncSummary | null> | null = null;

/**
 * Resolves once no sync is running, follow-up rounds included. A `syncNow`
 * that lands mid-run returns at once and leaves its work to the running call,
 * so a caller that has to know the work is done (a silent push, which iOS
 * stops waiting for once told) waits on this instead.
 */
export function whenSyncIdle(): Promise<void> {
  return currentRun ? currentRun.then(() => undefined, () => undefined) : Promise.resolve();
}

/**
 * Whether this device has to sync before it runs the day's catch-up passes
 * (`catchUpWaitsForSync`, which says why). Read synchronously, so the launch
 * sequence can decide before the first frame whether those passes run now.
 */
export function catchUpWaitsNow(): boolean {
  const s = useSyncStore.getState();
  if (isDemoModeActive()) return false;
  return catchUpWaitsForSync({
    syncing: (s.supported && s.enabled) || (!!s.serverUrl && s.hasServerToken && !s.serverHeld),
    lastSyncedAt: s.lastSyncedAt,
    dayStartMs: getCurrentDayStartMs(),
  });
}

/**
 * Syncs first when `catchUpWaitsNow` says to, and resolves once that sync and
 * its follow-up rounds are done, or after `timeoutMs`, whichever is sooner. A
 * failed sync resolves too: the passes still have to run on a device that's
 * offline. Resolves at once when no wait is needed.
 */
export async function syncBeforeCatchUp(timeoutMs = CATCH_UP_SYNC_TIMEOUT_MS): Promise<void> {
  if (!catchUpWaitsNow()) return;
  await syncAndWait(timeoutMs);
}

/**
 * Syncs, joining one already running, and waits for it to end however it ends.
 * False when it was still going after `timeoutMs`.
 */
export async function syncAndWait(timeoutMs: number): Promise<boolean> {
  const synced = (async () => {
    await useSyncStore.getState().syncNow();
    await whenSyncIdle();
  })().then(() => true, () => true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); });
  try {
    return await Promise.race([synced, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Re-reads every data store from the database after a sync wrote to it.
 *
 * A sync writes straight to SQLite, and before this nothing re-read it: the
 * other device's changes stayed off screen until the next launch, and worse,
 * the stores save a row by writing their whole in-memory copy back, so the next
 * local edit of a synced row wrote the stale copy over it with a fresh stamp,
 * which then won on every device. Injected rather than imported because the
 * task store fans out to every other store and this one has to stay importable
 * without them (see App.tsx and backgroundRefresh.ts for the registration).
 *
 * Handed what the sync applied, for the work a reload alone can't do: a meal's
 * calendar event, and a task's deadline event and time block, live on this
 * device and only this device can move or delete them (#2950,
 * `reconcileSyncedEvents` in useMealPlanStore and useTaskStore). The same
 * report is what keeps the reload small: it names the tables the sync wrote,
 * and only the stores that read one of them are re-read (#4267,
 * `syncReloadScope.ts`).
 */
let reloadAfterSync: (applied: ApplyReport) => void = () => {};
export function registerSyncReload(reload: (applied: ApplyReport) => void): void {
  reloadAfterSync = reload;
}

export const useSyncStore = create<SyncState>((set, get) => ({
  initialized: false,
  enabled: false,
  supported: false,
  phase: 'idle',
  lastSyncedAt: null,
  problem: null,
  dismissedProblem: null,
  dismissProblem: () => set(s => ({ dismissedProblem: s.problem })),
  lastSummary: null,
  recipeImagesVersion: 0,

  serverUrl: '',
  hasServerToken: false,
  serverHealthLogs: false,
  serverJournal: false,
  serverHeld: false,

  initialize: () => {
    const serverHealthLogs = dbGetSetting(SERVER_HEALTH_LOGS_KEY) === '1';
    const serverJournal = dbGetSetting(SERVER_JOURNAL_KEY) === '1';
    set({
      initialized: true,
      enabled: dbGetSetting(SYNC_ENABLED_SETTING) === '1',
      supported: isCloudKitSyncAvailable(),
      lastSyncedAt: dbGetSetting(LAST_SYNCED_KEY),
      serverUrl: dbGetSetting(SERVER_URL_KEY) ?? '',
      serverHealthLogs,
      serverJournal,
    });
    // An install from before the report existed has switches and no row.
    reportServerSharing({ healthLogs: serverHealthLogs, journal: serverJournal });
    // The keychain read is async and initialize is not, so the flag lands a
    // tick later. Nothing gates on it except a settings row's subtitle, and a
    // sync reads the token itself rather than trusting this.
    void loadSecureKey(SYNC_TOKEN_SECURE_KEY).then(token => {
      set({ hasServerToken: !!token });
      refreshServerHeld();
      // A token saved before setServerToken made it readable while locked is
      // re-saved once, so the background sync can read it on the charger.
      // Only once it's done is it marked: a launch on a locked phone reads
      // nothing here and leaves it for the next one.
      if (token && dbGetSetting(SYNC_TOKEN_READABLE_LOCKED_SETTING) !== '1') {
        void makeSecureKeyReadableWhileLocked(SYNC_TOKEN_SECURE_KEY).then(moved => {
          if (moved) dbSetSetting(SYNC_TOKEN_READABLE_LOCKED_SETTING, '1');
        });
      }
    });
  },

  setServerUrl: (url: string) => {
    const trimmed = url.trim();
    dbSetSetting(SERVER_URL_KEY, trimmed);
    set({ serverUrl: trimmed, problem: null });
    refreshServerHeld();
  },

  setServerToken: async (token: string) => {
    // Readable while locked: the background sync reads it on the charger.
    const saved = await saveSecureKey(SYNC_TOKEN_SECURE_KEY, token.trim(), { readableWhileLocked: true });
    if (saved && token.trim()) dbSetSetting(SYNC_TOKEN_READABLE_LOCKED_SETTING, '1');
    if (saved) set({ hasServerToken: !!token.trim(), problem: null });
    refreshServerHeld();
    return saved;
  },

  setServerHealthLogs: (on: boolean) => {
    if (on === get().serverHealthLogs) return;
    if (!on) markHealthLogsWithheld();
    dbSetSetting(SERVER_HEALTH_LOGS_KEY, on ? '1' : '0');
    set({ serverHealthLogs: on });
    reportServerSharing({ healthLogs: on, journal: get().serverJournal });
  },

  setServerJournal: (on: boolean) => {
    if (on === get().serverJournal) return;
    if (!on) markHealthLogsWithheld(SERVER_JOURNAL_RESEND_KEY);
    dbSetSetting(SERVER_JOURNAL_KEY, on ? '1' : '0');
    set({ serverJournal: on });
    reportServerSharing({ healthLogs: get().serverHealthLogs, journal: on });
  },

  setEnabled: async (enabled: boolean) => {
    dbSetSetting(SYNC_ENABLED_SETTING, enabled ? '1' : '0');
    set({ enabled, problem: null });

    if (!enabled) return;

    // Check the account the moment it's switched on rather than waiting for
    // the first sync to fail: "sign in to iCloud" is something for the user to
    // do, and the moment they asked for sync is when they're able to do it.
    //
    // Guarded because this is a native call on a switch the user just tapped,
    // and every other failure in this store arrives as a `problem` string the
    // Settings row renders. A throw here would reject a promise nobody awaits:
    // the switch would read on, nothing would sync, and the screen would say
    // nothing about why.
    let reason: string | null;
    try {
      reason = await cloudKitUnavailableReason();
    } catch {
      set({ problem: 'Couldn’t check your iCloud account.' });
      return;
    }
    if (reason) {
      set({ problem: reason });
      return;
    }
    await get().syncNow();
  },

  keepAndJoin: async (destination: SyncDestination) => {
    dbSetSetting(JOIN_DECIDED_KEY, '1');
    refreshServerHeld();
    if (destination === 'icloud') await get().setEnabled(true);
    else await get().syncNow();
  },

  eraseAndJoin: async (destination: SyncDestination, afterErase: (erased: ErasedEvents) => void) => {
    // The same claim syncNow makes, for the same reason: a sync running
    // beside the erase would push from the rows it is deleting.
    if (get().phase === 'syncing' || syncInFlight) {
      return { status: 'failed', reason: 'A sync is already running. Try again in a moment.' };
    }
    syncInFlight = true;
    syncClaimedAt = null;
    const claimId = ++syncClaimId;
    set({ phase: 'syncing', problem: null });
    // The photo files the erased recipes used, deleted once the join has
    // brought back whichever ones the other devices still point at.
    const photosBefore = recipeImagePaths();
    const run = (async (): Promise<EraseAndJoinOutcome> => {
      const transport = await joinTransport(destination, get());
      if ('reason' in transport) return { status: 'failed', reason: transport.reason };

      // Whether a failure below can still say nothing was erased.
      let erased = false;
      let problem: string | null = null;
      try {
        const result = await joinAfterErasing(
          transport,
          databaseSyncLocal(),
          () => {
            const events = dbEraseForSyncJoin();
            erased = true;
            // The erase took this device's sharing report with the rest of the
            // synced settings, and minted the id it is keyed by, so the server
            // hears the switches again under the new one.
            const { serverHealthLogs, serverJournal } = get();
            reportServerSharing({ healthLogs: serverHealthLogs, journal: serverJournal });
            afterErase(events);
          },
          reloadAfterSync
        );
        if (result.status !== 'joined') return result;
        if (result.run.status === 'failed') problem = result.run.reason ?? 'Couldn’t receive changes.';
      } catch (e) {
        const message = e instanceof Error && e.message ? e.message : 'Something went wrong.';
        if (!erased) return { status: 'failed', reason: message };
        problem = message;
      }

      // Joined from here whatever the run did: the device is already erased,
      // and a run that failed partway is finished by the next sync, which
      // starts from the beginning again because no cursor moved.
      dbSetSetting(JOIN_DECIDED_KEY, '1');
      if (destination === 'icloud') {
        dbSetSetting(SYNC_ENABLED_SETTING, '1');
        set({ enabled: true });
      }
      set({ problem });
      return { status: 'joined' };
    })();
    currentRun = run.then(() => null);
    let outcome: EraseAndJoinOutcome;
    try {
      outcome = await run;
    } finally {
      if (claimId === syncClaimId) {
        syncInFlight = false;
        syncAgain = false;
        currentRun = null;
        set({ phase: 'idle' });
      }
      refreshServerHeld();
    }
    if (outcome.status === 'joined') {
      // The ordinary run after it stamps the time and syncs the other
      // destination too, which reads everything again since its cursors went
      // with the erase. A throw here can't say nothing was erased, and the
      // next sync tries again whatever it was.
      await get().syncNow().catch(() => null);
      deleteUnreferencedImages(photosBefore);
    }
    return outcome;
  },

  syncNow: async () => {
    if (get().phase === 'syncing' || syncInFlight) {
      const stuck = syncClaimedAt !== null && Date.now() - syncClaimedAt > SYNC_CLAIM_STALE_MS;
      if (!stuck) {
        syncAgain = true;
        return null;
      }
      // The holder has not settled in `SYNC_CLAIM_STALE_MS`: let go of it and
      // carry on. Its `finally` checks `syncClaimId`, so it can't release ours.
      syncClaimId++;
      syncInFlight = false;
      syncAgain = false;
      currentRun = null;
      set({ phase: 'idle' });
    }
    // Claimed before the first await rather than by `phase`, which is only set
    // once the transports are known: the keychain read in between left a window
    // where a foreground return and the mount-time sync both got past the check
    // and ran runSyncAll twice, interleaved, which is what running the
    // transports sequentially exists to prevent.
    syncInFlight = true;
    syncClaimedAt = Date.now();
    const claimId = ++syncClaimId;
    const run = (async () => {
      let summary: SyncSummary | null = null;
      for (let round = 0; round < MAX_SYNC_ROUNDS; round++) {
        syncAgain = false;
        const { enabled, serverUrl, serverHealthLogs, serverJournal } = get();
        summary = await syncOnce({ enabled, serverUrl, serverHealthLogs, serverJournal }, claimId);
        if (claimId !== syncClaimId || !syncAgain) break;
      }
      return summary;
    })();
    currentRun = run;
    try {
      return await run;
    } finally {
      if (claimId === syncClaimId) {
        syncInFlight = false;
        syncAgain = false;
        currentRun = null;
      }
    }
  },
}));

/**
 * The Today banner's text, or null when there is nothing to show: no problem,
 * or one the person already dismissed. Keyed on the text so a new problem
 * shows even after an earlier one was dismissed, which is why a problem's
 * sentence carries no detail that changes from one sync to the next.
 */
export const selectSyncBannerProblem = (s: Pick<SyncState, 'problem' | 'dismissedProblem'>): string | null =>
  s.problem !== null && s.problem !== s.dismissedProblem ? s.problem : null;

/** The photo problem last put in the error log, until a sync sends its photos. */
let loggedImageProblem: string | null = null;

/**
 * The photo problem's sentence, with CloudKit's own error kept in the error log,
 * which the MCP's list_errors reads.
 *
 * Logged once per problem, not once per sync. The log syncs, so a row per run
 * was a new change to send, which woke the other device, whose own failing run
 * logged another: two devices kept each other syncing.
 */
function imageProblemShown(detail: string): string {
  const shown = describeImageProblem(detail);
  if (shown !== loggedImageProblem) logError('sync: recipe photos', detail);
  loggedImageProblem = shown;
  return shown;
}

/**
 * Why recipe photos didn't send, and whether trying again helps. A missing
 * record type in CloudKit's Production schema never fixes itself, so it must not
 * promise a retry (the type is deployed in the CloudKit Dashboard, see
 * docs/arch/recipes.md).
 */
export function describeImageProblem(detail: string): string {
  // The sentence never carries `detail` itself: CloudKit's error names record
  // ids that change every sync, which would bring a dismissed banner back, and
  // it means nothing to the person reading it. `imageProblemShown` logs it.
  if (/production schema/i.test(detail)) {
    // The raw CloudKit error is a record id and a zone name, which says nothing
    // the sentence doesn't, so it isn't repeated here.
    return 'Recipe photos aren’t syncing through iCloud. The RecipeImage record type hasn’t been deployed to Production yet, so retrying won’t help. Deploy it in the CloudKit Dashboard.';
  }
  return 'Some recipe photos didn’t send. They’ll retry on the next sync.';
}

/** Recomputes `serverHeld` from what is stored now. */
function refreshServerHeld(): void {
  const { serverUrl, hasServerToken } = useSyncStore.getState();
  useSyncStore.setState({ serverHeld: !!serverUrl && hasServerToken && joinChoiceNeeded('server') });
}

/** The transport `eraseAndJoin` downloads from, or why there isn't one. */
async function joinTransport(destination: SyncDestination, state: SyncConfig): Promise<SyncTransport | { reason: string }> {
  if (destination === 'icloud') {
    try {
      const reason = await cloudKitUnavailableReason();
      return reason ? { reason } : iCloudTransport();
    } catch {
      return { reason: 'Couldn’t check your iCloud account.' };
    }
  }
  const config = { url: state.serverUrl, token: await loadSecureKey(SYNC_TOKEN_SECURE_KEY) };
  if (!isHttpSyncConfigured(config)) return { reason: 'Add the sync server’s address and token first.' };
  return serverTransport(config, state);
}

/** How long a failed run waits before its one quiet retry. */
const SYNC_RETRY_MS = 2000;

async function syncOnce(state: SyncConfig, claimId: number): Promise<SyncSummary | null> {
  const set = useSyncStore.setState;

  // No longer gated on `enabled` alone: that flag is iCloud's, and a device
  // with only a payload store configured still has somewhere to sync to.
  // `configuredTransports` is what decides, and an empty list is a no-op
  // rather than a failure.
  if (state.serverUrl.trim()) settleServerSnapshot();
  if (state.serverHealthLogs) settleHealthLogResend();
  if (state.serverJournal) settleHealthLogResend(SERVER_JOURNAL_RESEND_KEY);
  const transports = await configuredTransports(state);
  if (transports.length === 0) return null;

  set({ phase: 'syncing' });
  try {
    // The stores reload as each transport's rows land, not once at the end:
    // see `onApplied` in runSync for the edit that would otherwise be lost.
    // Including on a run that then failed, since the rows are in the database
    // either way, and skipped when nothing came in, which is most runs.
    let runs = await runSyncAll(transports, databaseSyncLocal(), reloadAfterSync);
    // A one-off failure (a dropped request, a busy database) mostly works a moment later, and
    // `problem` shows as a banner until the next sync clears it. So a failed run is tried once more
    // before it's reported; applying is idempotent, so the repeat is safe. Not when this run was
    // abandoned while it waited: the run that replaced it owns the state.
    if (runs.some(r => r.result.status === 'failed')) {
      await new Promise(resolve => setTimeout(resolve, SYNC_RETRY_MS));
      if (claimId === syncClaimId) runs = await runSyncAll(transports, databaseSyncLocal(), reloadAfterSync);
    }
    const summary = summarizeRuns(runs);

    if (summary.imagesReceived > 0) set(s => ({ recipeImagesVersion: s.recipeImagesVersion + 1 }));

    if (summary.ok) {
      if (!summary.imageProblem) loggedImageProblem = null;
      const now = new Date().toISOString();
      dbSetSetting(LAST_SYNCED_KEY, now);
      set({
        lastSyncedAt: now,
        // A failure on one transport still shows, even though another
        // succeeded: half a sync is exactly the state worth telling somebody
        // about, because the device it did not reach is the one they will
        // wonder about later.
        problem: summary.problem
          ?? (summary.unreadable > 0 ? 'Some changes need a newer version of the app.' : null)
          // Last, and only when the rows went: a photo that didn't send is
          // retried on its own, so this names it without calling the sync failed.
          ?? (summary.imageProblem ? imageProblemShown(summary.imageProblem) : null),
        lastSummary: describeApply(summary.applied),
      });
    } else if (summary.problem !== null) {
      set({ problem: summary.problem });
    }
    // Neither ok nor failed means every transport skipped, which is demo
    // mode. Not a problem and not worth reporting — the user swapped their
    // data out themselves.

    return summary;
  } finally {
    // Not when this run was abandoned: the run that replaced it owns the phase.
    if (claimId === syncClaimId) set({ phase: 'idle' });
  }
}

/**
 * Whether this device has an edit that hasn't gone to a destination it syncs
 * with yet. Cheap (`dbHasLocalChangesSince`), so the foreground hook asks it
 * every couple of seconds and starts a sync the moment the answer is yes,
 * rather than leaving the edit for the next tick of the slower timer.
 *
 * False while a sync is running (it is about to send them), and for a
 * destination that has never synced: its first sync is the one switching it
 * on starts, and a probe that said yes to it would retry a failing first sync
 * every couple of seconds.
 */
export function hasUnsentChanges(): boolean {
  if (syncInFlight) return false;
  const { enabled, serverUrl, hasServerToken } = useSyncStore.getState();
  const cursors: string[] = [];
  if (enabled && isCloudKitSyncAvailable()) {
    const c = dbGetSyncCursor(pushCursorKey(CLOUDKIT_SOURCE));
    if (c) cursors.push(c);
  }
  if (serverUrl && hasServerToken) {
    const c = dbGetSyncCursor(pushCursorKey(HTTP_SYNC_SOURCE));
    if (c) cursors.push(c);
  }
  if (cursors.length === 0) return false;
  cursors.sort();
  return dbHasLocalChangesSince(cursors[0]);
}

/**
 * Whether the sync feature should appear at all.
 *
 * Kept separate from the store's `supported` so a screen can ask before the
 * store has initialized.
 */
export function isSyncSupported(): boolean {
  return isCloudKitSyncAvailable();
}

/**
 * Whether this device syncs anywhere: iCloud switched on, or a server with
 * both a URL and a token. Copy that says where the data lives asks this, since
 * "only on this device" stops being true the moment either one is set up.
 */
export const selectSyncsAnywhere = (
  s: Pick<SyncState, 'enabled' | 'serverUrl' | 'hasServerToken'>,
): boolean => s.enabled || (!!s.serverUrl && s.hasServerToken);
