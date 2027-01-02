import { create } from 'zustand';
import type { LoggedSymptom, MoodChange, MoodLevel, MoodLog } from '../types';
import {
  dbGetAllMoodLogs,
  dbInsertMoodLog,
  dbUpdateMoodLog,
  dbDeleteMoodLog,
} from '../db/database';
import { generateId } from '../utils/id';
import { dayKeyOf, getCurrentDayStart, getDayStart } from '../utils/dateUtils';
import { contextTagKey, renamedContextTags, ratingOf, symptomKey } from '../utils/moodLog';
import { keepUnchanged } from '../utils/structuralSharing';
import {
  type UndoableAction,
  type UndoHistoryActions,
  undoHistoryActions,
} from '../utils/undoHistory';

/**
 * The mood/symptom log — see `src/utils/moodLog.ts` for every rule and
 * `src/utils/moodInsights.ts` for what a pile of these is read to mean.
 *
 * Its own store rather than a slice of `useTaskStore`, for the reason
 * `usePersonNoteStore` is its own: these are rows with their own lifecycle that
 * nothing else points at. It is CRUD and nothing else — the vocabulary, the day
 * collapses and every correlation live in the two pure modules, so they can be
 * exercised without standing up SQLite.
 *
 * Loaded wholesale at startup, the same call `usePersonNoteStore` and the focus
 * log make: a handful of small rows a day at the very most, and the Mood screen
 * wants several cuts of the whole history at once.
 */

export type MoodLogPatch = Partial<Pick<MoodLog, 'mood' | 'symptoms' | 'contextTags' | 'change' | 'note'>>;

interface MoodStore extends UndoHistoryActions {
  /** The top of `undoStack`, mirrored. See useTaskStore's own note. */
  lastAction: UndoableAction | null;
  undoStack: UndoableAction[];
  redoStack: UndoableAction[];
  logs: MoodLog[];
  initialized: boolean;
  initialize: () => void;
  /**
   * Record how you are doing, right now.
   *
   * The day key is stamped here, from `dayResetTime`, rather than derived from
   * `loggedAt` on read — see `MoodLog.dayKey`. This is the grace-window rule
   * from CLAUDE.md applied to a write: an entry made at 1am with a 02:00 reset
   * belongs to yesterday, the day whose list it was still working through.
   */
  addLog: (
    mood: MoodLevel | null,
    symptoms: LoggedSymptom[],
    note?: string | null,
    /**
     * The moment being recorded, defaulting to now.
     *
     * An entry is a record of a moment, and the moment is not always the one
     * you are typing in: logging this morning's headache at bedtime is an
     * ordinary thing to want. The day key is derived from whatever instant
     * lands here, under the same `dayResetTime` rule, so a backdated entry
     * counts toward the day it happened on rather than the day it was typed.
     *
     * `MoodLogSheet` passes it for an entry on an earlier day (noon of that
     * day). `demoSeed` uses it to lay down two weeks of history, which is what
     * the insights on the Mood screen need before they will say anything.
     */
    at?: Date,
    contextTags?: string[],
    /** How it felt against the previous entry, when the person said. */
    change?: MoodChange | null,
    /** A derived id, for an entry recorded unattended (`spawnSeed.reminderLog`). */
    id?: string,
  ) => MoodLog | null;
  updateLog: (id: string, patch: MoodLogPatch) => void;
  removeLog: (id: string) => void;
  /** `removeLog` for a person deleting an entry: files shake-to-undo, which puts it back. */
  deleteLog: (id: string) => void;
  /** Writes a removed entry back under its own id, for redo. Already present: left alone. */
  restoreLog: (log: MoodLog) => void;
  /**
   * Files shake-to-undo for an entry a person just logged. Separate from
   * `addLog` and opt-in, because not every caller is a person looking at the
   * screen: the widget's queued mood taps and the demo seed also write here, and
   * an undo armed by one of those would take back an entry nobody just made.
   */
  registerLogUndo: (log: MoodLog) => void;
  /**
   * Correct a context tag's text everywhere it was logged, not just on one
   * entry — the vocabulary is derived from the logs (see `moodLog.ts`), so a
   * typo typed once otherwise sits in the suggestion pills forever with no
   * way back. A no-op if `newName` is blank or unchanged.
   */
  renameContextTag: (oldName: string, newName: string) => void;
}

const newestFirst = (logs: MoodLog[]) => [...logs].sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

