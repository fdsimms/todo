import { addDays } from 'date-fns/addDays';
import { isSameDay } from 'date-fns/isSameDay';
import { startOfDay } from 'date-fns/startOfDay';
import { subDays } from 'date-fns/subDays';
import type { Reminder } from 'expo-calendar/legacy';
import { TITLE_MAX_LENGTH, type LoggedSymptom, type MealSlot, type MoodLevel, type ReminderCaptureFiling } from '../types';
import { useMedicationStore } from '../store/useMedicationStore';
import { useMoodStore } from '../store/useMoodStore';
import { useTaskStore } from '../store/useTaskStore';
import { recordDose } from './doseRecording';
import { medicationKey, medicationVocabulary, repeatDose } from './medicationLog';
import { defaultUsualDose, prefsFor } from './medicationSettings';
import { MOOD_LEVELS, severityForRating, symptomKey, symptomVocabulary } from './moodLog';
import { taskRows } from './namedTaskRows';
import { readDoseWords } from './quickDose';
import { matchNames, nameWords } from './siriNames';
import { derivedId, spawnSeed } from './syncIds';
import { parseSymptomPhrase } from './symptomQuickLog';
import { taskById } from './taskRows';
import { displayTitleFor, isQuotaTask } from './visibilityUtils';
import { widgetTapNeedsAppReason } from './widgetQuietTaps';
import { useSettingsStore } from '../store/useSettingsStore';
import { usePendingEstimateStore } from '../store/usePendingEstimateStore';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { groupMentionTokens } from './peopleRegistry';
import { fetchEvents, listWritableCalendars } from './calendarSync';
import { getDayStart } from './dateUtils';
import { isDemoModeActive } from './demoState';
import { slotForHour } from './mealLog';
import { eventRecurrenceFor, parseQuickEvent } from './quickEvent';
import { quickEventFromLine, quickEventSaveFields } from './quickEventSave';
import { readQuickEventDefaults } from './quickEventDefaults';
import { recurrenceFromRule, reminderCreatedAt } from './remindersImport';

/**
 * The capture lists that don't file a task into a project, category or tag.
 * Called by the drain in `remindersImportSync.ts`, which keeps custody of the
 * reminder.
 *
 * `filed` means the words are safely somewhere else, so the reminder may be
 * deleted. Otherwise the drain files an ordinary Inbox task, with `note` saying
 * why, so nothing said is ever lost.
 */
export type CaptureSinkResult = { filed: true } | { filed: false; note?: string };

const FILED: CaptureSinkResult = { filed: true };
const AS_TASK: CaptureSinkResult = { filed: false };
const because = (note: string): CaptureSinkResult => ({ filed: false, note });

const ELSEWHERE: ReadonlySet<ReminderCaptureFiling['kind']> = new Set(['meal', 'event', 'dose', 'done', 'mood', 'symptom']);

/** Whether a filing is handled here rather than by creating a task. */
export function filesElsewhere(filing: ReminderCaptureFiling | undefined): boolean {
  return !!filing && ELSEWHERE.has(filing.kind);
}

function dueOf(reminder: Reminder): { at: Date; timed: boolean } | null {
  if (!reminder.dueDate) return null;
  const at = new Date(reminder.dueDate);
  if (Number.isNaN(at.getTime())) return null;
  return { at, timed: reminder.allDay !== true && (at.getHours() !== 0 || at.getMinutes() !== 0) };
}

/** When it happened: a past time on the reminder, else when it was made. */
function momentOf(reminder: Reminder, now: Date): Date {
  const due = dueOf(reminder);
  return due?.timed && due.at <= now ? due.at : reminderCreatedAt(reminder) ?? now;
}

/** The same id on every device draining this list, or undefined with no creation date to name it by. */
function logId(kind: 'dose' | 'mood', reminder: Reminder): string | undefined {
  const made = reminderCreatedAt(reminder);
  const title = reminder.title?.trim();
  return made && title ? derivedId(spawnSeed.reminderLog(kind, Math.floor(made.getTime() / 1000), title)) : undefined;
}

