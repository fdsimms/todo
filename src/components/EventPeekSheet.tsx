import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CardSheet, useCardSheet } from './CardSheet';
import { PressableScale } from './PressableScale';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { useTasksWhileOpen } from '../hooks/useTasksWhileOpen';
import { useCalendarStore } from '../store/useCalendarStore';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useEventReminderStore } from '../store/useEventReminderStore';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { useHiddenEventsStore } from '../store/useHiddenEventsStore';
import { displayNameOf, usePersonStore } from '../store/usePersonStore';
import { peopleForEvent } from '../utils/eventPeople';
import { EVENT_REMINDER_OFFSETS, describeEventReminderOffset, eventReminderKey } from '../utils/eventReminders';
import { eventHasLocation, eventIsTravelEligible, type TravelEventPref } from '../utils/travelTasks';
import { addEventAsTask } from '../utils/addEventAsTask';
import { isEventHidden } from '../utils/hiddenEvents';
import { isDemoModeActive } from '../utils/demoState';
import { alertFailedWithSettings } from '../utils/permissionAlert';
import { BUTTON_LABEL } from '../copy/shared';
import { tasksForEvent } from '../utils/eventTaskLinks';
import { describeEventTiming } from '../utils/calendarAgenda';
import { readEventForEdit, readEventJoinLink, type EventDeleteScope } from '../utils/calendarSync';
import { openEventDirections, openEventInCalendarApp } from '../utils/eventDirections';
import { openExternalUrl } from '../utils/openExternalUrl';
import { formatTimeOfDay } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';
import type { BusyEvent } from '../utils/calendarBusy';

/** How many planned tasks the card lists before it says "and N more". */
const MAX_TASKS_SHOWN = 3;

interface Props {
  visible: boolean;
  onClose: () => void;
  event: BusyEvent | null;
  /** The event's calendar (name and color), when it is worth saying; see `TodayEventsSheet`'s `calendarsById`. */
  calendar?: { title: string; color: string } | null;
  /** Names of the other calendars this event is on, when it was merged from several. */
  alsoOn?: readonly string[];
  /** Opens the event's full details (`TodayEventsSheet`, focused on it). */
  onOpenDetails: (event: BusyEvent) => void;
  /** Opens the event's edit card (`QuickEventSheet`), for an editable calendar. */
  onEdit: (event: BusyEvent) => void;
}

/**
 * The quick look an event on the Calendar screen opens on a tap: a card
 * in the middle of the screen with what the event is (when, where, with whom, what
 * is planned around it) and the two things most often wanted next, directions
 * and the call link. Everything else (edit, reminder, plan from a template)
 * is in the full details, one tap away.
 *
 * A row of small icon buttons sits above those: hide from Today, reminder,
 * the leave-by task (the per-event switch in the edit card, shown only when
 * the "Leave for" rule would apply), add as a task, directions and, for a
 * read-only calendar, open in Calendar. Edit and delete are in the top right
 * corner, only on an editable calendar. Hide and delete ask whether they
 * apply to this occurrence or the whole series when the event repeats
 * (`hideEvent`'s `scope`, `deleteEvent`'s); the leave-by switch is stored per
 * event, so it always covers the series. Delete is the one write to the
 * calendar and confirms first, like the edit card's own Delete
 * (`QuickEventSheet`'s `confirmDelete`). The event is held through the
 * exit (`useSheetSubject`) so the card doesn't empty while it fades away.
 */
