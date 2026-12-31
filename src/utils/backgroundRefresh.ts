/**
 * The one thing this app does while it is closed.
 *
 * Until this existed, every decision the app made happened because someone
 * opened it (#2287): a weather rule couldn't add its sunscreen task in the
 * morning unless you happened to open the app in the morning, a pace run
 * stopped nudging after its sixth pending notification, and the home-screen
 * widget showed whatever was true the last time the app was foregrounded.
 *
 * ## It is a top-up, not a guarantee, and that is load-bearing
 *
 * iOS decides when a `BGProcessingTask` runs, from usage patterns, battery and
 * charge state, and **it can decide never** — a user who force-quits the app is
 * one of several ways it simply doesn't fire. So nothing here may be the only
 * place a piece of work happens. Every pass this runs still runs at launch (see
 * `maintenancePasses.ts`) and on foreground (`useForegroundCatchUp`), and all of them are
 * idempotent by construction: they were written for a launch sequence that runs
 * on every cold start, so running one an extra time is a no-op by design rather
 * than by luck. Treat that as the constraint on anything added here — a pass
 * that would be *wrong* to run twice is a pass that cannot go in this list.
 *
 * The scheduling reality is worth knowing before expecting much: expo's plugin
 * registers this under `UIBackgroundModes: ['processing']`, so this is a
 * `BGProcessingTask` rather than an app refresh. iOS typically runs those
 * overnight while charging, not every fifteen minutes. That suits the day-roll
 * work well (the generators for the new day are done before you wake up) and
 * suits a two-hourly nudge top-up much less, which is why a pace run's nudges
 * don't rely on it: the rebuild hands a run the queue's spare slots up front
 * (`planNudgeExtension`), and this only matters for a queue too crowded to.
 *
 * ## Demo mode
 *
 * One check, at the top, and it is enough — but only because of *how* demo mode
 * works. The flag is in-memory and deliberately never persisted
 * (`useDemoStore`), so the two cases are: a cold background launch, where demo
 * mode is off and the real database is open, which is safe by construction; and
 * a run inside a live process that is mid-demo, where the SQLite handle points
 * at the scratch file and `isDemoModeActive()` is true because it is the same JS
 * context. The second is the only hazard and this is the guard for it. Without
 * it the generators would write invented rows into a database about to be thrown
 * away, and — worse — the widget snapshot and the notification queue would be
 * rebuilt from fiction, which outlives the demo.
 *
 * ## Sync is the one asynchronous step, and it runs last
 *
 * (Except when this device hasn't synced since today began: then it also
 * syncs first, before the passes. See src/utils/catchUpSync.ts.)
 *
 * Everything above is synchronous, and `runBackgroundRefresh` stays that way.
 * A sync is a network call, so it cannot be — which is why it sits outside that
 * function, in `runBackgroundSync`, awaited by the executor after the passes
 * have finished.
 *
 * That ordering is the useful one in both directions. The passes are what write
 * the rows worth pushing, so pushing before them would publish the state the app
 * went to sleep in. And what a pull brings back is picked up by the next launch
 * or the next background run, which is exactly the "top-up, not a guarantee"
 * bargain the rest of this file makes.
 *
 * **An interrupted sync is safe, and that is `syncEngine`'s doing rather than
 * this file's.** Every cursor advances only after the work it covers has
 * actually landed, and applying a payload twice is a no-op, so a run iOS expires
 * mid-request is retried whole next time rather than half-lost. That property is
 * what makes an `await` acceptable here at all; do not add a second one without
 * checking it holds for whatever is being awaited.
 *
 * Without this, a task Claude created through the MCP server (see
 * docs/arch/mcp-server.md) reached the phone only when the app was next opened,
 * which is the one thing this file exists to stop being true of anything.
 *
 * ## The Franki read is the second, and it runs just before the sync
 *
 * `runBackgroundFranki` reads the person's Franki server and runs its task
 * checks, the WaniKani ones included (WaniKani's counts come from that read),
 * so a task can be written while the app is closed. It holds to the rule above:
 * the read writes only memory until it lands, and the check after it is
 * synchronous and idempotent, so a run expired mid-request leaves nothing
 * half-done. Before the sync, so a task it writes is pushed in the same run.
 * Its status key is saved readable while the phone is locked
 * (`saveSecureKey`'s `readableWhileLocked`), or this would read "no key" on the
 * charger, which is when most of these runs happen.
 *
 * ## Two ways iOS starts this
 *
 * The task above is expo-background-task's processing run, which iOS mostly
 * gives overnight on the charger. `modules/todo-app-refresh` adds short app
 * refreshes (about thirty seconds, a few times a day, at times iOS picks) that
 * run this same task through the same task service. `useAppRefresh` asks for
 * them only while something in the day is worth reading, which today is
 * Franki's cards and WaniKani's queue, which Franki reports. Nothing here can tell the two apart, and nothing needs to: every
 * step was already safe to run twice.
 *
 * ## A watch tap is the other way in
 *
 * A tap on the Apple Watch, sent while the phone is in reach, wakes this app in
 * the background (WatchSession.swift), which then asks iOS for a little time
 * and tells JS through the bridge's `onWatchQueuedWork` event. `runWatchWork`
 * below answers it: open the stores if nothing has, apply the queues the watch
 * feeds, write the snapshot (which is also what hands the time back). It is
 * registered at module scope for the same reason the task is: a cold
 * background launch has no React tree to register anything from. A tap that
 * turns out to need the app goes back on its queue instead of to the Today
 * screen whenever the app isn't in front (see tapsToRequeue). No sync here:
 * the time asked for ends with the snapshot write, and the next foreground or
 * background run pushes what this applied.
 *
 * ## Something said to Siri is the third
 *
 * A Siri tool (docs/arch/siri.md) runs inside this app's process, which iOS
 * starts in the background when it isn't running, and waits for an answer. It
 * tells JS through the bridge's `onSiriRequest` event, and `runSiriWork` below
 * takes what is waiting, answers it from the stores (siriRun.ts) and hands the
 * words back for Siri to say. It is registered at module scope for the watch
 * handler's reason, and the native side replays an event fired before this
 * existed. Siri gives up after a few seconds, so this does the least that makes
 * the answer true: open the stores if nothing has, close yesterday's targets,
 * answer. Like the watch, no sync here.
 *
 * ## What it deliberately does not do
 *
 * - **No weather read.** Refreshing the forecast needs a location read, and the
 *   app's `NSLocationWhenInUseUsageDescription` says in as many words that it
 *   "only reads your location once a day when this is turned on, and never in
 *   the background". Doing it here would break a promise made in the permission
 *   sheet. `checkWeatherTasks` still runs and still refuses a snapshot that
 *   isn't today's, so it is a no-op here rather than a wrong answer.
 * - **No deletes.** `expiryPasses` and `retentionPasses` are launch-only — see
 *   the note in `maintenancePasses.ts` for why.
 */

