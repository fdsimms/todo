import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CardSheet, useCardSheet } from './CardSheet';
import { PressableScale } from './PressableScale';
import { TravelTripRow } from './TravelTripRow';
import { localTravelEventId } from './TaskItem';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useTransitStore } from '../store/useTransitStore';
import { useTravelTimeStore } from '../store/useTravelTimeStore';
import {
  travelArrivalNote, travelDisruptionNote, travelLeaveAsap, travelModeFor, travelRowEstimate, travelWalkUnderFor,
} from '../utils/travelTasks';
import { openEventDirections } from '../utils/eventDirections';
import { addDays } from 'date-fns/addDays';
import { formatHHMM, formatTaskDate, formatTimeOfDay, getCurrentDayStart } from '../utils/dateUtils';
import { BUTTON_LABEL } from '../copy/shared';
import { haptics } from '../utils/haptics';
import type { Task } from '../types';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The tapped task. Looked up live by id, so a tick made here shows on the card. */
  task: Task | null;
  /** Opens the task editor. */
  onEdit: (task: Task) => void;
  /** The same tick the Calendar's own task boxes do (`CalendarScreen`'s `toggleTask`). */
  onToggle: (task: Task) => void;
}

const NO_PREFS = {} as const;
const NO_LINES: readonly string[] = [];

/**
 * The quick look a task on the Calendar screen opens on a tap, the sibling of
 * `EventPeekSheet`: when, where, notes, and Edit and Done. A "Leave for X" task
 * adds the trip (Leave, Arrive, Starts, as on its Today row), the transit
 * delay note and Directions. Anything beyond that is the editor, one tap away.
 */
