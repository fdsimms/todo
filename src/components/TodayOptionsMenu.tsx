import React, { useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { CardSheet, type CardAnchor } from './CardSheet';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, border, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { Toggle } from './Toggle';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Where the "…" was tapped, so the menu opens from it. See `CardSheet`. */
  anchor?: CardAnchor | null;
  /** Switches Work mode, or opens its sheet when nothing has been picked for it yet. */
  onWorkMode: () => void;
  workModeOn: boolean;
  /** Opens what Work mode shows. Only once something is picked: before that `onWorkMode` does. */
  onEditWorkMode?: () => void;
  /** Opens the Sort and filter sheet. */
  onSortFilter: () => void;
  /** Off Today only the type filter applies, so the row says so. */
  filterTypesOnly: boolean;
  /**
   * Jumps into Settings at Today's first setting, with `settingsHint` naming
   * the ones beside it. Omitted when none are on show, and the row goes with it.
   */
  onOpenSettings?: () => void;
  settingsHint?: string;
  /** The rows about today itself. Omitted on Later, Unscheduled and Inbox. */
  day?: TodayMenuDay;
}

export interface TodayMenuDay {
  hideCategories: boolean;
  onHideCategoriesChange: (v: boolean) => void;
  /**
   * Starts picking tasks for a bulk edit. The only other way in is a left swipe
   * on a row, which nothing on screen says is there, so the menu offers it too.
   */
  onSelectTasks: () => void;
  /** Opens the focus session setup. Omitted by simplified mode and while a session runs. */
  onStartFocus?: () => void;
  /** Opens the suggested pins sheet. Omitted when there is nothing to suggest or it is hidden. */
  onSuggestPins?: () => void;
  /** Opens the "lighten today" sheet. Omitted when there's nothing on the day to move. */
  onLightenDay?: () => void;
  /** Summary of the day's planned time, shown as the action's hint. */
  plannedLabel?: string;
  /**
   * One extra line under "Lighten today" while a low run is going — see
   * lowMoodDeloadNote. Absent is the normal case.
   */
  lightenNote?: string | null;
  /**
   * Opens the "look ahead" sheet — everything landing before a date, and
   * whether it fits. Passed whenever it exists: an empty today says nothing
   * about the two weeks ahead. Omitted only by simplified mode.
   */
  onLookAhead?: () => void;
  /**
   * Opens the "pull from projects" sheet. Always there: it's how you go looking
   * for a quiet project rather than waiting to be offered one, and it explains
   * itself when nothing is quiet.
   */
  onPullFromProjects: () => void;
  /**
   * Opens the focus session setup sheet, seeded from the people you have a
   * reach-out nudge for right now (#2091). Omitted when nobody is due, since a
   * row that only sometimes does anything is worse than no row.
   */
  onBatchReachOuts?: () => void;
  /** How many people it would start with, shown as the action's hint. */
  reachOutCount: number;
  /**
   * Opens the sheet that orders Today's category sections. This is the only way
   * to reorder them — dragging a section header on the list itself is gone.
   */
  onReorderCategories: () => void;
  /** How many categories there are to order, shown as the action's hint. */
  categoryCount: number;
  /**
   * Opens today's events sheet — the same sheet an event row on Today opens,
   * reachable here too since hiding every event leaves no row left to tap.
   * Omitted when the calendar read is off, still loading, or in demo mode.
   */
  onManageEvents?: () => void;
  /** How many events are on today, shown as the action's hint. */
  eventCount: number;
}

interface Row {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  /** Spoken in place of the label, where the label alone leaves something out. */
  spoken?: string;
  hint?: string;
  /** A second line under the hint. */
  note?: string | null;
  onPress: () => void;
  /** A row that switches something on and off, and which it is. */
  on?: boolean;
}