import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { drainCalendarRequests } from './calendarRequestDrain';
import { registerSyncReload, syncBeforeCatchUp, useSyncStore } from '../store/useSyncStore';
import type { SyncSummary } from './syncEngine';
import { isDemoModeActive } from './demoState';
import { runPendingHealthFoodWrites } from './pendingHealthFoodWrites';
import { runPendingHealthWorkoutWrites } from './pendingHealthWorkoutWrites';
import { askWatchAboutSyncedDeletes } from './healthWorkoutSync';
import { runStartupSequence, runStartupStep } from './startup';
import { timed } from './perfLog';
import { savePerfRun } from './perfReport';
import { unopenedReply } from './siriAnswers';
import { parseSiriRequests } from './siriRequests';
import { answerSiri } from './siriRun';
import { catchUpPasses, rebuildNotificationQueue } from './maintenancePasses';
import { drainWatchQueues, scheduleWidgetSnapshotWrite, writeWidgetSnapshotNow } from './widgetSync';
import { reloadReaches, reloadReachesSettings, syncReloadScope } from './syncReloadScope';
import { syncAllOkAgainNotifications } from './okAgainNotification';
import { syncWorkoutLiveActivityNow } from '../hooks/useWorkoutLiveActivitySync';
import { widgetBridge, type WidgetBridge } from './widgetBridge';
import { reconcileAppShield } from './appShieldReconcile';
import { STANDALONE_STORE_LOADS } from './standaloneStores';
import { useWaniKaniStore } from '../store/useWaniKaniStore';
import { useFrankiStore } from '../store/useFrankiStore';
import { frankiReadWanted } from './frankiTasks';
import { useRecordmendationsStore } from '../store/useRecordmendationsStore';

