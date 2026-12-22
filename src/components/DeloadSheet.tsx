import React, { useRef, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Animated,
  PanResponder,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { factLines } from '../utils/factLines';
import { FactLines } from './FactLines';
import { EmptyNote } from './EmptyNote';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeBlurView } from './SafeBlurView';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, lineHeight, border, interaction, iconSize, sheetBottomInset, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { formatDuration } from '../utils/effort';
import { buildDeloadPlan, deloadUpdates, type DeloadPlan, type DeloadProposal } from '../utils/deloadPlan';
import { getLogicalDayKey } from '../utils/dateUtils';
import { useTaskStore } from '../store/useTaskStore';
import { useTasksWhileOpen } from '../hooks/useTasksWhileOpen';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCalendarStore } from '../store/useCalendarStore';
import { useProjectStore } from '../store/useProjectStore';
import { liveAwaySpans } from '../utils/awayDates';
import { WhenPicker } from './WhenPicker';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { SheetScrim } from './SheetScrim';
import type { Task } from '../types';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayDock } from '../utils/frameWidth';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  visible: boolean;
  /** The tasks currently on the day being lightened (TodayScreen's visible list). */
  todaysTasks: readonly Task[];
  /**
   * Lines saying why today might be worth lightening — a run of low moods
   * (`lowMoodDeloadNote`), a short night (`shortSleepDeloadNote`), or neither.
   *
   * A list rather than one string because there are two sources now and either
   * can be true on its own. Shown, and nothing more: they do not change which
   * rows come pre-checked. Those defaults answer "what can move", which is a
   * question about the tasks, and letting a mood or a night answer it would
   * have the app taking a streak or somebody else's blocker off the day on the
   * strength of how you slept.
   */
  notes?: readonly string[];
  onClose: () => void;
}

/**
 * "Lighten this day" — proposes a destination for each task on today that can
 * move, and commits only what the user checks.
 *
 * Deliberately a proposal the user approves row by row rather than a one-tap
 * bulk action: the previous take on this (#356) picked tasks with an AI call
 * and moved them all to tomorrow, leaving nothing to inspect beforehand and
 * only a blanket undo afterward. Every row here shows where the task is going
 * and why, blocked rows show what's holding them, and the calendar button on a
 * row opens the normal date picker to override the destination by hand.
 *
 * The Best day / Tomorrow switch is there because the engine's spread is the
 * right answer only some of the time: a day that got away from you is usually
 * pushed wholesale to tomorrow, and making that a per-row override was five
 * long-presses to say one thing. Switching re-derives the default checkmarks
 * rather than carrying them over — it's a different proposal, not a filter.
 */
type DayMode = 'suggested' | 'tomorrow';