export const useMoodStore = create<MoodStore>((set, get) => ({
  logs: [],
  initialized: false,
  lastAction: null,
  undoStack: [],
  redoStack: [],
  ...undoHistoryActions(set, get),

  initialize() {
    set(state => keepUnchanged(state, { logs: dbGetAllMoodLogs(), initialized: true }));
  },

  addLog(mood, symptoms, note = null, at, contextTags = [], change = null, id) {
    const cleaned = cleanSymptoms(symptoms);
    const cleanedTags = cleanContextTags(contextTags);
    const trimmedNote = note?.trim() || null;
    // Refuses an entry that records nothing, the same rule `addNote` follows:
    // the sheet's Save is the only way in, and an empty row would be a day
    // marked as logged with nothing on it — which every read here would then
    // have to distinguish from a real one.
    if (mood === null && cleaned.length === 0 && cleanedTags.length === 0 && !trimmedNote && change === null) return null;

    const when = at ?? new Date();
    const log: MoodLog = {
      id: id ?? generateId(),
      loggedAt: when.toISOString(),
      // getCurrentDayStart for the common case, so the default path is the one
      // CLAUDE.md's grace-window rule names; getDayStart for a backdated
      // entry, which is the same rule applied to an instant that isn't now.
      dayKey: dayKeyOf(at ? getDayStart(when) : getCurrentDayStart()),
      mood,
      symptoms: cleaned,
      contextTags: cleanedTags,
      change,
      note: trimmedNote,
    };
    dbInsertMoodLog(log);
    // Newest first, matching what dbGetAllMoodLogs hands back on the next
    // launch: a list that reorders itself when you relaunch the app is the
    // usual way one of these drifts. Sorted, since `at` can be an earlier day.
    set({ logs: newestFirst([log, ...get().logs]) });
    return log;
  },

  updateLog(id, patch) {
    const existing = get().logs.find(l => l.id === id);
    if (!existing) return;
    const next: MoodLog = { ...existing, ...patch };
    if (patch.symptoms !== undefined) next.symptoms = cleanSymptoms(patch.symptoms);
    if (patch.contextTags !== undefined) next.contextTags = cleanContextTags(patch.contextTags);
    if (patch.note !== undefined) next.note = patch.note?.trim() || null;
    // `loggedAt` and `dayKey` are deliberately not patchable. An entry records a
    // moment, and editing what you said about that moment must not move which
    // day it counts toward — that would rewrite history under every correlation
    // on the Mood screen, silently.
    dbUpdateMoodLog(next);
    set({ logs: get().logs.map(l => (l.id === id ? next : l)) });
    // The edit sheet is the only caller, so every edit is a person's: file the
    // undo here. Only the fields a patch may touch are put back.
    const fields = (l: MoodLog): MoodLogPatch => ({
      mood: l.mood, symptoms: l.symptoms, contextTags: l.contextTags, change: l.change, note: l.note,
    });
    const before = fields(existing);
    const after = fields(next);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      get().setLastAction({
        label: 'Edited a mood entry',
        undo: () => get().updateLog(id, before),
        redo: () => get().updateLog(id, after),
      });
    }
  },

  removeLog(id) {
    dbDeleteMoodLog(id);
    set({ logs: get().logs.filter(l => l.id !== id) });
  },

  deleteLog(id) {
    const log = get().logs.find(l => l.id === id);
    if (!log) return;
    get().removeLog(id);
    get().setLastAction({
      label: 'Deleted a mood entry',
      undo: () => get().restoreLog(log),
      redo: () => get().removeLog(id),
    });
  },

  restoreLog(log) {
    if (get().logs.some(l => l.id === log.id)) return;
    dbInsertMoodLog(log);
    set({ logs: newestFirst([log, ...get().logs]) });
  },

  registerLogUndo(log) {
    get().setLastAction({
      label: log.symptoms.length > 0 && log.mood === null
        ? `Logged ${log.symptoms.map(s => `“${s.name}”`).join(', ')}`
        : 'Logged a mood entry',
      undo: () => get().removeLog(log.id),
      redo: () => get().restoreLog(log),
    });
  },

  renameContextTag(oldName, newName) {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const oldKey = contextTagKey(oldName);
    if (contextTagKey(trimmed) === oldKey && trimmed === oldName) return;
    const next = get().logs.map(log => {
      if (!log.contextTags.some(t => contextTagKey(t) === oldKey)) return log;
      const updated: MoodLog = { ...log, contextTags: renamedContextTags(log.contextTags, oldName, trimmed) };
      dbUpdateMoodLog(updated);
      return updated;
    });
    set({ logs: next });
  },
}));

/**
 * Drop blanks and collapse two spellings of one symptom, keeping the worst.
 *
 * Belt and braces over `withSymptom`, which already refuses a duplicate as the
 * sheet builds the list — this is the store's own guard for anything reaching
 * it another way (a restored backup, a demo seed, a future importer).
 */
function cleanSymptoms(symptoms: readonly LoggedSymptom[]): LoggedSymptom[] {
  const byKey = new Map<string, LoggedSymptom>();
  for (const symptom of symptoms) {
    const name = symptom.name.trim();
    if (!name) continue;
    const key = symptomKey(name);
    const seen = byKey.get(key);
    const rating = ratingOf(symptom);
    const next: LoggedSymptom = rating === null
      ? { name, severity: symptom.severity }
      : { name, severity: symptom.severity, rating };
    if (!seen || symptom.severity > seen.severity
      || (symptom.severity === seen.severity && (rating ?? 0) > (seen.rating ?? 0))) {
      byKey.set(key, next);
    }
  }
  return [...byKey.values()];
}

/**
 * Drop blanks and collapse two spellings of one context tag.
 *
 * Same belt-and-braces role as `cleanSymptoms`, minus the severity: a tag
 * either applies to the day or it doesn't, so there is nothing to pick the
 * worse of.
 */
function cleanContextTags(tags: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const tag of tags) {
    const name = tag.trim();
    if (!name) continue;
    const key = contextTagKey(name);
    if (!byKey.has(key)) byKey.set(key, name);
  }
  return [...byKey.values()];
}