/**
 * Namespaced to this app rather than reusing expo's own permitted identifier
 * (`com.expo.modules.backgroundtask.processing`, which its config plugin puts in
 * the Info.plist). That one names the *native* task expo registers with
 * `BGTaskScheduler`; this names a JS task inside it, and every registered task
 * shares that single native slot.
 */
export const BACKGROUND_REFRESH_TASK = 'dundundun-background-refresh';

/**
 * How long iOS is asked to wait between runs, in minutes. The floor the API
 * accepts is 15 and the default is 720; this asks for four hours because the
 * work is a day-roll and a queue top-up rather than anything urgent, and asking
 * for less than the system will grant only spends battery being refused.
 */
export const BACKGROUND_REFRESH_INTERVAL_MINUTES = 4 * 60;

/** What a run did, for the tests and for the log line below. */
export type BackgroundRefreshOutcome =
  | { ran: false; reason: 'demo' }
  | { ran: true; failed: string[] };

/**
 * The whole background run, as a plain function so it can be tested without
 * going near `TaskManager`.
 *
 * Synchronous throughout, like every other data path in this app: `expo-sqlite`
 * is `runSync`/`getAllSync`, so there is nothing to await and no window for iOS
 * to expire the task in the middle of a half-finished write.
 */
function openStoresIfClosed(): void {
  if (useSettingsStore.getState().initialized) return;
  // Same order as AppGate: tasks first (it opens the database and fans out
  // to every other store), then settings.
  useTaskStore.getState().initialize();
  useSettingsStore.getState().initialize();
  // Not part of the task store's fan-out — App.tsx initializes it as its own
  // startup step, which a cold background launch never reaches. Without this
  // the store's `enabled` stays false, and `syncNow()` below would refuse
  // every background sync while looking exactly like a device that had the
  // feature switched off.
  useSyncStore.getState().initialize();
  // The rest of App.tsx's own steps. Unloaded, the shield reconcile below reads
  // no schedules, no key lock and no timed block, lifts the shield and disarms
  // every schedule; the widget shows locked projects' tasks.
  for (const [, load] of STANDALONE_STORE_LOADS) load();
}

export function runBackgroundRefresh(): BackgroundRefreshOutcome {
  if (isDemoModeActive()) return { ran: false, reason: 'demo' };

  // A cold background launch has no React tree, so `AppGate`'s two init steps
  // have not run and the database is not open. A warm one (the process is alive,
  // merely backgrounded) has both already, and must not be re-initialized:
  // `initialize()` reloads every store from disk, which would throw away
  // whatever the user was in the middle of when they switched away.
  //
  // Outside the sequence below, and the one step here that *does* short-circuit,
  // because it is the only one the others depend on: the launch sequence's steps
  // are independent of each other, which is what makes isolating them the right
  // answer there, but a pass that runs against a database that failed to open
  // just throws too. Bailing reports one useful failure instead of nineteen
  // identical ones.
  const opened = runStartupStep('initialize stores', openStoresIfClosed);
  if (!opened) return { ran: true, failed: ['initialize stores'] };

  const failed = runStartupSequence([
    ...catchUpPasses(),
    // After the passes, not before: they are what writes the tasks whose
    // reminders this lays down, and a rebuild that ran first would schedule the
    // queue the app had when it went to sleep.
    ['rebuild notification queue', rebuildNotificationQueue],
    // Last, for the same reason — the snapshot should describe the list as the
    // passes above left it, not as it was.
    ['write widget snapshot', writeWidgetSnapshotNow],
    // After the passes because they are what changes the answer: the penalty
    // sweep charges a block here, and the day roll is what makes a gate task
    // due. Neither reached the shield until this existed — the reconciler was
    // a React hook, so a block charged while the app was closed sat in settings
    // with nothing applying it, and a gate came due with nothing arming its
    // window. Idempotent like everything else in this list: it re-asserts the
    // shield the state already implies rather than remembering what it last did.
    ['reconcile app shield', () => { reconcileAppShield(); }],
  ]);

  return { ran: true, failed };
}

/**
 * The exchange with other devices, kept out of `runBackgroundRefresh` because it
 * is the one thing here that has to await something.
 *
 * All the guards are `syncNow`'s own and are worth not duplicating: it refuses
 * unless the user switched sync on (`syncEnabled`, off by default), refuses a
 * second run while one is in flight, and records the outcome for the Settings
 * status line exactly as a foreground sync would. The demo check is restated
 * anyway — `runSync` would refuse a demo database itself via `isSyncable`, but
 * the rule in this app is that anything reaching past SQLite carries its own
 * gate rather than trusting the layer below to have one.
 *
 * Returns null when nothing ran, which is the common case on a device that has
 * never turned sync on.
 */
