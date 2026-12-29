import React, { useEffect, useMemo, useState } from 'react';
import { enableScreens } from 'react-native-screens';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import AppNavigator from './src/navigation/AppNavigator';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { AppLockGate } from './src/components/AppLockGate';
import { KeyboardDoneAccessory } from './src/components/KeyboardDoneAccessory';
import { FirstRunHost } from './src/components/FirstRunSheet';
import { FlagCopyHost } from './src/components/FlagCopyHost';
import { AskClaudeHost } from './src/components/AskClaudeHost';
import { useTaskStore } from './src/store/useTaskStore';
import { useAlarmStore } from './src/store/useAlarmStore';
import { useSavedFocusStore } from './src/store/useSavedFocusStore';
import { useSettingsStore } from './src/store/useSettingsStore';
import { requestNotificationPermissions, isAlarmKitAvailable, requestAlarmAuthorization } from './src/utils/notifications';
import { runAfterPaint } from './src/utils/afterPaint';
import { useDailyAgendaSync } from './src/utils/dailyAgendaSync';
import { useTransitHeadsUpSync } from './src/hooks/useTransitHeadsUpSync';
import { LookAwayHost } from './src/components/LookAwayHost';
import { useNotificationTapSync } from './src/utils/notificationTapSync';
import { useShakeToUndo } from './src/utils/useShakeToUndo';
import { runningOnMac } from './src/utils/runningOnMac';
import { setDeviceIsMac } from './src/utils/deviceKind';
import { useKeyShortcuts } from './src/hooks/useKeyShortcuts';
import { useMenuBar } from './src/hooks/useMenuBar';
import { useMacWindow } from './src/hooks/useMacWindow';
import { useTaskDeepLinks } from './src/utils/deepLinks';
import { useLinkCoverColor } from './src/utils/useLinkCoverColor';
import { launchSplash } from './src/utils/linkLanding';
import { useHomeScreenQuickActions } from './src/utils/quickActions';
import { quickActionScreenList } from './src/utils/screenLinks';
import { useNavMenuOptions } from './src/hooks/useNavMenuOptions';
import { useWidgetSync } from './src/utils/widgetSync';
import { useSharedRecipeLinks } from './src/hooks/useSharedRecipeLinks';
import { useSharedTaskImages } from './src/hooks/useSharedTaskImages';
import { useSharedCalendarFiles } from './src/hooks/useSharedCalendarFiles';
import { useReachOutPrompt } from './src/hooks/useReachOutPrompt';
import { useFocusPlanReconcile, useFocusStepDoneHaptic } from './src/hooks/useFocusSession';
import { useStepTimerStore } from './src/store/useStepTimerStore';
import { useTimerLiveActivitySync } from './src/utils/liveActivity';
import { useTripLiveActivitySync } from './src/utils/tripLiveActivity';
import { useLeaveLiveActivitySync } from './src/utils/leaveLiveActivity';
import { useAlarmLiveActivitySync } from './src/utils/alarmLiveActivity';
import { useFocusLiveActivitySync } from './src/utils/focusLiveActivity';
import { useWorkoutLiveActivitySync } from './src/hooks/useWorkoutLiveActivitySync';
import { useWatchClashPrompt } from './src/hooks/useWatchClashPrompt';
import { useWatchRetractNotice } from './src/hooks/useWatchRetractNotice';
import { useRemindersImportSync } from './src/utils/remindersImportSync';
import { useCalendarSync } from './src/store/useCalendarStore';
import { useOnCallSync } from './src/store/useOnCallStore';
import { useOnCallSwapSync } from './src/hooks/useOnCallSwapSync';
import { useWeatherSync, useWeatherStore } from './src/store/useWeatherStore';
import { useWeatherWaitSync } from './src/hooks/useWeatherWaitSync';
import { useSlotInSync } from './src/hooks/useSlotInSync';
import { useTravelTaskSync } from './src/hooks/useTravelTaskSync';
import { useWakeUpTaskSync } from './src/hooks/useWakeUpTaskSync';
import { useWaniKaniSync } from './src/hooks/useWaniKaniSync';
import { useFrankiSync } from './src/hooks/useFrankiSync';
import { useRecordmendationsSync } from './src/hooks/useRecordmendationsSync';
import { useWandermentSync } from './src/hooks/useWandermentSync';
import { useWorkoutSheetSync } from './src/hooks/useWorkoutSheetSync';
import { useAskClaudeStore } from './src/store/useAskClaudeStore';
import { removeLegacyWaniKaniToken, removeLegacyYnabToken } from './src/utils/secureApiKey';
import { useMedicationChecklistSync } from './src/hooks/useMedicationChecklistSync';
import { useEventTaskSync } from './src/hooks/useEventTaskSync';
import { useReminderMeetingResync } from './src/hooks/useReminderMeetingResync';
import { usePlaceGateRefresh } from './src/hooks/usePlaceGateRefresh';
import { useReminderWithholdSync } from './src/hooks/useReminderWithholdSync';
import { useForegroundCatchUp } from './src/hooks/useForegroundCatchUp';
import { useTimerStallLog } from './src/hooks/useTimerStallLog';
import { useRetrySecrets } from './src/hooks/useRetrySecrets';
import { useExperimentNotices } from './src/hooks/useExperimentNotices';
import { useScreenTimeSync } from './src/store/useScreenTimeStore';
import { useHealthSync } from './src/store/useHealthStore';
import { useAppShieldSync } from './src/hooks/useAppShieldSync';
import { catchUpWaitsNow, syncBeforeCatchUp, useSyncStore } from './src/store/useSyncStore';
import { useSyncOnForeground } from './src/utils/useSyncOnForeground';
import { runStartupSequence, runStartupSequenceSpaced, runStartupStep } from './src/utils/startup';
import { STANDALONE_STORE_LOADS } from './src/utils/standaloneStores';
import { setAutoCompleteAttended } from './src/utils/autoCompleteScope';
import { markMilestone } from './src/utils/perfLog';
import { collectDeviceMetrics, savePerfRun } from './src/utils/perfReport';
import { startDeviceMetrics } from './src/utils/deviceMetrics';
import { backfillCalendarExternalIds } from './src/utils/calendarIdBackfill';
import { drainCalendarRequests } from './src/utils/calendarRequestDrain';
import { expiryPasses, launchCatchUpPasses, retentionPasses } from './src/utils/maintenancePasses';
import { adoptRetiredLinkApps } from './src/utils/savedLinks';
import { useAppRefresh, useBackgroundRefresh } from './src/utils/backgroundRefresh';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { preloadAppFont, preloadBrandFonts, preloadIconFont } from './src/theme/AppFont';
import { animation } from './src/theme';
import { AppState, View } from 'react-native';
import { runPendingHealthFoodWrites } from './src/utils/pendingHealthFoodWrites';
import { runPendingHealthWorkoutWrites } from './src/utils/pendingHealthWorkoutWrites';
import { usePendingEstimateStore } from './src/store/usePendingEstimateStore';
import { usePendingRecipeEstimateStore } from './src/store/usePendingRecipeEstimateStore';

