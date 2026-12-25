import React, { useMemo, useState, useCallback } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CategoryFactIcon } from '../components/CategoryMark';
import { format } from 'date-fns/format';
import { useShallow } from 'zustand/react/shallow';
import { useTaskStore } from '../store/useTaskStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { useProjectStore } from '../store/useProjectStore';
import { TaskEditor } from '../components/TaskEditor';
import { LazySheet } from '../components/LazySheet';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { EmptyNote } from '../components/EmptyNote';
import { AlarmsSection } from '../components/AlarmsSection';
import { AlarmEditorSheet } from '../components/AlarmEditorSheet';
import { QuickAlarmSheet } from '../components/QuickAlarmSheet';
import { MissionSheet } from '../components/MissionSheet';
import { PRACTICE_MISSION, describeMission } from '../utils/missions';
import { useAlarmStore } from '../store/useAlarmStore';
import { isSpent } from '../utils/alarms';
import { useSheetMount } from '../hooks/useSheetMount';
import type { Alarm } from '../types';
import { RemindersOffNote } from '../components/RemindersOffNote';
import { DeleteSwipeRow } from '../components/DeleteSwipeRow';
import { confirmDeleteTask } from '../utils/confirmDeleteTask';
import { BUTTON_LABEL } from '../copy/shared';
import { haptics } from '../utils/haptics';
import { SectionCardRow } from '../components/SectionCard';
import { rowEdges } from '../utils/sectionCards';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { spacing, iconSize, interaction, sectionCard, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { displayTitleFor } from '../utils/visibilityUtils';
import { upcomingReminders } from '../utils/notifications';
import type { Task } from '../types';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { Fab, useFabClearance } from '../components/Fab';
import { useClockTimeToken } from '../hooks/useClockTimeToken';

/**
 * Alarms & Reminders. The alarms come first (AlarmsSection: the quick alarm,
 * every alarm of its own and any mission owed; see utils/alarms.ts), drawn as
 * the list's header, and the reminders follow:
 *
 * Every task with a reminder still ahead, across the whole app, soonest
 * first — not filtered to what Today happens to be showing.
 *
 * The "Has reminder" chip on Today/Later/Unscheduled/Inbox narrows whichever
 * list is already on screen to the tasks in it with a reminder set, which is
 * right for those screens but can't answer "what's coming up" on its own: a
 * reminder set three weeks out sits on a day none of those views are showing
 * today, so it never appears in any of them. This screen is the other half —
 * one flat, date-ordered list of every reminder there is, reusing the exact
 * eligibility rule (`upcomingReminders`) the app already schedules real
 * notifications from, so "what will ring" and "what's listed here" can't
 * drift apart.
 */
export function RemindersScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Reminders', 'Reminder settings');
  const tasks = useWorkModeTasks(useWithoutLockedTasks(useTaskStore(useShallow(s => s.tasks))));
  const getCategoryByName = useCategoryStore(s => s.getCategoryByName);
  const projects = useProjectStore(useShallow(s => s.projects));
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // The rows are on a card, so theirs are made from its colors.
  const cardColors = useCardColors();
  const rowStyles = useMemo(() => makeStyles(cardColors), [cardColors]);

  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<Alarm | null>(null);
  const [alarmEditorOpen, setAlarmEditorOpen] = useState(false);
  const mountAlarmEditor = useSheetMount(alarmEditorOpen);
  const [quickMinutes, setQuickMinutes] = useState(30);
  const [quickOpen, setQuickOpen] = useState(false);
  const mountQuick = useSheetMount(quickOpen);
  // "Try pushups", from the gear: the real counter with nothing set, so
  // whether the sensor sees you can be checked before an alarm depends on it.
  const [practiceOpen, setPracticeOpen] = useState(false);
  const mountPractice = useSheetMount(practiceOpen);
  // Counted the way a row draws its switch (AlarmsSection): a one-off that has
  // already rung stays `enabled` but reads off.
  const alarmsOn = useAlarmStore(s => {
    const now = new Date();
    return s.alarms.filter(a => a.enabled && !isSpent(a, now)).length;
  });

  const openAlarm = useCallback((alarm: Alarm | null) => {
    setEditingAlarm(alarm);
    setAlarmEditorOpen(true);
  }, []);
  const openQuick = useCallback((minutes: number) => {
    setQuickMinutes(minutes);
    setQuickOpen(true);
  }, []);
  // Stable, so the closed (memoized) editor doesn't re-render with this screen.
  const closeTaskEditor = useCallback(() => setEditorVisible(false), []);

  const reminders = useMemo(() => upcomingReminders(tasks), [tasks]);

  const projectTitlesById = useMemo(
    () => new Map(projects.map(p => [p.id, p.title])),
    [projects],
  );

  // Stable, so `ReminderRow`'s memo holds through a screen-state change.
  const openEditor = useCallback((task: Task) => {
    setEditingTask(task);
    setEditorVisible(true);
  }, []);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Alarms & Reminders"
        overline={alarmsOn > 0 ? `${alarmsOn} alarm${alarmsOn === 1 ? '' : 's'} on` : undefined}
        subtitle={reminders.length > 0 ? `${reminders.length} upcoming reminder${reminders.length === 1 ? '' : 's'}` : undefined}
        actions={withScreenSettings(undefined, screenSettings.action)}
      />
      <ScreenSettingsSheet
        {...screenSettings.sheet}
        extraRows={[{
          id: 'tryPushups',
          label: 'Try pushups',
          hint: `Do ${describeMission(PRACTICE_MISSION)} without setting an alarm`,
          onPress: () => setPracticeOpen(true),
        }]}
      />
      <PageColors>
        <RemindersOffNote plural enabled={reminders.length > 0} style={styles.offNote} />

        <FlatList
          ref={scrollTop.ref}
          {...scrollTop.listProps}
          refreshControl={pullSearch.refreshControl}
          data={reminders}
          keyExtractor={item => item.id}
          contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + fabClearance, scrollTop.clearance) }}
          ListHeaderComponent={<AlarmsSection onEditAlarm={openAlarm} onQuickAlarm={openQuick} reminderCount={reminders.length} />}
          renderItem={({ item, index }) => (
            <SectionCardRow {...rowEdges(index, reminders.length, true)} lineInset={spacing.md}>
              <ReminderRow
                task={item}
                categoryLabel={labelForCategory(item.category, getCategoryByName)}
                projectTitle={item.projectId ? projectTitlesById.get(item.projectId) ?? null : null}
                onPress={openEditor}
                styles={rowStyles}
                colors={cardColors}
              />
            </SectionCardRow>
          )}
          ListEmptyComponent={
            <SectionCardRow {...rowEdges(0, 1, true)}>
              <View style={styles.empty}>
                <EmptyNote icon="alarm-outline" style={styles.emptyNote}>
                  No task reminders yet. Tasks with a reminder or alarm show here, soonest first.
                </EmptyNote>
              </View>
            </SectionCardRow>
          }
        />
      </PageColors>

      <LazySheet open={editorVisible} warm>
        <TaskEditor
          visible={editorVisible}
          task={editingTask}
          onClose={closeTaskEditor}
        />
      </LazySheet>
      {mountAlarmEditor && (
        <AlarmEditorSheet visible={alarmEditorOpen} alarm={editingAlarm} onClose={() => setAlarmEditorOpen(false)} />
      )}
      {mountQuick && (
        <QuickAlarmSheet visible={quickOpen} initialMinutes={quickMinutes} onClose={() => setQuickOpen(false)} />
      )}
      {mountPractice && (
        <MissionSheet
          visible={practiceOpen}
          mission={PRACTICE_MISSION}
          title="Practice. Nothing rings or gets checked off."
          subjectKey="practice"
          doneNote="The phone counted them, so a pushups alarm will too."
          // The done state stays up until its Done, which closes it.
          onDone={() => {}}
          onClose={() => setPracticeOpen(false)}
        />
      )}
      <Fab onPress={() => openAlarm(null)} accessibilityLabel="New alarm" />
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

