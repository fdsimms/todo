import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, SectionList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { format } from 'date-fns/format';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, radius, spacing, type Colors } from '../theme';
import { useSettingsStore } from '../store/useSettingsStore';
import { useHiddenEventsStore } from '../store/useHiddenEventsStore';
import { useFilterField } from '../hooks/useFilterField';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { fetchEvents, type CalendarInfo } from '../utils/calendarSync';
import type { BusyEvent } from '../utils/calendarBusy';
import { isEventHidden } from '../utils/hiddenEvents';
import { applyCalendarColors } from '../utils/calendarColors';
import { dayKeyToDate, formatTimeOfDay } from '../utils/dateUtils';
import {
  calendarSearchWindow,
  matchRanges,
  searchCalendarEvents,
  type CalendarSearchScope,
} from '../utils/calendarSearch';
import { BUTTON_LABEL } from '../copy/shared';
import { SearchField } from './SearchField';
import { SegmentedControl } from './SegmentedControl';
import { HighlightedText } from './HighlightedText';
import { EmptyState } from './EmptyState';

const SCOPES: { value: CalendarSearchScope; label: string }[] = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'all', label: 'All' },
];

interface Props {
  onClose: () => void;
  /** A tapped result: the event's day key and the event, for the screen to open. */
  onSelect: (dayKey: string, event: BusyEvent) => void;
}

/**
 * Calendar search: events by title or location across the chosen calendars,
 * a year each way. The read happens when the panel opens and its events are
 * dropped when it closes, so nothing is held between searches.
 */
export function CalendarSearchPanel({ onClose, onSelect }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const calendarIds = useSettingsStore(s => s.calendarIds);
  const calendarColors = useSettingsStore(s => s.calendarColors);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const hiddenByKey = useHiddenEventsStore(s => s.hiddenByKey);
  const field = useFilterField();
  const query = useDebouncedValue(field.query, 150);
  const [scope, setScope] = useState<CalendarSearchScope>('upcoming');
  const [events, setEvents] = useState<BusyEvent[] | null>(null);
  const [calendars, setCalendars] = useState<Record<string, CalendarInfo>>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const { start, end } = calendarSearchWindow(new Date());
    void fetchEvents(calendarIds, start, end).then(result => {
      if (!current) return;
      if (!result) { setFailed(true); return; }
      setEvents(result.events);
      setCalendars(applyCalendarColors(result.calendarsById, calendarColors));
    });
    return () => { current = false; };
  }, [calendarIds, calendarColors]);

  const sections = useMemo(
    () => (events && query.trim() !== ''
      ? searchCalendarEvents(events, query, scope, new Date(), e => isEventHidden(hiddenByKey, e))
      : []
    ).map(d => ({ key: d.key, data: d.events })),
    [events, query, scope, hiddenByKey],
  );
  const searching = query.trim() !== '';

  return (
    <View style={[styles.panel, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.barRow}>
        <SearchField field={field} placeholder="Search events" autoFocus style={styles.bar} accessibilityLabel="Search calendar events" />
        <TouchableOpacity onPress={onClose} activeOpacity={interaction.activeOpacity} accessibilityRole="button" accessibilityLabel="Close search" hitSlop={8}>
          <Text style={styles.cancel}>{BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.scopes}>
        <SegmentedControl options={SCOPES} value={scope} onChange={setScope} surface="page" label="Search range" />
      </View>
      {failed ? (
        <EmptyState icon="calendar-outline" title="Couldn’t read your calendar" subtitle="Check that calendar access is on in Settings, then try again." />
      ) : events === null ? (
        <ActivityIndicator style={styles.loading} color={colors.textSecondary} />
      ) : !searching ? (
        <EmptyState icon="search" title="Search your calendar" subtitle="Type part of an event’s title or location. Searches the past year and the next year." />
      ) : sections.length === 0 ? (
        <EmptyState icon="search" title="No events found" subtitle={scope === 'all' ? 'Nothing in the past or next year matches.' : 'Try the other ranges.'} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(e, i) => `${e.id}:${e.start}:${i}`}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl * 2 }}
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionHeader}>{format(dayKeyToDate(section.key), 'EEE, MMM d, yyyy')}</Text>
          )}
          renderItem={({ item, section, index }) => {
            const start = new Date(item.start);
            const color = calendars[item.calendarId]?.color || colors.textTertiary;
            const first = index === 0;
            const last = index === section.data.length - 1;
            return (
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                onPress={() => onSelect(section.key, item)}
                style={[styles.row, first && styles.rowFirst, last && styles.rowLast]}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${item.allDay ? 'all day' : formatTimeOfDay(start, use24Hour)}`}
              >
                <View style={[styles.dot, { backgroundColor: color }]} />
                <View style={styles.text}>
                  <HighlightedText
                    text={item.title}
                    ranges={matchRanges(item.title, query)}
                    style={styles.title}
                    highlightStyle={styles.match}
                    numberOfLines={2}
                  />
                  <Text style={styles.detail}>{item.allDay ? 'All day' : formatTimeOfDay(start, use24Hour)}</Text>
                  {!!calendars[item.calendarId]?.title && <Text style={styles.detail} numberOfLines={1}>{calendars[item.calendarId].title}</Text>}
                  {!!item.location && (
                    <HighlightedText
                      text={item.location}
                      ranges={matchRanges(item.location, query)}
                      style={styles.detail}
                      highlightStyle={styles.match}
                      numberOfLines={1}
                    />
                  )}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    panel: { ...StyleSheet.absoluteFill as object, backgroundColor: colors.bg, zIndex: 20 },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
    bar: { flex: 1 },
    cancel: { color: colors.accentText, fontSize: font.md },
    scopes: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    loading: { marginTop: spacing.xl * 2 },
    sectionHeader: {
      color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold, letterSpacing: 0.8,
      textTransform: 'uppercase', paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xs,
    },
    row: {
      flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginHorizontal: spacing.lg,
      paddingHorizontal: spacing.md, paddingVertical: spacing.md, backgroundColor: colors.bgSecondary,
      borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
    },
    rowFirst: { borderTopWidth: 0, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
    rowLast: { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
    dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
    text: { flex: 1 },
    title: { color: colors.text, fontSize: font.md },
    match: { backgroundColor: colors.accentSubtle },
    detail: { color: colors.textSecondary, fontSize: font.sm, marginTop: 2 },
  });
}
