import React, { useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { MealPlanEntry } from '../types';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, fontWeight, radius, border, checkboxRadius, interaction, iconSize, listRow, flattenOverlay, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { slotLabel } from '../utils/mealPlan';
import { formatScale, isUnscaled } from '../utils/recipeScale';
import { SwipeableRow } from './SwipeableRow';
import { SelectionDot } from './SelectionDot';
import { SwipeActionButtons } from './SwipeActionButtons';
import { usePaintSelectionRow } from './PaintSelection';
import { useFabIntentSelector, type FabIntentChannel } from './FabDropZones';
import { HoverTouchable } from './HoverTouchable';
import { FactLines } from './FactLines';
import { CheckPop } from './CheckPop';

interface Props {
  entry: MealPlanEntry;
  /** From titleForEntry — the live recipe's name while it resolves, else the captured one. */
  title: string;
  /**
   * Which side this meal is having — describeChoices' answer, or empty for the
   * many meals that pose no either/or.
   */
  choices?: string;
  /**
   * "Logged 640 cal" when the food log has something in this meal's slot
   * — `describeSlotLog`'s answer, which is null for the ordinary unlogged
   * meal and so leaves the caption reading exactly as it did before.
   *
   * A caption about the **slot** rather than about this dish, for the reason
   * `mealLogCoverage.ts` gives at length: two dishes on one dinner share a
   * square the log cannot choose between, so both rows say the dinner was
   * logged and neither claims the calories were its own.
   */
  loggedText?: string | null;
  /**
   * "Busy evening: Dinner at Mia's" when the calendar has you out on this
   * dinner's evening (`busyEvenings.ts`). A flag only; nothing about the meal
   * changes because of it.
   */
  busyText?: string | null;
  /**
   * Marked skipped from Today's meal strip (`MealSkip`), and nothing since
   * says it was eaten (`skipStands`). The caller decides; the row only says so.
   */
  skipped?: boolean;
  onPress: () => void;
  /**
   * Ticks the entry off, or back on — the same shortcut a task row's checkbox
   * gives over its editor. Omitted only while `selectionMode` is on (see
   * below); a cooked entry keeps it, because un-ticking is now a thing a row
   * can do (#1361).
   */
  onToggleCooked?: () => void;
  /**
   * Bulk-selection mode (#1110). While on, `onPress` is expected to toggle
   * selection rather than open MealEntrySheet, and the chevron gives way to a
   * SelectionDot. The checkbox stays where it is but dims and stops taking
   * taps: a finger reaching for it mid-selection is reaching to select the
   * row, not to cook one meal out from under a bulk action.
   */
  selectionMode?: boolean;
  selected?: boolean;
  /**
   * Swipe left to enter bulk selection with this row pre-selected — the same
   * entry point tasks use (#1378). No `whenAction`: there's no single-tap
   * "when" to offer a meal, since moving one to another day is already a
   * multi-step flow behind the entry sheet's day picker.
   *
   * Also what registers the row for paint selection: a row with no way into
   * selection has no business in a PaintSelectionProvider's registry, which
   * would otherwise take a meal's id into whatever the enclosing screen is
   * selecting (Today's tasks, say).
   */
  onSwipeSelect?: (id: string) => void;
  /**
   * Held long enough to lift this meal off the week, for dropping onto another
   * day (see MealPlanScreen's drag handlers, and useDragToDay for the gesture).
   * Omit on any surface with no week under the row — Today's tray — and the row
   * stays tap-and-swipe only, exactly as it was.
   *
   * The entry sheet's day chips stay either way: a drag is the shortcut, not
   * the route, and it's unreachable with VoiceOver or a shaky hand. Same rule
   * the fridge row's calendar button keeps.
   */
  onDragStart?: () => void;
  /**
   * This row is the one currently lifted. It switches the swipe off for the
   * duration — the two gestures both start with a finger on the row, and a
   * horizontal drag once lifted is aiming at a meal column, not at the select
   * panel. The dim belongs to whoever wraps the row (the screen measures that
   * wrapper anyway), the same split LeftoversCard makes.
   */
  dragging?: boolean;
}

/**
 * One planned meal: a checkbox for having cooked it, its name, and which meal
 * of the day it is.
 *
 * A free-text meal, a recipe-backed one and one eating a tracked leftover all
 * get the same row, the same weight and the same actions; the last says
 * "Leftover" beside the meal, since it is already cooked. Thursday is allowed
 * to just say "leftovers"; every planner that treats that as an unfinished row
 * is abandoned on a Wednesday.
 *
 * The slot is named on every row, including a second dish sharing the
 * slot above it. It used to be suppressed on a run — "two things on one
 * dinner is normal here, captioning both DINNER reads as noise" — but the
 * adjacency alone (two stacked rows, no divider change) didn't read as
 * "these are grouped" to an actual user; the caption was the only thing
 * saying so, and losing it read as wrong rather than as decluttering (#1221).
 * Grouping has to be communicated by something present on the row, not by an
 * absence a reader is expected to infer.
 *
 * The row is opaque, which is what makes the swipe animate: `Swipeable` parks
 * its action panel behind the row at full width and the row sliding off is all
 * that reveals it, so a transparent row shows the whole panel at once.
 */
export function MealSlotRow({
  entry, title, choices, loggedText, busyText, skipped, onPress, onToggleCooked, selectionMode, selected, onSwipeSelect,
  onDragStart, dragging,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // The tick flips on the tap and the write follows a frame later, as a
  // grocery row's does: marking a meal cooked writes to five stores, and the
  // tick used to wait for all of it. `cookWritesPending` counts taps whose
  // write hasn't run, so a double tap doesn't drop back to the stored value.
  const [cookedOverride, setCookedOverride] = useState<boolean | null>(null);
  const cookWritesPending = useRef(0);
  const cooked = cookedOverride ?? !!entry.cookedAt;
  const toggleCookedFromRow = () => {
    if (!onToggleCooked) return;
    setCookedOverride(!cooked);
    cookWritesPending.current += 1;
    requestAnimationFrame(() => {
      onToggleCooked();
      cookWritesPending.current -= 1;
      if (cookWritesPending.current === 0) setCookedOverride(null);
    });
  };
  // So a drag down the column of selection dots picks up this row (#2944).
  // A no-op on a screen with no provider; see `onSwipeSelect` for the gate.
  const paintRowRef = usePaintSelectionRow(onSwipeSelect ? entry.id : null);

  const fromFridge = !!entry.leftoverId;
  // "2× batch" on a meal being cooked at some multiple of its recipe, so the week
  // shows it without having to open each night's sheet.
  const scaleLabel = isUnscaled(entry.recipeScale) ? null : `${formatScale(entry.recipeScale)} batch`;

  // Shared by the swipe and the iPhone Mirroring button.
  const swipeSelect = onSwipeSelect ? {
    onSelect: () => onSwipeSelect(entry.id),
    accessibilityLabel: `Select ${title}`,
  } : undefined;

  const rowBody = (
    <TouchableOpacity
      style={[
        styles.row,
        selectionMode && selected && styles.rowSelected,
      ]}
      onPress={onPress}
      // Selection mode takes the row's gestures over wholesale, drag included:
      // a finger held on a row mid-selection is reaching to select it.
      onLongPress={onDragStart && !selectionMode ? onDragStart : undefined}
      delayLongPress={interaction.delayLongPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole={selectionMode ? 'checkbox' : 'button'}
      accessibilityState={selectionMode ? { checked: !!selected } : undefined}
      accessibilityLabel={
        [slotLabel(entry.slot), title, fromFridge ? 'leftover' : null, scaleLabel, choices, loggedText, skipped ? 'skipped' : null, busyText, cooked ? 'cooked' : null]
          .filter(Boolean).join(', ')
      }
      accessibilityHint={
        selectionMode ? undefined
          : onDragStart
            ? 'Moves or removes this meal, or hold and drag it onto another day. Left to right across the day picks breakfast, lunch, dinner or a snack.'
            : 'Moves or removes this meal.'
      }
    >
      <HoverTouchable
        // The caller's setCooked picks the haptic (success to cook, tap to
        // undo), so a tap here doubled it.
        onPress={toggleCookedFromRow}
        disabled={!onToggleCooked}
        hitSlop={{ top: 12, bottom: 12, left: spacing.md, right: listRow.gap }}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: cooked, disabled: !onToggleCooked }}
        accessibilityLabel={cooked ? `Mark ${title} not cooked` : `Mark ${title} cooked`}
        style={selectionMode && styles.checkSelecting}
      >
        <CheckPop checked={cooked} style={styles.check} checkedStyle={styles.checkDone}>
          <Ionicons name="checkmark" size={iconSize.sm + 2} color={colors.onDone} />
        </CheckPop>
      </HoverTouchable>
      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        <View style={styles.facts}>
          <FactLines
            style={styles.meta}
            numberOfLines={2}
            facts={[
              slotLabel(entry.slot),
              ...(scaleLabel ? [scaleLabel] : []),
              ...(choices ? [choices] : []),
              ...(loggedText ? [{ text: loggedText, style: styles.logged }] : []),
              ...(skipped ? ['Skipped'] : []),
              ...(busyText ? [{ text: busyText, style: styles.busy }] : []),
            ]}
          />
          {fromFridge && (
            <View style={styles.leftover}>
              <Ionicons name="snow-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.meta}>Leftover</Text>
            </View>
          )}
        </View>
      </View>
      <SwipeActionButtons enabled={!dragging && !selectionMode} selectAction={swipeSelect} />
      {!selectionMode && (
        <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
      )}
      {/* In the slot the chevron gives up while selecting, so nothing moves
          aside for it. On every row, picked or not: the
          empty rings are what say selection is on. */}
      {selectionMode && <SelectionDot selected={!!selected} onPress={onPress} />}
    </TouchableOpacity>
  );

  // Swipe stays off entirely in selection mode, same as the header controls
  // it sits beside — a finger reaching for the row is reaching to toggle it,
  // not to open a select panel that only re-enters the mode it's already in.
  // SwipeableRow stays mounted through that toggle rather than swapping for a
  // bare rowBody: swapping it unmounts the panel mid-close-animation (the
  // very moment its own select action just fired), which is what read as the
  // swipe panel freezing instead of sliding shut. `enabled` turns the gesture
  // off without disturbing the mount.
  return (
    <SwipeableRow
      enabled={!dragging && !selectionMode}
      selectAction={swipeSelect}
    >
      <View ref={paintRowRef}>{rowBody}</View>
    </SwipeableRow>
  );
}

/**
 * The meal itself, on its way to another day — what MealPlanScreen floats under
 * the finger for the length of a drag.
 *
 * It lives here rather than in the screen so it can't drift from the row it is
 * a copy of: same box, same title, same shape, off the same stylesheet.
 * What differs is the caption, which is the whole reason a floating card beats a
 * bare label — it stops describing where the meal *is* and starts describing
 * where a release right now would put it, naming the day and the meal. Exactly
 * the job LeftoverDragCard does for a container out of the fridge, reading the
 * same channel to do it.
 *
 * **A release over the slot it already sits in says so**, rather than naming
 * that slot as though something were about to happen: `moveEntry` no-ops on it,
 * and a card promising "Thursday, Dinner" for a drop that writes nothing is the
 * one state where the caption would be lying about the outcome. It's also the
 * state a drag passes through on its way out of its own day, so it has to read
 * as "nothing yet" rather than as a target.
 */
export function MealDragCard({
  entry,
  title,
  channel,
}: {
  entry: MealPlanEntry;
  title: string;
  channel: FabIntentChannel;
}) {
  const colors = useColors();
  const { shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Selected as plain strings, never as the intent: most pointer samples don't
  // change either, and one that doesn't must cost nothing. See
  // useFabIntentSelector. Split in two so the slot name can carry its own
  // emphasis — it's the half that changes as a finger crosses meal columns,
  // the day label doesn't.
  const captionPrefix = useFabIntentSelector(channel, intent => {
    if (intent?.kind !== 'day') return slotLabel(entry.slot);
    if (intent.dayKey === entry.date && intent.slot === entry.slot) return 'Already here';
    return `${intent.dayLabel}, `;
  });
  const captionSlot = useFabIntentSelector(channel, intent => {
    if (intent?.kind !== 'day') return null;
    if (intent.dayKey === entry.date && intent.slot === entry.slot) return null;
    return slotLabel(intent.slot);
  });

  return (
    <View style={[styles.dragCard, shadows.fab]}>
      <View style={[styles.check, !!entry.cookedAt && styles.checkDone]}>
        {!!entry.cookedAt && <Ionicons name="checkmark" size={iconSize.sm + 2} color={colors.onDone} />}
      </View>
      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {captionPrefix}
          {captionSlot != null && <Text style={styles.slotTarget}>{captionSlot}</Text>}
        </Text>
      </View>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: listRow.gap,
    paddingHorizontal: spacing.md,
    paddingVertical: listRow.padY,
    backgroundColor: colors.bg,
  },
  // Flattened rather than translucent, or SwipeableRow's still-open panel
  // shows through for the instant between a swipe-select commit and `enabled`
  // turning the gesture off. See the note on `flattenOverlay`.
  rowSelected: { backgroundColor: flattenOverlay(colors.accentTint + '1A', colors.bg) },
  // The floating copy: a raised card, since it is the one thing here that is off
  // the page. The screen insets it from the card by `xs`, which this padding makes up, so its
  // box and its words start over the row's own.
  dragCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: listRow.gap,
    paddingHorizontal: spacing.smd,
    paddingVertical: listRow.padY,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
  },
  // The half of the caption naming the meal a release would land in — the part
  // that changes as the finger crosses columns, so it carries the emphasis.
  slotTarget: { color: colors.accentText, fontWeight: fontWeight.semibold },
  check: {
    width: listRow.checkbox,
    height: listRow.checkbox,
    borderRadius: checkboxRadius(listRow.checkbox),
    borderCurve: 'continuous',
    borderWidth: border.lg,
    borderColor: colors.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: { backgroundColor: colors.done, borderColor: colors.doneEdge },
  checkSelecting: { opacity: 0.35 },
  info: { flex: 1, minWidth: 0 },
  title: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.smd },
  leftover: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  // Green, as a meal that happened. Semibold because unlike a choice this is a
  // state and not a qualifier.
  logged: { color: colors.greenText, fontWeight: fontWeight.semibold },
  // Orange: something to look at before the evening, which neither the gray of
  // a qualifier nor the green of a meal that happened would say.
  busy: { color: colors.orangeText, fontWeight: fontWeight.semibold },
});
