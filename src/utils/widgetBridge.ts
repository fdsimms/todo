import { Platform } from 'react-native';
import { isDemoModeActive } from './demoState';

/**
 * The one door to `todo-widget-bridge`, and so the one place that decides
 * whether this app may write outside its own database at all.
 *
 * Everything behind that bridge lives somewhere the app's SQLite file doesn't:
 * the App Group container the home-screen widget reads, the queue the widget's
 * checkbox writes into, the queue the share extension writes into, the Live
 * Activities on the lock screen and in the Dynamic Island, and the Apple Watch.
 * All of it outlives a launch, and all of it is visible with the app closed.
 *
 * **Which is why demo mode is gated here rather than at each call site.** Demo
 * mode swaps the whole database for a throwaway (`switchToDemoDatabase`), so
 * every store reloads with seeded fiction and every subscription downstream
 * fires — and the six callers of this bridge are all subscriptions. Left
 * ungated they put fake tasks on the real widget and a fake shopping trip on
 * the real lock screen, and, worse, the two *drains* consume real queued work
 * into a database that is about to be discarded: a checkbox tapped on the
 * widget, or a recipe shared in from Safari, silently does nothing.
 *
 * It was six copies of this same lazy require, one per call site, each with the
 * same try/catch and each having to remember the same two guards. Five of them
 * didn't remember the demo one, which is the argument for there being one of
 * these rather than six.
 *
 * Returns null for every reason a caller has nothing to do — not iOS, demo mode
 * on, or no native module in the binary — so a caller is one `if` rather than a
 * chain of them. The require stays lazy for the reason it always was: the
 * native half doesn't exist in Expo Go or on Android, and a static import would
 * throw at module scope rather than at the call.
 */