// Held open until `AppGate` below knows which font to render in and has it
// loaded, so the first frame the user ever sees is already in the right
// typeface instead of a system-font flash that swaps a few frames later.
SplashScreen.preventAutoHideAsync().catch(() => {});
// The splash is full-bleed gold in Light, so a cut to the page reads as a
// flash; fading lets it hand over to the first screen. iOS only (Android's
// system splash has its own exit).
SplashScreen.setOptions({ fade: true, duration: animation.duration.normal });

// Disables react-native-screens' native optimizations app-wide, called once
// before any navigator mounts. Workaround for a crash in
// -[RNSTabBarController updateTabBarAppearance] on iOS 26 production builds
// on newer Apple Silicon devices — see
// https://github.com/software-mansion/react-native-screens/issues/3940.
// react-native-screens falls back to plain React Native views for
// navigation instead of native UIViewController-backed screens; the app's
// tab bar and navigation behave identically, just without that native
// optimization layer.
enableScreens(false);

// Before any store initializes: the settings store turns iPhone Mirroring mode on for a
// Mac that was never asked (see `deviceKind.ts` for why it can't ask the device itself).
setDeviceIsMac(runningOnMac());

/**
 * The menu bar and the Mac window's title and size. A component of its own
 * rather than hooks in AppContent: the menu follows every screen the side menu
 * can reach and the title follows every navigation, and either one re-rendering
 * AppContent would re-render the navigator under it.
 */