export function EventPeekSheet({ visible, onClose, event: liveEvent, calendar, alsoOn = [], onOpenDetails, onEdit }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const event = useSheetSubject(liveEvent);
  const card = useCardSheet();
  const dismiss = () => card.close(onClose);

  // The call link, read when the card opens: the notes it lives in are never
  // kept (`videoCallLink`). Checked against the occurrence it was asked for,
  // since another can be opened while the read is out.
  const eventKey = event ? eventReminderKey(event) : null;
  const [joinLink, setJoinLink] = useState<string | null>(null);
  const joinFor = useRef<string | null>(null);
  useEffect(() => {
    setJoinLink(null);
    joinFor.current = eventKey;
    if (!visible || !event || !event.videoCall) return;
    const asked = eventKey;
    void readEventJoinLink(event.id, event.start).then(link => {
      if (joinFor.current === asked) setJoinLink(link);
    });
    // Keyed on the occurrence, not the object, which a re-read replaces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, eventKey]);

  const eventPeople = useEventPeopleStore(s => s.links);
  const allPeople = usePersonStore(s => s.people);
  const reminder = useEventReminderStore(s => (eventKey ? s.remindersByKey[eventKey] : undefined));
  const taskLinks = useEventTaskLinkStore(s => s.links);
  const allTasks = useTasksWhileOpen(visible, { shallow: true });

  const withNames = useMemo(() => {
    if (!event) return [];
    const ids = peopleForEvent(eventPeople, event);
    return allPeople.filter(p => !p.archived && ids.includes(p.id)).map(displayNameOf);
  }, [event, eventPeople, allPeople]);

  // The tasks planned around the event that are still open: a finished or
  // deleted one has nothing left to say here.
  const plannedTasks = useMemo(() => {
    if (!event) return [];
    const ids = new Set(tasksForEvent(taskLinks, event));
    return allTasks.filter(t => ids.has(t.id) && !t.completed && !t.archived);
  }, [event, taskLinks, allTasks]);

  const hidden = useHiddenEventsStore(s => (event ? isEventHidden(s.hiddenByKey, event) : false));
  const hideEvent = useHiddenEventsStore(s => s.hideEvent);
  const unhideEvent = useHiddenEventsStore(s => s.unhideEvent);
  const deleteEvent = useEventPeopleStore(s => s.deleteEvent);
  const setReminder = useEventReminderStore(s => s.setReminder);
  const clearReminder = useEventReminderStore(s => s.clearReminder);
  const travelTasks = useSettingsStore(s => s.travelTasks);
  const travelPref = useSettingsStore(s => (event ? s.travelEventPrefs[event.id] : undefined));
  const setTravelEventPref = useSettingsStore(s => s.setTravelEventPref);
  // The event's own checkmark for "Add as a task", reset with the occurrence.
  const [taskAddedFor, setTaskAddedFor] = useState<string | null>(null);
  const calendarInfo = useCalendarStore(s => (event ? s.calendarsById[event.calendarId] ?? s.gridCalendarsById[event.calendarId] : undefined));

  const canDelete = !!event && Platform.OS === 'ios' && !isDemoModeActive() && calendarInfo?.readOnly !== true;

  // Whether the event repeats, read when the card opens (a delete and a hide
  // each ask which of the series), and checked against the occurrence it was asked for like the join link.
  const [recurring, setRecurring] = useState(false);
  const recurringFor = useRef<string | null>(null);
  useEffect(() => {
    setRecurring(false);
    recurringFor.current = eventKey;
    if (!visible || !event || Platform.OS !== 'ios' || isDemoModeActive()) return;
    const asked = eventKey;
    void readEventForEdit(event.id, event.start).then(read => {
      if (recurringFor.current === asked) setRecurring(read?.recurring === true);
    });
    // Keyed on the occurrence, as the join link's read is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, eventKey]);

  if (!event) return null;

  // A hide is dropped when the occurrence ends, so there is nothing to offer
  // for one that is over (unless it was hidden, so it can be shown again).
  const canHide = hidden || Date.parse(event.end) > Date.now();

  const toggleHidden = () => {
    if (hidden) {
      unhideEvent(event);
      return;
    }
    if (!recurring) {
      hideEvent(event);
      return;
    }
    Alert.alert(
      'Hide a repeating event?',
      'Choose whether to hide only this one or every event in the series from Today.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Hide this event only', onPress: () => hideEvent(event) },
        { text: 'Hide all events in the series', onPress: () => hideEvent(event, 'series') },
      ],
    );
  };

  const runDelete = async (scope: EventDeleteScope) => {
    const deleted = await deleteEvent(event.id, { start: event.start, end: event.end, title: event.title }, scope);
    if (!deleted) {
      alertFailedWithSettings('Couldn’t delete the event', 'Check that calendar access is on in Settings, then try again.');
      return;
    }
    dismiss();
  };

  const confirmDelete = () => {
    haptics.warning();
    if (recurring) {
      Alert.alert(
        'Delete a repeating event?',
        'Choose whether to delete only this one or every event in the series.',
        [
          { text: BUTTON_LABEL.cancel, style: 'cancel' },
          { text: 'Delete this event only', style: 'destructive', onPress: () => void runDelete('this') },
          { text: 'Delete all events in the series', style: 'destructive', onPress: () => void runDelete('series') },
        ],
      );
      return;
    }
    Alert.alert(
      'Delete this event?',
      'It is removed from your calendar.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: BUTTON_LABEL.delete, style: 'destructive', onPress: () => void runDelete('this') },
      ],
    );
  };

  const readOnly = calendarInfo?.readOnly === true;
  const canRemind = !event.allDay;
  // The same gate the "Leave for" rule uses, leaving out an event's own skip
  // so the button can turn it back on.
  const canLeaveBy = travelTasks && eventIsTravelEligible(event, new Date());
  const leaveByOn = travelPref?.skip !== true;
  const taskAdded = taskAddedFor === eventKey;

  const toggleLeaveBy = () => {
    haptics.tap();
    const base: TravelEventPref = travelPref ?? { mode: null, arriveEarlyMinutes: null, originPlaceId: null, skip: false };
    setTravelEventPref(event.id, { ...base, skip: leaveByOn });
  };

  const chooseReminder = () => {
    haptics.tap();
    Alert.alert(
      'Reminder',
      'When should it remind you?',
      [
        ...EVENT_REMINDER_OFFSETS.map(minutes => ({
          text: minutes === 0 ? 'At start' : describeEventReminderOffset(minutes),
          onPress: () => setReminder(event, minutes),
        })),
        ...(reminder ? [{ text: 'Remove reminder', style: 'destructive' as const, onPress: () => clearReminder(event) }] : []),
        { text: BUTTON_LABEL.cancel, style: 'cancel' as const },
      ],
    );
  };

  const addTask = () => {
    if (taskAdded) return;
    haptics.success();
    addEventAsTask(event);
    setTaskAddedFor(eventKey);
  };

  const when = event.allDay
    ? 'All day'
    : `${formatTimeOfDay(new Date(event.start))} – ${formatTimeOfDay(new Date(event.end))}`;
  const timing = event.allDay ? null : describeEventTiming(new Date(event.start), new Date(event.end), new Date());

  const openDetails = () => {
    haptics.tap();
    onOpenDetails(event);
  };

  const shownTasks = plannedTasks.slice(0, MAX_TASKS_SHOWN);
  const moreTasks = plannedTasks.length - shownTasks.length;

  return (
    <CardSheet name="EventPeekSheet" visible={visible} controller={card} onRequestClose={dismiss}>
      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={3}>{event.title || 'Event'}</Text>
          {canDelete && (
            <View style={styles.corner}>
              <PressableScale
                hitSlop={6}
                style={styles.cornerButton}
                onPress={() => { haptics.tap(); onEdit(event); }}
                accessibilityLabel={`Edit ${event.title || 'this event'}`}
              >
                <Ionicons name="create-outline" size={iconSize.md} color={colors.textSecondary} />
              </PressableScale>
              <PressableScale
                hitSlop={6}
                style={styles.cornerButton}
                onPress={confirmDelete}
                accessibilityLabel={`Delete ${event.title || 'this event'}`}
              >
                <Ionicons name="trash-outline" size={iconSize.md} color={colors.redText} />
              </PressableScale>
            </View>
          )}
        </View>
        <Text style={styles.when}>{when}</Text>
        {calendar ? (
          <View style={styles.calendarRow} accessibilityLabel={`Calendar: ${calendar.title}`}>
            <Ionicons name="calendar-outline" size={iconSize.sm} color={calendar.color || colors.textSecondary} />
            <Text style={styles.calendarName} numberOfLines={1}>{calendar.title}</Text>
          </View>
        ) : null}
        {timing ? <Text style={styles.timing}>{timing}</Text> : null}

        {!!event.location && <Text style={styles.meta} numberOfLines={2}>{event.location}</Text>}
        {alsoOn.length > 0 && <Text style={styles.meta} numberOfLines={2}>Also on {alsoOn.join(', ')}</Text>}

        {(withNames.length > 0 || reminder) && (
          <View style={styles.chips}>
            {withNames.length > 0 && (
              <View style={[styles.chip, styles.chipAccent]}>
                <Text style={[styles.chipLabel, styles.chipLabelAccent]} numberOfLines={1}>With {withNames.join(', ')}</Text>
              </View>
            )}
            {reminder && (
              <View style={styles.chip}>
                <Ionicons name="notifications-outline" size={iconSize.xs} color={colors.textSecondary} />
                <Text style={styles.chipLabel}>
                  {reminder.offsetMinutes === 0 ? 'At start' : `${reminder.offsetMinutes} min before`}
                </Text>
              </View>
            )}
          </View>
        )}

        {shownTasks.length > 0 && (
          <View style={styles.tasks}>
            {shownTasks.map(task => (
              <View key={task.id} style={styles.taskRow}>
                <Ionicons name="square-outline" size={iconSize.sm} color={colors.controlBorder} />
                <Text style={styles.taskTitle} numberOfLines={1}>{task.title}</Text>
              </View>
            ))}
            {moreTasks > 0 && <Text style={styles.moreTasks}>{`and ${moreTasks} more`}</Text>}
          </View>
        )}

        <View style={styles.quickActions}>
          {canHide && (
            <PressableScale
              style={[styles.iconButton, hidden && styles.iconButtonOn]}
              haptic
              onPress={toggleHidden}
              accessibilityLabel={hidden ? `Show ${event.title || 'this event'} on Today again` : `Hide ${event.title || 'this event'} from Today`}
            >
              <Ionicons name={hidden ? 'eye-off' : 'eye-off-outline'} size={iconSize.md} color={hidden ? colors.accent : colors.textSecondary} />
            </PressableScale>
          )}
          {canRemind && (
            <PressableScale
              style={[styles.iconButton, !!reminder && styles.iconButtonOn]}
              onPress={chooseReminder}
              accessibilityLabel={reminder
                ? `Reminder set, ${describeEventReminderOffset(reminder.offsetMinutes).toLowerCase()}. Tap to change.`
                : `Set a reminder for ${event.title || 'this event'}`}
            >
              <Ionicons name={reminder ? 'notifications' : 'notifications-outline'} size={iconSize.md} color={reminder ? colors.accent : colors.textSecondary} />
            </PressableScale>
          )}
          {canLeaveBy && (
            <PressableScale
              style={[styles.iconButton, leaveByOn && styles.iconButtonOn]}
              onPress={toggleLeaveBy}
              accessibilityLabel={leaveByOn
                ? 'Leave-by task is on for every occurrence. Tap to turn it off.'
                : 'Leave-by task is off. Tap to turn it on for every occurrence.'}
            >
              <Ionicons name="car-outline" size={iconSize.md} color={leaveByOn ? colors.accent : colors.textSecondary} />
              {!leaveByOn && <View style={[styles.slash, { backgroundColor: colors.textSecondary }]} />}
            </PressableScale>
          )}
          <PressableScale
            style={styles.iconButton}
            onPress={addTask}
            accessibilityLabel={taskAdded ? 'Task added' : `Add ${event.title || 'this event'} as a task`}
          >
            <Ionicons name={taskAdded ? 'checkmark-circle' : 'add-circle-outline'} size={iconSize.md} color={taskAdded ? colors.green : colors.textSecondary} />
          </PressableScale>
          {eventHasLocation(event) && (
            <PressableScale
              style={styles.iconButton}
              onPress={() => { void openEventDirections(event.id, event.location); }}
              accessibilityLabel={`Get directions to ${event.location}`}
            >
              <Ionicons name="navigate-outline" size={iconSize.md} color={colors.textSecondary} />
            </PressableScale>
          )}
          {readOnly && (
            <PressableScale
              style={styles.iconButton}
              onPress={() => { void openEventInCalendarApp(event.start); }}
              accessibilityLabel="Open in Calendar"
            >
              <Ionicons name="calendar-outline" size={iconSize.md} color={colors.textSecondary} />
            </PressableScale>
          )}
        </View>

        <View style={styles.actions}>
          {joinLink ? (
            <PressableScale
              style={styles.secondary}
              onPress={() => { haptics.tap(); void openExternalUrl(joinLink, 'link'); }}
              accessibilityLabel="Join call"
            >
              <Text style={styles.secondaryLabel}>Join call</Text>
            </PressableScale>
          ) : null}
          <TouchableOpacity
            style={styles.primary}
            onPress={openDetails}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityLabel={`Details for ${event.title || 'event'}`}
          >
            <Text style={styles.primaryLabel}>Details</Text>
          </TouchableOpacity>
        </View>
      </View>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  title: { flex: 1, fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
  corner: { flexDirection: 'row', gap: spacing.xs, marginTop: -spacing.xs, marginRight: -spacing.xs },
  cornerButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  when: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.xs },
  calendarRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, marginTop: spacing.xxs },
  calendarName: { flex: 1, fontSize: font.sm, color: colors.textSecondary },
  timing: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.xxs },
  meta: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm, marginTop: spacing.smd },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.smd, paddingVertical: spacing.xs + 1, borderRadius: radius.full, backgroundColor: colors.bgTertiary },
  chipAccent: { backgroundColor: colors.accentSubtle },
  chipLabel: { fontSize: font.xs, fontWeight: fontWeight.semibold, color: colors.textSecondary },
  chipLabelAccent: { color: colors.accentText },
  tasks: { marginTop: spacing.smd, backgroundColor: colors.bgTertiary, borderRadius: radius.md, paddingHorizontal: spacing.smd, paddingVertical: spacing.xs },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xsm },
  taskTitle: { flex: 1, fontSize: font.sm, color: colors.text },
  moreTasks: { fontSize: font.xs, color: colors.textSecondary, paddingVertical: spacing.xsm, borderTopWidth: border.hairline, borderTopColor: colors.separator },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.bgTertiary },
  iconButtonOn: { backgroundColor: colors.accentSubtle },
  slash: { position: 'absolute', width: 24, height: 2, borderRadius: 1, transform: [{ rotate: '-45deg' }] },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  secondary: { flex: 1, alignItems: 'center', paddingVertical: spacing.smd, borderRadius: radius.md, backgroundColor: colors.bgTertiary },
  secondaryLabel: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
  primary: { flex: 1, alignItems: 'center', paddingVertical: spacing.smd, borderRadius: radius.md, backgroundColor: colors.accentFill },
  primaryLabel: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.onAccent },
});
