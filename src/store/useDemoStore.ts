import { create } from 'zustand';
import { replayHeldForDemo } from '../utils/demoHold';
import { switchToDemoDatabase, switchToRealDatabase } from '../db/database';
import { seedDemoData } from '../utils/demoSeed';
import { setDemoModeActive } from '../utils/demoState';
import { useTaskStore } from './useTaskStore';
import { useSettingsStore } from './useSettingsStore';
import { useTransitStore } from './useTransitStore';
import { useSharedLinkStore } from './useSharedLinkStore';
import { useStepTimerStore } from './useStepTimerStore';
import { useWatchClashStore } from './useWatchClashStore';
import { useWatchHealthStore } from './useWatchHealthStore';
import { useNfcKeyStore } from './useNfcKeyStore';
import { useAppGroupStore } from './useAppGroupStore';
import { useShieldReleaseStore } from './useShieldReleaseStore';
import { useBlockTimerStore } from './useBlockTimerStore';
import { useManualBlockStore } from './useManualBlockStore';
import { useAlarmStore } from './useAlarmStore';
import { useSavedFocusStore } from './useSavedFocusStore';
import { useGroceryStore } from './useGroceryStore';
import { useMealPlanStore } from './useMealPlanStore';
import { useLeftoverStore } from './useLeftoverStore';
import { useReminderRemovalStore } from './useReminderRemovalStore';
import { usePersonStore } from './usePersonStore';
import { usePersonGroupStore } from './usePersonGroupStore';
import { useFoodLogStore } from './useFoodLogStore';
import { useMedicationStore } from './useMedicationStore';
import { useMoodStore } from './useMoodStore';
import { useRecipeStore } from './useRecipeStore';

/**
 * Drops every undo and redo entry in every store that keeps a history.
 *
 * An undo closure holds row snapshots and writes them back by id, so it is
 * only meaningful against the database it was captured from. Carried across
 * the swap it does the thing demo mode exists to prevent, in both directions:
 * undo a real delete from inside the demo and the real row is written into the
 * scratch file, where it leaves with it; undo a demo delete after exiting and
 * invented rows land in the user's own database. Nothing warns you either way,
 * because every db function keeps working and simply answers about whichever
 * file the handle points at.
 */
export function clearUndoHistories(): void {
  useTaskStore.getState().clearUndoHistory();
  useGroceryStore.getState().clearUndoHistory();
  useMealPlanStore.getState().clearUndoHistory();
  useLeftoverStore.getState().clearUndoHistory();
  // The people stores keep the same kind of history (undoHistoryActions) and
  // were missing here, so a person deleted in the demo could be undone into
  // the real database.
  usePersonStore.getState().clearUndoHistory();
  usePersonGroupStore.getState().clearUndoHistory();
  useFoodLogStore.getState().clearUndoHistory();
  useMoodStore.getState().clearUndoHistory();
  useMedicationStore.getState().clearUndoHistory();
  useRecipeStore.getState().clearUndoHistory();
}

/**
 * Re-reads the data stores after every row was replaced under them: a restore
 * from a backup, or this device erased to join sync. Tasks first, then
 * settings, since settings is what the visibility rules read and a task list
 * rebuilt against the old day reset would be wrong for a frame. The two
 * queues re-read too, and every undo history goes, for the reason
 * clearUndoHistories gives: an undo kept across either one writes rows from
 * the old data back into the new.
 */
export function reloadAfterDataReplaced(): void {
  useTaskStore.getState().initialize();
  useSettingsStore.getState().initialize();
  useSharedLinkStore.getState().reload();
  useReminderRemovalStore.getState().reload();
  useStepTimerStore.getState().reload();
  clearUndoHistories();
}

// Demo mode replaces the app's entire data source with a throwaway one, so
// handing someone the phone shows them a believable task list and none of
// the user's own. It works by pointing the SQLite handle at a scratch file
// and re-running the normal startup sequence against it: every screen,
// selector, search and stat then reads demo rows without knowing anything
// changed, and real tasks aren't merely filtered out of a view — they're in
// a file nothing is reading.
//
// Deliberately NOT persisted. The flag lives in memory only, so force-quitting
// mid-demo always reopens on real data; the scratch file left behind is inert
// and gets deleted the next time demo mode starts.
interface DemoStore {
  active: boolean;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
}

