import React, { forwardRef, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { format } from 'date-fns/format';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { border, flattenOverlay, font, fontWeight, interaction, radius, spacing, textScale, type Colors } from '../theme';
import { formatTimeOfDay } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { fitAllDay, FOLDED_ALL_DAY_SLOTS } from '../utils/allDaySpans';
import {
  cascadeEntries,
  draggedColumn,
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
  type CascadePlacement,
  type DayTimeline as DayTimelineData,
  type TimelineDragKind,
  PLACEHOLDER_MINUTES,
} from '../utils/dayTimeline';
import type { BusyEvent } from '../utils/calendarBusy';
import { MERGED_BADGE_COMPACT_GUTTER, MERGED_BADGE_ROW_HEIGHT, mergedBadgeLabel } from '../utils/mergeCalendarEvents';
import { HoverTouchable } from './HoverTouchable';
import { useTimelineFabAim, type TimelineFabHandle } from '../hooks/useTimelineFabAim';
import { MergedCalendarsBadge } from './MergedCalendarsBadge';
import { TimelineTaskBox } from './TimelineTaskBox';
import { TitleLineMeasurer, type MeasuredTitle } from './TitleLineMeasurer';
import { useTitleLines } from '../hooks/useTitleLines';
import { EventTail } from './EventTail';
import { MIN_TAIL_HEIGHT, tailHeightFor, tailLimitMinutes } from '../utils/eventTail';

/** One hour of the axis: a little shorter than the Day view's, so more of the day fits three across. */
export const MULTI_DAY_HOUR_HEIGHT = 48;
const HOUR_HEIGHT = MULTI_DAY_HOUR_HEIGHT;
const MIN_BLOCK_HEIGHT = 18;
const BLOCK_GAP = 2;
/** Wide enough for "12 PM" on one line, which is what lets the hour labels be one line. */
/** Tall enough for an hour label's line. */
const HOUR_ROW_HEIGHT = 16;
const GUTTER_WIDTH = 36;
/** The screen's edge to the first and last column: the days are what this view is for. */
const EDGE_INSET = spacing.xs;
/*
 * Seven across, a column is about 50pt and every point goes to its title: hours
 * as "1p", no edge inset, a point between blocks, and titles in a lighter face
 * cut at the edge with no "…" (the owner's choice, 31 December 2026, over the
 * 3 Day view's spacing, which left "UPS…" and "Fran…").
 */
const NARROW_GUTTER_WIDTH = 24;
const NARROW_COLUMN_GAP = 1;
const NARROW_BLOCK_PADDING_X = 2;
const columnGapFor = (narrow: boolean) => (narrow ? NARROW_COLUMN_GAP : COLUMN_GAP);
const paddingFor = (narrow: boolean) => (narrow ? NARROW_BLOCK_PADDING_X : BLOCK_PADDING_X);
/** How far each step of an overlap sits in from the one beneath it. */
const CASCADE_STEP = 22;
/** The week view's step: a column is about 50pt, so 22pt would leave a covered block 28pt of title. */
const NARROW_CASCADE_STEP = 8;
/** What a title's lines and the block's own padding cost, for fitting lines in the part of a block left uncovered. */
const TITLE_LINE_HEIGHT = 15;
const TITLE_PADDING = 4;
/** An address never takes more lines than this, however tall the block. */
const MAX_LOCATION_LINES = 3;
/**
 * Space between a block and the edge of its day's column, on each side, so a
 * block at the right of one day doesn't run into one at the left of the next.
 * A rail's header and a block beside a rail keep that edge: the rail already
 * sets them apart.
 */
const COLUMN_GAP = 3;
/** One rail's share of a column's left edge (TimelineEntry.rail): its line and a point either side. */
const RAIL_STEP = 5;
/** The fold toggle's chevron: small enough for "+3" and the arrow to share the 36pt gutter. */
const MORE_CHEVRON = 12;
/** The checkbox beside a narrow column's task count, marking the number as tasks. */
const UNTIMED_ICON = 11;
/** A rail's header, drawn a line tall; its line starts at its foot. */
const RAIL_HEADER_HEIGHT = Math.max(MIN_BLOCK_HEIGHT, (RAIL_HEADER_MINUTES / 60) * HOUR_HEIGHT - BLOCK_GAP);
/**
 * A task's checkbox here: 12pt, the most a one-line block (18pt tall, less its
 * outline) holds. The gap is what sits between it and the title.
 */
const TASK_BOX = 12;
const TASK_BOX_GAP = 5;
/** A block this short has no room for a grip to stretch it by. */
const MIN_GRIP_BLOCK_HEIGHT = 30;
/** What a title's text gives up of its block's width, on each side. */
const BLOCK_PADDING_X = 3;
/** The names these titles' line counts are kept under (`useTitleLines`), one per face. */
const titleStyleName = (narrow: boolean) => (narrow ? 'week' : 'columns');

/**
 * The columns' whole width as last laid out, for a page's first render. A page
 * that started from nothing drew its blocks by percentages and without their
 * checkboxes and tails, then again once it had measured itself.
 */
let lastColumnsWidth = 0;

/**
 * A drag in progress: what it does, to which event, the column it started in
 * and the one it is over now, and its minutes then and now. Only a move
 * changes column; making and stretching stay on their day.
 */
interface DragState {
  kind: TimelineDragKind;
  eventId: string | null;
  fromIndex: number;
  toIndex: number;
  origin: { start: number; end: number };
  range: { start: number; end: number };
}

export interface MultiDayColumn {
  key: string;
  date: Date;
  /** The logical day's start, which the column's minutes count from. */
  dayStart: Date;
  timeline: DayTimelineData;
  isToday: boolean;
  /** The day's open tasks with no time, shown as a count. */
  untimed: number;
  /** Its events' calendar colors, by event id. One with none is drawn gray. */
  eventColors: ReadonlyMap<string, string>;
  /** Its events that can be dragged: wholly inside the day, so the block is the whole event, and not read-only. */
  movable: ReadonlySet<string>;
}

/**
 * Where an entry's block sits across its column, how tall it is, and the room a
 * tail under it has. The grid draws by it and `tailTitles` measures by it, so a
 * title's lines are counted at the width it is drawn at.
 */
function blockShape(column: MultiDayColumn, entryIndex: number, placement: CascadePlacement, columnWidth: number, narrow: boolean) {
  const { entries } = column.timeline;
  const columnGap = columnGapFor(narrow);
  const entry = entries[entryIndex];
  const isRail = entry.rail !== null;
  // A rail draws only its one-line header as a block; its line is drawn apart.
  const rawHeight = ((isRail ? RAIL_HEADER_MINUTES : entry.endMinutes - entry.startMinutes) / 60) * HOUR_HEIGHT;
  const blockHeight = Math.max(MIN_BLOCK_HEIGHT, rawHeight - BLOCK_GAP);
  const inset = entry.inset * RAIL_STEP;
  const gapLeft = inset === 0 && !isRail ? columnGap : 0;
  // A rail's header stays flush with its line: stacked over another event it would step right and leave the line behind.
  const stackShift = isRail ? 0 : placement.depth * (narrow ? NARROW_CASCADE_STEP : CASCADE_STEP);
  // A title a later entry would cover starts lower down, under that entry.
  const titleTop = placement.split ? 0 : (placement.titleFrom / 60) * HOUR_HEIGHT;
  const roomyLines = !isRail && rawHeight - titleTop > MIN_BLOCK_HEIGHT * 2 ? 3 : 1;
  const blockWidth = placement.split && columnWidth > 0
    ? laneBox(entry, columnWidth - gapLeft - columnGap, RAIL_STEP).width
    : columnWidth > 0 ? columnWidth - inset - gapLeft - columnGap - stackShift : Infinity;
  // A short event with free time under it lets a long title run on into an outlined
  // tail below the block. Only when nothing else shares its column.
  const tailLimit = entry.kind !== 'task' && !isRail && !entry.instant && entry.calendarCount === 1
    && roomyLines === 1 && titleTop === 0 && Number.isFinite(blockWidth)
    ? tailLimitMinutes(entries, entryIndex, dayLengthMinutes(column.dayStart))
    : null;
  const tailRoom = tailLimit === null
    ? 0
    : ((tailLimit - entry.labelMinutes) / 60) * HOUR_HEIGHT - BLOCK_GAP - blockHeight;
  return { rawHeight, blockHeight, inset, gapLeft, stackShift, titleTop, roomyLines, blockWidth, tailRoom };
}

/** The titles on these days that may need a tail, and the width each is drawn at. */
function tailTitles(columns: readonly MultiDayColumn[], columnWidth: number, narrow: boolean): MeasuredTitle[] {
  return columns.flatMap(column => {
    const cascade = cascadeEntries(column.timeline.entries);
    return column.timeline.entries.flatMap((entry, i) => {
      const { tailRoom, blockWidth } = blockShape(column, i, cascade[i], columnWidth, narrow);
      return tailRoom >= MIN_TAIL_HEIGHT ? [{ title: entry.title, width: blockWidth - 2 * paddingFor(narrow) }] : [];
    });
  });
}

/** Measures the titles of pages not drawn yet, so each arrives with its tails (`TitleLineMeasurer`). */
export function MultiDayTitles({ pages, narrow }: { pages: readonly (readonly MultiDayColumn[])[]; narrow: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (lastColumnsWidth === 0) return null;
  const titles = pages.flatMap(columns => tailTitles(columns, lastColumnsWidth / columns.length, narrow));
  return <TitleLineMeasurer titles={titles} style={[styles.blockTitle, narrow && styles.blockTitleNarrow]} name={titleStyleName(narrow)} />;
}

interface Props {
  columns: readonly MultiDayColumn[];
  use24Hour: boolean;
  /** Minutes into today now, drawn on today's column. Null on a page without today. */
  nowMinutes: number | null;
  onPressEvent: (dayKey: string, eventId: string) => void;
  onPressTask: (taskId: string) => void;
  /** A task's checkbox tapped: check it off, or do what its own row's box would. */
  onToggleTask: (taskId: string) => void;
  /** An empty stretch of a column tapped, with the minute it snaps to and the touch's page position. */
  onPressSlot?: (dayKey: string, minutes: number, pageX: number, pageY: number) => void;
  /**
   * A tinted block for the slot a menu is open on, so the tap's landing spot
   * stays visible under the popover. Minutes count from that day's start.
   */
  placeholder?: { dayKey: string; minutes: number } | null;
  /** A long-press on an event that can't be dragged; the screen says why, if there is a reason. */
  onHoldLockedEvent?: (dayKey: string, eventId: string) => void;
  /** A long-press on an empty stretch of a column, dragged down to where it should end: a new event. */
  onCreateRange?: (dayKey: string, startMinutes: number, endMinutes: number) => void;
  /**
   * An event's block moved (to the same day or another of the columns), or
   * stretched by its grip. Minutes count from the start of `toDayKey`.
   */
  onRescheduleEvent?: (eventId: string, fromDayKey: string, toDayKey: string, startMinutes: number, endMinutes: number) => void;
  /** True while a drag holds the finger, for the screen to switch its scroll off (as in DayTimeline). */
  onDragStateChange?: (dragging: boolean) => void;
  /**
   * The week view: overlaps cascade with a smaller offset (`NARROW_CASCADE_STEP`),
   * and blocks drop their location line.
   */
  narrow?: boolean;
}

/**
 * A few days side by side against one clock: the phone-sized week. The same
 * layout `buildDayTimeline` gives the Day view, one column per day, sharing an
 * hour gutter and a span wide enough for all of them, with what has no time
 * (all-day events, untimed tasks) above the axis rather than on it.
 *
 * Dragging works as in the Day view (hold an empty stretch to make an event,
 * hold a block to move it, hold its grip to stretch it), plus sideways: a
 * block moved across a column boundary lands on that day at the same clock
 * position. The drag snaps to whole columns, so a narrow one is still easy to
 * aim at.
 *
 * Memoized, because three pages of it are mounted at once (`PagerTrack`) and a
 * turn of the page changes only one of them. That holds while the screen hands
 * every page the same props it will have once it is the one showing.
 */
export const MultiDayTimeline = React.memo(forwardRef<TimelineFabHandle, Props>(function MultiDayTimeline({
  columns, use24Hour, nowMinutes, onPressEvent, onPressTask, onToggleTask, onPressSlot,
  placeholder = null, onHoldLockedEvent, onCreateRange, onRescheduleEvent, onDragStateChange, narrow = false,
}: Props, handleRef) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);


  // ==== dragging: making, moving and stretching events ====
  // DayTimeline's shape (lifted by a long-press, then followed by a responder
  // on the axis that claims the touch on its first move), with the finger's
  // sideways travel read as whole columns for a move.
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  // Where the finger was when the responder took the touch, null until then.
  const grantRef = useRef<{ x: number; y: number } | null>(null);
  const columnWidthRef = useRef(0);
  // The columns' whole width, measured. One column's share is worked out from
  // it each render: onLayout doesn't fire when Week becomes 3 Day (the box is
  // the same size), so a width divided by the old column count would stay
  // 3/7 as wide as it should be.
  const [columnsWidth, setColumnsWidth] = useState(lastColumnsWidth);
  // How many lines each short event's title wraps to at its block's width (see `EventTail`).
  const { linesOf, note: noteLines } = useTitleLines(titleStyleName(narrow));
  // One column's width as a number, for placing a block past a column's rails in
  // points (a lane's percentage can't take a fixed inset off first).
  const columnWidth = columns.length > 0 ? columnsWidth / columns.length : 0;
  columnWidthRef.current = columnWidth;
  const columnCountRef = useRef(columns.length);
  columnCountRef.current = columns.length;
  const columnKeysRef = useRef(columns.map(c => c.key));
  columnKeysRef.current = columns.map(c => c.key);
  const columnStartsRef = useRef(columns.map(c => c.dayStart));
  columnStartsRef.current = columns.map(c => c.dayStart);
  const callbacks = useRef({ onCreateRange, onRescheduleEvent, onDragStateChange });
  callbacks.current = { onCreateRange, onRescheduleEvent, onDragStateChange };

  const beginDrag = (kind: TimelineDragKind, eventId: string | null, index: number, origin: { start: number; end: number }) => {
    if (dragRef.current) return;
    const state: DragState = { kind, eventId, fromIndex: index, toIndex: index, origin, range: origin };
    dragRef.current = state;
    grantRef.current = null;
    setDrag(state);
    haptics.impactMedium();
    callbacks.current.onDragStateChange?.(true);
  };

  /** Lands the drag or drops it; reachable from the raw touch too, as in DayTimeline. */
  const endDrag = (commit: boolean) => {
    const state = dragRef.current;
    if (!state) return;
    dragRef.current = null;
    grantRef.current = null;
    setDrag(null);
    callbacks.current.onDragStateChange?.(false);
    if (!commit) return;
    const keys = columnKeysRef.current;
    const fromKey = keys[state.fromIndex];
    const toKey = keys[state.toIndex];
    if (!fromKey || !toKey) return;
    const { range, origin } = state;
    if (state.kind === 'create') {
      callbacks.current.onCreateRange?.(fromKey, range.start, range.end);
    } else if (state.eventId && (
      range.start !== origin.start || range.end !== origin.end || state.toIndex !== state.fromIndex
    )) {
      haptics.success();
      callbacks.current.onRescheduleEvent?.(state.eventId, fromKey, toKey, range.start, range.end);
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
      onPanResponderGrant: e => { grantRef.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }; },
      onPanResponderMove: e => {
        const state = dragRef.current;
        const grant = grantRef.current;
        if (!state || !grant) return;
        const delta = ((e.nativeEvent.pageY - grant.y) / HOUR_HEIGHT) * 60;
        const toIndex = state.kind === 'move'
          ? draggedColumn(state.fromIndex, e.nativeEvent.pageX - grant.x, columnWidthRef.current, columnCountRef.current)
          : state.fromIndex;
        // Stopped at the end of the day it is over, which is an hour short or long on a clock-change day.
        const overStart = columnStartsRef.current[toIndex];
        const range = draggedRange(state.kind, state.origin, delta, undefined, overStart ? dayLengthMinutes(overStart) : undefined);
        if (range.start === state.range.start && range.end === state.range.end && toIndex === state.toIndex) return;
        // A tick per quarter hour or day crossed, so the snap can be felt.
        haptics.tap();
        const next = { ...state, range, toIndex };
        dragRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => endDragRef.current(true),
      onPanResponderTerminate: () => endDragRef.current(false),
    }),
  ).current;
  const onAxisTouchEnd = () => {
    if (dragRef.current && grantRef.current === null) endDragRef.current(true);
  };
  const onAxisTouchCancel = () => {
    if (dragRef.current && grantRef.current === null) endDragRef.current(false);
  };

  const firstMinute = Math.min(...columns.map(c => c.timeline.firstMinute));
  const lastMinute = Math.max(...columns.map(c => c.timeline.lastMinute));
  const spanMinutes = Math.max(60, lastMinute - firstMinute);
  const axisHeight = (spanMinutes / 60) * HOUR_HEIGHT;
  const offsetFor = (minutes: number) => ((minutes - firstMinute) / 60) * HOUR_HEIGHT;
  const columnKeys = useMemo(() => columns.map(c => c.key), [columns]);
  // ==== the add button's drag: aiming it at a day and time ====
  // The screen's add button, pulled onto the grid (`useCalendarFabDrag`), asks
  // which slot it is over. The answer is drawn here, as the same tinted block
  // a tap's menu leaves, plus a tint down the column.
  const { gridRef: columnsRef, aim: fabAim } = useTimelineFabAim({
    handleRef,
    columnKeys,
    firstMinute,
    lastMinute,
    hourHeight: HOUR_HEIGHT,
  });
  // The add button's aim wins over a tap's menu: they can't both be live.
  const aimedColumn = fabAim ? columns[fabAim.index] : undefined;
  const shownPlaceholder = fabAim && aimedColumn ? { dayKey: aimedColumn.key, minutes: fabAim.minutes } : placeholder;
  const origin = columns[0]?.dayStart ?? new Date();

  const hourMarks: { minutes: number; label: string }[] = [];
  for (let m = firstMinute; m <= lastMinute; m += 60) {
    const at = new Date(origin.getTime() + m * 60000);
    const label = !narrow ? format(at, use24Hour ? 'HH:mm' : 'h a')
      : use24Hour ? format(at, 'HH') : `${format(at, 'h')}${format(at, 'a').charAt(0).toLowerCase()}`;
    hourMarks.push({ minutes: m, label });
  }

  // A rail's header takes a stronger tint (30%), so it reads as the head of its line.
  const tintFor = (color: string | undefined, alpha = '33'): string | null =>
    color && /^#[0-9a-fA-F]{6}$/.test(color) ? flattenOverlay(`${color}${alpha}`, colors.bg) : null;

  return (
    <View>
      <View
        style={[styles.axis, narrow && styles.edgeless, { height: axisHeight }]}
        {...responder.panHandlers}
        onTouchEnd={onAxisTouchEnd}
        onTouchCancel={onAxisTouchCancel}
      >
        {hourMarks.map(mark => (
          <View key={mark.minutes} pointerEvents="none" style={[styles.hourRow, { top: offsetFor(mark.minutes) }]}>
            <Text style={[styles.hourLabel, narrow && styles.hourLabelNarrow]} numberOfLines={1} adjustsFontSizeToFit={narrow}>{mark.label}</Text>
            <View style={styles.hourRule} />
          </View>
        ))}
        <View
          ref={columnsRef}
          style={[styles.columns, narrow && { left: NARROW_GUTTER_WIDTH }]}
          pointerEvents="box-none"
          onLayout={e => {
            lastColumnsWidth = e.nativeEvent.layout.width;
            setColumnsWidth(lastColumnsWidth);
          }}
        >
          {columns.map((column, index) => {
            // Every column's minutes count from its own day's start, which is
            // the same clock time each day (the reset time), so one axis
            // serves them all.
            const at = offsetFor;
            const cascade = cascadeEntries(column.timeline.entries);
            return (
              <View key={column.key} style={[styles.column, index > 0 && styles.columnDivided, fabAim?.index === index && styles.columnAimed]}>
                {(onPressSlot || onCreateRange) && (
                  <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={onPressSlot ? e => onPressSlot(
                      column.key,
                      slotMinutesAt(e.nativeEvent.locationY, firstMinute, lastMinute, HOUR_HEIGHT),
                      e.nativeEvent.pageX,
                      e.nativeEvent.pageY,
                    ) : undefined}
                    onLongPress={onCreateRange ? e => {
                      const start = slotMinutesAt(e.nativeEvent.locationY, firstMinute, lastMinute, HOUR_HEIGHT);
                      beginDrag('create', null, index, { start, end: Math.min(dayLengthMinutes(column.dayStart), start + PLACEHOLDER_MINUTES) });
                    } : undefined}
                    delayLongPress={interaction.delayLongPress}
                    accessibilityRole="button"
                    accessibilityLabel={`Add a task or event on ${format(column.date, 'EEEE')}`}
                    accessibilityHint={onCreateRange
                      ? 'Tap a time to add something there, or touch and hold, then drag down, to make an event that long.'
                      : undefined}
                  />
                )}
                {/* A long entry's line down the column's left edge, under its
                    header. Not a touch target: too thin to aim at, and the
                    header is one. */}
                {column.timeline.entries.map(entry => {
                  if (entry.rail === null) return null;
                  // From a one-line header's foot, so header and line are one shape. A taller
                  // header is opaque and drawn over the line, so its height is never waited for.
                  const lineTop = at(entry.labelMinutes) + RAIL_HEADER_HEIGHT;
                  if (at(entry.endMinutes) <= lineTop) return null;
                  const color = entry.kind === 'event' && entry.eventId ? column.eventColors.get(entry.eventId) : undefined;
                  const base = color ?? (entry.kind === 'task' ? colors.accent : colors.textSecondary);
                  return (
                    <View
                      key={`rail:${entry.key}`}
                      pointerEvents="none"
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                      style={[
                        styles.railLine,
                        { backgroundColor: tintFor(base, RAIL_ALPHA) ?? base },
                        { left: entry.rail * RAIL_STEP, top: lineTop, height: at(entry.endMinutes) - lineTop },
                      ]}
                    />
                  );
                })}
                {column.timeline.entries.map((entry, entryIndex) => {
                  const isTask = entry.kind === 'task';
                  const isRail = entry.rail !== null;
                  const color = !isTask && entry.eventId ? column.eventColors.get(entry.eventId) : undefined;
                  const railBase = color ?? (isTask ? colors.accent : colors.textSecondary);
                  const tint = tintFor(color, isRail ? '4D' : '33');
                  const placement = cascade[entryIndex];
                  const shape = blockShape(column, entryIndex, placement, columnWidth, narrow);
                  const { rawHeight, blockHeight, inset, gapLeft, stackShift, titleTop, roomyLines, blockWidth } = shape;
                  const timeLabel = formatTimeOfDay(new Date(column.dayStart.getTime() + entry.startMinutes * 60000), use24Hour);
                  // A block standing for several copies can't be moved: the others would stay behind.
                  const movable = !isTask && !entry.instant && !!entry.eventId && !!onRescheduleEvent
                    && entry.calendarCount === 1
                    && column.movable.has(entry.eventId);
                  const beingDragged = drag !== null && drag.eventId !== null
                    && drag.eventId === entry.eventId && drag.fromIndex === index;
                  const span = { start: entry.startMinutes, end: entry.endMinutes };
                  // Whatever starts on top of this block leaves it only the time before that.
                  const fitLines = (cap: number) => placement.split || placement.visibleMinutes === null
                    ? cap
                    : Math.max(1, Math.min(
                      cap,
                      Math.floor(((placement.visibleMinutes / 60) * HOUR_HEIGHT - TITLE_PADDING) / TITLE_LINE_HEIGHT),
                    ));
                  // A rail's header grows to the lines its title needs, as far as the next entry
                  // in the column (`railHeaderRoomMinutes`), so it never lands on another event.
                  const railRoom = isRail
                    ? (railHeaderRoomMinutes(column.timeline.entries, entry) / 60) * HOUR_HEIGHT - BLOCK_GAP
                    : 0;
                  const railLines = Math.max(1, Math.floor((railRoom - TITLE_PADDING) / TITLE_LINE_HEIGHT));
                  const multiLine = isRail ? railLines > 1 : roomyLines > 1;
                  const baseTitleLines = isRail ? railLines : fitLines(roomyLines);
                  const blockFoot = at(entry.labelMinutes) + blockHeight;
                  const tailRoom = beingDragged ? 0 : shape.tailRoom;
                  const titleWidth = blockWidth - 2 * paddingFor(narrow);
                  const measuredLines = tailRoom >= MIN_TAIL_HEIGHT ? linesOf(entry.title, titleWidth) : undefined;
                  const tail = measuredLines === undefined ? 0 : tailHeightFor({
                    lines: measuredLines, blockHeight, room: tailRoom, lineHeight: TITLE_LINE_HEIGHT, padding: TITLE_PADDING,
                  });
                  const titleLines = tail > 0
                    ? Math.max(1, Math.min(measuredLines ?? 1, Math.floor((blockHeight + tail - TITLE_PADDING) / TITLE_LINE_HEIGHT)))
                    : baseTitleLines;
                  // The address takes the lines below the title, as many as the block has to spare.
                  // The title keeps two lines for itself so a long one isn't cut to make room.
                  // The full "N calendars" pill takes a row of its own at the foot, so the address can't run under it.
                  const badgeLayout = entry.calendarCount > 1 && !isRail
                    ? mergedBadgeLabel(entry.calendarCount, blockHeight, blockWidth).layout
                    : 'none';
                  const badgeRow = badgeLayout === 'row' ? MERGED_BADGE_ROW_HEIGHT : 0;
                  const totalLines = isRail ? 1 : fitLines(Math.floor((rawHeight - titleTop - badgeRow - TITLE_PADDING) / TITLE_LINE_HEIGHT));
                  // Not in the week view: at a seventh of the width the block is for its title.
                  const locationLines = !narrow && entry.location !== null && totalLines >= 2
                    ? Math.min(MAX_LOCATION_LINES, totalLines - Math.min(titleLines, 2))
                    : 0;
                  // A task's box needs a measured column and room beside the title.
                  const showBox = isTask && !!entry.taskId && Number.isFinite(blockWidth) && taskBoxFits(blockWidth);
                  const titleBlock = (
                    <>
                      <Text
                        ellipsizeMode={narrow ? 'clip' : 'tail'}
                        style={[
                          styles.blockTitle,
                          narrow && styles.blockTitleNarrow,
                          isTask && entry.done && styles.blockTitleDone,
                          badgeLayout === 'corner' && { paddingRight: MERGED_BADGE_COMPACT_GUTTER },
                        ]}
                        numberOfLines={locationLines > 0 ? Math.min(titleLines, 2) : titleLines}
                      >
                        {entry.title}
                      </Text>
                      {locationLines > 0 && (
                        <Text style={styles.blockLocation} numberOfLines={locationLines}>
                          {entry.location}
                        </Text>
                      )}
                    </>
                  );
                  const onPressBlock = () => {
                    if (isTask && entry.taskId) onPressTask(entry.taskId);
                    else if (entry.eventId) onPressEvent(column.key, entry.eventId);
                  };
                  const block = (
                    <TouchableOpacity
                      key={entry.key}
                      style={[
                        styles.block,
                        narrow && styles.blockNarrow,
                        // The title runs past the foot of the block into the tail under it.
                        tail > 0 && styles.blockTailed,
                        isTask ? [styles.blockTask, entry.done && styles.blockTaskDone, roomyLines > 1 && styles.blockTaskRoomy, showBox && styles.blockTaskBoxed] : styles.blockEvent,
                        tint !== null && { backgroundColor: tint },
                        isRail && [styles.railHeader, !isTask && { borderLeftColor: tintFor(railBase, RAIL_ALPHA) ?? railBase }],
                        {
                          top: at(entry.labelMinutes),
                          ...(isRail
                            ? { minHeight: blockHeight, maxHeight: Math.max(blockHeight, railRoom) }
                            : { height: blockHeight }),
                          ...(placement.split
                            ? columnWidth > 0
                              ? (() => {
                                const box = laneBox(entry, columnWidth - gapLeft - columnGapFor(narrow), RAIL_STEP);
                                return { left: box.left + gapLeft, width: box.width };
                              })()
                              : { left: `${100 * entry.laneLeft}%` as const, width: `${100 * entry.laneWidth}%` as const }
                            : { left: inset + gapLeft + stackShift, right: columnGapFor(narrow), zIndex: placement.order }),
                        },
                        // A task's outline already sets it apart from what it covers.
                        placement.overlays && !placement.split && !isTask && styles.blockOverlay,
                        beingDragged && styles.blockLifted,
                      ]}
                      activeOpacity={interaction.activeOpacity}
                      onPress={onPressBlock}
                      onLongPress={movable
                        ? () => beginDrag('move', entry.eventId, index, span)
                        : !isTask && !entry.instant && entry.eventId && onHoldLockedEvent
                          ? () => onHoldLockedEvent(column.key, entry.eventId!)
                          : undefined}
                      delayLongPress={interaction.delayLongPress}
                      accessibilityRole="button"
                      accessibilityLabel={`${entry.title}, ${timeLabel}${isRail
                        ? ` to ${formatTimeOfDay(new Date(column.dayStart.getTime() + entry.endMinutes * 60000), use24Hour)}`
                        : ''}${isTask ? (entry.done ? ', task, done' : ', task') : ''}${entry.calendarCount > 1 ? `, on ${entry.calendarCount} calendars` : ''}`}
                      accessibilityHint={movable ? 'Touch and hold, then drag, to move it to another time or day.' : undefined}
                    >
                      {tailRoom >= MIN_TAIL_HEIGHT && measuredLines === undefined && (
                        // Off screen and at the block's width, so its line count is the title's without a tail.
                        <Text
                          pointerEvents="none"
                          accessibilityElementsHidden
                          importantForAccessibility="no"
                          style={[styles.blockTitle, narrow && styles.blockTitleNarrow, styles.titleMeasure, narrow && styles.titleMeasureNarrow]}
                          onTextLayout={e => noteLines(entry.title, titleWidth, e.nativeEvent.lines.length)}
                        >
                          {entry.title}
                        </Text>
                      )}
                      {/* With a tail the title gets a height of its own: measured inside the block's, iOS cuts it to the lines that fit and the tail stays empty. */}
                      <View style={titleTop > 0 ? { marginTop: titleTop } : tail > 0 ? { height: titleLines * TITLE_LINE_HEIGHT } : undefined}>
                      {showBox ? (
                        // The box sits on the title's first line: centred on the
                        // one line of a short block, and level with the first of
                        // several in a tall one.
                        <View style={[styles.blockRow, !multiLine && styles.blockRowCentered]}>
                          <TimelineTaskBox
                            done={entry.done}
                            size={TASK_BOX}
                            title={entry.title}
                            onToggle={() => onToggleTask(entry.taskId!)}
                            style={multiLine ? styles.blockBoxFirstLine : undefined}
                          />
                          <View style={styles.blockRowText}>{titleBlock}</View>
                        </View>
                      ) : titleBlock}
                      </View>
                      {entry.calendarCount > 1 && !isRail && (
                        <MergedCalendarsBadge calendarCount={entry.calendarCount} blockHeight={blockHeight} blockWidth={blockWidth} />
                      )}
                      {/* The grip at the foot (undrawn), its own press target so a hold
                          on it stretches rather than moves. */}
                      {movable && !isRail && blockHeight >= MIN_GRIP_BLOCK_HEIGHT && (
                        <Pressable
                          style={styles.gripArea}
                          onLongPress={() => beginDrag('resize', entry.eventId, index, span)}
                          delayLongPress={interaction.delayLongPress}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`Change when ${entry.title} ends`}
                          accessibilityHint="Touch and hold, then drag."
                        />
                      )}
                    </TouchableOpacity>
                  );
                  return tail > 0 ? (
                    <React.Fragment key={entry.key}>
                      <EventTail
                        color={color ?? colors.textSecondary}
                        top={blockFoot}
                        left={inset + gapLeft}
                        right={columnGapFor(narrow)}
                        height={tail}
                        onPress={onPressBlock}
                      />
                      {block}
                    </React.Fragment>
                  ) : block;
                })}
                {shownPlaceholder !== null && shownPlaceholder.dayKey === column.key
                  && shownPlaceholder.minutes >= firstMinute && shownPlaceholder.minutes < lastMinute && (
                  <View
                    pointerEvents="none"
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                    style={[
                      styles.placeholder,
                      {
                        top: at(shownPlaceholder.minutes),
                        left: railInsetFor(column.timeline.entries, shownPlaceholder.minutes, shownPlaceholder.minutes + PLACEHOLDER_MINUTES) * RAIL_STEP,
                        height: Math.max(
                          MIN_BLOCK_HEIGHT,
                          (Math.min(PLACEHOLDER_MINUTES, lastMinute - shownPlaceholder.minutes) / 60) * HOUR_HEIGHT - BLOCK_GAP,
                        ),
                      },
                    ]}
                  >
                    <Text style={styles.placeholderTime} numberOfLines={1}>
                      {formatTimeOfDay(new Date(column.dayStart.getTime() + shownPlaceholder.minutes * 60000), use24Hour)}
                    </Text>
                  </View>
                )}
                {/* The block being made, moved or stretched, in the column it
                    would land in now, with its times. */}
                {drag !== null && drag.toIndex === index && (() => {
                  const draggedColor = drag.eventId ? columns[drag.fromIndex]?.eventColors.get(drag.eventId) : undefined;
                  const draggedTint = tintFor(draggedColor);
                  // No gap taken off: the block being placed fills its slot exactly, so its edges can be lined up with the grid.
                  const height = Math.max(MIN_BLOCK_HEIGHT, ((drag.range.end - drag.range.start) / 60) * HOUR_HEIGHT);
                  const clock = (minutes: number) =>
                    formatTimeOfDay(new Date(column.dayStart.getTime() + minutes * 60000), use24Hour);
                  return (
                    <View
                      pointerEvents="none"
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                      style={[
                        drag.kind === 'create' ? styles.placeholder : [styles.block, styles.blockEvent, styles.ghost],
                        drag.kind !== 'create' && draggedTint !== null && { backgroundColor: draggedTint },
                        { top: at(drag.range.start), height },
                        styles.dragSquare,
                        { left: railInsetFor(column.timeline.entries.filter(e => e.eventId === null || e.eventId !== drag.eventId), drag.range.start, drag.range.end) * RAIL_STEP },
                      ]}
                    >
                      <Text style={drag.kind === 'create' ? styles.placeholderTime : styles.ghostTime} numberOfLines={2}>
                        {clock(drag.range.start)} – {clock(drag.range.end)}
                      </Text>
                    </View>
                  );
                })()}
                {column.isToday && nowMinutes !== null && nowMinutes >= firstMinute && nowMinutes <= lastMinute && (
                  <View
                    pointerEvents="none"
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                    style={[styles.nowLine, { top: at(nowMinutes) }]}
                  >
                    <View style={styles.nowDot} />
                    <View style={styles.nowRule} />
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}));

interface HeaderProps {
  columns: readonly MultiDayColumn[];
  /**
   * The most rows the all-day events get: `FOLDED_ALL_DAY_SLOTS`, more once
   * unfolded, 0 when no calendar is read. The screen holds it, so it stays
   * through paging.
   */
  allDaySlots: number;
  onChangeAllDaySlots: (slots: number) => void;
  onPressDay: (dayKey: string) => void;
  onPressAllDay: (dayKey: string, event: BusyEvent) => void;
  onPressUntimed: (dayKey: string) => void;
  /** Seven columns (the Week view): the day names stack and the captions shrink to bare counts. */
  narrow?: boolean;
}

/**
 * The 3 Day and Week views' header: the days' names, the all-day bars and the untimed
 * counts. It is its own component so the screen can draw it above the scrolling
 * timeline and keep it in view, as Google Calendar does.
 *
 * It is only as tall as its own days need (`headerRowCount`, which the screen reads to animate a
 * turn that changes it). Count a new kind of row there too.
 */
export const MultiDayHeader = React.memo(function MultiDayHeader({
  columns, allDaySlots, onChangeAllDaySlots, onPressDay, onPressAllDay, onPressUntimed, narrow = false,
}: HeaderProps) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { rows: allDayRows, hidden, needed } = useMemo(
    () => fitAllDay(columns.map(c => c.timeline.allDay), allDaySlots),
    [columns, allDaySlots],
  );
  // With more all-day events than rows, the last row says how many each day has left out.
  const hiddenCount = hidden.reduce((n, day) => n + day, 0);
  const barSlots = hiddenCount > 0 ? allDaySlots - 1 : allDayRows.length;
  const unfolded = allDaySlots > FOLDED_ALL_DAY_SLOTS && needed > FOLDED_ALL_DAY_SLOTS;
  const changeSlots = (slots: number) => { haptics.tap(); animateLayout(); onChangeAllDaySlots(slots); };
  // An empty slot keeps a row's height without drawing anything.
  const gutterStyle = [styles.gutter, narrow && { width: NARROW_GUTTER_WIDTH }];
  const edge = narrow && styles.edgeless;
  const ghostChip = (withIcon: boolean) => (
    <View style={[styles.untimedChip, withIcon && narrow && styles.untimedPlain, styles.spacer]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {withIcon && narrow ? (
        <View style={styles.untimedNarrow}>
          <Ionicons name="checkbox-outline" size={UNTIMED_ICON} color={colors.accentText} />
          <Text style={styles.untimedText} numberOfLines={1}>0</Text>
        </View>
      ) : (
        <Text style={withIcon ? styles.untimedText : styles.hiddenText} numberOfLines={1}>0</Text>
      )}
    </View>
  );

  // Seven across it sits right under the dates, with no chip behind it, as part
  // of each day's heading; in 3 Day it is the last row above the hours.
  const untimedRow = columns.some(column => column.untimed > 0) && (
        <View style={[styles.offAxisRow, edge]}>
          <View style={gutterStyle} />
          {columns.map(column => {
            return (
              <View key={column.key} style={styles.offAxisCell}>
                {column.untimed > 0 ? (
                  <HoverTouchable
                    style={[styles.untimedChip, narrow && styles.untimedPlain]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => onPressUntimed(column.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${column.untimed} ${column.untimed === 1 ? 'task' : 'tasks'} without a time on ${format(column.date, 'EEEE')}`}
                  >
                    {narrow ? (
                      <View style={styles.untimedNarrow}>
                        <Ionicons name="checkbox-outline" size={UNTIMED_ICON} color={colors.accentText} />
                        <Text style={styles.untimedText} numberOfLines={1}>{column.untimed}</Text>
                      </View>
                    ) : (
                      <Text style={styles.untimedText} numberOfLines={1}>
                        {`${column.untimed} ${column.untimed === 1 ? 'task' : 'tasks'} ›`}
                      </Text>
                    )}
                  </HoverTouchable>
                ) : ghostChip(true)}
              </View>
            );
          })}
        </View>
  );

  // A rail's header takes a stronger tint (30%), so it reads as the head of its line.
  const tintFor = (color: string | undefined, alpha = '33'): string | null =>
    color && /^#[0-9a-fA-F]{6}$/.test(color) ? flattenOverlay(`${color}${alpha}`, colors.bg) : null;

  return (
    <View style={styles.header}>
      {/* The days' names, each a way into that day on its own. */}
      <View style={[styles.headerRow, edge]}>
        <View style={gutterStyle} />
        {columns.map(column => (
          <TouchableOpacity
            key={column.key}
            style={[styles.headerCell, narrow && styles.headerCellNarrow]}
            activeOpacity={interaction.activeOpacity}
            onPress={() => onPressDay(column.key)}
            hitSlop={{ top: spacing.xsm, bottom: spacing.xsm }}
            accessibilityRole="button"
            accessibilityLabel={`${format(column.date, 'EEEE, MMMM d')}. Opens the day.`}
          >
            <Text maxFontSizeMultiplier={textScale.badge} style={[styles.weekday, column.isToday && styles.weekdayToday]}>
              {format(column.date, 'EEE')}
            </Text>
            <View style={[styles.dateCircle, column.isToday && styles.dateCircleToday]}>
              <Text maxFontSizeMultiplier={textScale.badge} style={[styles.dateText, column.isToday && styles.dateTextToday]}>
                {column.date.getDate()}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      {/* What has no time: all-day events, one bar across the days it covers,
          then the count of untimed tasks under each day. */}
      <View style={styles.offAxis}>
        {narrow && untimedRow}
        {Array.from({ length: barSlots }, (_, rowIndex) => {
          const row = allDayRows[rowIndex] ?? [];
          const segments: React.ReactNode[] = [];
          let cursor = 0;
          for (const bar of row) {
            if (bar.startColumn > cursor) {
              segments.push(<View key={`gap-${cursor}`} style={{ flex: bar.startColumn - cursor }} />);
            }
            const day = columns[bar.startColumn];
            const color = day.eventColors.get(bar.event.id);
            segments.push(
              <View key={`${bar.event.id}:${bar.event.start}:${bar.startColumn}`} style={{ flex: bar.span }}>
                <HoverTouchable
                  style={[styles.allDayChip, narrow && styles.allDayChipNarrow, { backgroundColor: tintFor(color) ?? flattenOverlay(colors.accentSubtle, colors.bg) }]}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => onPressAllDay(day.key, bar.event)}
                  accessibilityRole="button"
                  accessibilityLabel={`${bar.event.title || 'Event'}, all day${bar.span > 1 ? `, ${bar.span} days` : ''}`}
                >
                  <Text style={styles.allDayText} numberOfLines={1} ellipsizeMode={narrow ? 'clip' : 'tail'}>{bar.event.title || 'Event'}</Text>
                </HoverTouchable>
              </View>,
            );
            cursor = bar.startColumn + bar.span;
          }
          // The days after the last bar. Without this spacer the bar's own flex
          // is all that's left to share, so it stretches to the end of the row.
          if (cursor < columns.length) {
            segments.push(
              <View key="tail" style={{ flex: columns.length - cursor }} />,
            );
          }
          return (
            <View key={rowIndex} style={[styles.offAxisRow, edge]}>
              {/* The toggle sits in the gutter so the bars stay lined up with their days. */}
              <View style={gutterStyle}>
                {rowIndex === 0 && (unfolded || hiddenCount > 0) && (
                  <HoverTouchable
                    style={styles.moreToggle}
                    activeOpacity={interaction.activeOpacity}
                    hitSlop={{ top: spacing.xsm, bottom: spacing.xsm }}
                    onPress={() => changeSlots(unfolded ? FOLDED_ALL_DAY_SLOTS : needed)}
                    accessibilityRole="button"
                    accessibilityLabel={unfolded ? 'Show fewer all-day events' : 'Show all the all-day events'}
                  >
                    <Ionicons name={unfolded ? 'chevron-up' : 'chevron-down'} size={MORE_CHEVRON} color={colors.textSecondary} />
                  </HoverTouchable>
                )}
              </View>
              <View style={styles.allDayTrack}>{segments}</View>
            </View>
          );
        })}
        {/* Each day says how many of its own are left out, so the day they're on
            shows at a glance. */}
        {hiddenCount > 0 && (
          <View style={[styles.offAxisRow, edge]}>
            <View style={gutterStyle} />
            {columns.map((column, index) => (
              <View key={column.key} style={styles.offAxisCell}>
                {hidden[index] > 0 ? (
                  <HoverTouchable
                    style={styles.untimedChip}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => changeSlots(needed)}
                    accessibilityRole="button"
                    accessibilityLabel={`${hidden[index]} more all-day ${hidden[index] === 1 ? 'event' : 'events'} on ${format(column.date, 'EEEE')}. Shows them all.`}
                  >
                    <Text style={styles.hiddenText} numberOfLines={1}>
                      {narrow ? `+${hidden[index]}` : `+${hidden[index]} more`}
                    </Text>
                  </HoverTouchable>
                ) : ghostChip(false)}
              </View>
            ))}
          </View>
        )}
        {!narrow && untimedRow}
      </View>
    </View>
  );
});


const makeStyles = (colors: Colors) => StyleSheet.create({
  // Opaque, so the timeline scrolls out of sight behind it.
  header: {
    backgroundColor: colors.bg,
    paddingBottom: spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    paddingHorizontal: EDGE_INSET,
    marginBottom: spacing.xs,
  },
  gutter: {
    width: GUTTER_WIDTH,
  },
  // The weekday and the date on one line, so the days take one row from the
  // hour grid rather than two.
  headerCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    minHeight: 32,
    justifyContent: 'center',
  },
  // Seven across leaves a column about 50pt wide: the weekday goes over the date.
  headerCellNarrow: {
    flexDirection: 'column',
    gap: 2,
  },
  weekday: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
  },
  weekdayToday: {
    color: colors.accentText,
  },
  dateCircle: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCircleToday: {
    backgroundColor: colors.accentFill,
  },
  dateText: {
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
    color: colors.text,
  },
  dateTextToday: {
    color: colors.onAccent,
  },
  offAxis: {
    gap: 3,
  },
  offAxisRow: {
    flexDirection: 'row',
    paddingHorizontal: EDGE_INSET,
  },
  allDayTrack: {
    flex: 1,
    flexDirection: 'row',
  },
  offAxisCell: {
    flex: 1,
    gap: 3,
    paddingHorizontal: 2,
  },
  allDayChip: {
    marginHorizontal: 2,
    borderRadius: radius.event,
    paddingHorizontal: spacing.xsm,
    paddingVertical: 3,
  },
  allDayChipNarrow: {
    marginHorizontal: 1,
    paddingHorizontal: 3,
  },
  allDayText: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.text,
  },
  // The fold toggle, in the gutter beside the first all-day row: a chevron,
  // since each day's "+N more" under the row carries the counts. It fills the
  // row and never sets its height, or the hours would move by the difference.
  moreToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    alignSelf: 'stretch',
    marginRight: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  // A day's "+N more", in the untimed chip's shape but grey, so it reads as a
  // count of what's folded rather than as a way into the day's tasks.
  hiddenText: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  // Takes a chip's height and draws nothing.
  spacer: {
    opacity: 0,
  },
  untimedChip: {
    borderRadius: radius.event,
    paddingHorizontal: spacing.xsm,
    paddingVertical: 3,
    backgroundColor: colors.bgSecondary,
  },
  untimedPlain: {
    backgroundColor: 'transparent',
    paddingVertical: 0,
  },
  untimedText: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.accentText,
  },
  // A checkbox and the count, centered under its day, when the words don't fit seven across.
  untimedNarrow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  axis: {
    marginHorizontal: EDGE_INSET,
    marginBottom: spacing.md,
  },
  // The week view runs edge to edge (`NARROW_GUTTER_WIDTH`).
  edgeless: {
    marginHorizontal: 0,
    paddingHorizontal: 0,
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
    gap: spacing.xs,
  },
  hourLabel: {
    width: GUTTER_WIDTH - spacing.xs,
    textAlign: 'right',
    fontSize: font.xxs,
    color: colors.textTertiary,
  },
  hourLabelNarrow: {
    width: NARROW_GUTTER_WIDTH - spacing.xs,
  },
  hourRule: {
    flex: 1,
    height: border.hairline,
    backgroundColor: colors.separator,
  },
  // Inset past the gutter, so a lane's percentage is a share of the column alone.
  columns: {
    position: 'absolute',
    left: GUTTER_WIDTH,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
  },
  column: {
    flex: 1,
  },
  // A long entry's line (TimelineEntry.rail), in the color its block's edge would have been.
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
  columnAimed: {
    backgroundColor: colors.accentSubtle,
  },
  columnDivided: {
    borderLeftWidth: border.hairline,
    borderLeftColor: colors.separator,
  },
  block: {
    position: 'absolute',
    borderRadius: radius.event,
    paddingHorizontal: BLOCK_PADDING_X,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  blockNarrow: {
    paddingHorizontal: NARROW_BLOCK_PADDING_X,
  },
  // A block that starts on top of another outlines itself all the way round,
  // in the control-border grey. The page colour used to do this on the top and
  // bottom only, which read as a black strip across a tinted block beneath, and
  // left the sides with no edge at all. The outline takes a point of padding back
  // from each side so a one-line title keeps its room.
  blockOverlay: {
    borderWidth: 1,
    borderColor: colors.controlBorder,
    paddingHorizontal: 2,
    paddingVertical: 1,
  },
  // Opaque, not the translucent tint: a block stacked on another must hide it.
  // An outline on the page colour rather than a tinted fill: a hollow block
  // against the events' solid ones is what tells a task from an event at a
  // glance, and still works when a calendar's own color is a violet. The fill
  // is opaque (the page's) because a block stacked on another must hide it.
  // The padding is what the 1.5pt outline leaves of the one-line block's 18pt.
  blockTask: {
    backgroundColor: colors.bg,
    borderWidth: 1.5,
    borderColor: colors.accent,
    paddingHorizontal: 2,
    paddingVertical: 0,
  },
  blockTaskDone: {
    borderColor: colors.separator,
  },
  // A taller block gives its title room above and below.
  blockTaskRoomy: {
    paddingVertical: 2,
  },
  // Room to the box's left, so it sits clear of the outline.
  blockTaskBoxed: {
    paddingLeft: spacing.xs,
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
    marginTop: (TITLE_LINE_HEIGHT - TASK_BOX) / 2,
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
    left: BLOCK_PADDING_X,
    right: BLOCK_PADDING_X,
    top: 2,
    opacity: 0,
  },
  // A fixed line height, so a title is the TITLE_LINE_HEIGHT the line count
  // above is worked out from, whatever glyphs it holds.
  blockTitle: {
    fontSize: font.xxs,
    lineHeight: TITLE_LINE_HEIGHT,
    fontWeight: fontWeight.semibold,
    color: colors.text,
  },
  blockTitleNarrow: {
    fontWeight: fontWeight.medium,
  },
  titleMeasureNarrow: {
    left: NARROW_BLOCK_PADDING_X,
    right: NARROW_BLOCK_PADDING_X,
  },
  blockLocation: {
    fontSize: font.xxs,
    lineHeight: TITLE_LINE_HEIGHT,
    color: colors.textSecondary,
  },
  // The block a drag has lifted, left in place faded so it's clear what moved.
  blockLifted: {
    opacity: 0.35,
  },
  // Where the dragged block would land: the column's full width, outlined.
  ghost: {
    left: 0,
    right: 0,
    zIndex: 1000,
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  ghostTime: {
    fontSize: font.xxs,
    fontWeight: fontWeight.semibold,
    color: colors.text,
  },
  placeholder: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderRadius: radius.event,
    zIndex: 1000,
    backgroundColor: colors.accentSubtle,
    paddingHorizontal: 4,
    paddingVertical: 2,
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
  // An undrawn touch target along the block's foot: hold it to stretch the block.
  gripArea: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 12,
  },
  nowLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 1000,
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
});