/** Whether the estimate can be asked for at all. Offline is fine: that waits. */
function canEstimateMeals(): boolean {
  const { anthropicApiKey, aiFeatureConfig } = useSettingsStore.getState();
  return !!anthropicApiKey && aiFeatureConfig.nutritionEstimate.enabled;
}

/**
 * Queues a dictated meal for an estimate, as Siri's own food logging does
 * (`processPendingFoods`). Nothing reaches the food log until it's confirmed
 * there (`estimateQueue.ts`). A full queue, or no way to estimate, files the
 * task that offers to log it instead.
 */
function fileMeal(reminder: Reminder, slot: MealSlot | null, now: Date): CaptureSinkResult {
  if (!canEstimateMeals()) return AS_TASK;
  const title = reminder.title?.trim();
  if (!title) return AS_TASK;
  const notes = reminder.notes?.trim();
  const at = momentOf(reminder, now);

  const store = usePendingEstimateStore.getState();
  if (!store.initialized) store.initialize();
  const result = usePendingEstimateStore.getState().enqueue({
    description: notes ? `${title}. ${notes}` : title,
    slot: slot ?? slotForHour(at.getHours()),
    at,
    context: [],
  });
  return result === 'queued' || result === 'duplicate' ? FILED : AS_TASK;
}

/**
 * Puts a dictated event on the calendar, read the way a quick add event line
 * is. A reminder naming no day or time, or a save that fails, files the task
 * instead. Words like "tomorrow" count from when the reminder was made.
 */
async function fileEvent(reminder: Reminder, now: Date): Promise<CaptureSinkResult> {
  const line = reminder.title?.trim();
  if (!line) return AS_TASK;
  const { dayResetTime } = useSettingsStore.getState();
  const said = reminderCreatedAt(reminder) ?? now;
  const today = getDayStart(said, dayResetTime);
  const logicalNow = isSameDay(today, said) ? said : subDays(said, 1);

  const calendars = await listWritableCalendars();
  const people = usePersonStore.getState().people.filter(p => !p.archived);
  const byId = new Map(people.map(p => [p.id, p]));
  const read = parseQuickEvent(line, {
    people,
    groups: groupMentionTokens(),
    nameOf: id => { const p = byId.get(id); return p ? displayNameOf(p) : null; },
    now: logicalNow,
    today,
    wallClock: said,
    dayResetTime,
    calendars: calendars.map(c => ({ id: c.id, title: c.title })),
    availability: true,
    notes: true,
  });

  // Siri often takes the day out of the words and puts it on the reminder.
  const due = dueOf(reminder);
  if (!due && !read.scheduled) return AS_TASK;
  let { start, timed } = read;
  if (due?.timed) {
    start = due.at;
    timed = true;
  } else if (due) {
    start = startOfDay(due.at);
    if (read.timed) start.setHours(read.start.getHours(), read.start.getMinutes());
  }

  const native = recurrenceFromRule(reminder.recurrenceRule);
  const repeat = native
    ? eventRecurrenceFor({
        dueDate: start,
        timeSegments: [],
        recurrenceType: native.recurrenceType ?? 'none',
        recurrenceInterval: native.recurrenceInterval ?? 1,
        recurrenceDays: native.recurrenceDays ?? [],
        recurrenceMonthDay: native.recurrenceMonthDay ?? null,
        recurrenceWeekOrdinal: native.recurrenceWeekOrdinal ?? null,
        recurrenceEndDate: native.recurrenceEndDate,
        recurrenceCount: native.recurrenceCount,
      })
    : read.repeat;

  const title = read.title.slice(0, TITLE_MAX_LENGTH);
  const notes = [read.notes, reminder.notes?.trim()].filter(Boolean).join('\n');
  const fields = quickEventFromLine(
    { ...read, title, start, timed, repeat, notes: notes || undefined },
    { recalled: null, defaults: readQuickEventDefaults(), freeSlotFor: () => null },
  );
  // A day with no time is all day, rather than an hour picked for them.
  const input = timed ? fields : { ...fields, allDay: true, start: startOfDay(start), end: addDays(startOfDay(start), 1) };

  // Already there: another device draining this list, or a delete that never
  // happened after the event was written.
  const existing = await fetchEvents(calendars.map(c => c.id), input.start, input.end ?? addDays(input.start, 1));
  const there = existing?.events.some(
    e => e.title === title && new Date(e.start).getTime() === input.start.getTime()
  );
  if (there) return FILED;
  if (isDemoModeActive()) return AS_TASK;

  const saved = await useEventPeopleStore.getState().saveEvent(quickEventSaveFields(input), read.personIds);
  return saved ? FILED : AS_TASK;
}