/** The category chip's text — emoji-prefixed where the category has one, as everywhere else. */
function labelForCategory(
  category: string | null,
  getCategoryByName: (name: string) => { emoji?: string | null } | undefined | null,
): string | null {
  if (!category) return null;
  const emoji = getCategoryByName(category)?.emoji;
  return emoji ? `${emoji} ${category}` : category;
}

/** A reminder's swipe: stop just the reminder, or delete the task it belongs to. */
function offerRemoveReminder(task: Task, title: string): void {
  Alert.alert(`Remove the reminder for “${title}”?`, 'You can turn off just the reminder and keep the task, or delete the task.', [
    { text: BUTTON_LABEL.cancel, style: 'cancel' },
    {
      text: 'Turn off reminder',
      onPress: () => {
        haptics.success();
        useTaskStore.getState().updateTask(task.id, {
          reminderTime: null,
          reminderUtcOffsetMinutes: null,
          reminderOffsetDays: null,
          reminderTracksVisibility: false,
        });
      },
    },
    { text: 'Delete task', style: 'destructive', onPress: () => confirmDeleteTask(task) },
  ]);
}

interface RowProps {
  task: Task;
  categoryLabel: string | null;
  projectTitle: string | null;
  // Takes the task it opens rather than the screen closing over it once per
  // row, so one stable function serves every row and the memo holds.
  onPress: (task: Task) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}

