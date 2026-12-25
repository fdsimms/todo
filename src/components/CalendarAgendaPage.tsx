import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type RefreshControlProps, type StyleProp, type ViewStyle } from 'react-native';
import { format } from 'date-fns/format';
import type { PageScrollProps } from '../hooks/usePageScrolls';
import type { Task } from '../types';
import type { BusyEvent } from '../utils/calendarBusy';
import { summarizeAgenda, type DayAgenda } from '../utils/calendarAgenda';
import { hasDayNotes, type DayExtras } from '../utils/calendarExtras';
import { dayKeyToDate } from '../utils/dateUtils';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, spacing, type Colors } from '../theme';
import { CalendarAgenda, untimedLinkFor } from './CalendarAgenda';
import { CalendarDayExtras } from './CalendarDayExtras';
import { CalendarSettingsLink } from './CalendarSettingsLink';

/** One day as a list: what Month draws under its grid and Schedule in a day's card. */
export interface AgendaDay {
  key: string;
  dayStart: Date;
  agenda: DayAgenda;
  extras: DayExtras | undefined;
  /** Why the day's events can't be shown, when they can't. "Nothing scheduled" under a day nobody read would be a confident lie. */
  unread: string | null;
}

export interface AgendaDayProps {
  day: AgendaDay;
  todayKey: string;
  /** Minutes into today now. Null on any other day. */
  nowMinutes: number | null;
  use24Hour: boolean;
  colorFor: (calendarId: string) => string | undefined;
  onPressEvent: (dayKey: string, event: BusyEvent) => void;
  onPressTask: (task: Task) => void;
  onToggleTask: (task: Task) => void;
}

/**
 * One day as notes, then its agenda, then the way to its other tasks. An array
 * rather than a component, because Schedule draws each part as a row of the
 * day's card (`onCard`), and a row that isn't there has to be no element at all.
 */
export function agendaDayParts(
  { day, todayKey, nowMinutes, use24Hour, colorFor, onPressEvent, onPressTask, onToggleTask }: AgendaDayProps,
  onCard: boolean,
  unreadStyle: React.ComponentProps<typeof Text>['style'],
) {
  return [
    hasDayNotes(day.extras, true)
      ? <CalendarDayExtras key="notes" extras={day.extras} includeMeals onCard={onCard} />
      : null,
    <CalendarAgenda
      key="agenda"
      agenda={day.agenda}
      dayStart={day.dayStart}
      colorFor={colorFor}
      use24Hour={use24Hour}
      nowMinutes={nowMinutes}
      onPressEvent={event => onPressEvent(day.key, event)}
      onPressTask={onPressTask}
      onToggleTask={onToggleTask}
      untimed={untimedLinkFor(day.key, day.agenda.untimed.length, todayKey)}
      emptyText={day.unread ?? 'Nothing scheduled.'}
      onCard={onCard}
    />,
    day.unread !== null && day.agenda.items.length > 0
      ? <Text key="unread" style={unreadStyle}>{day.unread}</Text>
      : null,
  ];
}

interface Props extends AgendaDayProps {
  /** Read my calendar is off, so the page ends with the way to turn it on. */
  calendarOff: boolean;
  scroll: PageScrollProps;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentStyle: StyleProp<ViewStyle>;
}

/**
 * The day under the Month view's grid: its name and count, then its agenda in a
 * scroll view of its own. The day showing and the days beside it are all this,
 * with the same props, and it is memoized, for the reasons `CalendarDayPage` is.
 */
export const CalendarAgendaPage = React.memo(function CalendarAgendaPage({
  calendarOff, scroll, refreshControl, contentStyle, ...dayProps
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { day, todayKey } = dayProps;
  const date = dayKeyToDate(day.key);
  const summary = summarizeAgenda(day.agenda);

  // Another day in the same page (a tapped cell, Today) starts at its top. A
  // page that is turned to is mounted for its day, so this never runs on a turn.
  const listRef = useRef<ScrollView | null>(null);
  const drawnKey = useRef(day.key);
  useLayoutEffect(() => {
    if (drawnKey.current === day.key) return;
    drawnKey.current = day.key;
    listRef.current?.scrollTo({ y: 0, animated: false });
  }, [day.key]);
  const { ref: scrollRef } = scroll;
  const ref = useMemo(() => (view: ScrollView | null) => {
    listRef.current = view;
    scrollRef(view);
  }, [scrollRef]);

  return (
    <View style={styles.page}>
      <View style={styles.heading}>
        <Text style={styles.date}>
          {day.key === todayKey ? `Today, ${format(date, 'MMMM d')}` : format(date, 'EEEE, MMMM d')}
        </Text>
        {summary !== '' && <Text style={styles.summary}>{summary}</Text>}
      </View>
      <ScrollView
        {...scroll}
        ref={ref}
        refreshControl={refreshControl}
        style={styles.page}
        contentContainerStyle={contentStyle}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.body}>{agendaDayParts(dayProps, false, styles.unread)}</View>
        {calendarOff && <CalendarSettingsLink />}
      </ScrollView>
    </View>
  );
});

const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    page: {
      flex: 1,
    },
    // Both sides: the grid sits directly above and the scrolling list directly
    // below, and neither carries a margin of its own.
    heading: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      marginTop: spacing.md,
      marginBottom: spacing.sm,
    },
    date: {
      color: colors.text,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
    summary: {
      color: colors.textSecondary,
      fontSize: font.sm,
    },
    // A day's notes, agenda and task link, a block's gap apart.
    body: {
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    unread: {
      color: colors.textSecondary,
      fontSize: font.sm,
      marginHorizontal: spacing.md,
    },
  });