export async function runBackgroundSync(): Promise<SyncSummary | null> {
  if (isDemoModeActive()) return null;
  return useSyncStore.getState().syncNow();
}

/**
 * Reads the Franki server and runs its task checks, while the app is closed
 * (see "The Franki read is the second" above). The WaniKani tasks take their
 * counts from the same read, so they are fed and checked here too.
 */
export async function runBackgroundFranki(): Promise<void> {
  if (isDemoModeActive()) return;
  if (!frankiReadWanted(useSettingsStore.getState())) return;
  const before = useFrankiStore.getState().snapshot;
  await useFrankiStore.getState().refresh();
  if (useFrankiStore.getState().snapshot === before) return;
  useWaniKaniStore.getState().useFranki(useFrankiStore.getState().snapshot?.waniKani ?? null);
  useTaskStore.getState().checkFrankiTasks();
  useTaskStore.getState().checkWaniKaniTasks();
  writeWidgetSnapshotNow();
}

/**
 * Reads the Recordmendations server and runs its task check, while the app is
 * closed: `runBackgroundFranki`'s shape, for its reasons.
 */
export async function runBackgroundRecordmendations(): Promise<void> {
  if (isDemoModeActive()) return;
  if (!useSettingsStore.getState().recordmendationsTasks) return;
  const before = useRecordmendationsStore.getState().snapshot;
  await useRecordmendationsStore.getState().refresh();
  if (useRecordmendationsStore.getState().snapshot === before) return;
  useTaskStore.getState().checkRecordmendationsTasks();
  writeWidgetSnapshotNow();
}

// Registered at module scope, which is what makes a *cold* background launch
// work at all: iOS starts the app with no UI, the bundle evaluates, and this is
// what has to already exist by the time the native task looks for its handler.
// A `defineTask` call inside a component would never run.
// The local work is synchronous (expo-sqlite is runSync throughout), so there is
// no await inside it for iOS to interrupt: that half either completes or never
// starts. The sync afterwards is the one exception, and it is safe to be cut
// short for a different reason — see the header's note on cursor advancement.
// Registered here because this module is where the two ways a sync starts
// meet: App.tsx imports it at startup for the foreground, and a cold
// background launch enters through the task below. Same order as AppGate and
// exitDemoMode: tasks (which fans out to every data store), then settings,
// since some settings sync too. Then the calendar events a peer's changes left
// stale (#2950), a task's deadline event and time block and a meal's event,
// last, so each reconcile reads the rows as the sync left them and writes any
// new event link over the reloaded state rather than under it. Their device
// writes are fire-and-forget, like every event reconcile: one cut short by a
// background run ending waits for that row's next change.
registerSyncReload(applied => {
  // Timed per piece but not saved: a write here would land in the middle of a
  // sync, so these wait in memory and show up in the copied report's
  // "since the last saved run" section.
  // Each reload is narrowed to what the sync wrote (#4267, syncReloadScope.ts):
  // a store none of whose tables changed is not re-read, and the settings are
  // re-read only when a setting arrived.
  // Narrowed, and deliberately not delayed until a screen transition has
  // finished (`runAfterTransition`), which #4267 also proposed. A store left
  // stale for any stretch writes its whole copy of a row back on the next
  // edit, over what the peer just sent: `onApplied` in runSync.
  timed('sync reload: tasks', () => useTaskStore.getState().initialize({ reload: true, applied }));
  // Two devices' taps can meet a target neither device's own tap reached.
  if (applied.quotaTallied.length > 0) {
    timed('sync reload: targets met', () => useTaskStore.getState().completeTargetsMetBySync(applied.quotaTallied));
  }
  if (reloadReachesSettings(syncReloadScope(applied))) {
    timed('sync reload: settings', () => useSettingsStore.getState().initialize());
  }
  // And a target's day can come back open that was already closed. After the
  // settings, which say when a day ends.
  if (applied.taskIds.length > 0) timed('sync reload: days closed', () => useTaskStore.getState().recloseQuotas(applied.taskIds));
  if (reloadReaches(syncReloadScope(applied), 'Medication')) {
    timed('sync reload: medication notices', () => syncAllOkAgainNotifications());
  }
  timed('sync reload: task events', () => useTaskStore.getState().reconcileSyncedEvents(applied));
  timed('sync reload: meal events', () => useMealPlanStore.getState().reconcileSyncedEvents(applied));
  // A workout the Apple Watch measured, deleted on another device: only this
  // phone can ask its watch to retract it. The two lists are device-local
  // settings, so writing them here sends nothing back out.
  if (applied.removedWatchWorkouts.length > 0) askWatchAboutSyncedDeletes(applied.removedWatchWorkouts);
  // A calendar request an agent made arrives this way, so this is when one
  // can be written. Not filtered on the report: a pass with nothing pending
  // reads one small table and stops.
  void drainCalendarRequests();
  // And so is a meal or a workout an agent logged, which only the phone can
  // write to Health. Each skips itself unless the app is in front; see
  // runPendingHealthFoodWrites.
  runPendingHealthFoodWrites();
  runPendingHealthWorkoutWrites();
  // The widget follows each store slice by identity, and it used to be
  // rewritten after every sync only because every reload handed every slice a
  // new one. Now that an unchanged slice keeps its identity, asked for by
  // name. Written at once when the app isn't in front: a background run has no
  // subscription and may not live long enough for a debounce to fire.
  if (AppState.currentState === 'active') scheduleWidgetSnapshotWrite();
  else writeWidgetSnapshotNow();
});

