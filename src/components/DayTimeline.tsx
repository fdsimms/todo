import React, { forwardRef, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { border, flattenOverlay, font, fontWeight, interaction, lineHeight, radius, spacing, type Colors } from '../theme';
import { formatTimeOfDay } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';
import {
  draggedRange,
  dayLengthMinutes,
  laneBox,
  railHeaderRoomMinutes,
  railInsetFor,
  RAIL_ALPHA,
  RAIL_HEADER_MINUTES,
  RAIL_WIDTH,
  slotMinutesAt,
  taskBoxFits,
  type DayTimeline as DayTimelineData,
  type TimelineEntry,
  type TimelineDragKind,
  PLACEHOLDER_MINUTES,
} from '../utils/dayTimeline';
import { MergedCalendarsBadge } from './MergedCalendarsBadge';
import { EventTail } from './EventTail';
import { MIN_TAIL_HEIGHT, tailHeightFor, tailLimitMinutes } from '../utils/eventTail';
import { TimelineTaskBox } from './TimelineTaskBox';
import { BusyIcon } from './BusyIcon';
import { TitleLineMeasurer, type MeasuredTitle } from './TitleLineMeasurer';
import { useTitleLines } from '../hooks/useTitleLines';
import { useTimelineFabAim, type TimelineFabHandle } from '../hooks/useTimelineFabAim';
import { MERGED_BADGE_COMPACT_GUTTER, MERGED_BADGE_ROW_HEIGHT, mergedBadgeLabel } from '../utils/mergeCalendarEvents';
import { MEAL_SLOT_LABELS, type MealPlanEntry } from '../types';

/** How tall one hour of the axis is. */
export const DAY_HOUR_HEIGHT = 56;
const HOUR_HEIGHT = DAY_HOUR_HEIGHT;
/** A block never draws shorter than this, however few minutes it covers. */
const MIN_BLOCK_HEIGHT = 22;
/** Trimmed off the bottom of every block so two that abut (one ends as the
 *  next starts) read as two cards instead of one merged shape. */
const BLOCK_GAP = 2;
/** A block's padding above and below its title, which a rail header's lines have to leave room for. */
const BLOCK_PADDING_Y = 3;
/** Room for a one-line title, the time and one line of address, with the block's padding. */
const LOCATION_MIN_HEIGHT = 66;
/** An address never takes more lines than this, however tall the block. */
const MAX_LOCATION_LINES = 3;
/** Tall enough for an hour label's line. */
const HOUR_ROW_HEIGHT = 16;
const GUTTER_WIDTH = 52;
/** One rail's share of the track's left edge: its line and the gap after it. */
const RAIL_STEP = 7;
/** A rail's header, drawn a line tall; its line starts at its foot. */
/** A task's checkbox beside its title, and the gap between them. */
const TASK_BOX = 16;
const TASK_BOX_GAP = spacing.xsm;
const RAIL_HEADER_HEIGHT = Math.max(MIN_BLOCK_HEIGHT, (RAIL_HEADER_MINUTES / 60) * HOUR_HEIGHT - BLOCK_GAP);
/** What a title's text gives up of its block's width, left and right. */
const BLOCK_PADDING_LEFT = spacing.xsm;
const BLOCK_PADDING_RIGHT = spacing.xs;
/** The name these titles' line counts are kept under (`useTitleLines`). */
const TITLE_STYLE = 'day';

/**
 * The track's width as last laid out, for a page's first render, which would
 * otherwise draw its blocks by percentages and without their checkboxes and
 * tails, then again once it had measured itself (as in `MultiDayTimeline`).
 */
let lastTrackWidth = 0;

interface Props {
  /** The day's key, handed back when the add button is dropped on the grid. */
  dayKey: string;
  /** Start of the logical day, the origin every offset is measured from. */
  dayStart: Date;
  timeline: DayTimelineData;
  /** Its events' calendar colors, by event id. A block with none is drawn gray. */
  eventColors: ReadonlyMap<string, string>;
  /** Its events that can be dragged: wholly inside the day, so the block is the whole event, and not read-only. */
  movable: ReadonlySet<string>;
  use24Hour: boolean;
  /** Minutes from `dayStart` to draw the now line at, or null when not today. */
  nowMinutes: number | null;
  onPressTask: (taskId: string) => void;
  /** A task's checkbox tapped: check it off, or do what its own row's box would. */
  onToggleTask: (taskId: string) => void;
  /**
   * Tapping a calendar event's block. Omit to leave events inert, the way they
   * were before an event had anything to open.
   */
  onPressEvent?: (dayKey: string, eventId: string) => void;
  /**
   * Tapping an empty stretch of the axis, with the minute it snaps to
   * (`slotMinutesAt`) and the touch's page position for a popover. Blocks sit
   * above it and keep their own taps.
   */
  onPressSlot?: (dayKey: string, minutes: number, pageX: number, pageY: number) => void;
  /**
   * Minutes from `dayStart` to draw a tinted placeholder at, for the slot a
   * tap is choosing between a task and an event for. Drawn an hour long, the
   * default length of a new event. Null when nothing is being placed.
   */
  placeholderMinutes?: number | null;
  /**
   * A long-press on an event that can't be dragged. The screen decides whether
   * there is a reason worth telling the person (a read-only calendar).
   */
  onHoldLockedEvent?: (dayKey: string, eventId: string) => void;
  /** A long-press on an empty stretch, dragged down to where it should end: a new event. */
  onCreateRange?: (dayKey: string, startMinutes: number, endMinutes: number) => void;
  /** An event's block moved, or stretched by its grip, to new minutes. Both days are this one, so it takes the same handler as `MultiDayTimeline`. */
  onRescheduleEvent?: (eventId: string, fromDayKey: string, toDayKey: string, startMinutes: number, endMinutes: number) => void;
  /**
   * True while a drag holds the finger. The screen switches its scroll view
   * off for that long, or the scroll takes the touch on the first move (see
   * the SortableList note in CLAUDE.md: this responder is a descendant).
   */
  onDragStateChange?: (dragging: boolean) => void;
}

/** A block this short has no room for a grip to stretch it by. */
const MIN_GRIP_BLOCK_HEIGHT = 30;

/** A drag in progress: what it does, to which event, from where, and where it is now. */
interface DragState {
  kind: TimelineDragKind;
  eventId: string | null;
  origin: { start: number; end: number };
  range: { start: number; end: number };
}

/**
 * A calendar's color as a block's fill: a fifth of it over the page, made
 * opaque. A color that isn't a plain hex is no color. A rail's header takes
 * 30% (`'4D'`), so it reads as the head of its line.
 */
function blockTint(color: string | undefined, colors: Colors, alpha = '33'): string | null {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return null;
  return flattenOverlay(`${color}${alpha}`, colors.bg);
}

/**
 * How tall an entry's block is, how wide, and the room a tail under it has. The
 * day draws by it and `DayTitles` measures by it, so a title's lines are
 * counted at the width it is drawn at.
 */
function blockShape(entries: readonly TimelineEntry[], entryIndex: number, dayMinutes: number, trackWidth: number) {
  const entry = entries[entryIndex];
  const isRail = entry.rail !== null;
  // A rail draws only its one-line header as a block; its line is drawn apart.
  const rawHeight = ((isRail ? RAIL_HEADER_MINUTES : entry.endMinutes - entry.startMinutes) / 60) * HOUR_HEIGHT;
  const blockHeight = Math.max(MIN_BLOCK_HEIGHT, rawHeight - BLOCK_GAP);
  const blockWidth = trackWidth > 0 ? laneBox(entry, trackWidth, RAIL_STEP).width : Infinity;
  // A rail's header grows to the lines its title needs, as far as the next entry
  // (`railHeaderRoomMinutes`), so it never lands on another event.
  const railRoom = isRail ? (railHeaderRoomMinutes(entries, entry) / 60) * HOUR_HEIGHT - BLOCK_GAP : 0;
  const railLines = Math.max(1, Math.floor((railRoom - 2 * BLOCK_PADDING_Y) / lineHeight.xs));
  const shortBlock = isRail ? railLines <= 1 : rawHeight <= MIN_BLOCK_HEIGHT * 1.6;
  // A short event with free time under it lets a long title run on into an outlined
  // tail below the block. Only when nothing else shares its lane's stretch of the day.
  const tailLimit = entry.kind !== 'task' && !isRail && !entry.instant && shortBlock && entry.calendarCount === 1
    && Number.isFinite(blockWidth)
    ? tailLimitMinutes(entries, entryIndex, dayMinutes)
    : null;
  const tailRoom = tailLimit === null
    ? 0
    : ((tailLimit - entry.labelMinutes) / 60) * HOUR_HEIGHT - BLOCK_GAP - blockHeight;
  return { rawHeight, blockHeight, blockWidth, railRoom, railLines, shortBlock, tailRoom };
}

/** Measures the titles of days not drawn yet, so each arrives with its tails (`TitleLineMeasurer`). */
export function DayTitles({ days }: { days: readonly { dayStart: Date; timeline: DayTimelineData }[] }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (lastTrackWidth === 0) return null;
  const titles = days.flatMap(({ dayStart, timeline: { entries } }) => entries.flatMap((entry, i): MeasuredTitle[] => {
    const { tailRoom, blockWidth } = blockShape(entries, i, dayLengthMinutes(dayStart), lastTrackWidth);
    return tailRoom >= MIN_TAIL_HEIGHT
      ? [{ title: entry.title, width: blockWidth - BLOCK_PADDING_LEFT - BLOCK_PADDING_RIGHT }]
      : [];
  }));
  return <TitleLineMeasurer titles={titles} style={styles.blockTitle} name={TITLE_STYLE} />;
}

/**
 * What a day has that carries no clock time (all-day events, planned meals), or
 * why its events aren't known: rows above the axis, never on it. A meal slot
 * especially is a day and a slot by construction. The screen draws it as the
 * timeline's sibling, so where the hours start is one measured view.
 */
export function DayBand({ allDay, meals, busyKnown, busyPending, tripOnly }: {
  allDay: DayTimelineData['allDay'];
  meals: readonly MealPlanEntry[];
  /**
   * False when the calendar could not be read for this day at all — past the
   * store's rolling window, or with the read switched off. An empty axis would
   * then be a confident lie, so the band says so instead.
   */
  busyKnown: boolean;
  /** The read for this day is still running, which the band says in place of "not read". */
  busyPending: boolean;
  /**
   * Past the fortnight read, only events spanning several days were read for
   * this day (the trip read). The notice says that rather than "not read",
   * since the band may well be showing one of them.
   */
  tripOnly: boolean;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const items = [
    ...(busyKnown ? [] : [{
      key: 'unknown',
      icon: 'help-circle-outline' as const,
      busy: busyPending,
      text: busyPending ? 'Reading your calendar…' : tripOnly ? 'Only events lasting several days are read this far ahead' : 'Calendar not read for this day',
    }]),
    ...allDay.map(e => ({ key: `ad-${e.id}`, icon: 'calendar-outline' as const, text: e.title })),
    ...meals.map(m => ({
      key: `meal-${m.id}`,
      icon: 'restaurant-outline' as const,
      text: `${MEAL_SLOT_LABELS[m.slot]}: ${m.title}`,
    })),
  ];
  if (items.length === 0) return null;
  return (
    <View style={styles.band}>
      {items.map(item => (
        <View key={item.key} style={styles.bandRow}>
          {'busy' in item && item.busy
            ? <BusyIcon size={14} color={colors.textSecondary} />
            : <Ionicons name={item.icon} size={14} color={colors.textSecondary} />}
          <Text style={styles.bandText} numberOfLines={1}>{item.text}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * One day drawn against a clock (#2680).
 *
 * The layout rules are all in `src/utils/dayTimeline.ts`, which is pure and
 * tested; this places what that returns and nothing more. Anything the module
 * declined to position (a task with no time, an all-day event, a planned meal)
 * is shown *off* the axis (`DayBand`) rather than given an invented slot, which is the
 * distinction the whole feature rests on.
 *
 * Memoized for the reason `MultiDayTimeline` is.
 */
export const DayTimeline = React.memo(forwardRef<TimelineFabHandle, Props>(function DayTimeline({
  dayKey, dayStart, timeline, eventColors, movable: movableEvents, use24Hour, nowMinutes, onPressTask, onToggleTask, onPressEvent, onPressSlot,
  placeholderMinutes = null, onHoldLockedEvent, onCreateRange, onRescheduleEvent, onDragStateChange,
}: Props, handleRef) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // ==== dragging: making, moving and stretching events ====
  // Lifted by a long-press (on an empty stretch, an event's block, or its
  // grip), then followed by a responder on the axis that claims the touch on
  // its first move: SortableList's shape, with the screen's scroll view
  // switched off for the drag's length (onDragStateChange). The drag's state
  // re-renders this component only, never the screen.
  const [drag, setDrag] = useState<DragState | null>(null);
  // The track's width, for placing a block past the rails in points; a lane's
  // percentage can't take a fixed inset off first. 0 until one has laid out.
  const [trackWidth, setTrackWidth] = useState(lastTrackWidth);
  // How many lines each short event's title wraps to at its block's width (see `EventTail`).
  const { linesOf, note: noteLines } = useTitleLines(TITLE_STYLE);
  const dragRef = useRef<DragState | null>(null);
  // Where the finger was when the responder took the touch, null until then.
  const grantYRef = useRef<number | null>(null);
  // The day too: a page keeps its timeline when the screen moves it to another day.
  const latest = useRef({ dayKey, dayStart, onCreateRange, onRescheduleEvent, onDragStateChange });
  latest.current = { dayKey, dayStart, onCreateRange, onRescheduleEvent, onDragStateChange };

  const beginDrag = (kind: TimelineDragKind, eventId: string | null, origin: { start: number; end: number }) => {
    if (dragRef.current) return;
    const state: DragState = { kind, eventId, origin, range: origin };
    dragRef.current = state;
    grantYRef.current = null;
    setDrag(state);
    haptics.impactMedium();
    latest.current.onDragStateChange?.(true);
  };

  /**
   * Lands the drag, or drops it. Reachable from the raw touch as well as from
   * the responder, because the responder is only granted on a move: a
   * long-press let go without moving would otherwise leave the drag (and the
   * screen's scroll) stuck on. A new event made that way gets the hour a tap
   * would give it; a move that went nowhere writes nothing.
   */
  const endDrag = (commit: boolean) => {
    const state = dragRef.current;
    if (!state) return;
    dragRef.current = null;
    grantYRef.current = null;
    setDrag(null);
    latest.current.onDragStateChange?.(false);
    if (!commit) return;
    const { range, origin } = state;
    if (state.kind === 'create') {
      latest.current.onCreateRange?.(latest.current.dayKey, range.start, range.end);
    } else if (state.eventId && (range.start !== origin.start || range.end !== origin.end)) {
      haptics.success();
      latest.current.onRescheduleEvent?.(state.eventId, latest.current.dayKey, latest.current.dayKey, range.start, range.end);
    }
  };
  const endDragRef = useRef(endDrag);
  endDragRef.current = endDrag;

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: () => dragRef.current !== null,
      onMoveShouldSetPanResponderCapture: () => dragRef.current !== null,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => { grantYRef.current = e.nativeEvent.pageY; },
      onPanResponderMove: e => {
        const state = dragRef.current;
        if (!state || grantYRef.current === null) return;
        const delta = ((e.nativeEvent.pageY - grantYRef.current) / HOUR_HEIGHT) * 60;
        const range = draggedRange(state.kind, state.origin, delta, undefined, dayLengthMinutes(latest.current.dayStart));
        if (range.start === state.range.start && range.end === state.range.end) return;
        // A tick per quarter hour crossed, so the snap can be felt.
        haptics.tap();
        const next = { ...state, range };
        dragRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => endDragRef.current(true),
      onPanResponderTerminate: () => endDragRef.current(false),
    }),
  ).current;
  const onAxisTouchEnd = () => {
    if (dragRef.current && grantYRef.current === null) endDragRef.current(true);
  };
  const onAxisTouchCancel = () => {
    if (dragRef.current && grantYRef.current === null) endDragRef.current(false);
  };
  const clock = (minutes: number) => formatTimeOfDay(new Date(dayStart.getTime() + minutes * 60000), use24Hour);

  const { entries, firstMinute, lastMinute } = timeline;
  const spanMinutes = Math.max(60, lastMinute - firstMinute);
  const axisHeight = (spanMinutes / 60) * HOUR_HEIGHT;
  const offsetFor = (minutes: number) => ((minutes - firstMinute) / 60) * HOUR_HEIGHT;
  // The screen's add button dragged onto the grid (`useCalendarFabDrag`): the
  // slot it is aimed at is drawn as the tap menu's placeholder block.
  const fabKeys = useMemo(() => [dayKey], [dayKey]);
  const { gridRef, aim: fabAim } = useTimelineFabAim({
    handleRef, columnKeys: fabKeys, firstMinute, lastMinute, hourHeight: HOUR_HEIGHT, gutter: GUTTER_WIDTH,
  });
  const shownPlaceholder = fabAim ? fabAim.minutes : placeholderMinutes;

  const hourMarks = useMemo(() => {
    const marks: { minutes: number; label: string }[] = [];
    for (let m = firstMinute; m <= lastMinute; m += 60) {
      const clock = new Date(dayStart.getTime() + m * 60000);
      marks.push({ minutes: m, label: formatTimeOfDay(clock, use24Hour) });
    }
    return marks;
  }, [dayStart, firstMinute, lastMinute, use24Hour]);

  return (
    <View
      ref={gridRef}
      style={[styles.axis, { height: axisHeight }]}
      {...responder.panHandlers}
      onTouchEnd={onAxisTouchEnd}
      onTouchCancel={onAxisTouchCancel}
    >
      {/* Under everything: the hour rules and the empty track let a tap
          through to it, and a block's own tap wins over it. */}
      {(onPressSlot || onCreateRange) && (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onPressSlot ? e => onPressSlot(
            dayKey,
            slotMinutesAt(e.nativeEvent.locationY, firstMinute, lastMinute, HOUR_HEIGHT),
            e.nativeEvent.pageX,
            e.nativeEvent.pageY,
          ) : undefined}
          onLongPress={onCreateRange ? e => {
            const start = slotMinutesAt(e.nativeEvent.locationY, firstMinute, lastMinute, HOUR_HEIGHT);
            beginDrag('create', null, { start, end: Math.min(dayLengthMinutes(dayStart), start + PLACEHOLDER_MINUTES) });
          } : undefined}
          delayLongPress={interaction.delayLongPress}
          accessibilityRole="button"
          accessibilityLabel="Add a task or event at a time"
          accessibilityHint={onCreateRange
            ? 'Tap a time to add something there, or touch and hold, then drag down, to make an event that long.'
            : 'Tap a time on the timeline to add something there.'}
        />
      )}
      {hourMarks.map(mark => (
        <View key={mark.minutes} pointerEvents="none" style={[styles.hourRow, { top: offsetFor(mark.minutes) }]}>
          <Text style={styles.hourLabel}>{mark.label}</Text>
          <View style={styles.hourRule} />
        </View>
      ))}

      <View style={styles.track} pointerEvents="box-none" onLayout={e => {
        lastTrackWidth = e.nativeEvent.layout.width;
        setTrackWidth(lastTrackWidth);
      }}>
      {/* A long entry's line down the left edge, under its header. Not a
          touch target: it is too thin to aim at, and the header is one. */}
      {entries.map(entry => {
        if (entry.rail === null) return null;
        // From a one-line header's foot, so header and line are one shape. A taller
        // header is opaque and drawn over the line, so its height is never waited for.
        const lineTop = offsetFor(entry.labelMinutes) + RAIL_HEADER_HEIGHT;
        if (offsetFor(entry.endMinutes) <= lineTop) return null;
        const color = entry.kind === 'event' && entry.eventId ? eventColors.get(entry.eventId) : undefined;
        const base = color ?? (entry.kind === 'task' ? colors.accent : colors.textSecondary);
        return (
          <View
            key={`rail:${entry.key}`}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[
              styles.railLine,
              { backgroundColor: blockTint(base, colors, RAIL_ALPHA) ?? base },
              {
                left: entry.rail * RAIL_STEP,
                top: lineTop,
                height: offsetFor(entry.endMinutes) - lineTop,
              },
            ]}
          />
        );
      })}
      {shownPlaceholder !== null && shownPlaceholder >= firstMinute && shownPlaceholder < lastMinute && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[
            styles.placeholder,
            {
              top: offsetFor(shownPlaceholder),
              left: railInsetFor(entries, shownPlaceholder, shownPlaceholder + PLACEHOLDER_MINUTES) * RAIL_STEP,
              height: Math.max(
                MIN_BLOCK_HEIGHT,
                (Math.min(PLACEHOLDER_MINUTES, lastMinute - shownPlaceholder) / 60) * HOUR_HEIGHT - BLOCK_GAP,
              ),
            },
          ]}
        >
          <Text style={styles.placeholderTime} numberOfLines={1}>
            {formatTimeOfDay(new Date(dayStart.getTime() + shownPlaceholder * 60000), use24Hour)}
          </Text>
        </View>
      )}
      {entries.map((entry, entryIndex) => {
        const top = offsetFor(entry.labelMinutes);
        const isRail = entry.rail !== null;
        const shape = blockShape(entries, entryIndex, dayLengthMinutes(dayStart), trackWidth);
        const { rawHeight, blockHeight, blockWidth, railRoom, railLines, shortBlock } = shape;
        const isTask = entry.kind === 'task';
        const pressable = isTask || (!!onPressEvent && !!entry.eventId);
        const color = !isTask && entry.eventId ? eventColors.get(entry.eventId) : undefined;
        const railBase = color ?? (isTask ? colors.accent : colors.textSecondary);
        const tint = blockTint(color, colors, isRail ? '4D' : '33');
        // A block standing for several copies can't be moved: the others would stay behind.
        const movable = !isTask && !entry.instant && !!entry.eventId && !!onRescheduleEvent
          && entry.calendarCount === 1
          && movableEvents.has(entry.eventId);
        const beingDragged = drag !== null && drag.eventId !== null && drag.eventId === entry.eventId;
        const press = () => {
          if (isTask) { if (entry.taskId) onPressTask(entry.taskId); }
          else if (entry.eventId) onPressEvent?.(dayKey, entry.eventId);
        };
        const startClock = new Date(dayStart.getTime() + entry.startMinutes * 60000);
        const timeLabel = formatTimeOfDay(startClock, use24Hour);
        const position = trackWidth > 0
          ? { top, ...laneBox(entry, trackWidth, RAIL_STEP) }
          : { top, left: `${100 * entry.laneLeft}%` as const, width: `${100 * entry.laneWidth}%` as const };
        // A task's box needs a measured track and room beside the title.
        const showBox = isTask && !!entry.taskId && trackWidth > 0 && taskBoxFits(laneBox(entry, trackWidth, RAIL_STEP).width);

        if (entry.instant) {
          // No length to draw, so it is a mark rather than a block. The rule
          // and the reason are in dayTimeline.ts.
          return (
            <TouchableOpacity
              key={entry.key}
              style={[
                styles.entry,
                styles.instant,
                isTask && [styles.instantTask, entry.done && styles.blockTaskDone],
                position,
              ]}
              activeOpacity={interaction.activeOpacity}
              disabled={!pressable}
              onPress={press}
              accessibilityRole={pressable ? 'button' : undefined}
              accessibilityLabel={`${entry.title} at ${timeLabel}, no time estimate`}
            >
              {showBox ? (
                <TimelineTaskBox
                  done={entry.done}
                  size={TASK_BOX}
                  title={entry.title}
                  onToggle={() => onToggleTask(entry.taskId!)}
                />
              ) : !isTask ? (
                <View style={styles.instantDot} />
              ) : null}
              <Text style={[styles.instantText, isTask && entry.done && styles.blockTitleDone]} numberOfLines={2}>
                {timeLabel}  {entry.title}
              </Text>
            </TouchableOpacity>
          );
        }

        const baseTitleLines = isRail ? railLines : shortBlock ? 1 : 2;
        // The full pill has a row of its own at the foot, which the address can't use.
        const badgeLayout = entry.calendarCount > 1 && !isRail
          ? mergedBadgeLabel(entry.calendarCount, blockHeight, blockWidth).layout
          : 'none';
        const badgeRow = badgeLayout === 'row' ? MERGED_BADGE_ROW_HEIGHT : 0;
        const blockFoot = top + blockHeight;
        const tailRoom = beingDragged ? 0 : shape.tailRoom;
        const titleWidth = blockWidth - BLOCK_PADDING_LEFT - BLOCK_PADDING_RIGHT;
        const measuredLines = tailRoom >= MIN_TAIL_HEIGHT ? linesOf(entry.title, titleWidth) : undefined;
        const tail = measuredLines === undefined ? 0 : tailHeightFor({
          lines: measuredLines, blockHeight, room: tailRoom, lineHeight: lineHeight.xs, padding: 2 * BLOCK_PADDING_Y,
        });
        const titleLines = tail > 0
          ? Math.max(1, Math.min(measuredLines ?? 1, Math.floor((blockHeight + tail - 2 * BLOCK_PADDING_Y) / lineHeight.xs)))
          : baseTitleLines;
        return (
          <React.Fragment key={entry.key}>
          {tail > 0 && (
            <EventTail
              color={color ?? colors.textSecondary}
              top={blockFoot}
              left={position.left}
              width={position.width}
              height={tail}
              onPress={press}
            />
          )}
          <TouchableOpacity
            key={entry.key}
            style={[
              styles.entry,
              styles.block,
              // The title runs past the foot of the block into the tail under it.
              tail > 0 && styles.blockTailed,
              isTask ? [styles.blockTask, entry.done && styles.blockTaskDone, showBox && styles.blockTaskBoxed] : styles.blockEvent,
              tint !== null && { backgroundColor: tint },
              isRail && [styles.railHeader, !isTask && { borderLeftColor: blockTint(railBase, colors, RAIL_ALPHA) ?? railBase }],
              { ...position, ...(isRail ? { minHeight: blockHeight, maxHeight: Math.max(blockHeight, railRoom) } : { height: blockHeight }) },
              beingDragged && styles.blockLifted,
            ]}
            activeOpacity={interaction.activeOpacity}
            disabled={!pressable && !movable}
            onPress={press}
            onLongPress={movable
              ? () => beginDrag('move', entry.eventId, { start: entry.startMinutes, end: entry.endMinutes })
              : !isTask && !entry.instant && entry.eventId && onHoldLockedEvent
                ? () => onHoldLockedEvent(dayKey, entry.eventId!)
                : undefined}
            delayLongPress={interaction.delayLongPress}
            accessibilityRole={pressable ? 'button' : undefined}
            accessibilityLabel={isRail
              ? `${entry.title}, ${timeLabel} to ${formatTimeOfDay(new Date(dayStart.getTime() + entry.endMinutes * 60000), use24Hour)}`
              : `${entry.title}, ${timeLabel}${isTask ? (entry.done ? ', task, done' : ', task') : ''}${entry.calendarCount > 1 ? `, on ${entry.calendarCount} calendars` : ''}`}
            accessibilityHint={movable ? 'Touch and hold, then drag, to move it.' : undefined}
          >
            {tailRoom >= MIN_TAIL_HEIGHT && measuredLines === undefined && (
              // Off screen and at the block's width, so its line count is the title's without a tail.
              <Text
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={[styles.blockTitle, styles.titleMeasure]}
                onTextLayout={e => noteLines(entry.title, titleWidth, e.nativeEvent.lines.length)}
              >
                {entry.title}
              </Text>
            )}
            {showBox ? (
              // The box sits on the title's first line: centred on the one
              // line of a short block, and level with the first of several
              // in a tall one.
              <View style={[styles.blockRow, shortBlock && styles.blockRowCentered]}>
                <TimelineTaskBox
                  done={entry.done}
                  size={TASK_BOX}
                  title={entry.title}
                  onToggle={() => onToggleTask(entry.taskId!)}
                  style={!shortBlock ? styles.blockBoxFirstLine : undefined}
                />
                <View style={styles.blockRowText}>
            <Text
              style={[
                styles.blockTitle,
                isTask ? styles.blockTitleTask : styles.blockTitleEvent,
                tint !== null && styles.blockTitleTask,
                isTask && entry.done && styles.blockTitleDone,
                badgeLayout === 'corner' && { paddingRight: MERGED_BADGE_COMPACT_GUTTER },
              ]}
              numberOfLines={titleLines}
            >
              {entry.title}
            </Text>
            {!isRail && rawHeight > MIN_BLOCK_HEIGHT * 1.6 && (
              <Text style={styles.blockTime} numberOfLines={1}>{timeLabel}</Text>
            )}
            {/* The address, once the title, time and a line of it all fit. */}
            {!isRail && entry.location !== null && rawHeight - badgeRow >= LOCATION_MIN_HEIGHT && (
              <Text
                style={styles.blockLocation}
                numberOfLines={Math.min(MAX_LOCATION_LINES, Math.floor((rawHeight - badgeRow - LOCATION_MIN_HEIGHT) / lineHeight.xs) + 1)}
              >
                {entry.location}
              </Text>
            )}
                </View>
              </View>
            ) : (
              <>
            <Text
              style={[
                styles.blockTitle,
                isTask ? styles.blockTitleTask : styles.blockTitleEvent,
                tint !== null && styles.blockTitleTask,
                isTask && entry.done && styles.blockTitleDone,
                badgeLayout === 'corner' && { paddingRight: MERGED_BADGE_COMPACT_GUTTER },
                // Without a height of its own the title is measured at most as tall as the block's inside, and iOS cuts it to the lines that fit.
                tail > 0 && { height: titleLines * lineHeight.xs },
              ]}
              numberOfLines={titleLines}
            >
              {entry.title}
            </Text>
            {!isRail && rawHeight > MIN_BLOCK_HEIGHT * 1.6 && (
              <Text style={styles.blockTime} numberOfLines={1}>{timeLabel}</Text>
            )}
            {/* The address, once the title, time and a line of it all fit. */}
            {!isRail && entry.location !== null && rawHeight - badgeRow >= LOCATION_MIN_HEIGHT && (
              <Text
                style={styles.blockLocation}
                numberOfLines={Math.min(MAX_LOCATION_LINES, Math.floor((rawHeight - badgeRow - LOCATION_MIN_HEIGHT) / lineHeight.xs) + 1)}
              >
                {entry.location}
              </Text>
            )}
              </>
            )}
            {entry.calendarCount > 1 && !isRail && (
              <MergedCalendarsBadge calendarCount={entry.calendarCount} blockHeight={blockHeight} blockWidth={blockWidth} />
            )}
            {/* The grip at the foot of a movable event (undrawn): hold and drag
                it to change when the event ends. Its own press target, so a hold
                on it stretches rather than moves. */}
            {movable && !isRail && blockHeight >= MIN_GRIP_BLOCK_HEIGHT && (
              <Pressable
                style={styles.gripArea}
                onLongPress={() => beginDrag('resize', entry.eventId, { start: entry.startMinutes, end: entry.endMinutes })}
                delayLongPress={interaction.delayLongPress}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={`Change when ${entry.title} ends`}
                accessibilityHint="Touch and hold, then drag."
              />
            )}
          </TouchableOpacity>
          </React.Fragment>
        );
      })}

      {/* The block being made, moved or stretched, where it would land now.
          Drawn full width over whatever lanes it crosses, with its times,
          so where it lands is never a guess. */}
      {drag !== null && (() => {
        const draggedColor = drag.eventId ? eventColors.get(drag.eventId) : undefined;
        const draggedTint = blockTint(draggedColor, colors);
        // No gap taken off: the block being placed fills its slot exactly, so its edges can be lined up with the grid.
        const height = Math.max(MIN_BLOCK_HEIGHT, ((drag.range.end - drag.range.start) / 60) * HOUR_HEIGHT);
        return (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[
              drag.kind === 'create' ? styles.placeholder : [styles.block, styles.blockEvent, styles.ghost],
              drag.kind !== 'create' && draggedTint !== null && { backgroundColor: draggedTint },
              { top: offsetFor(drag.range.start), height },
              styles.dragSquare,
              { left: railInsetFor(entries.filter(e => e.eventId === null || e.eventId !== drag.eventId), drag.range.start, drag.range.end) * RAIL_STEP },
            ]}
          >
            <Text style={drag.kind === 'create' ? styles.placeholderTime : styles.ghostTime} numberOfLines={1}>
              {clock(drag.range.start)} – {clock(drag.range.end)}
            </Text>
          </View>
        );
      })()}
      </View>

      {/* After the entries so it draws over them: a now line hidden behind a
          block is the one line on the axis you always want to find. */}
      {nowMinutes !== null && nowMinutes >= firstMinute && nowMinutes <= lastMinute && (
        <View
          style={[styles.nowLine, { top: offsetFor(nowMinutes) }]}
          accessibilityElementsHidden
          importantForAccessibility="no"
          pointerEvents="none"
        >
          <View style={styles.nowDot} />
          <View style={styles.nowRule} />
        </View>
      )}
    </View>
  );
}));