function DesktopChrome() {
  useMenuBar();
  useMacWindow();
  return null;
}

function AppContent() {
  const { isDark } = useTheme();
  const shakeToUndoEnabled = useSettingsStore(s => s.shakeToUndoEnabled);
  useShakeToUndo(shakeToUndoEnabled);
  // Beside the shake: both are app-wide ways in from outside the screen, and
  // the shortcuts' ⌘Z is the shake's replacement in iPhone Mirroring.
  useKeyShortcuts();
  // The color the native cover over a link's landing is drawn in (todo-link-cover).
  useLinkCoverColor();
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <DesktopChrome />
      <AppNavigator />
      {/* The Done above every text keyboard on a screen. Each sheet mounts its own. */}
      <KeyboardDoneAccessory />
      {/* The one-time setup questions on a new install. A sheet, so it presents
          above the navigator whatever screen it opened on. */}
      <FirstRunHost />
      {/* TEMPORARY dev tooling: flag copy mode's capture sheet. Remove before
          the app opens to real users (see CopyFlag). */}
      <FlagCopyHost />
      {/* Ask Claude's chat. Here rather than on a screen because Today's
          header and the side menu both open it. */}
      <AskClaudeHost />
      {/* The countdown a tapped target nudge opens (a 20/20/20 eye break's 20 seconds). */}
      <LookAwayHost />
      {/* Inside ThemeProvider (it's a themed screen) and last, so its overlay
          sits above the navigator. */}
      <AppLockGate />
    </View>
  );
}

// The ErrorBoundary has to be *above* everything that runs at launch, which
// means App itself can hold nothing but the boundary. It used to render the
// boundary and the whole startup sequence side by side — but a boundary only
// catches what its children throw, so every one of those calls sat outside the
// one thing meant to catch them, and React answers an uncaught error by
// unmounting the root. The app got past the splash and went black, with the
// message nowhere. AppRoot is a child, so now it doesn't.
export default function App() {
  return (
    <ErrorBoundary>
      <AppGate />
    </ErrorBoundary>
  );
}

/**
 * Holds the native splash screen up until the DB is open, settings are
 * loaded, and (if the user picked a bundled typeface) its faces are
 * registered — the three things `AppRoot`'s first render would otherwise
 * commit against stale/default values. `initialize tasks` and `load
 * settings` used to be the first two steps of `AppRoot`'s own startup
 * sequence below; they moved here because that sequence only ever runs
 * *after* the first paint, which is exactly the frame this is trying to
 * avoid.
 */
function AppGate() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      runStartupStep('initialize tasks', () => useTaskStore.getState().initialize());
      runStartupStep('load settings', () => useSettingsStore.getState().initialize({ coldStart: true }));
      // Shared with a cold background launch, which needs the same stores.
      for (const [name, load] of STANDALONE_STORE_LOADS) runStartupStep(name, load);
      // Puts every alarm back on the device as well: AlarmKit keeps what was
      // scheduled, but a one-off switched back on, or a reinstall, needs it.
      runStartupStep('load alarms', () => {
        useAlarmStore.getState().initialize();
        useSavedFocusStore.getState().initialize();
        void useAlarmStore.getState().syncAllToDevice();
      });
      runStartupStep('load sync state', () => useSyncStore.getState().initialize());
      // After settings, which say whether the weather feature is on: puts the
      // last reading in place so Today's header chip is on the first frame.
      runStartupStep('load cached weather', () => useWeatherStore.getState().hydrateCache());
      await Promise.all([preloadAppFont(useSettingsStore.getState().appFont), preloadBrandFonts(), preloadIconFont()]);
      markMilestone('splash can hide');
      if (!cancelled) setReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Not hidden here: it stays up until the navigator is ready and a launch link
  // has landed, so a widget tap opens straight onto its screen rather than
  // showing Today first (linkLanding.ts). This starts its backstop.
  useEffect(() => {
    if (ready) launchSplash.storesReady(() => { SplashScreen.hideAsync().catch(() => {}); });
  }, [ready]);

  if (!ready) return null;
  return <AppRoot />;
}

