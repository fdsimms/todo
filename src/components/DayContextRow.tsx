import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ContextRow } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, lineHeight, listRow, fontWeight, border, iconSize, interaction, checkboxRadius, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { calendarCountText } from '../utils/mergeCalendarEvents';
import { SpotlightScrim } from './SpotlightOverlay';
import { CheckPop } from './CheckPop';
import { PressableScale } from './PressableScale';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  row: ContextRow;
  /**
   * Opens the day's events or the meal plan. Omit for a row with nowhere to
   * go.
   */
  onPress?: () => void;
  /**
   * Marks the meal cooked. Meal rows only — an event is EventKit's row and this
   * app only reads it, so there is nothing here to tick. Omit and the glyph goes
   * back to being a plain glyph.
   */
  onMarkCooked?: () => void;
  /**
   * Opens directions to an event's location. Set only for an event row that has
   * one; it is its own button beside the row's press target, not part of it.
   */
  onDirections?: () => void;
  /** Opens the event's video call. Set only for an event that has one. */
  onJoinCall?: () => void;
}

/**
 * A row on Today that isn't a task — a calendar event, or a meal with no meal
 * task behind it (#1571).
 *
 * **It is laid out as an ordinary task row, and the glyph is the only tell**:
 * `TaskItem`'s own metrics (`listRow`), a full-strength title, and the caption
 * under it where a task reports its time. At the leading edge the checkbox is
 * replaced, in the same column, by the glyph of whichever source the row came
 * from, so every title on the screen starts at the same x.
 *
 * **A meal's glyph is a button, and it's drawn as one**: the fork and knife
 * sits inside the checkbox's own box. An event's does not, and that split is
 * the rule: the leading control says whether the row is yours to finish.
 *
 * **It carries no `SelectionDot`**, which is what makes it inert during a bulk
 * edit: every *eligible* row grows an empty ring the moment selection starts,
 * so a row without one is already saying it isn't part of this.
 *
 * The row is a plain `View` with **touchables side by side** rather than one
 * wrapping the other: a `TouchableOpacity` is `accessible` by default, so a
 * nested button is swallowed into the parent's label and VoiceOver never offers
 * it. The leading gutter belongs to the glyph and the content drops its own
 * left slop so it can't win that back (later sibling, so hit-testing reaches it
 * first).
 */
