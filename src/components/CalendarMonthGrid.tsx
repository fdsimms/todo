import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import { isSameMonth } from 'date-fns/isSameMonth';
import { useColors } from '../theme/ThemeContext';
import { sectionHead } from '../theme/textStyles';
import { font, fontWeight, interaction, spacing, textScale, type Colors } from '../theme';
import { fitGridRows } from '../utils/calendarGrid';
import { dayKeyOf } from '../utils/dateUtils';
import type { TripBandSegment } from '../utils/calendarExtras';

// One dot per event, up to three: enough to tell a quiet day from a full one
// without turning a cell into a legend.
const EVENT_DOT = 5;
const EVENT_DOT_GAP = 2;
export const MAX_EVENT_DOTS = 3;
const NO_DOTS: readonly string[] = [];

// A trip band's height, and the gap above it. One lane per overlapping trip.
const TRIP_BAND_HEIGHT = 16;
const TRIP_BAND_GAP = 2;

// Shorter than a cell is wide (#1746), with just enough room under the date's
// circle for a row of event dots.
const rowHeightFor = (cellSize: number) => cellSize - 4;

/** One page of the grid: a month's six weeks, or the one week the grid is folded to. */
export interface MonthGridData {
  /** The month whose days are drawn in full; the rest are dimmed. */
  month: Date;
  rows: readonly (readonly Date[])[];
  /** By day key: a color per event in start order, up to `MAX_EVENT_DOTS`, and how many events there are. */
  dots: ReadonlyMap<string, { colors: readonly string[]; count: number }>;
  /** Each row's trips (`tripBandLanes`). */
  lanes: readonly (readonly (readonly TripBandSegment[])[])[];
}

interface Props {
  page: MonthGridData;
  weekdayNames: readonly string[];
  selectedKey: string;
  todayKey: string;
  cellSize: number;
  /** Room kept for this many trip bands whether or not the page has any (`fitGridRows`). */
  reservedLanes: number;
  onSelect: (dayKey: string) => void;
}

/**
 * The Month view's grid: weekday names over rows of days, each row with a band
 * for every trip that crosses it.
 *
 * Every page is the same height, trips or not (`fitGridRows`), because the day's
 * list sits right under it. The month showing and the months beside it are all
 * this, drawn from data the screen caches, and it is memoized, so a turn
 * redraws none of them.
 */
export const CalendarMonthGrid = React.memo(function CalendarMonthGrid({
  page, weekdayNames, selectedKey, todayKey, cellSize, reservedLanes, onSelect,
}: Props) {
  const colors = useColors();
  const { height, rowHeight } = fitGridRows({
    rowCount: page.rows.length,
    rowHeight: rowHeightFor(cellSize),
    lanes: page.lanes.reduce((n, row) => n + row.length, 0),
    laneHeight: TRIP_BAND_HEIGHT + TRIP_BAND_GAP,
    reservedLanes,
  });
  const styles = useMemo(() => makeStyles(colors, cellSize, rowHeight), [colors, cellSize, rowHeight]);
  return (
    <View style={styles.page}>
      <View style={styles.weekdays}>
        {weekdayNames.map((name, i) => (
          <View key={i} style={styles.weekday}>
            <Text maxFontSizeMultiplier={textScale.badge} style={styles.weekdayText}>{name}</Text>
          </View>
        ))}
      </View>
      <View style={{ minHeight: height }}>
        {page.rows.map((row, rowIndex) => (
          <View key={dayKeyOf(row[0])}>
            <View style={styles.row}>
              {row.map(day => {
                const key = dayKeyOf(day);
                const dots = page.dots.get(key);
                return (
                  <DayCell
                    key={key}
                    dayKey={key}
                    day={day}
                    dots={dots?.colors ?? NO_DOTS}
                    eventCount={dots?.count ?? 0}
                    inMonth={isSameMonth(day, page.month)}
                    isToday={key === todayKey}
                    isSelected={key === selectedKey}
                    styles={styles}
                    onSelect={onSelect}
                  />
                );
              })}
            </View>
            <TripBands lanes={page.lanes[rowIndex]} cellSize={cellSize} styles={styles} iconColor={colors.text} />
          </View>
        ))}
      </View>
    </View>
  );
});

type Styles = ReturnType<typeof makeStyles>;

/**
 * The trips under one row of cells, a band per run of days with the trip's
 * name on it, the way a multi-day event draws in a calendar app. Ends that
 * carry on into the next or previous row are left square, so a trip across
 * a weekend reads as one band broken by the row rather than two trips.
 *
 * Not tappable: the cells above it are what a tap is for, and the day's list
 * names the trip with a link to its project.
 */