export const useDemoStore = create<DemoStore>((set, get) => ({
  active: false,

  enterDemoMode() {
    if (get().active) return;
    // Set before anything else touches the task store: seedDemoData below
    // goes through the normal addTask action, and that action schedules a
    // real device notification/alarm for any reminder it's given. Demo rows
    // live only in the scratch database, so a scheduled alarm for one would
    // outlive it — this flag is what stops that scheduling from happening.
    setDemoModeActive(true);
    switchToDemoDatabase();
    // Creates the tables in the scratch file and reloads every data store
    // from it — which also cancels the real reminders, since initialize()
    // reschedules notifications from the tasks it just loaded.
    useTaskStore.getState().initialize();
    // Points the shared-link queue at the scratch database before the seed
    // fills it — it's the one store holding state in memory *and* writing
    // through to `settings`, so without this the real queue would still be on
    // screen inside the demo and the demo's own writes would land on it.
    useSharedLinkStore.getState().reload();
    useReminderRemovalStore.getState().reload();
    // And the step timer stack, for the same reason and with one more of its
    // own: a real timer counting down the real dinner must not still be on
    // screen inside the demo, where Pause would write to the scratch database
    // and cancel an alarm the cook is relying on.
    useStepTimerStore.getState().reload();
    // The enrolled key tags are in memory too, and a real tag must not lock the
    // demo's apps (or the demo's tag read as real) across the swap.
    useNfcKeyStore.getState().reload();
    // Groups and schedules too: a real schedule must not block the demo's apps,
    // and the demo's must not outlive it.
    useAppGroupStore.getState().reload();
    useShieldReleaseStore.getState().reload();
    useManualBlockStore.getState().reload();
    useBlockTimerStore.getState().reload();
    // Alarms too. Nothing reaches the device while the demo runs (see
    // syncAlarmToDevice), so the real alarms keep ringing and the demo's never do.
    useAlarmStore.getState().reload();
    useSavedFocusStore.getState().reload();
    // A real watch workout's "two at the same time" question must not be asked
    // about the demo's sessions, nor the demo's left for the real ones.
    useWatchClashStore.getState().reload();
    // What the phone asks of the watch's Health session lives in the settings
    // table too, and names real workouts in Health.
    useWatchHealthStore.getState().reload();
    // A transit read is held in memory like these, so the demo's invented
    // delay is cleared on both edges: the real one must not show in the demo,
    // and the demo's must not be read against real trips afterwards.
    useTransitStore.getState().clear();
    seedDemoData();
    // After the seed, not before: the seed builds its rows through the normal
    // store actions, so it registers undo entries of its own on the way past.
    // Clearing here drops both those and the real history the swap invalidated.
    clearUndoHistories();
    set({ active: true });
  },

  exitDemoMode() {
    if (!get().active) return;
    // Cleared before the reload below, so the real reminders it schedules
    // from the real database aren't silently skipped by the same guard.
    setDemoModeActive(false);
    switchToRealDatabase();
    // Same startup order as App.tsx: tasks first (it re-runs initDatabase
    // and reschedules the real reminders), then settings — which discards
    // any preference changed during the demo, since those writes went to
    // the scratch file.
    useTaskStore.getState().initialize();
    useSettingsStore.getState().initialize();
    useTransitStore.getState().clear();
    // And back to the real queue, so the demo's invented shared link leaves
    // with the rest of the scratch database.
    useSharedLinkStore.getState().reload();
    useReminderRemovalStore.getState().reload();
    useStepTimerStore.getState().reload();
    useNfcKeyStore.getState().reload();
    useAppGroupStore.getState().reload();
    useShieldReleaseStore.getState().reload();
    useManualBlockStore.getState().reload();
    useBlockTimerStore.getState().reload();
    useAlarmStore.getState().reload();
    useSavedFocusStore.getState().reload();
    useWatchClashStore.getState().reload();
    useWatchHealthStore.getState().reload();
    // And the demo's own history leaves with the scratch database, rather than
    // staying armed to write invented rows into the user's real one.
    clearUndoHistories();
    set({ active: false });
    // Last, against the real stores: the links and notification actions that
    // arrived during the demo (see demoHold.ts).
    replayHeldForDemo();
  },
}));