export function TaskPeekSheet({ visible, onClose, task: tapped, onEdit, onToggle }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const held = useSheetSubject(tapped);
  const live = useTaskStore(s => (held ? s.tasks.find(t => t.id === held.id) : undefined));
  const task = live ?? held;
  const card = useCardSheet();
  const dismiss = () => card.close(onClose);

  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const isTravel = task?.generatedKind === 'travel' && !!task.generatedSourceId;
  const prefs = useSettingsStore(s => (isTravel ? s.travelEventPrefs : NO_PREFS));
  const defaultMode = useSettingsStore(s => s.travelMode);
  const walkUnder = useSettingsStore(s => s.travelWalkUnderMinutes);
  const transitAlertsOn = useSettingsStore(s => s.transitAlerts);
  const transitLines = useSettingsStore(s => (isTravel ? s.transitLines : NO_LINES));
  const estimate = useTravelTimeStore(s => {
    if (!task || !isTravel || !task.generatedSourceId) return null;
    const eventId = localTravelEventId(task.generatedSourceId);
    if (!eventId) return null;
    return travelRowEstimate(
      task.generatedSourceId,
      task.location ?? '',
      s.estimates,
      travelModeFor(eventId, prefs, defaultMode),
      travelWalkUnderFor(eventId, prefs, defaultMode, walkUnder),
    );
  });
  const disruption = useTransitStore(s => (
    task && isTravel && transitAlertsOn
      ? travelDisruptionNote(task, s.snapshot, transitLines, Date.now(), +addDays(getCurrentDayStart(), 1))
      : null
  ));

  if (!task) return null;

  const nowMs = Date.now();
  const open = !task.completed;
  const format = (ms: number) => formatTimeOfDay(new Date(ms), use24Hour);
  const reminderLabel = task.reminderTime ? format(Date.parse(task.reminderTime)) : null;
  const arrival = isTravel ? travelArrivalNote(task, estimate?.minutes ?? null, format, nowMs, open) : null;
  const asap = isTravel && open && travelLeaveAsap(task, nowMs);

  const dateLabel = formatTaskDate(task);
  const windowLabel = task.windowStart
    ? task.windowEnd
      ? `${formatHHMM(task.windowStart, use24Hour)} to ${formatHHMM(task.windowEnd, use24Hour)}`
      : formatHHMM(task.windowStart, use24Hour)
    : null;
  const eventId = isTravel && task.generatedSourceId ? localTravelEventId(task.generatedSourceId) : null;

  return (
    <CardSheet name="TaskPeekSheet" visible={visible} controller={card} onRequestClose={dismiss}>
      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, task.completed && styles.titleDone]} numberOfLines={3}>{task.title}</Text>
          <PressableScale
            hitSlop={6}
            style={styles.cornerButton}
            onPress={() => { haptics.tap(); card.close(() => { onClose(); onEdit(task); }); }}
            accessibilityLabel={`Edit ${task.title}`}
          >
            <Ionicons name="create-outline" size={iconSize.md} color={colors.textSecondary} />
          </PressableScale>
        </View>
        {dateLabel ? <Text style={styles.meta}>{dateLabel}</Text> : null}
        {windowLabel ? <Text style={styles.meta}>{windowLabel}</Text> : null}
        {!!task.location && <Text style={styles.meta} numberOfLines={2}>{task.location}</Text>}

        {isTravel && arrival && reminderLabel ? (
          <TravelTripRow
            leave={asap ? 'ASAP' : reminderLabel}
            leaveAsap={asap}
            arriveAt={arrival.arriveAt}
            arriveLate={arrival.late}
            startsAt={arrival.startsAt}
            started={arrival.started}
            disabled
            onPressArrive={() => {}}
          />
        ) : isTravel && reminderLabel ? (
          <Text style={[styles.meta, asap && styles.warn]}>{asap ? 'Leave ASAP' : `Leave at ${reminderLabel}`}</Text>
        ) : null}
        {isTravel && disruption ? (
          <View style={styles.note}>
            <Text style={styles.noteLabel}>{disruption}</Text>
          </View>
        ) : null}
        {!!task.notes && <Text style={styles.notes} numberOfLines={6}>{task.notes}</Text>}

        <View style={styles.actions}>
          {isTravel && !!task.location && eventId ? (
            <PressableScale
              style={styles.secondary}
              onPress={() => { void openEventDirections(eventId, task.location); }}
              accessibilityLabel={`Get directions to ${task.location}`}
            >
              <Text style={styles.secondaryLabel}>Directions</Text>
            </PressableScale>
          ) : (
            <PressableScale
              style={styles.secondary}
              onPress={() => { haptics.tap(); card.close(() => { onClose(); onEdit(task); }); }}
              accessibilityLabel={`Edit ${task.title}`}
            >
              <Text style={styles.secondaryLabel}>Edit</Text>
            </PressableScale>
          )}
          <TouchableOpacity
            style={styles.primary}
            onPress={() => onToggle(task)}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityLabel={task.completed ? `Mark ${task.title} not done` : `Mark ${task.title} done`}
          >
            <Text style={styles.primaryLabel}>{task.completed ? 'Undo' : BUTTON_LABEL.done}</Text>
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
  titleDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  cornerButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginTop: -spacing.xs, marginRight: -spacing.xs },
  meta: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.xs },
  warn: { color: colors.warningText },
  note: { marginTop: spacing.smd, backgroundColor: colors.warningBg, borderRadius: radius.md, paddingHorizontal: spacing.smd, paddingVertical: spacing.sm },
  noteLabel: { fontSize: font.sm, color: colors.warningText },
  notes: { fontSize: font.sm, color: colors.text, marginTop: spacing.smd },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  secondary: { flex: 1, alignItems: 'center', paddingVertical: spacing.smd, borderRadius: radius.md, backgroundColor: colors.bgTertiary },
  secondaryLabel: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
  primary: { flex: 1, alignItems: 'center', paddingVertical: spacing.smd, borderRadius: radius.md, backgroundColor: colors.accentFill },
  primaryLabel: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.onAccent },
});