const MODES: SegmentOption<DayMode>[] = [
  { value: 'suggested', label: 'Best day', accessibilityLabel: 'Move to the best day' },
  { value: 'tomorrow', label: 'Tomorrow', accessibilityLabel: 'Move to tomorrow' },
];
export function DeloadSheet({ visible, todaysTasks, notes, onClose }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const allTasks = useTasksWhileOpen(visible);
  const deloadTasks = useTaskStore(s => s.deloadTasks);
  const calendarReadEnabled = useSettingsStore(s => s.calendarReadEnabled);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const setLastDeloadAppliedDayKey = useSettingsStore(s => s.setLastDeloadAppliedDayKey);
  const calendarEvents = useCalendarStore(s => s.events);
  const calendarLoaded = useCalendarStore(s => s.loaded);
  const projects = useProjectStore(s => s.projects);

  // The plan is computed once per opening, not derived live: it's a snapshot
  // the user is deciding on, and re-running it as the store changes underneath
  // would reshuffle destinations mid-review.
  const [plan, setPlan] = useState<DeloadPlan | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [overrides, setOverrides] = useState<Record<string, Date>>({});
  const [pickerTarget, setPickerTarget] = useState<DeloadProposal | null>(null);
  const [dayMode, setDayMode] = useState<DayMode>('suggested');

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;

  useEffect(() => {
    if (!visible) return;
    const busyEvents = calendarReadEnabled && calendarLoaded ? calendarEvents : undefined;
    // Read at open like everything else in the snapshot: days inside a trip
    // rank last as destinations.
    const next = buildDeloadPlan(todaysTasks, allTasks, undefined, busyEvents, liveAwaySpans(projects, dayResetTime));
    setPlan(next);
    setSelectedIds(new Set(next.proposals.filter(p => p.selected).map(p => p.task.id)));
    setOverrides({});
    setPickerTarget(null);
    setDayMode('suggested');
    sheet.show();
    // Keyed on `visible` alone — deliberately not on todaysTasks/allTasks, so
    // the plan is a snapshot taken at open rather than a live derivation.
  }, [visible]);

  const dismiss = () => {
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
    });
  };

  // Slide the sheet away before showing the date picker — rendering both at
  // once causes touch conflicts (same choreography as ApplyTemplateSheet).
  const openPicker = (proposal: DeloadProposal) => {
    haptics.tap();
    sheet.slideOut(() => setPickerTarget(proposal));
  };

  const restoreSheet = () => {
    setPickerTarget(null);
    sheet.slideIn();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) dismiss();
        else sheet.restore();
      },
    })
  ).current;

  if (!plan) return null;

  /** The destination actually in play for a row — a hand-picked override wins. */
  const destinationIn = (p: DeloadProposal, m: DayMode): Date | null =>
    overrides[p.task.id] ?? (m === 'tomorrow' ? p.tomorrow?.date ?? null : p.suggested?.date ?? null);
  const destinationFor = (p: DeloadProposal): Date | null => destinationIn(p, dayMode);

  const switchMode = (m: DayMode) => {
    if (m === dayMode) return;
    // No haptic here — the segmented control fires its own on the press.
    animateLayout();
    setDayMode(m);
    // Same rule the plan uses for its own defaults: everything that can move
    // and isn't held back by a streak or a priority, plus anything the user
    // already placed by hand.
    setSelectedIds(
      new Set(
        plan.proposals
          .filter(p => destinationIn(p, m) !== null
            && (overrides[p.task.id] !== undefined || p.blocker === null))
          .map(p => p.task.id)
      )
    );
  };

  const toggle = (p: DeloadProposal) => {
    if (!destinationFor(p)) return;
    haptics.tap();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(p.task.id)) next.delete(p.task.id);
      else next.add(p.task.id);
      return next;
    });
  };

  const selected = plan.proposals.filter(p => selectedIds.has(p.task.id) && destinationFor(p));
  const movedMinutes = selected.reduce((sum, p) => sum + p.minutes, 0);
  const projected = plan.currentMinutes - movedMinutes;

  const handleApply = () => {
    if (selected.length === 0) return;
    haptics.success();
    const moves = selected
      .map(p => {
        const updates = deloadUpdates(p, destinationFor(p));
        return updates ? { id: p.task.id, updates } : null;
      })
      .filter((m): m is { id: string; updates: Partial<Task> } => m !== null);
    animateLayout();
    deloadTasks(moves);
    // Stamped here rather than inside deloadTasks itself: that action also
    // fires from LookAheadSheet for a day that isn't today, and only this
    // sheet is "lighten today" — see lastDeloadAppliedDayKey's own comment.
    setLastDeloadAppliedDayKey(getLogicalDayKey(new Date(), dayResetTime));
    dismiss();
  };

  const movable = plan.proposals.filter(p => destinationFor(p) !== null);
  const blocked = plan.proposals.filter(p => destinationFor(p) === null);
  // Grouped by what the app suggests, not by what is checked right now, so a
  // row doesn't jump between groups as it is tapped. A hand-picked day doesn't
  // move a row either, for the same reason.
  const suggestedRows = movable.filter(p => p.blocker === null);
  const optionalRows = movable.filter(p => p.blocker !== null);

  const renderRow = (p: DeloadProposal) => {
    const dest = destinationFor(p);
    const checked = selectedIds.has(p.task.id);
    const isOverridden = overrides[p.task.id] !== undefined;

    if (!dest) {
      return (
        <View key={p.task.id} style={styles.row}>
          <Ionicons name="lock-closed-outline" size={20} color={colors.textTertiary} />
          <View style={styles.rowContent}>
            <Text style={[styles.rowTitle, styles.rowTitleBlocked]} numberOfLines={1}>{p.task.title}</Text>
            {/* A row with no blocker of its own is here because its deadline
                ruled this mode's destination out — the only other way to lose one. */}
            <Text style={styles.rowSub} numberOfLines={1}>{p.blockerLabel ?? 'Deadline too close'}</Text>
          </View>
          <Text style={styles.rowMinutes}>{formatDuration(p.minutes)}</Text>
        </View>
      );
    }

    const option = dayMode === 'tomorrow' ? p.tomorrow : p.suggested;
    const dayLabel = isOverridden
      ? dest.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      : option?.dayLabel ?? '';
    // A soft blocker (a streak, a high priority) is why the row starts
    // unchecked, so it stays visible in place of the engine's reason — the
    // user needs to see what they'd be overriding, not why the day is nice.
    const detail = isOverridden ? 'moved by hand' : p.blockerLabel ?? option?.reason ?? null;

    return (
      <TouchableOpacity
        key={p.task.id}
        style={styles.row}
        onPress={() => toggle(p)}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={`${p.task.title}, move to ${dayLabel}${detail ? `, ${detail}` : ''}`}
      >
        <Ionicons
          name={checked ? 'checkmark-circle' : 'ellipse-outline'}
          size={22}
          color={checked ? colors.accent : colors.textTertiary}
        />
        <View style={styles.rowContent}>
          <Text style={[styles.rowTitle, !checked && styles.rowTitleUnchecked]} numberOfLines={1}>
            {p.task.title}
          </Text>
          <FactLines
            style={styles.rowSub}
            facts={[{ text: dayLabel, style: styles.rowDest }, ...factLines([detail])]}
          />
        </View>
        <Text style={styles.rowMinutes}>{formatDuration(p.minutes)}</Text>
        {/* Inside the row's own tap target, so a near miss would toggle the row. */}
        <HoverTouchable
          style={styles.scheduleBtn}
          onPress={() => openPicker(p)}
          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Pick a different day for ${p.task.title}, currently ${dayLabel}`}
        >
          <Ionicons name="calendar-outline" size={iconSize.md} color={colors.accent} />
        </HoverTouchable>
      </TouchableOpacity>
    );
  };

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={dismiss}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={dismiss} />

      <Animated.View onLayout={sheet.onCardLayout} style={[styles.sheetOuter, { transform: [{ translateY }] }]}>
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.sheetTitle}>Lighten today</Text>
            <View style={styles.totalRow}>
              <Text style={styles.totalFrom}>{formatDuration(plan.currentMinutes)}</Text>
              <Ionicons name="arrow-forward" size={13} color={colors.textTertiary} />
              <Text style={styles.totalTo}>{formatDuration(projected)}</Text>
            </View>
          </View>

          {notes?.map(note => (
            <Text key={note} style={styles.moodNote}>{note}</Text>
          ))}

          {plan.proposals.length === 0 ? (
            <EmptyNote icon="checkmark-circle-outline">Nothing to move today.</EmptyNote>
          ) : plan.proposals.every(p => p.suggested === null && p.tomorrow === null) ? (
            <EmptyNote icon="lock-closed-outline">
              Nothing today can move: everything here is pinned, urgent, or already underway.
            </EmptyNote>
          ) : (
            <>
              <View style={styles.modeRow}>
                <SegmentedControl
                  label="Move to"
                  value={dayMode}
                  onChange={switchMode}
                  options={MODES}
                />
              </View>
              <Text style={styles.hint}>Tap to include or skip. Use the calendar button to pick a different day.</Text>
            </>
          )}

          <ScrollView style={styles.list} bounces={false}>
            {suggestedRows.length > 0 && optionalRows.length > 0 && (
              <Text style={[styles.sectionLabel, styles.sectionLabelFirst]}>SUGGESTED</Text>
            )}
            {suggestedRows.map((p, i) => (
              <React.Fragment key={p.task.id}>
                {i > 0 && <View style={styles.sep} />}
                {renderRow(p)}
              </React.Fragment>
            ))}

            {optionalRows.length > 0 && (
              <>
                <Text style={[styles.sectionLabel, suggestedRows.length === 0 && styles.sectionLabelFirst]}>
                  NOT SUGGESTED
                </Text>
                {optionalRows.map((p, i) => (
                  <React.Fragment key={p.task.id}>
                    {i > 0 && <View style={styles.sep} />}
                    {renderRow(p)}
                  </React.Fragment>
                ))}
              </>
            )}

            {blocked.length > 0 && (
              <>
                <Text style={styles.sectionLabel}>STAYING PUT</Text>
                {blocked.map((p, i) => (
                  <React.Fragment key={p.task.id}>
                    {i > 0 && <View style={styles.sep} />}
                    {renderRow(p)}
                  </React.Fragment>
                ))}
              </>
            )}
          </ScrollView>

          <HoverTouchable
            style={[styles.applyBtn, selected.length === 0 && styles.applyBtnDisabled]}
            onPress={handleApply}
            disabled={selected.length === 0}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.length === 0 }}
          >
            <Text style={[styles.applyBtnText, selected.length === 0 && styles.applyBtnTextDisabled]}>
              {selected.length === 0
                ? 'Nothing selected'
                : `Move ${selected.length} task${selected.length === 1 ? '' : 's'}`}
            </Text>
          </HoverTouchable>
        </View>

        <TouchableOpacity style={styles.cancelCard} onPress={dismiss} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
          <Text style={styles.cancelLabel}>{BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>

      <WhenPicker
        visible={pickerTarget !== null}
        value={pickerTarget ? destinationFor(pickerTarget) : null}
        title="Move to"
        showTimeOfDay={false}
        taskId={pickerTarget?.task.id}
        taskTitle={pickerTarget?.task.title}
        taskNotes={pickerTarget?.task.notes}
        taskTags={pickerTarget?.task.tags}
        taskCategory={pickerTarget?.task.category}
        taskPriority={pickerTarget?.task.priority}
        taskEffort={pickerTarget?.task.effort}
        taskEstimatedMinutes={pickerTarget?.task.estimatedMinutes}
        onConfirm={date => {
          if (pickerTarget && date) {
            const noon = new Date(date);
            noon.setHours(12, 0, 0, 0);
            const id = pickerTarget.task.id;
            setOverrides(prev => ({ ...prev, [id]: noon }));
            // Picking a day by hand is an opt-in, including for a row that
            // started unchecked because of a streak.
            setSelectedIds(prev => new Set(prev).add(id));
          }
          restoreSheet();
        }}
        onCancel={restoreSheet}
      />
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: { alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.sm },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.bgQuaternary },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  sheetTitle: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  totalFrom: { color: colors.textTertiary, fontSize: font.sm },
  totalTo: { color: colors.accent, fontSize: font.sm, fontWeight: fontWeight.semibold },
  hint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  // Above the mode switch and a step louder than the hint below it: it is the
  // context for why you are here, rather than an instruction for what to do
  // next. Same horizontal padding as its neighbours, which the card doesn't
  // supply for its children.
  moodNote: {
    color: colors.textSecondary,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  modeRow: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  list: { maxHeight: 340 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  rowContent: { flex: 1, gap: 1 },
  rowTitle: { color: colors.text, fontSize: font.md, lineHeight: lineHeight.md },
  rowTitleUnchecked: { color: colors.textSecondary },
  rowTitleBlocked: { color: colors.textTertiary },
  rowSub: { color: colors.textTertiary, fontSize: font.xs },
  rowDest: { color: colors.textSecondary, fontWeight: fontWeight.medium },
  scheduleBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accentSubtle,
  },
  rowMinutes: { color: colors.textTertiary, fontSize: font.xs },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  sectionLabelFirst: { paddingTop: spacing.xs },
  sep: { height: border.hairline, backgroundColor: colors.separator, marginLeft: spacing.md },
  applyBtn: {
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
    margin: spacing.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  applyBtnDisabled: { backgroundColor: colors.bgTertiary },
  applyBtnText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
  applyBtnTextDisabled: { color: colors.textTertiary },
  cancelCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingVertical: 18,
    alignItems: 'center',
  },
  cancelLabel: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
});