export function DayContextRow({ row, onPress, onMarkCooked, onDirections, onJoinCall }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // A cooked meal leaves Today, and it used to leave on the tap itself, so the
  // box never showed a check at all. It now checks (the same pop a task's
  // circle gives) and hands off a beat later, once the check has been seen.
  // A row unmounted inside that beat (a tab switch, the list changing) still
  // counts the tap: the cleanup sends it on the way out.
  const [marked, setMarked] = useState(false);
  const pendingMark = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMarkRef = useRef(onMarkCooked);
  onMarkRef.current = onMarkCooked;
  useEffect(() => () => {
    if (pendingMark.current === null) return;
    clearTimeout(pendingMark.current);
    pendingMark.current = null;
    onMarkRef.current?.();
  }, []);
  const markCooked = () => {
    if (marked) return;
    haptics.success();
    setMarked(true);
    pendingMark.current = setTimeout(() => {
      pendingMark.current = null;
      onMarkRef.current?.();
    }, MARK_COOKED_BEAT_MS);
  };

  // Two sources, each with a glyph fixed per kind. Health's readings are not
  // drawn here: they live in the Biostats widget (`BiostatsWidget`).
  //
  // Meal is the fall-through arm because it was here first, and that is worth
  // knowing before adding another kind: a new one added without an arm
  // silently draws cutlery.
  const glyphName = row.kind === 'event' ? 'calendar-outline' : 'restaurant-outline';

  const leading = onMarkCooked ? (
    <HoverTouchable
      style={styles.slot}
      onPress={markCooked}
      disabled={marked}
      activeOpacity={interaction.activeOpacity}
      hitSlop={{ top: 12, bottom: 12, left: spacing.md, right: 12 }}
      accessibilityRole="button"
      accessibilityLabel={`Mark ${row.title} cooked`}
    >
      <View>
        <CheckPop checked={marked} style={styles.glyphBox} checkedStyle={styles.glyphBoxDone} popScale={1.35}>
          <Ionicons name="checkmark-sharp" size={18} color={colors.doneMark} />
        </CheckPop>
        {!marked && (
          <View pointerEvents="none" style={styles.glyphOver}>
            <Ionicons name={glyphName} size={GLYPH_SIZE} color={colors.textSecondary} />
          </View>
        )}
      </View>
    </HoverTouchable>
  ) : (
    <View style={styles.slot}>
      <Ionicons name={glyphName} size={22} color={colors.textSecondary} />
    </View>
  );

  const hasMeta = row.caption !== '' || !!row.calendarTag || !!row.calendarCount || !!row.movedNote;
  const a11yLabel = [row.title, row.caption, row.calendarCount ? calendarCountText(row.calendarCount) : '', row.movedNote].filter(Boolean).join(', ');

  const body = (
    <>
      <Text style={[styles.title, row.now && styles.titleNow]} numberOfLines={1}>
        {row.title}
      </Text>
      {/* One meta chip, shaped like TaskItem's. Every caption these rows can
          carry says *when* — "4:15 PM", "All day", "Now", "Lunch", "Use by
          today" — so one clock covers all of them, and it's the glyph the
          row's own time-ish meta would use if it were a task. */}
      {hasMeta && (
      <View style={styles.metaRow}>
        {row.caption !== '' && (
        <View style={styles.metaChip}>
          <Ionicons
            name="time-outline"
            size={iconSize.xs}
            color={row.now ? colors.accent : colors.textSecondary}
          />
          <Text style={[styles.caption, row.now && styles.captionNow]} numberOfLines={1}>
            {row.caption}
          </Text>
        </View>
        )}
        {/* Which calendar this came from — only ever set when reading more than
            one, see ContextRow.calendarTag. Same dot-plus-label chip shape
            LogbookFilterSheet's category filter already uses. */}
        {row.calendarTag && (
          <View style={styles.metaChip}>
            <View style={[styles.calendarDot, { backgroundColor: row.calendarTag.color }]} />
            <Text style={[styles.caption, styles.captionShrink]} numberOfLines={1}>
              {row.calendarTag.name}
            </Text>
          </View>
        )}
        {/* The same event on several calendars (mergeCalendarEvents.ts): one row, so it says
            how many rather than naming whichever copy stands for them. */}
        {row.calendarCount ? (
          <View style={styles.metaChip}>
            <Ionicons name="calendar-outline" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={[styles.caption, styles.captionShrink]} numberOfLines={1}>
              {calendarCountText(row.calendarCount)}
            </Text>
          </View>
        ) : null}
        {/* An event that moved with tasks planned around it. Tapping the row
            opens the events sheet, where the offer to move them is. */}
        {row.movedNote && (
          <View style={styles.metaChip}>
            <Ionicons name="swap-horizontal-outline" size={iconSize.xs} color={colors.accent} />
            <Text style={[styles.caption, styles.captionNow, styles.captionShrink]} numberOfLines={1}>
              {row.movedNote}
            </Text>
          </View>
        )}
      </View>
      )}
      {/* Where the event is, and how long it takes to get there when the
          Leave-by estimates are on. Its own line so a long address can't
          crowd the time and calendar chips out of the line above. */}
      {row.location && (
        <View style={styles.metaRow}>
          <View style={styles.metaChip}>
            <Ionicons name="location-outline" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={[styles.caption, styles.captionShrink]} numberOfLines={1}>{row.location}</Text>
          </View>
          {row.travelNote ? (
            <Text style={[styles.caption, styles.travelNote]} numberOfLines={1}>{row.travelNote}</Text>
          ) : null}
        </View>
      )}
    </>
  );

  // A blank event row held while the calendar read is under way on a cold
  // launch (ContextRow.placeholder). Built from the same Text lines a real
  // event row draws, with the text made invisible and a bar laid in each, so
  // the space it holds is the row's own height at any text size.
  if (row.placeholder) {
    return (
      <View
        style={styles.row}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
            <View style={styles.slot}>
              <View style={styles.placeholderGlyph} />
            </View>
            <View style={styles.content}>
              <View>
                <Text style={[styles.title, styles.placeholderText]}> </Text>
                <View style={[styles.placeholderBar, styles.placeholderTitleBar]} />
              </View>
              <View>
                <Text style={[styles.caption, styles.placeholderText]}> </Text>
                <View style={[styles.placeholderBar, styles.placeholderCaptionBar]} />
              </View>
              {/* The location line a real row draws under its time, for a row
                  that had one, so this holds the same height. */}
              {row.placeholder.withLocation && (
                <View>
                  <Text style={[styles.caption, styles.placeholderText]}> </Text>
                  <View style={[styles.placeholderBar, styles.placeholderLocationBar]} />
                </View>
              )}
            </View>
      </View>
    );
  }

  return (
        <View style={styles.row}>
          {leading}
          {onPress ? (
            <TouchableOpacity
              style={styles.content}
              onPress={() => { haptics.tap(); onPress(); }}
              activeOpacity={interaction.activeOpacity}
              // TaskItem.content's slop, and deliberately 0 on the left for its
              // reason — that gap is the glyph's.
              hitSlop={{ top: 14, bottom: 14, left: 0, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={a11yLabel}
              accessibilityHint={
                row.kind === 'event' ? "Opens the day’s events" : 'Opens Meal plan'
              }
            >
              {body}
            </TouchableOpacity>
          ) : (
            <View style={styles.content} accessible accessibilityLabel={a11yLabel}>
              {body}
            </View>
          )}
          {/* The next event's countdown, on that one row only. */}
          {row.startsIn ? (
            <Text style={styles.startsIn} numberOfLines={1}>{row.startsIn}</Text>
          ) : null}
          {(onJoinCall || onDirections) && (
            // Its own group so the icons sit further from the text and from
            // each other than the row's 8pt gap, which read as cramped.
            <View style={styles.actions}>
              {onJoinCall && (
                <PressableScale
                  onPress={onJoinCall}
                  hitSlop={10}
                  accessibilityLabel={`Join the call for ${row.title}`}
                >
                  <Ionicons name="videocam-outline" size={iconSize.md} color={colors.accent} />
                </PressableScale>
              )}
              {onDirections && (
                <PressableScale
                  onPress={onDirections}
                  hitSlop={10}
                  accessibilityLabel={`Get directions to ${row.location ?? row.title}`}
                >
                  <Ionicons name="navigate-outline" size={iconSize.md} color={colors.accent} />
                </PressableScale>
              )}
            </View>
          )}
        {/* Same scrim TaskItem draws over itself while another row is
            spotlighted (focus session, expanded row). This row never
            expands, so unlike TaskItem it has no isSpotlighted case to
            skip. */}
        <SpotlightScrim />
      </View>
  );
}

// The meal glyph inside the checkbox's box: `restaurant-outline` is detailed and
// closes up against a border it sits near.
const GLYPH_SIZE = 15;
/** How long a cooked meal's check shows before the row leaves: the pop, then a beat. */
const MARK_COOKED_BEAT_MS = 420;

const makeStyles = (colors: Colors) => StyleSheet.create({
  // TaskItem.row, with its checkbox column (`slot`).
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: listRow.gap,
    paddingVertical: listRow.padY,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bg,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: listRow.line,
  },
  startsIn: {
    color: colors.accentText,
    fontSize: font.smd,
    lineHeight: listRow.line,
    fontWeight: fontWeight.semibold,
  },
  slot: {
    width: listRow.checkbox,
    height: listRow.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // TaskItem.circle, minus the states a checkbox has and this doesn't.
  glyphBox: {
    width: listRow.checkbox,
    height: listRow.checkbox,
    borderRadius: checkboxRadius(listRow.checkbox),
    borderCurve: 'continuous',
    borderWidth: border.lg,
    borderColor: colors.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // A tick on the box before a cooked meal leaves (see markCooked).
  glyphBoxDone: {
    backgroundColor: colors.done,
    borderColor: colors.doneEdge,
  },
  // The meal glyph, laid over CheckPop's box.
  glyphOver: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    gap: spacing.xxs,
    paddingTop: (listRow.line - lineHeight.md) / 2,
  },
  title: {
    color: colors.text,
    fontSize: font.lg,
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.medium,
  },
  // The one emphasis in the treatment, and only while an event is actually
  // running (see ContextRow.now).
  titleNow: {
    fontWeight: fontWeight.bold,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  calendarDot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
  },
  caption: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
  },
  // A caption inside a shrinking chip must shrink too, or it paints over the
  // text beside it instead of truncating.
  captionShrink: { flexShrink: 1 },
  // Not shrinkable: the figure matters more than the end of a long address.
  travelNote: { flexShrink: 0 },
  // The placeholder's parts: bgTertiary, a step off
  // the page, so it reads as space held rather than as content.
  placeholderText: { color: 'transparent' },
  placeholderGlyph: {
    width: 18,
    height: 18,
    borderRadius: 5,
    backgroundColor: colors.bgTertiary,
  },
  placeholderBar: {
    position: 'absolute',
    left: 0,
    top: '25%',
    bottom: '25%',
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  placeholderTitleBar: { width: '52%' },
  placeholderCaptionBar: { width: '34%' },
  placeholderLocationBar: { width: '44%' },
  captionNow: {
    color: colors.accent,
    fontWeight: fontWeight.medium,
  },
});