TaskManager.defineTask(BACKGROUND_REFRESH_TASK, async () => {
  try {
    // The one exception to the sync running last: a device that hasn't synced
    // since today began pulls before the passes, so they act on what the other
    // devices already did rather than stamping its stale rows over it
    // (src/utils/catchUpSync.ts). The stores have to be open to know.
    if (!isDemoModeActive() && runStartupStep('initialize stores', openStoresIfClosed)) {
      await syncBeforeCatchUp();
    }
    const outcome = runBackgroundRefresh();
    savePerfRun('background');
    // A pass that threw was already isolated and logged by name
    // (runStartupSequence); the run as a whole still succeeded, and reporting
    // failure would only make iOS less willing to run the next one.
    if (outcome.ran && outcome.failed.length > 0) {
      console.error('Background refresh finished with failed steps', outcome.failed);
    }
    // Only once the database is actually open and the passes have run. A sync
    // off a failed init would push nothing and pull into nowhere, and `ran:
    // false` is demo mode, where a sync must never happen at all.
    if (outcome.ran) {
      // Isolated, so a failed read can't cost the sync after it.
      await runBackgroundFranki().catch(error => console.error('Background Franki read failed', error));
      await runBackgroundRecordmendations().catch(error => console.error('Background Recordmendations read failed', error));
      await runBackgroundSync();
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    console.error('Background refresh failed', error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/**
 * Applies what the Apple Watch queued (see "A watch tap is the other way in"
 * above), with or without a React tree. Returns whether it ran.
 */
export async function runWatchWork(): Promise<boolean> {
  // Same single check as runBackgroundRefresh, for the same reason: a cold
  // launch is never in demo mode, and a live process mid-demo must not drain
  // real taps into the scratch database. The drains check it again anyway.
  if (isDemoModeActive()) return false;
  if (!runStartupStep('initialize stores', openStoresIfClosed)) return false;
  await drainWatchQueues(AppState.currentState === 'active' ? 'app' : 'requeue');
  // The Lock Screen's workout first, and now: the snapshot write below ends
  // the background time, so the activity's debounced update would never run.
  syncWorkoutLiveActivityNow();
  // Now rather than debounced: in the background this write is what ends the
  // time WatchSession asked iOS for, and the watch is waiting on it to settle
  // its taps.
  writeWidgetSnapshotNow();
  return true;
}

// Registered at module scope, like the task above, so a cold background launch
// has it. The native side replays a notice it posted before this existed
// (WatchSession.swift), which is the cold launch's case: the tap arrives while
// the bundle is still loading.
try {
  widgetBridge()?.addWatchQueuedWorkListener(() => {
    runWatchWork().catch(error => console.error('Applying watch taps failed', error));
  });
} catch {
  // A build without the native half, or predating the event: the foreground
  // drains in widgetSync.ts still apply the queue.
}

/**
 * What `runSiriWork` needs of the bridge. Held from when the listener was
 * registered rather than asked for again, because `widgetBridge()` answers null
 * in demo mode and Siri still has to be told that nothing was changed.
 */
type SiriBridge = Required<Pick<WidgetBridge, 'takeSiriRequests' | 'replyToSiri'>>;

/**
 * Answers every Siri request waiting (see "Something said to Siri is the third"
 * above). A request is answered whatever happens here: Siri is holding for it.
 */
export async function runSiriWork(bridge: SiriBridge): Promise<void> {
  const requests = parseSiriRequests(await bridge.takeSiriRequests());
  if (requests.length === 0) return;
  // The scratch database is already open mid-demo, and nothing real may be
  // written to it or read into it. answerSiri says so.
  const demo = isDemoModeActive();
  const opened = demo || runStartupStep('initialize stores', openStoresIfClosed);
  if (opened && !demo) {
    // "Log one for water" can be the first thing the phone hears in a day, and
    // a unit counted before yesterday's target is closed is counted on it.
    runStartupSequence([
      ['roll over quotas', () => useTaskStore.getState().rolloverQuotas()],
      ['sweep overshoot quotas', () => useTaskStore.getState().sweepOvershootQuotas()],
    ]);
  }
  for (const request of requests) {
    const reply = opened ? await answerSiri(request) : unopenedReply(request);
    await bridge.replyToSiri(request.id, JSON.stringify(reply));
  }
  if (!opened || demo) return;
  // Both now rather than debounced, as after a watch tap: with the reply given,
  // iOS may suspend the app before a timer runs.
  syncWorkoutLiveActivityNow();
  writeWidgetSnapshotNow();
}

// Registered at module scope, like the watch handler and for the same reason.
try {
  const bridge = widgetBridge();
  const { takeSiriRequests, replyToSiri } = bridge ?? {};
  if (takeSiriRequests && replyToSiri) {
    bridge?.addSiriRequestListener?.(() => {
      runSiriWork({ takeSiriRequests, replyToSiri }).catch(error => console.error('Answering Siri failed', error));
    });
  }
} catch {
  // A build without the native half, which has no Siri tools to answer.
}

/**
 * Keeps the registration matching the setting.
 *
 * Registering is persistent on iOS — it survives relaunches — so this has to
 * unregister as well as register, or switching the setting off would leave the
 * task running until the app was reinstalled.
 */
export function useBackgroundRefresh(enabled: boolean): void {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let cancelled = false;
    (async () => {
      try {
        const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_REFRESH_TASK);
        if (cancelled) return;
        if (enabled && !registered) {
          await BackgroundTask.registerTaskAsync(BACKGROUND_REFRESH_TASK, {
            minimumInterval: BACKGROUND_REFRESH_INTERVAL_MINUTES,
          });
        } else if (!enabled && registered) {
          await BackgroundTask.unregisterTaskAsync(BACKGROUND_REFRESH_TASK);
        }
      } catch (error) {
        // A simulator, a build without the native module, or a device that has
        // background refresh switched off system-wide. None of those is worth
        // surfacing: everything this task does still happens at launch.
        console.error('Background refresh registration failed', error);
      }
    })();
    return () => { cancelled = true; };
  }, [enabled]);
}

/**
 * How soon, in minutes, iOS may wake the app for the next short refresh. It
 * decides when, from how often the app is used, so this is a floor rather than
 * a schedule. WaniKani's reviews arrive on the hour, so half an hour.
 */
export const APP_REFRESH_INTERVAL_MINUTES = 30;

// Resolved lazily, deviceMetrics.ts's way, so importing this module loads
// nothing native and a test never reaches the bridge.
function appRefreshBridge(): typeof import('todo-app-refresh') {
  return require('todo-app-refresh');
}

/**
 * Asks iOS for short app refreshes while `wanted`, and stops asking when not
 * (see "Two ways iOS starts this" above). Each refresh runs the background
 * task, so wanting refreshes without that task registered would wake the app
 * for nothing: callers pass `backgroundRefreshEnabled` in with whatever needs
 * the daytime reads. The native side keeps the interval and re-asks after
 * each run and each time the app leaves the screen.
 */
export function useAppRefresh(wanted: boolean): void {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    try {
      appRefreshBridge().setAppRefreshInterval(wanted ? APP_REFRESH_INTERVAL_MINUTES : 0);
    } catch (error) {
      // A build without the native module: the overnight run still happens.
      console.error('App refresh registration failed', error);
    }
  }, [wanted]);
}