const makeStyles = (colors: Colors) => StyleSheet.create({
  band: {
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.smd,
  },
  bandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xsm,
  },
  bandText: {
    flex: 1,
    fontSize: font.sm,
    color: colors.textSecondary,
  },
  axis: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  hourRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    // A real height, pulled up by half of it, so the rule sits at the hour's offset with the label
    // centered on it. A zero-height row left the label to overflow its parent, and it didn't draw.
    height: HOUR_ROW_HEIGHT,
    marginTop: -HOUR_ROW_HEIGHT / 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  hourLabel: {
    width: GUTTER_WIDTH - spacing.sm,
    textAlign: 'right',
    fontSize: font.xxs,
    color: colors.textTertiary,
  },
  hourRule: {
    flex: 1,
    height: border.hairline,
    backgroundColor: colors.separator,
  },
  nowLine: {
    position: 'absolute',
    left: GUTTER_WIDTH,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  nowDot: {
    width: 7,
    height: 7,
    borderRadius: radius.full,
    backgroundColor: colors.red,
  },
  nowRule: {
    flex: 1,
    height: 1,
    backgroundColor: colors.red,
  },
  // The entries sit in their own track, already inset past the hour gutter, so
  // a lane's percentage is a share of the width it actually has. Insetting each
  // entry instead (a margin on top of a percentage left) compounds the two and
  // pushes the last lane off the right edge.
  track: {
    position: 'absolute',
    left: GUTTER_WIDTH,
    right: 0,
    top: 0,
    bottom: 0,
  },
  entry: {
    position: 'absolute',
    paddingRight: spacing.xs,
  },
  // A long entry's line (TimelineEntry.rail): its calendar's color, or the
  // accent for a task, the same edge color its block would have had.
  // Square at the top, where it meets its header's edge.
  railLine: {
    position: 'absolute',
    width: RAIL_WIDTH,
    borderBottomLeftRadius: radius.full,
    borderBottomRightRadius: radius.full,
  },
  // Its left edge is as wide as the line under it, and square at the foot
  // where the line carries on, so the two read as one stroke.
  railHeader: {
    borderLeftWidth: RAIL_WIDTH,
    borderTopLeftRadius: 2,
    borderBottomLeftRadius: 0,
  },
  // A tinted fill, so it reads as "something goes here"
  // and not as a task or event that already exists.
  placeholder: {
    position: 'absolute',
    left: 0,
    right: spacing.xs,
    borderRadius: radius.event,
    backgroundColor: colors.accentSubtle,
    paddingHorizontal: spacing.xsm,
    paddingVertical: 3,
  },
  // Square while a block is being dragged, so its edges can be lined up with the grid.
  dragSquare: {
    borderRadius: 0,
  },
  placeholderTime: {
    fontSize: font.xxs,
    fontWeight: fontWeight.medium,
    color: colors.accentText,
  },
  block: {
    borderRadius: radius.event,
    paddingHorizontal: spacing.xsm,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  // An outline on the page colour rather than a tinted fill, so a task reads
  // apart from an event's solid block. Opaque for the same reason the grid's
  // other blocks are, and padded by what the outline takes.
  blockTask: {
    backgroundColor: colors.bg,
    borderWidth: 1.5,
    borderColor: colors.accent,
    paddingHorizontal: spacing.xsm - 1.5,
    paddingVertical: 3 - 1.5,
  },
  blockTaskDone: {
    borderColor: colors.separator,
  },
  // Room to the box's left, so it sits clear of the outline.
  blockTaskBoxed: {
    paddingLeft: spacing.xsm,
  },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: TASK_BOX_GAP,
  },
  blockRowCentered: {
    alignItems: 'center',
  },
  blockRowText: {
    flex: 1,
    minWidth: 0,
  },
  // Centres the box on the title's first line when the title can wrap below it.
  blockBoxFirstLine: {
    marginTop: (lineHeight.xs - TASK_BOX) / 2,
  },
  blockTitleDone: {
    color: colors.textSecondary,
    textDecorationLine: 'line-through',
  },
  blockEvent: {
    backgroundColor: colors.bgTertiary,
  },
  // A block whose title runs on into its tail: nothing clips the lines below its foot,
  // and the corner the tail's right edge starts from is square.
  blockTailed: {
    overflow: 'visible',
    borderBottomRightRadius: 0,
  },
  // The off-screen copy of a title that is measured for its line count, laid out at the block's text width.
  titleMeasure: {
    position: 'absolute',
    left: BLOCK_PADDING_LEFT,
    right: BLOCK_PADDING_RIGHT,
    top: BLOCK_PADDING_Y,
    opacity: 0,
  },
  blockTitle: {
    fontSize: font.xs,
    lineHeight: lineHeight.xs,
    fontWeight: fontWeight.medium,
  },
  blockTitleTask: { color: colors.text },
  blockTitleEvent: { color: colors.textSecondary },
  blockTime: {
    fontSize: font.xxs,
    color: colors.textTertiary,
    marginTop: 1,
  },
  blockLocation: {
    fontSize: font.xxs,
    color: colors.textSecondary,
    marginTop: 1,
  },
  // The block a drag has lifted, left in place faded so it's clear what moved.
  blockLifted: {
    opacity: 0.35,
  },
  // Where the dragged block would land: the full track's width, raised.
  ghost: {
    position: 'absolute',
    left: 0,
    right: spacing.xs,
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  ghostTime: {
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    color: colors.text,
  },
  // An undrawn touch target along the block's foot: hold it to stretch the block.
  gripArea: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 12,
  },
  instant: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  // The same outline on the page colour a task's block has, so a task with no
  // length still reads as a task and not as an event's mark.
  instantTask: {
    backgroundColor: colors.bg,
    borderWidth: 1.5,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xsm - 1.5,
    paddingVertical: 3 - 1.5,
  },
  instantDot: {
    width: 6,
    height: 6,
    // Sits on the first line's centre when the title wraps to a second.
    marginTop: 5,
    borderRadius: radius.full,
    backgroundColor: colors.accent,
  },
  instantText: {
    flex: 1,
    fontSize: font.xxs,
    color: colors.textSecondary,
  },
});
