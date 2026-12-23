import { markMilestone } from './perfLog';
import { runAfterPaint, TRANSITION_SETTLE_MS, type DeferredHandle } from './afterPaint';

/**
 * How a link from outside the app (a widget, a Shortcut, another app, a Live
 * Activity button) lands on its screen without showing the old one first.
 *
 * Two halves, one per way the app can be opened:
 *
 * - **Cold launch.** The splash used to hide as soon as the stores had loaded,
 *   which is before the navigator mounted and before `getInitialURL()` had even
 *   answered, so Today showed for a moment and then the link jumped away from
 *   it. `launchSplash` keeps it up until the stores are loaded, the navigator
 *   is ready, and each launch source (a link, a notification tap) has landed
 *   or said there was nothing to land. A backstop hides it regardless, so nothing that
 *   fails to report in can keep the app behind its splash.
 * - **Warm launch.** iOS shows the screen the app was left on while it comes
 *   forward, and nothing the app does can change that frame. What made it read
 *   as a flash was the animated close of whatever was open (a sheet sliding
 *   down, a card sliding off) and the slide in to the destination.
 *   `landInstantly` turns those animations off for the length of one link's
 *   navigation, so the old screen is replaced in one frame. The root stack
 *   reads `isInstantLanding` for its `animation`, `SheetModal` closes
 *   without animating when `requestDismissAllSheets` asks it to, and every
 *   hand-animated close times itself with `landingDuration`.
 */

// ==== instant landing ====

let instantDepth = 0;
const instantListeners = new Set<() => void>();

function notifyInstant(): void {
  for (const fn of [...instantListeners]) fn();
}

/** Whether a link's navigation is under way and should not animate. */
export function isInstantLanding(): boolean {
  return instantDepth > 0;
}

/**
 * A hand-animated sheet's exit duration: `ms`, or 0 while a link is landing, so
 * the sheet goes in one frame rather than sliding away over the screen being
 * replaced. For every close built on `Animated.timing` rather than a Modal's
 * own `animationType` (`useSheetMotion`, `CardSheet`, the quick-add modals).
 */
export function landingDuration(ms: number): number {
  return instantDepth > 0 ? 0 : ms;
}

/** For `useSyncExternalStore`. Returns the unsubscribe. */
export function subscribeInstantLanding(fn: () => void): () => void {
  instantListeners.add(fn);
  return () => { instantListeners.delete(fn); };
}

/**
 * Runs `navigate` with stack animations off. It waits for one painted frame
 * first, because the option has to reach the native screens before the pop or
 * push it governs: in the same commit, the screen being popped still has its
 * old animation. Animations come back once the transition would have finished,
 * so a tap afterwards slides as usual. Overlapping calls share the window, and
 * it ends after the last of them.
 */
export function landInstantly(
  navigate: () => void,
  defer: (task: () => void, delayMs?: number) => DeferredHandle = runAfterPaint,
): void {
  instantDepth += 1;
  if (instantDepth === 1) notifyInstant();
  defer(() => {
    try {
      navigate();
    } finally {
      defer(() => {
        instantDepth -= 1;
        if (instantDepth === 0) notifyInstant();
      }, TRANSITION_SETTLE_MS);
    }
  });
}

// ==== launch splash ====

/** How long after the stores load the splash stays up at most, waiting on the navigator and the launch sources. */
export const LAUNCH_SPLASH_BACKSTOP_MS = 1500;

/**
 * What can open the app onto a screen, each answering asynchronously at launch:
 * a link (`Linking.getInitialURL`) and a notification tap
 * (`getLastNotificationResponseAsync`). A Home Screen quick action needs no
 * entry: `QuickActions.initial` is read synchronously on mount, so its
 * navigation is scheduled a frame ahead of anything the gate waits on and has
 * run before the splash hides.
 */
export const LAUNCH_SOURCES = ['link', 'notification'] as const;
export type LaunchSource = typeof LAUNCH_SOURCES[number];

export interface LaunchSplashGate {
  /** The stores have loaded. `hide` takes the splash down; the backstop starts here. */
  storesReady(hide: () => void): void;
  /** `NavigationContainer`'s `onReady`, after any queued navigation has run. */
  navigatorReady(): void;
  /** What `source` launched the app onto has landed, or it launched onto nothing. */
  sourceHandled(source: LaunchSource): void;
}

export function createLaunchSplashGate(
  defer: (task: () => void, delayMs?: number) => DeferredHandle = runAfterPaint,
  backstopMs = LAUNCH_SPLASH_BACKSTOP_MS,
  // Each thing the splash waits on goes in the performance log, so a splash
  // that stayed up can be traced to what was late.
  mark: (name: string) => void = markMilestone,
): LaunchSplashGate {
  let hide: (() => void) | null = null;
  let navigator = false;
  const waiting = new Set<LaunchSource>(LAUNCH_SOURCES);
  let done = false;
  let backstop: DeferredHandle | null = null;

  const hideNow = (why = '') => {
    if (done || !hide) return;
    done = true;
    backstop?.cancel();
    mark(`splash: asked to hide${why}`);
    hide();
  };
  const check = () => {
    // A painted frame after the last of them, so the splash fades onto the
    // destination rather than onto the commit that is about to show it.
    if (!done && hide && navigator && waiting.size === 0) defer(() => hideNow());
  };

  return {
    storesReady(h) {
      if (hide) return;
      hide = h;
      backstop = defer(() => hideNow(' by the backstop'), backstopMs);
      check();
    },
    navigatorReady() {
      if (!navigator) mark('splash: navigator ready');
      navigator = true;
      check();
    },
    sourceHandled(source) {
      if (waiting.delete(source)) mark(`splash: ${source} handled`);
      check();
    },
  };
}

/** The app's one splash gate: `App.tsx`, `AppNavigator`, `useTaskDeepLinks` and `useNotificationTapSync` each report in. */
export const launchSplash = createLaunchSplashGate();