/**
 * Runs `task` once the first frame is on screen, and returns a cancel. Not
 * `InteractionManager.runAfterInteractions`, which is a microtask in this React
 * Native and ran the whole startup sequence before the first frame could paint
 * (see utils/afterPaint.ts).
 */
function afterFirstFrame(task: () => void): () => void {
  const handle = runAfterPaint(task);
  return handle.cancel;
}

function AppRoot() {
  const backgroundRefreshEnabled = useSettingsStore(s => s.backgroundRefreshEnabled);
  const wanikaniTasks = useSettingsStore(s => s.wanikaniTasks);
  const frankiTasks = useSettingsStore(s => s.frankiTasks);
  const initSecrets = useSettingsStore(s => s.initializeSecrets);

  useEffect(() => {
    // Every step is isolated (see src/utils/startup.ts): these are independent
    // of one another, so one that throws costs its own step and nothing else.
    // The order is still load-bearing — the comments below say why each sits
    // where it does — runStartupSequence just refuses to let a failure halfway
    // down take the app with it.
    const { first, deferred } = launchCatchUpPasses();
    // A device that hasn't synced since today began syncs before any of the
    // passes a day going by owes, so they act on what the other devices already
    // did instead of stamping this device's stale rows over it
    // (src/utils/catchUpSync.ts). Today's first frame then shows the rows as
    // they were, and the passes run once the sync is in (or has timed out).
    const holdForSync = catchUpWaitsNow();
    const dayPasses = [...expiryPasses(), ...first];
    runStartupSequence([
      // The task and settings stores' initialize() ran already, in AppGate
      // above — before this component even mounted — so the DB is open and
      // settings are loaded by the time any step below runs.
      // The API key, which lives in the keychain rather than the settings table.
      // Async and deliberately not awaited — nothing in the launch sequence below
      // reads it, and the first thing that does is a suggestion the user asks for
      // by tapping. It also migrates the old plaintext row on the first launch
      // after the update, which needs the DB above to exist.
      ['load API key', initSecrets],
      // The passes whose trigger is a clock rather than an edit, in the order
      // they have to run in — the same list, spread from the same module, that
      // the background refresh task runs (src/utils/maintenancePasses.ts). The
      // per-step reasoning moved there with them; what stays here is where the
      // three groups sit relative to the launch-only steps around them.
      //
      // The expiry sweep is first because it needs settings (vacationMode,
      // dayResetTime, autoRemoveExpiredTasks) loaded for real, and has to run
      // before vacation expiry can turn vacationMode back off — see #689.
      ...(holdForSync ? [] : dayPasses),
    ]);
    markMilestone('launch passes before first frame done');
    // Everything else waits for the first frame. The splash hides when this
    // effect returns, so the steps above are the whole of what it waits on:
    // what decides how an existing task looks on Today's first frame. The
    // generators, the purges, the calendar and Health drains and the permission
    // prompts each add a row or a side effect, and none of them needs to hold
    // the splash. They run in the same order, one step after another, so the
    // ordering notes in maintenancePasses.ts still hold. The JS thread is handed
    // back between slices of them (runStartupSequenceSpaced), so a tap made
    // just after the splash is not held behind the whole list.
    let spaced: { cancel: () => void } | null = null;
    let cancelled = false;
    const runAfterFirstFrame = () => {
      if (cancelled) return;
      spaced = runStartupSequenceSpaced([
        // Held back above, so still first, in the same order.
        ...(holdForSync ? dayPasses : []),
        ...deferred,
        // The purges last, after everything that can write a completion.
        ...retentionPasses(),
        // Once per install: the calendar server id beside every event this phone
        // wrote before the app kept one, so a backup restored on a new phone finds
        // those events rather than writing each again (#2950). Async and not
        // awaited; after the purges, so it reads no row they are about to delete.
        ['backfill calendar server ids', () => { void backfillCalendarExternalIds(); }],
        // Once per install: a built-in link app this version stopped offering
        // (Duolingo, Notion, ...) becomes a saved link for whoever already
        // linked a task or reward to it. See savedLinks.ts.
        ['save retired link apps', adoptRetiredLinkApps],
        // Calendar events an agent asked for while the app was closed, on the
        // device chosen to write them. Async and not awaited, and idempotent: a
        // request is answered once, and a later pass skips it.
        ['write calendar requests', () => { void drainCalendarRequests(); }],
        // Meals an agent logged over MCP, which only the phone can write to
        // Health. Async and not awaited, idempotent, and a no-op with the switch
        // off. See pendingHealthFoodWrites.ts.
        ['write pending Health meals', runPendingHealthFoodWrites],
        // And the workouts an agent logged, by the same rules
        // (pendingHealthWorkoutWrites.ts).
        ['write pending Health workouts', runPendingHealthWorkoutWrites],
        // Meals described offline get their estimate now there may be a
        // connection. They are only estimated here, never logged: a person
        // confirms each one on the Food log screen.
        ['estimate meals saved offline', () => { void usePendingEstimateStore.getState().drain(); }],
        // And the recipe estimates saved offline, which only the recipe's own
        // sheet shows (utils/recipeEstimateQueue.ts).
        ['estimate recipes saved offline', () => { void usePendingRecipeEstimateStore.getState().drain(); }],
        // Read back any cooking step timer that was still counting down when the
        // app was last closed, and re-arm its alarm (#1712). After useSettingsStore.initialize,
        // which opens the database this reads from; before the permission
        // request below, because rescheduling is idempotent and a permission
        // that's already granted needs no waiting on.
        ['restore cooking step timers', () => useStepTimerStore.getState().hydrate()],
        // Request notification permissions
        ['request notification permissions', requestNotificationPermissions],
        // AlarmKit has its own authorization, separate from UNUserNotificationCenter
        // above — only meaningful where the platform actually supports it.
        ['request alarm authorization', () => {
          if (isAlarmKitAvailable()) requestAlarmAuthorization();
        }],
      ], () => {
        // Everything above was timed under its own name (runStartupStep). Saved
        // here, after the sequence, so the one write is not part of what it times.
        markMilestone('launch steps done');
        // From here the person is in the app, so a task their own action satisfies
        // may complete itself (src/utils/autoCompleteScope.ts). The launch passes
        // above ran unattended and only marked rows ready.
        setAutoCompleteAttended(true);
        // The reports iOS builds about the app (launch time, hangs, memory) come
        // in about once a day and only while something is listening, so listening
        // starts at every launch. Read straight after, for any already delivered.
        runStartupSequence([
          ['start device metrics', startDeviceMetrics],
          ['read device metrics', () => { collectDeviceMetrics(); }],
        ]);
        savePerfRun('launch');
      });
    };
    const cancelFirstFrame = afterFirstFrame(() => {
      if (holdForSync) void syncBeforeCatchUp().then(runAfterFirstFrame);
      else runAfterFirstFrame();
    });
    return () => {
      cancelled = true;
      cancelFirstFrame();
      spaced?.cancel();
    };
  }, [initSecrets]);

  // The launch step above covers a cold start; this covers the app coming back
  // to the front, where a meal or workout an agent logged in the meantime has
  // since synced.
  // It is also when a meal saved offline is asked about again: the drain stops
  // at the first request that fails for want of a connection, so a phone that
  // is still offline costs one request per return to the app.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        runPendingHealthFoodWrites();
        runPendingHealthWorkoutWrites();
        void usePendingEstimateStore.getState().drain();
        void usePendingRecipeEstimateStore.getState().drain();
      }
    });
    return () => sub.remove();
  }, []);

  // Handle `dundundun://add?title=…` deep links (e.g. from a "Hey Siri" Shortcut).
  // Runs after the init effect above, so the SQLite DB exists before any
  // incoming link tries to insert a task.
  useTaskDeepLinks();

  // Handles a Home Screen quick action (long-press the app icon → Add Task /
  // Groceries / Search / Projects). Same ordering rationale as the deep links
  // above: after the navigator has had a chance to mount. The setting is read
  // here rather than inside the hook so quickActions.ts stays free of the
  // store, and so the Groceries action is republished when it changes.
  // The Home Screen icon's dynamic actions follow where you go and your tabs.
  const navMenuOptions = useNavMenuOptions();
  const recentScreens = useSettingsStore(s => s.recentScreens);
  const tabRoutes = useSettingsStore(s => s.tabRoutes);
  const quickActionScreens = useMemo(
    () => quickActionScreenList(navMenuOptions, recentScreens, tabRoutes),
    [navMenuOptions, recentScreens, tabRoutes],
  );
  useHomeScreenQuickActions(quickActionScreens);

  // Pulls anything waiting in the chosen Apple Reminders list into the Inbox
  // ("Hey Siri, remind me to…"). Same ordering requirement as the deep links
  // above — the DB has to exist before an imported reminder is inserted.
  useRemindersImportSync();

  // Asks whether a tap on somebody's Call, Text or Email button should go in
  // their history. Lives at the root rather than on a screen because the tap
  // and the answer happen in different places: Call on a task row hands off to
  // the dialler and comes back to Today. Inert until somebody taps one of
  // those buttons, and nothing is written without an answer.
  useReachOutPrompt();

  // Keeps the in-memory window of device calendar events current. Inert until
  // the calendar read is switched on and a calendar picked; there's no
  // EKEventStoreChanged bridge, so this refreshes on foreground rather than
  // subscribing to anything.
  useCalendarSync();
  // Keeps today's weather reading current, on the same three triggers —
  // inert until weatherTasks is switched on, and never requests location
  // permission itself (see getCurrentLocation).
  useWeatherSync();
  useWeatherWaitSync();
  // Decides, once a day, which tasks set to wait for a lighter day show
  // today (see src/utils/slotIn.ts).
  useSlotInSync();
  // Keeps the MTA subway alerts current while the app is in front (inert
  // until travel tasks, the transit switch and a line are all on), and re-runs
  // the travel task check when the calendar window or the alerts land.
  useTravelTaskSync();
  // Re-runs the wake-up task check, and sets this phone's alarm for it, when the
  // calendar window lands or its settings change.
  useWakeUpTaskSync();
  // Reads the person's WaniKani queue while the app is in front (inert until
  // the WaniKani task is switched on and has a token) and re-runs its check
  // when a read lands.
  useWaniKaniSync();
  // Reads the person's Franki server the same way (inert until the Franki task
  // is switched on with an address and a key).
  useFrankiSync();
  useTimerStallLog();
  useRecordmendationsSync();
  useWandermentSync();
  useWorkoutSheetSync();
  useEffect(() => { void removeLegacyYnabToken(); void removeLegacyWaniKaniToken(); }, []);
  // Whether Ask Claude has its server's write token, for its entry points.
  useEffect(() => { void useAskClaudeStore.getState().initialize(); }, []);
  // Re-runs the event rule sweep when the calendar windows land (including the
  // wider one the "after the event" rules read) or the rules change.
  useEventTaskSync();
  // Keeps a packing list's medicines in step with the medicine list.
  useMedicationChecklistSync();
  // Reads the on-call stretches (Today's strip, and the warnings when something
  // is scheduled over one). Inert until an on-call calendar or word is set.
  useOnCallSync();
  // Writes a "find someone to swap" task for an event that runs into a shift.
  useOnCallSwapSync();
  // Rebuilds the reminder queue when the calendar's meetings change, so a
  // reminder a meeting was booked over after it was scheduled still gets
  // pushed past it. Inert while the meeting nudge or calendar reading is off.
  useReminderMeetingResync();
  usePlaceGateRefresh();
  useReminderWithholdSync();
  // The day-rollover passes on every return to the front, whichever tab is
  // open. Lived on Today until a frozen Today skipped them.
  useForegroundCatchUp();
  useRetrySecrets();
  // Keeps the OS usage monitor armed against the current rules and drains
  // what it has reported. Inert until screenTimeTasks is switched on.
  useScreenTimeSync();
  // Keeps today's Health reading current, on the same three triggers. Inert
  // until healthReadEnabled is switched on, and never raises the permission
  // sheet itself — that is the Settings row's job, the line useWeatherSync
  // draws for location.
  useHealthSync();
  // Blocks the chosen apps while a focus session is actually running, and —
  // the half that matters — lifts a shield left in force by a run that
  // crashed. Inert until focusShieldEnabled is switched on.
  useAppShieldSync();
  useSyncOnForeground();

  // Keeps the iOS Today widget's shared snapshot in sync with the task store.
  useWidgetSync();

  // Keeps the background refresh task registered against the setting — the one
  // thing the app does while it's closed. Everything it runs also runs above,
  // so a device iOS never grants a background run to loses nothing but
  // punctuality. See src/utils/backgroundRefresh.ts.
  useBackgroundRefresh(backgroundRefreshEnabled);
  // Short daytime refreshes on top of it, which run the same task. Asked for
  // only while something in the day is worth reading: WaniKani's queue and
  // Franki's cards.
  useAppRefresh(backgroundRefreshEnabled && (wanikaniTasks || frankiTasks));

  // Collects recipe pages saved from another app's share sheet (targets/todo-share)
  // into the queue the Recipes screen offers. Same ordering requirement as the
  // deep links above: the queue is persisted to the settings table, so the DB
  // has to exist before the first drain writes to it.
  useSharedRecipeLinks();
  useSharedTaskImages();
  // Calendar files saved from a share sheet; one opened in the app arrives as a link instead (deepLinks.ts).
  useSharedCalendarFiles();

  // Keeps a running task/recipe timer's Lock Screen Live Activity in sync.
  useTimerLiveActivitySync();

  // Keeps an active shopping trip's Lock Screen Live Activity in sync.
  useTripLiveActivitySync();

  // Keeps the next "Leave for X" event's Lock Screen Live Activity in sync.
  useLeaveLiveActivitySync();

  // Counts down the next repeating alarm on the Lock Screen, with a Skip today button.
  useAlarmLiveActivitySync();

  // Keeps the focus session's Lock Screen Live Activity in sync.
  useFocusLiveActivitySync();

  // Keeps the live workout's Lock Screen Live Activity in sync: the set you're
  // on and the rest, updated in place rather than restarted on every set.
  useWorkoutLiveActivitySync();

  // Asks which to keep when a workout the Apple Watch ran on its own overlaps
  // one the phone logged. App-level, since it can arrive on any tab.
  useWatchClashPrompt();
  useWatchRetractNotice();

  // Drops a completed, archived or deleted task out of a running focus plan, from
  // whichever tab did it. App-level because a blurred tab no longer renders.
  useFocusPlanReconcile();
  // A buzz when a focus step runs out, on whichever tab the person is on.
  useFocusStepDoneHaptic();

  // Keeps the pending daily agenda's count matching the tasks it describes.
  useDailyAgendaSync();

  // The evening notice about tomorrow's planned subway work, rebuilt as the
  // trips, the MTA's feed and the settings change.
  useTransitHeadsUpSync();

  // An experiment's "finished" notice, kept in step with the rows (which sync)
  // and with the settings that place it.
  useExperimentNotices();

  // Navigates to Today when a reminder/alarm notification is tapped.
  useNotificationTapSync();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppContent />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
