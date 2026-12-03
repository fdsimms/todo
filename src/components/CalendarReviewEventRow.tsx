import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { BusyEvent } from '../utils/calendarBusy';
import { formatTimeOfDay } from '../utils/dateUtils';
import { taskFieldsFromEvent } from '../utils/calendarEventImport';
import { peopleForEvent } from '../utils/eventPeople';
import { haptics } from '../utils/haptics';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, interaction, type Colors } from '../theme';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { HoverTouchable } from './HoverTouchable';

/**
 * One event in the "Review tomorrow's calendar" panel, with the button that
 * adds a task for it.
 *
 * The task is dated on the event's own day, so for tomorrow's events it lands
 * in Later and nothing on Today changes. The button therefore has to answer for
 * itself: it turns into a green check once a task has been added from this row.
 * Same call, and same writes (the task, its people, the event link), as
 * `addTaskForEvent` in `TodayEventsSheet`.
 *
 * The mark is feedback for a tap, not a claim the task still exists, so it
 * lives in this row's own state and a remount forgets it. It is its own
 * component so the state doesn't cost every `TaskItem` on the list its memo.
 */
export function CalendarReviewEventRow({ event }: { event: BusyEvent }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [added, setAdded] = useState(false);

  const addTask = () => {
    haptics.success();
    const category = useSettingsStore.getState().calendarEventCategory;
    const task = useTaskStore.getState().addTask({
      ...taskFieldsFromEvent(event),
      category: category ?? undefined,
      personIds: peopleForEvent(useEventPeopleStore.getState().links, event),
    });
    useEventTaskLinkStore.getState().addTasks(event, [task.id]);
    setAdded(true);
  };

  return (
    <View style={styles.row}>
      <Ionicons name="calendar-outline" size={12} color={colors.textSecondary} />
      <Text style={styles.title} numberOfLines={1}>
        {event.allDay ? 'All day' : formatTimeOfDay(new Date(event.start))}
        {' · '}
        {event.title || 'Event'}
      </Text>
      <HoverTouchable
        activeOpacity={interaction.activeOpacity}
        onPress={addTask}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Add a task for ${event.title || 'this event'}`}
        accessibilityHint={added ? 'A task was added. It is on tomorrow, under Later.' : undefined}
      >
        <Ionicons
          name={added ? 'checkmark-circle' : 'add-circle-outline'}
          size={12}
          color={added ? colors.green : colors.accent}
        />
      </HoverTouchable>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  // The event's name wins the row; the add button is the short fixed sibling.
  title: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: font.xs,
    paddingRight: spacing.xxs,
  },
});