/** The rows on show, in order. A switched-off or empty feature has none. */
function menuRows({ onWorkMode, workModeOn, onEditWorkMode, onSortFilter, filterTypesOnly, onOpenSettings, settingsHint, day }: Props): Row[] {
  const rows: Row[] = [
    {
      icon: 'funnel-outline',
      label: filterTypesOnly ? 'Filter' : 'Sort and filter',
      hint: filterTypesOnly ? 'Show only some types of task' : 'Change the order, or show only some tasks',
      onPress: onSortFilter,
    },
    {
      icon: 'briefcase-outline',
      label: 'Work mode',
      hint: onEditWorkMode ? 'Show only the categories and projects you picked' : 'Pick the categories and projects to show while you work',
      onPress: onWorkMode,
      ...(onEditWorkMode ? { on: workModeOn } : {}),
    },
  ];
  if (onEditWorkMode) {
    rows.push({ icon: 'options-outline', label: 'What Work mode shows', onPress: onEditWorkMode });
  }
  if (day) {
    rows.push({ icon: 'checkmark-circle-outline', label: 'Select tasks', hint: 'Pick several to change at once', onPress: day.onSelectTasks });
    if (day.onStartFocus) {
      rows.push({
        icon: 'hourglass-outline',
        label: 'Focus session',
        spoken: 'Start a focus session',
        hint: 'Work through a queue of tasks with timed breaks',
        onPress: day.onStartFocus,
      });
    }
    if (day.onSuggestPins) {
      rows.push({ icon: 'color-wand-outline', label: 'Suggest tasks to pin', hint: 'Pick a few tasks to keep at the top of Today', onPress: day.onSuggestPins });
    }
    if (day.onLightenDay) {
      rows.push({
        icon: 'leaf-outline',
        label: 'Lighten today',
        hint: day.plannedLabel ? `${day.plannedLabel} planned. Move some of it to a better day` : 'Move some of today to a better day',
        note: day.lightenNote,
        onPress: day.onLightenDay,
      });
    }
    if (day.onLookAhead) {
      rows.push({ icon: 'telescope-outline', label: 'Look ahead', hint: 'See what lands before a date, and whether it fits', onPress: day.onLookAhead });
    }
    // No count: a quiet project announces itself with a task on the list, so a
    // second claim here would be the app saying it twice.
    rows.push({ icon: 'albums-outline', label: 'Pull from projects', hint: 'Bring the next task from a quiet project into today', onPress: day.onPullFromProjects });
    if (day.onBatchReachOuts) {
      rows.push({
        icon: 'people-outline',
        label: 'Reach out to people',
        spoken: 'Batch your reach-outs into a focus session',
        hint: day.reachOutCount === 1 ? 'One person, in a focus session' : `${day.reachOutCount} people, in one focus session`,
        onPress: day.onBatchReachOuts,
      });
    }
    rows.push({
      icon: 'swap-vertical-outline',
      label: 'Category order',
      hint: day.categoryCount > 0
        ? `Choose what order your ${day.categoryCount} ${day.categoryCount === 1 ? 'category comes' : 'categories come'} in`
        : 'Add a category to break today into sections',
      onPress: day.onReorderCategories,
    });
    if (day.onManageEvents) {
      rows.push({
        icon: 'calendar-outline',
        label: 'Today’s events',
        hint: day.eventCount > 0
          ? `See and hide any of today’s ${day.eventCount} calendar ${day.eventCount === 1 ? 'event' : 'events'}`
          : 'Nothing on the calendar today',
        onPress: day.onManageEvents,
      });
    }
    rows.push({
      icon: 'eye-off-outline',
      label: 'Hide categories',
      hint: day.hideCategories ? 'Showing one flat list of tasks' : 'Group tasks under category headers',
      onPress: () => day.onHideCategoriesChange(!day.hideCategories),
      on: day.hideCategories,
    });
  }
  // Last, the way a settings entry sits at the foot of a menu: the rows above
  // act on the list, this one changes how it behaves.
  if (onOpenSettings) {
    rows.push({ icon: 'settings-outline', label: 'Today settings', hint: settingsHint, onPress: onOpenSettings });
  }
  return rows;
}

/**
 * The "…" menu in Today's header, on all four of its lists: everything about the
 * list that isn't searching it or adding to it. What it holds used to be split
 * with a row of icon buttons in the header, which left the title no room.
 */
export function TodayOptionsMenu(props: Props) {
  const { visible, onClose, anchor } = props;
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <CardSheet
      name="TodayOptionsMenu"
      visible={visible}
      onClose={onClose}
      anchor={anchor}
      popoverWidth={340}
      scrimLabel="Close menu"
    >
      <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
        {menuRows(props).map((row, i) => {
          const isSwitch = row.on !== undefined;
          return (
            <React.Fragment key={row.label}>
              {i > 0 && <View style={styles.optionSep} />}
              <TouchableOpacity
                style={styles.optionRow}
                onPress={() => {
                  haptics.tap();
                  row.onPress();
                }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole={isSwitch ? 'switch' : 'button'}
                accessibilityState={isSwitch ? { checked: row.on } : undefined}
                accessibilityLabel={row.spoken ?? row.label}
              >
                <Ionicons name={row.icon} size={20} color={row.on ? colors.text : colors.textSecondary} />
                <View style={styles.optionContent}>
                  <Text style={styles.optionLabel}>{row.label}</Text>
                  {!!row.hint && <Text style={styles.optionHint}>{row.hint}</Text>}
                  {!!row.note && <Text style={styles.optionNote}>{row.note}</Text>}
                </View>
                {isSwitch && <Toggle value={!!row.on} look="settings" />}
              </TouchableOpacity>
            </React.Fragment>
          );
        })}
      </ScrollView>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    minHeight: 56,
  },
  optionSep: {
    height: border.hairline,
    backgroundColor: colors.separator,
    marginLeft: spacing.md,
  },
  optionContent: { flex: 1 },
  optionLabel: {
    fontSize: font.md,
    fontWeight: fontWeight.medium,
    color: colors.text,
  },
  optionHint: { color: colors.textTertiary, fontSize: font.sm, marginTop: spacing.xxs },
  // Its own style rather than a second optionHint: this line is the reason the
  // row is worth tapping today, and running it into the hint above would read
  // as one long sentence about the workload.
  optionNote: {
    fontSize: font.xs,
    color: colors.textSecondary,
    marginTop: spacing.xxs,
  },
});