/**
 * Records a dose, the way quick add reads "took …": a medication already
 * recorded, matched on its exact name, or any name with an amount said.
 */
function fileDose(reminder: Reminder, now: Date): CaptureSinkResult {
  const line = reminder.title?.trim().replace(/^(?:i\s+)?took\s+/i, '');
  if (!line) return AS_TASK;
  if (!useMedicationStore.getState().initialized) useMedicationStore.getState().initialize();
  const { logs, registered, settings } = useMedicationStore.getState();
  const id = logId('dose', reminder);
  if (id && logs.some(l => l.id === id)) return FILED;

  const { typed, amount, unit } = readDoseWords(line);
  const known = medicationVocabulary(logs, [], registered).find(n => medicationKey(n) === medicationKey(typed));
  if (!typed || (!known && amount === null)) {
    return because('Not recorded as a dose: say a medication you’ve recorded, or add an amount.');
  }
  const name = known ?? typed;
  const last = repeatDose(logs, name, defaultUsualDose(prefsFor(settings, name)));
  const log = recordDose(
    { ...last, ...(amount !== null ? { amount, unit } : {}), at: momentOf(reminder, now), id },
    { undoable: false, quiet: true },
  );
  return log ? FILED : AS_TASK;
}

/**
 * Checks off the one open task a name means, matched as Siri matches it. A
 * daily target logs one. A task that can't be ticked from outside the app, or
 * a name that fits none or several, is filed for a person to sort out.
 */
function fileDone(reminder: Reminder, now: Date): CaptureSinkResult {
  const said = reminder.title?.trim();
  if (!said) return AS_TASK;
  const store = useTaskStore.getState();
  // Already checked off since this was said: by a delete that failed, or by
  // another device. Ticking again would finish a repeat's next occurrence.
  const made = reminderCreatedAt(reminder);
  const words = nameWords(said).join(' ');
  if (made && store.tasks.some(t => t.completed && t.completedAt
      && new Date(t.completedAt) >= made && nameWords(displayTitleFor(t)).join(' ') === words)) {
    return FILED;
  }

  const { rows } = matchNames(said, taskRows());
  if (rows.length === 0) return because('Not checked off: no open task by that name.');
  if (rows.length > 1) return because('Not checked off: more than one task matches that name.');
  const { task, name } = rows[0];
  const needsApp = because(`Not checked off: open “${name}” to finish it.`);
  if (widgetTapNeedsAppReason(task, useSettingsStore.getState().mealLogPrompt)) return needsApp;

  if (isQuotaTask(task)) store.logQuotaUnit(task.id);
  else store.completeTask(task.id, { completedAt: momentOf(reminder, now).toISOString() });
  const after = taskById(useTaskStore.getState().tasks, task.id);
  return !after || after.completed || after.progressCount !== task.progressCount ? FILED : needsApp;
}

const MOOD_WORDS = /^(very low|very good|low|okay|ok|good|[1-5](?:\s*(?:\/|out of)\s*5)?)(?![\p{L}\p{N}])[\s,.:;-]*/iu;

