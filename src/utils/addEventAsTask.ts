import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { taskFieldsFromEvent } from './calendarEventImport';
import { peopleForEvent } from './eventPeople';
import type { BusyEvent } from './calendarBusy';

/**
 * Copies one event onto the task list and links the task to it. Filed under
 * the category the day's own event rows render under (`calendarEventCategory`),
 * with the event's people. It writes the task outright rather than opening
 * `TaskEditor` pre-filled: the date is the event's own, so there is nothing to
 * review, and adding a task for each of three back-to-back meetings should not
 * cost three round trips. The event's details sheet and its quick-look card
 * both call this, so the two can't drift.
 */
export function addEventAsTask(event: BusyEvent) {
  const category = useSettingsStore.getState().calendarEventCategory;
  const task = useTaskStore.getState().addTask({
    ...taskFieldsFromEvent(event),
    category: category ?? undefined,
    personIds: peopleForEvent(useEventPeopleStore.getState().links, event),
  });
  useEventTaskLinkStore.getState().addTasks(event, [task.id]);
  return task;
}
