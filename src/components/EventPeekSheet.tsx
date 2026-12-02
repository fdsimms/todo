import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SheetModal } from './SheetModal';
import { SheetScrim } from './SheetScrim';
import { SafeBlurView } from './SafeBlurView';
import { PressableScale } from './PressableScale';
import { useColors, useTheme } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { useTasksWhileOpen } from '../hooks/useTasksWhileOpen';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { useEventReminderStore } from '../store/useEventReminderStore';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { displayNameOf, usePersonStore } from '../store/usePersonStore';
import { peopleForEvent } from '../utils/eventPeople';
import { eventReminderKey } from '../utils/eventReminders';
import { tasksForEvent } from '../utils/eventTaskLinks';
import { describeEventTiming } from '../utils/calendarAgenda';
import { readEventJoinLink } from '../utils/calendarSync';
import { openEventDirections } from '../utils/eventDirections';
import { openExternalUrl } from '../utils/openExternalUrl';
import { formatTimeOfDay } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';
import { overlayDock } from '../utils/frameWidth';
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
}

/**
 * The quick look an event on the Calendar screen opens on a tap: a card
 * docked at the bottom with what the event is (when, where, with whom, what
 * is planned around it) and the two things most often wanted next, directions
 * and the call link. Everything else (edit, reminder, hide, plan from a
 * template) is in the full details, one tap or a swipe up away.
 *
 * It reads and never writes: no reminder, no link and no task is changed from
 * here, so closing it has nothing to confirm. The event is held through the
 * exit (`useSheetSubject`) so the card doesn't empty while it slides away.
 */
export function EventPeekSheet({ visible, onClose, event: liveEvent, calendar, alsoOn = [], onOpenDetails }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const event = useSheetSubject(liveEvent);
  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;

  useEffect(() => {
    if (visible) sheet.show();
    // Keyed on `visible` alone, same as the sheets beside it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const dismiss = () => {
    sheet.hide(onClose);
  };

  // Dragging the grabber down closes; up opens the full details, the way the
  // card's own "Details" button does.
  const eventRef = useRef(event);
  eventRef.current = event;
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  const detailsRef = useRef<() => void>(() => {});
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => Math.abs(dy) > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) dismissRef.current();
        else if (dy < -40 || vy < -1.2) detailsRef.current();
        else sheet.restore();
      },
    })
  ).current;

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

  if (!event) return null;

  const when = event.allDay
    ? 'All day'
    : `${formatTimeOfDay(new Date(event.start))} – ${formatTimeOfDay(new Date(event.end))}`;
  const timing = event.allDay ? null : describeEventTiming(new Date(event.start), new Date(event.end), new Date());

  const openDetails = () => {
    haptics.tap();
    onOpenDetails(event);
  };
  detailsRef.current = openDetails;

  const shownTasks = plannedTasks.slice(0, MAX_TASKS_SHOWN);
  const moreTasks = plannedTasks.length - shownTasks.length;

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={dismiss} name="EventPeekSheet">
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={dismiss} />

      <Animated.View onLayout={sheet.onCardLayout} style={[styles.sheetOuter, { transform: [{ translateY }] }]}>
        <View style={styles.card}>
          <View style={styles.handleArea} {...panResponder.panHandlers}>
            <View style={styles.handle} />
          </View>

          <Text style={styles.title} numberOfLines={3}>{event.title || 'Event'}</Text>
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
            {event.location ? (
              <PressableScale
                style={styles.secondary}
                onPress={() => { void openEventDirections(event.id, event.location); }}
                accessibilityLabel={`Get directions to ${event.location}`}
              >
                <Text style={styles.secondaryLabel}>Directions</Text>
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
      </Animated.View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: { position: 'absolute', ...overlayDock, bottom: 0, paddingHorizontal: spacing.sm, paddingBottom: spacing.lg },
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  handleArea: { alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.smd },
  handle: { width: 36, height: 5, borderRadius: 2.5, backgroundColor: colors.separator },
  title: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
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
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  secondary: { flex: 1, alignItems: 'center', paddingVertical: spacing.smd, borderRadius: radius.md, backgroundColor: colors.bgTertiary },
  secondaryLabel: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
  primary: { flex: 1, alignItems: 'center', paddingVertical: spacing.smd, borderRadius: radius.md, backgroundColor: colors.accentFill },
  primaryLabel: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.onAccent },
});