function TripBands({ lanes, cellSize, styles, iconColor }: {
  lanes: MonthGridData['lanes'][number];
  cellSize: number;
  styles: Styles;
  iconColor: string;
}) {
  if (lanes.length === 0) return null;
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {lanes.map((lane, i) => (
        <View key={i} style={styles.tripLane}>
          {lane.map(segment => (
            <View
              key={segment.projectId}
              style={[
                styles.tripBand,
                {
                  left: segment.startCol * cellSize + (segment.continuesBefore ? 0 : 3),
                  width: segment.span * cellSize - (segment.continuesBefore ? 0 : 3) - (segment.continuesAfter ? 0 : 3),
                },
                segment.continuesBefore && styles.tripBandOpenStart,
                segment.continuesAfter && styles.tripBandOpenEnd,
              ]}
            >
              <Ionicons name="airplane" size={10} color={iconColor} />
              {/* One cell can't hold a name, only its first letters, so a
                  one-day piece (usually a trip's tail spilling into the
                  next row) is the plane alone. */}
              {segment.span > 1 && (
                <Text maxFontSizeMultiplier={textScale.fixed} style={styles.tripBandText} numberOfLines={1}>{segment.name}</Text>
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Memoized, and it takes its day key rather than a closure over it.
 *
 * Forty-two of these are mounted on each page and a page re-renders on every
 * selection tap, so without the memo one tap re-rendered the whole month. The
 * memo only pays off if the props are stable, which is why `onSelect` is one
 * callback for every cell and the cell passes its own key back up: an inline
 * `onPress` arrow is a fresh identity per cell per render and defeats it
 * outright. `dots` comes from one map built per change to the events for the
 * same reason. Same rule, and the same failure, as `renderTaskRow`'s `rowKey`
 * on Today.
 */
const DayCell = React.memo(function DayCell({
  dayKey, day, dots, eventCount, inMonth, isToday, isSelected, styles, onSelect,
}: {
  dayKey: string;
  day: Date;
  /** One color per event, in start order, up to `MAX_EVENT_DOTS`. */
  dots: readonly string[];
  eventCount: number;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  styles: Styles;
  onSelect: (dayKey: string) => void;
}) {
  const onPress = () => onSelect(dayKey);
  return (
    <TouchableOpacity
      style={styles.dayCell}
      activeOpacity={interaction.activeOpacity}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={cellLabel(day, eventCount)}
    >
      <View style={[
        styles.dayCircle,
        isSelected && styles.dayCircleSelected,
        !isSelected && isToday && styles.dayCircleToday,
      ]}>
        <Text maxFontSizeMultiplier={textScale.badge} style={[
          styles.dayText,
          !inMonth && styles.dayTextOtherMonth,
          isSelected && styles.dayTextSelected,
          !isSelected && isToday && styles.dayTextToday,
        ]}>
          {day.getDate()}
        </Text>
      </View>
      <View style={styles.dots}>
        {dots.map((color, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: color }, !inMonth && styles.dotOtherMonth]} />
        ))}
      </View>
    </TouchableOpacity>
  );
});

function cellLabel(day: Date, eventCount: number): string {
  const date = format(day, 'MMMM d');
  if (eventCount === 0) return date;
  return `${date}, ${eventCount} ${eventCount === 1 ? 'event' : 'events'}`;
}

function makeStyles(colors: Colors, cellSize: number, rowHeight: number) {
  const circle = Math.min(cellSize - 18, rowHeight - EVENT_DOT - EVENT_DOT_GAP);
  return StyleSheet.create({
    // The margin is the page's and not the screen's: the day's list under the
    // grid slides on the same pager, so both strips have to be as wide.
    page: {
      paddingHorizontal: spacing.md,
    },
    weekdays: {
      flexDirection: 'row',
      marginBottom: spacing.xxs,
    },
    weekday: {
      width: cellSize,
      alignItems: 'center',
      paddingVertical: 4,
    },
    weekdayText: { ...sectionHead(colors) },
    row: {
      flexDirection: 'row',
      height: rowHeight,
    },
    // A lane is positioned by its segments, which sit at their columns'
    // offsets; the lane only reserves the height.
    tripLane: {
      height: TRIP_BAND_HEIGHT,
      marginTop: TRIP_BAND_GAP,
    },
    // Neutral grey: being away is context for the day, not an event on a
    // calendar, so it borrows none of the calendars' colors. bgQuaternary
    // rather than bgTertiary, which all but vanishes against the light
    // theme's background.
    tripBand: {
      position: 'absolute',
      top: 0,
      height: TRIP_BAND_HEIGHT,
      borderRadius: TRIP_BAND_HEIGHT / 2,
      backgroundColor: colors.bgQuaternary,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.xsm,
    },
    tripBandOpenStart: {
      borderTopLeftRadius: 0,
      borderBottomLeftRadius: 0,
    },
    tripBandOpenEnd: {
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
    tripBandText: {
      flex: 1,
      color: colors.text,
      fontSize: font.xxs,
      fontWeight: fontWeight.medium,
    },
    dayCell: {
      width: cellSize,
      height: rowHeight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayCircle: {
      width: circle,
      height: circle,
      borderRadius: circle / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayCircleSelected: {
      backgroundColor: colors.accentFill,
    },
    dayCircleToday: {
      borderWidth: 1.5,
      borderColor: colors.accent,
    },
    dayText: {
      color: colors.text,
      fontSize: font.sm,
    },
    dayTextOtherMonth: {
      color: colors.textTertiary,
    },
    dayTextSelected: {
      color: colors.onAccent,
      fontWeight: fontWeight.semibold,
    },
    dayTextToday: {
      color: colors.accentText,
      fontWeight: fontWeight.semibold,
    },
    // Under the circle, in the room the cell keeps for it; always laid out,
    // so a day with no events doesn't sit higher than one with some.
    dots: {
      flexDirection: 'row',
      gap: 3,
      height: EVENT_DOT,
      marginTop: EVENT_DOT_GAP,
    },
    dot: {
      width: EVENT_DOT,
      height: EVENT_DOT,
      borderRadius: EVENT_DOT / 2,
    },
    dotOtherMonth: {
      opacity: 0.5,
    },
  });
}