export interface WidgetBridge {
  writeWidgetSnapshot: (jsonString: string) => Promise<boolean>;
  writePantryIndex: (jsonString: string) => Promise<boolean>;
  drainPendingWidgetCompletions: () => Promise<string[]>;
  drainPendingWidgetCompletionTimes: () => Promise<Record<string, string>>;
  drainPendingAddTasks: () => Promise<string[]>;
  /**
   * A JSON string rather than an array, unlike its neighbours: each queued
   * disposal is a record (`{ id, name, outcome }`), not a scalar. The native
   * half re-encodes it from decoded payloads, so this is always parseable.
   */
  drainPendingDisposals: () => Promise<string>;
  /**
   * Taps the widget applied without opening the app (`QuietTap[]` as JSON —
   * see widgetQuietTaps.ts). A string for the same reason as the line above.
   */
  drainQuietWidgetTaps: () => Promise<string>;
  /**
   * The medications Siri can hear, and the doses it queued (`{ id, name, at }`
   * as JSON) — see medicationIndex.ts. Optional because a binary built before
   * LogMedicationIntent has neither, and a JS update can reach it first.
   */
  writeMedicationIndex?: (jsonString: string) => Promise<boolean>;
  drainPendingDoses?: () => Promise<string>;
  /**
   * Dreams queued by LogDreamIntent (`{ text, at }` as JSON) — see
   * dreamQueue.ts. Optional for the reason the dose drain is.
   */
  drainPendingDreams?: () => Promise<string>;
  /**
   * Meals described to LogFoodIntent (`{ text, at }` as JSON) — see
   * foodQueue.ts. Optional for the reason the dose drain is.
   */
  drainPendingFoods?: () => Promise<string>;
  /**
   * Log Water, Log Mood, Add to Grocery List and Open Screen, queued by
   * ShortcutActionIntents.swift (`{ kind, value, count, at }` as JSON) — see
   * shortcutQueue.ts. Optional for the reason the dose drain is.
   */
  drainPendingShortcutActions?: () => Promise<string>;
  /**
   * Key codes queued by ToggleKeyLockIntent (`{ code, at }` as JSON) — see
   * keyScanQueue.ts. Optional for the reason the dose drain is.
   */
  drainPendingKeyScans?: () => Promise<string>;
  /**
   * The routines Siri can hear ("Start Push A"), and the workout starts it
   * queued (`{ routineId, name, at }` as JSON) — see workoutSiri.ts. Optional
   * for the reason the dose drain is.
   */
  writeWorkoutRoutineIndex?: (jsonString: string) => Promise<boolean>;
  drainPendingWorkoutStarts?: () => Promise<string>;
  drainSharedLinks: () => Promise<string[]>;
  /**
   * Screenshots saved by the share extension, to be read for tasks. Optional
   * for the reason the dose drain is: a build predating them lacks the three.
   */
  listSharedImages?: () => Promise<string[]>;
  readSharedImage?: (name: string) => Promise<string | null>;
  deleteSharedImage?: (name: string) => Promise<boolean>;
  /**
   * The text of each calendar (`.ics`) file the share extension saved, read and
   * cleared — see sharedCalendarFiles.ts. Optional for the reason the dose drain is.
   */
  drainSharedCalendarFiles?: () => Promise<string[]>;
  syncTimerLiveActivities: (jsonString: string) => Promise<boolean>;
  syncTripLiveActivity: (jsonString: string) => Promise<boolean>;
  syncLeaveLiveActivity: (jsonString: string) => Promise<boolean>;
  syncFocusLiveActivity: (jsonString: string) => Promise<boolean>;
  /**
   * The countdown before a repeating alarm rings (`AlarmCountdownRun` as JSON,
   * or '' for none) — see alarmLiveActivity.ts. Optional for the reason the
   * dose drain is.
   */
  syncAlarmLiveActivity?: (jsonString: string) => Promise<boolean>;
  /**
   * The workout's Live Activity (`WorkoutRun` as JSON, or '' for none) — see
   * workoutLiveActivity.ts. Optional for the reason the dose drain is.
   */
  syncWorkoutLiveActivity?: (jsonString: string) => Promise<boolean>;
  /** The Apple Watch's copy of the snapshot, built with `WATCH_CAPS`. */
  writeWatchSnapshot: (jsonString: string) => Promise<boolean>;
  /**
   * Called when a watch tap or a task dictated on the watch has just joined
   * the queues the drains above read. Subscribing writes nothing, but it goes
   * through here like everything else on this bridge.
   */
  addWatchQueuedWorkListener: (listener: () => void) => { remove(): void };
  /**
   * Puts taps back at the front of the quiet-tap queue (`QuietTap[]` as JSON),
   * for a drain that ran with nobody there to hand them to. See tapsToRequeue.
   */
  requeueQuietTaps: (jsonString: string) => Promise<boolean>;
  /**
   * Called when a Siri tool is waiting for an answer. These three are held by
   * `runSiriWork` (backgroundRefresh.ts) past the moment it registers, so they
   * still answer in demo mode, where nothing else here is reachable.
   */
  addSiriRequestListener?: (listener: () => void) => { remove(): void };
  /** Takes what is waiting (`SiriRequest[]` as JSON). A taken request is this side's to answer. */
  takeSiriRequests?: () => Promise<string>;
  /** Hands back what Siri should say (`SiriReply` as JSON). False when Siri had stopped waiting. */
  replyToSiri?: (id: string, jsonString: string) => Promise<boolean>;
}

export function widgetBridge(): WidgetBridge | null {
  if (Platform.OS !== 'ios') return null;
  // Checked at the call rather than at import: demo mode is entered and left
  // while the app is running, and a module-scope answer would be the one from
  // launch for ever.
  if (isDemoModeActive()) return null;
  try {
    return require('todo-widget-bridge') as WidgetBridge;
  } catch {
    // No dev client build with the native module present (e.g. Expo Go), or a
    // build predating one of these functions — no-op either way.
    return null;
  }
}
