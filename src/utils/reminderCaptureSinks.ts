import { addDays } from 'date-fns/addDays';
import { isSameDay } from 'date-fns/isSameDay';
import { startOfDay } from 'date-fns/startOfDay';
import { subDays } from 'date-fns/subDays';
import type { Reminder } from 'expo-calendar/legacy';
import { TITLE_MAX_LENGTH, type MealSlot, type ReminderCaptureFiling } from '../types';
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
 * The two capture lists that don't file a task: food, which joins the meals
 * waiting on the Food log, and events, which go on the calendar. Called by the
 * drain in `remindersImportSync.ts`, which keeps custody of the reminder.
 *
 * `'done'` means the words are safely somewhere else, so the reminder may be
 * deleted. `'task'` means this couldn't take them, and the drain files the
 * ordinary task instead, so nothing said is ever lost.
 */
export type CaptureSinkResult = 'done' | 'task';

/** Whether a filing is handled here rather than by creating a task. */
export function filesElsewhere(filing: ReminderCaptureFiling | undefined): boolean {
  return filing?.kind === 'meal' || filing?.kind === 'event';
}

function dueOf(reminder: Reminder): { at: Date; timed: boolean } | null {
  if (!reminder.dueDate) return null;
  const at = new Date(reminder.dueDate);
  if (Number.isNaN(at.getTime())) return null;
  return { at, timed: reminder.allDay !== true && (at.getHours() !== 0 || at.getMinutes() !== 0) };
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
  if (!canEstimateMeals()) return 'task';
  const title = reminder.title?.trim();
  if (!title) return 'task';
  const notes = reminder.notes?.trim();
  const due = dueOf(reminder);
  const at = due?.timed && due.at <= now ? due.at : reminderCreatedAt(reminder) ?? now;

  const store = usePendingEstimateStore.getState();
  if (!store.initialized) store.initialize();
  const result = usePendingEstimateStore.getState().enqueue({
    description: notes ? `${title}. ${notes}` : title,
    slot: slot ?? slotForHour(at.getHours()),
    at,
    context: [],
  });
  return result === 'queued' || result === 'duplicate' ? 'done' : 'task';
}

/**
 * Puts a dictated event on the calendar, read the way a quick add event line
 * is. A reminder naming no day or time, or a save that fails, files the task
 * instead. Words like "tomorrow" count from when the reminder was made.
 */
async function fileEvent(reminder: Reminder, now: Date): Promise<CaptureSinkResult> {
  const line = reminder.title?.trim();
  if (!line) return 'task';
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
  if (!due && !read.scheduled) return 'task';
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
  if (there) return 'done';
  if (isDemoModeActive()) return 'task';

  const saved = await useEventPeopleStore.getState().saveEvent(quickEventSaveFields(input), read.personIds);
  return saved ? 'done' : 'task';
}

/** Files one reminder from a food or events list. */
export async function fileElsewhere(
  reminder: Reminder,
  filing: ReminderCaptureFiling,
  now: Date,
): Promise<CaptureSinkResult> {
  if (filing.kind === 'meal') return fileMeal(reminder, filing.slot, now);
  if (filing.kind !== 'event') return 'task';
  try {
    return await fileEvent(reminder, now);
  } catch {
    return 'task';
  }
}

/** Asks the estimate for whatever a drain just queued. */
export function estimateQueuedMeals(): void {
  void usePendingEstimateStore.getState().drain();
}