const ReminderRow = React.memo(function ReminderRow({ task, categoryLabel, projectTitle, onPress, styles, colors }: RowProps) {
  const timeToken = useClockTimeToken();
  const title = displayTitleFor(task);
  // reminderTime is guaranteed set by upcomingReminders' own filter.
  const when = format(new Date(task.reminderTime!), `EEE, MMM d, ${timeToken}`);

  return (
    <DeleteSwipeRow
      faceColor={colors.bg}
      label="Remove"
      onDelete={() => offerRemoveReminder(task, title)}
      accessibilityLabel={`Remove the reminder for ${title}`}
    >
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPress(task)}
      activeOpacity={interaction.activeOpacity}
      accessible
      accessibilityRole="button"
      accessibilityLabel={[title, when, categoryLabel, projectTitle].filter(Boolean).join(', ')}
    >
      <View style={styles.cardBody}>
        <Text style={styles.taskTitle} numberOfLines={2}>{title}</Text>
        <View style={styles.metaRow}>
          <View style={styles.metaChip}>
            <Ionicons name="alarm-outline" size={iconSize.xs} color={colors.textSecondary} />
            <Text style={styles.metaText} numberOfLines={1}>{when}</Text>
          </View>
          {categoryLabel && (
            <View style={styles.metaChip}>
              <CategoryFactIcon category={task.category} color={colors.textSecondary} />
              <Text style={styles.metaText} numberOfLines={1}>{categoryLabel}</Text>
            </View>
          )}
          {projectTitle && (
            <View style={styles.metaChip}>
              <Ionicons name="briefcase-outline" size={iconSize.xs} color={colors.textSecondary} />
              <Text style={styles.metaText} numberOfLines={1}>{projectTitle}</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
    </DeleteSwipeRow>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  offNote: { marginHorizontal: sectionCard.inset, marginTop: sectionCard.gap },
  empty: { padding: spacing.md, paddingBottom: spacing.smd },
  emptyNote: { marginTop: 0 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 3,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bg,
  },
  cardBody: { flex: 1, minWidth: 0 },
  taskTitle: { ...rowTitle(colors) },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xxs,
  },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  metaText: { ...rowMeta(colors) },
});
