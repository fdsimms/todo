import React from 'react';
import { ScrollView, StyleSheet, View, type RefreshControlProps, type StyleProp, type ViewStyle } from 'react-native';
import type { PageScrollProps } from '../hooks/usePageScrolls';
import type { TimelineFabHandle } from '../hooks/useTimelineFabAim';
import type { MealPlanEntry } from '../types';
import type { DayExtras } from '../utils/calendarExtras';
import { spacing } from '../theme';
import { untimedLinkFor, UntimedRow } from './CalendarAgenda';
import { CalendarDayExtras } from './CalendarDayExtras';
import { CalendarSettingsLink } from './CalendarSettingsLink';
import { DayBand, DayTimeline } from './DayTimeline';
import { EmptyNote } from './EmptyNote';
import type { MultiDayColumn } from './MultiDayTimeline';

/** One day as the Calendar's clock views draw it: a column of 3 Day and Week, and all of the Day view. */
export interface CalendarDay extends MultiDayColumn {
  /** The day's calendar was read, so an empty list means an empty day. */
  known: boolean;
  /** Not known yet, and the read that will say is still out. */
  pending: boolean;
  /** Only the multi-day read reaches this day. */
  tripOnly: boolean;
  extras: DayExtras | undefined;
}

const NO_MEALS: readonly MealPlanEntry[] = [];

interface Props {
  day: CalendarDay;
  todayKey: string;
  /** Minutes into today now. Null on any other day. */
  nowMinutes: number | null;
  /** Read my calendar is off, which the page says above the hours. */
  calendarOff: boolean;
  /** The read has been out long enough to say so. Until then a day still being read says nothing. */
  slowRead: boolean;
  use24Hour: boolean;
  scroll: PageScrollProps;
  scrollEnabled: boolean;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentStyle: StyleProp<ViewStyle>;
  /** Which page of the strip this is, handed back with where its hours start. */
  place: number;
  onHoursLayout: (place: number, top: number) => void;
  timelineRef: (handle: TimelineFabHandle | null) => void;
  placeholderMinutes: number | null;
  onPressTask: (taskId: string) => void;
  onToggleTask: (taskId: string) => void;
  onPressEvent: (dayKey: string, eventId: string) => void;
  onPressSlot: (dayKey: string, minutes: number, pageX: number, pageY: number) => void;
  onHoldLockedEvent: (dayKey: string, eventId: string) => void;
  onCreateRange?: (dayKey: string, startMinutes: number, endMinutes: number) => void;
  onRescheduleEvent: (eventId: string, fromDayKey: string, toDayKey: string, startMinutes: number, endMinutes: number) => void;
  onDragStateChange: (dragging: boolean) => void;
}

/**
 * One day of the Calendar's Day view: what the day has with no time, its hours,
 * and the way to its other tasks, in a scroll view of its own (`usePageScrolls`
 * says why).
 *
 * The day showing and the days beside it are all this, with the same props, so
 * a turn leaves the page that slid in exactly as it was. Memoized for the same
 * reason: every handler takes the day's key, so the screen can hand all three
 * one that never changes.
 */
export const CalendarDayPage = React.memo(function CalendarDayPage({
  day, todayKey, nowMinutes, calendarOff, slowRead, use24Hour, scroll, scrollEnabled, refreshControl, contentStyle,
  place, onHoursLayout, timelineRef, placeholderMinutes, onPressTask, onToggleTask, onPressEvent, onPressSlot,
  onHoldLockedEvent, onCreateRange, onRescheduleEvent, onDragStateChange,
}: Props) {
  const untimed = untimedLinkFor(day.key, day.untimed, todayKey);
  return (
    <ScrollView
      {...scroll}
      refreshControl={refreshControl}
      scrollEnabled={scrollEnabled}
      style={styles.page}
      contentContainerStyle={contentStyle}
      showsVerticalScrollIndicator={false}
    >
      <CalendarDayExtras extras={day.extras} includeMeals={false} />
      {calendarOff && (
        <View style={styles.block}>
          <EmptyNote icon="calendar-outline">Turn on Read my calendar in Settings to see your events here.</EmptyNote>
          {/* The one view whose message sits above a 24-hour timeline, so the
              link the others keep at the foot of the page would be a full
              scroll away. */}
          <CalendarSettingsLink inBody />
        </View>
      )}
      <DayBand
        allDay={day.timeline.allDay}
        meals={day.extras?.meals ?? NO_MEALS}
        busyKnown={day.known || (day.pending && !slowRead)}
        busyPending={day.pending}
        tripOnly={day.tripOnly}
      />
      <View onLayout={e => onHoursLayout(place, e.nativeEvent.layout.y)}>
        <DayTimeline
          ref={timelineRef}
          dayKey={day.key}
          dayStart={day.dayStart}
          timeline={day.timeline}
          eventColors={day.eventColors}
          movable={day.movable}
          use24Hour={use24Hour}
          nowMinutes={nowMinutes}
          onPressTask={onPressTask}
          onToggleTask={onToggleTask}
          onPressEvent={onPressEvent}
          onPressSlot={onPressSlot}
          placeholderMinutes={placeholderMinutes}
          onHoldLockedEvent={onHoldLockedEvent}
          onCreateRange={onCreateRange}
          onRescheduleEvent={onRescheduleEvent}
          onDragStateChange={onDragStateChange}
        />
      </View>
      {untimed && (
        <View style={styles.block}>
          <UntimedRow link={untimed} />
        </View>
      )}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  block: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