/** Logs a mood that starts with one of the five levels, keeping the rest as the note. */
function fileMood(reminder: Reminder, now: Date): CaptureSinkResult {
  const line = reminder.title?.trim();
  if (!line) return AS_TASK;
  if (!useMoodStore.getState().initialized) useMoodStore.getState().initialize();
  const id = logId('mood', reminder);
  if (id && useMoodStore.getState().logs.some(l => l.id === id)) return FILED;

  const match = MOOD_WORDS.exec(line);
  if (!match) return because('Not logged as a mood: say very low, low, OK, good, very good, or 1 to 5.');
  const word = match[1].toLowerCase().replace('okay', 'ok');
  const level = MOOD_LEVELS.find(m => m.label.toLowerCase() === word)?.value ?? (Number(word[0]) as MoodLevel);
  const note = [line.slice(match[0].length), reminder.notes?.trim()].filter(Boolean).join('\n');
  const log = useMoodStore.getState().addLog(level, [], note || null, momentOf(reminder, now), [], null, id);
  return log ? FILED : AS_TASK;
}

/**
 * Logs the symptoms named ("severe headache and nausea 4"). Every one needs a
 * severity that was said, since none is ever chosen for a person (the owner's
 * choice, 2 January 2027, over reusing the last one or defaulting to mild).
 */
function fileSymptoms(reminder: Reminder, now: Date): CaptureSinkResult {
  const line = reminder.title?.trim();
  if (!line) return AS_TASK;
  if (!useMoodStore.getState().initialized) useMoodStore.getState().initialize();
  const id = logId('mood', reminder);
  const { logs } = useMoodStore.getState();
  if (id && logs.some(l => l.id === id)) return FILED;

  const said = reminderCreatedAt(reminder) ?? now;
  const known = symptomVocabulary(logs);
  const named = (words: string) => known.find(k => symptomKey(k) === symptomKey(words));
  const symptoms: LoggedSymptom[] = [];
  let at: Date | null = null;
  for (const part of line.split(/\s*(?:,|\band\b|\bplus\b)\s*/i).filter(Boolean)) {
    const phrase = parseSymptomPhrase(part, said);
    // A trailing number is a rating unless it's part of a recorded name.
    const rating = named(phrase.words) ? null : phrase.rating;
    const words = rating === null ? phrase.words : phrase.wordsWithoutRating;
    const severity = phrase.severity ?? (rating === null ? null : severityForRating(rating));
    if (!words || severity === null) {
      return because('Not logged as a symptom: say how bad it is, as in “severe headache” or “nausea 4”.');
    }
    symptoms.push({ name: named(words) ?? words, severity, ...(rating === null ? {} : { rating }) });
    at = at ?? phrase.at;
  }
  if (symptoms.length === 0) return AS_TASK;
  const log = useMoodStore.getState().addLog(
    null, symptoms, reminder.notes?.trim() || null, at ?? momentOf(reminder, now), [], null, id,
  );
  return log ? FILED : AS_TASK;
}

/** Files one reminder from a list that doesn't make a task. */
export async function fileElsewhere(
  reminder: Reminder,
  filing: ReminderCaptureFiling,
  now: Date,
): Promise<CaptureSinkResult> {
  try {
    switch (filing.kind) {
      case 'meal': return fileMeal(reminder, filing.slot, now);
      case 'event': return await fileEvent(reminder, now);
      case 'dose': return fileDose(reminder, now);
      case 'done': return fileDone(reminder, now);
      case 'mood': return fileMood(reminder, now);
      case 'symptom': return fileSymptoms(reminder, now);
      default: return AS_TASK;
    }
  } catch {
    return AS_TASK;
  }
}

/** Asks the estimate for whatever a drain just queued. */
export function estimateQueuedMeals(): void {
  void usePendingEstimateStore.getState().drain();
}
