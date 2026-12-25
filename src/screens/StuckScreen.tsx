import React, { useMemo, useState, useCallback } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import { View, Text, FlatList, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CategoryFactIcon } from '../components/CategoryMark';
import { format } from 'date-fns/format';
import { useShallow } from 'zustand/react/shallow';
import { useTaskStore, redoRestoringRows } from '../store/useTaskStore';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { useProjectStore } from '../store/useProjectStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { resolvePerson } from '../utils/peopleRegistry';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { TaskEditor } from '../components/TaskEditor';
import { LazySheet } from '../components/LazySheet';
import { TaskBreakdownSheet } from '../components/TaskBreakdownSheet';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { EmptyState } from '../components/EmptyState';
import { StackRail } from '../components/TaskGroupBody';
import { STACK_INDENT } from '../components/TaskItem';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading } from '../components/SectionHeading';
import { DeliverablePromptSheet } from '../components/DeliverablePromptSheet';
import { DeliverablePromptQueue } from '../components/DeliverablePromptQueue';
import { useAnswerFirstCompletion } from '../hooks/useAnswerFirstCompletion';
import { hasMission } from '../utils/missions';
import { PostponeCheckActions, type PostponeCheckAction } from '../components/PostponeCheckBanner';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { PageColors, useCardColors } from '../theme/ThemeContext';
import { spacing, font, lineHeight, listRow, fontWeight, iconSize, radius, border, checkboxRadius, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { displayTitleFor, isTaskBlocked } from '../utils/visibilityUtils';
import { blockerFields, blockerOf, isWaitingOnPerson, liveBlockersOf } from '../utils/blocking';
import { resolveBlocker } from '../utils/blockerRegistry';
import { describeBlockerWait } from '../utils/blockerStatus';
import { asksOnCompletion } from '../utils/deliverables';
import { bountyCoinsFor, canPostBounty, isBountyLive } from '../utils/rewards';
import { listItemFinder } from '../utils/listMode';
import { formatTaskDate, getCurrentDayStart, getDayStart } from '../utils/dateUtils';
import { cardEdgesByKey, MIDDLE_ROW } from '../utils/sectionCards';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import type { DriftEntry } from '../utils/postpone';
import type { Person, SectionColor, Task } from '../types';
import { resetToPeople } from '../navigation/navigationRef';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { HoverTouchable } from '../components/HoverTouchable';
import { joinAnd } from '../utils/joinWords';

const CHECKBOX_SIZE = listRow.checkbox;

/**
 * Everything that has stopped moving, in one place.
 *
 * This was two menu rows and two screens, Waiting and Drift, and `DriftScreen`
 * opened by describing itself as "the same shape and same reasoning as
 * WaitingScreen" — both were drawer-only lists of tasks deliberately held out
 * of Today, Later, Unscheduled and Inbox alike, each row offering the one
 * action that ends the hold. Two rows in a menu for one question is what made
 * that menu eighteen rows long, so they are two sections of one screen now.
 *
 * The two halves differ in **who is holding the task**, which is exactly what
 * the section headings say:
 *
 * - *Waiting* is held by something outside you: another task, or a person you
 *   have asked for something. It ends when that finishes, or when you release
 *   it by hand. Grouped by blocker rather than listed flat, because the useful
 *   question is "what's queued behind this?" and a run of tasks under one
 *   heading answers it in a way a sorted list of individual waiters doesn't.
 * - *Drifting* is held by you: a task you keep moving instead of doing. It
 *   needs a decision, not a release, so its rows carry the picker's own four
 *   ways out through the shared `PostponeCheckActions` rather than a second
 *   answer to the same question.
 *
 * Framing, deliberately, and inherited from `DriftScreen` unchanged: "needs a
 * decision", never "you failed at these". Every row is a task the user chose
 * to keep, and a screen that mostly reads as an accusation is one that gets
 * opened once. That is also why nothing here sorts in a way that rewards the
 * app for finding more of them, and why the menu row carries no count badge —
 * a number in the menu is a running tally of your own backlog, on screen
 * whether or not you came to look at it.
 *
 * Backfill was the third row grouped with these two and is deliberately not
 * here: it is not a task list at all. It fills in empty fields across tasks,
 * categories, projects, people and grocery items, so it moved to Settings,
 * where the app's other maintenance tools live.
 */

/**
 * One waiting heading and the tasks under it. Two kinds, because there are two
 * things a task can be held by — see `Task.waitingOnPersonId` for how they
 * differ.
 */
type WaitSection =
  | { kind: 'task'; key: string; blocker: Task; data: Task[] }
  | { kind: 'person'; key: string; person: Person; data: Task[] };

/**
 * What the one list actually holds. A heading is a row rather than a
 * `SectionList` section because the two halves render nothing alike — a
 * waiting entry is a whole tray of cards and a drifting entry is a single row
 * with an action strip — and `SectionList`'s per-section `renderItem` would be
 * this same union with extra ceremony around it.
 */
type StuckRow =
  | { kind: 'heading'; key: string; label: string; tone: SectionColor; count: number }
  | { kind: 'wait'; key: string; section: WaitSection }
  | { kind: 'drift'; key: string; entry: DriftEntry };

/**
 * Noon on the logical today, matching what WhenPicker's Today chip writes — a
 * date parked at midday can't be dragged across a day boundary by a timezone
 * or a DST hour, which is what "do it today" must not do on the one screen
 * about dates being wrong.
 */
const noonToday = () => {
  const n = getCurrentDayStart();
  n.setHours(12, 0, 0, 0);
  return n;
};

/** The category chip's text — emoji-prefixed where the category has one, as everywhere else. */
function labelForCategory(
  category: string | null,
  getCategoryByName: (name: string) => { emoji?: string | null } | undefined | null,
): string | null {
  if (!category) return null;
  const emoji = getCategoryByName(category)?.emoji;
  return emoji ? `${emoji} ${category}` : category;
}

export function StuckScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Stuck', 'Stuck settings');

  const waitingTasks = useTaskStore(useShallow(s => s.waitingTasks()));
  // Selected as the raw, stable Task[] rather than s.driftingTasks()'s
  // DriftEntry[] — that method rebuilds a fresh {task, count, since} wrapper
  // per task on every call, which useShallow can never find equal to the
  // previous render's, so the store re-notified on every render and the screen
  // spun into "Maximum update depth exceeded" (#1626). The wrapper objects are
  // built once here instead, memoized on the task list itself.
  const driftingTaskList = useTaskStore(useShallow(s => s.driftingTaskList()));
  const driftEntries = useMemo<DriftEntry[]>(
    () => driftingTaskList.map(task => ({ task, count: task.postponeCount, since: task.driftingSince })),
    [driftingTaskList],
  );
  // Subscribed so the waiting sections rebuild when somebody is archived or
  // deleted — either frees their waiters (see canWaitOn), and a stale list
  // would keep showing a heading for a person who no longer holds anything.
  const people = usePersonStore(useShallow(s => s.people));
  const tasks = useWorkModeTasks(useWithoutLockedTasks(useTaskStore(s => s.tasks)));
  const updateTask = useTaskStore(s => s.updateTask);
  const setLastAction = useTaskStore(s => s.setLastAction);
  const completeTask = useTaskStore(s => s.completeTask);
  const archiveTask = useTaskStore(s => s.archiveTask);
  const postBounty = useTaskStore(s => s.postBounty);
  const rewardsEnabled = useSettingsStore(s => s.rewardsEnabled);
  const bountyLimit = useSettingsStore(s => s.bountyLimit);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const anthropicApiKey = useSettingsStore(s => s.anthropicApiKey);
  const threshold = useSettingsStore(s => s.postponeCheckThreshold);
  const getCategoryByName = useCategoryStore(s => s.getCategoryByName);
  const projects = useProjectStore(useShallow(s => s.projects));
  const groups = useTaskGroupStore(s => s.groups);
  // A list item never earns coins, so no bounty is offered on one.
  const isListItem = useMemo(() => listItemFinder(groups, projects), [groups, projects]);
  const projectTitlesById = useMemo(
    () => new Map(projects.map(p => [p.id, p.title])),
    [projects],
  );
  // Everything this screen styles itself is on a card.
  const colors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  // Stable, so the closed (memoized) editor doesn't re-render with this screen.
  const closeTaskEditor = useCallback(() => setEditorVisible(false), []);
  const [breakdownId, setBreakdownId] = useState<string | null>(null);
  // The blocker whose completion is waiting on an answer — a task that asks
  // one when it's ticked off (Task.deliverableKind) must ask here too, or
  // finishing it from this screen quietly loses the answer.
  const [promptTask, setPromptTask] = useState<Task | null>(null);
  // Only for a blocker with a mission: the queue's mission sheet checks it off,
  // and asks its question after, which this screen's own prompt can't.
  const { enqueue, queueProps } = useAnswerFirstCompletion();
  // Both sheets hold their subject so they can close through `visible`
  // rather than by leaving the tree while still on screen. See
  // useSheetSubject.
  const shownPromptTask = useSheetSubject(promptTask);
  const shownBreakdownId = useSheetSubject(breakdownId);

  // Stable, so `WaiterRow`'s memo holds through a screen-state change.
  const openEditor = useCallback((task: Task) => {
    setEditingTask(task);
    setEditorVisible(true);
  }, []);

  // waitingTasks already sorts by blockedById, so equal keys arrive adjacent
  // and this only has to break the runs apart.
  //
  // The blocker is always resolvable: isWaitingTask gates on isTaskBlocked,
  // which resolves it through canBlock — a blocker that is deleted, completed
  // or archived frees its waiters rather than stranding them, so there is no
  // "waiting on nothing" state for this list to render.
  const waitSections = useMemo(() => {
    const byId = new Map(tasks.map(t => [t.id, t]));
    const byTask = new Map<string, WaitSection>();
    const byPerson = new Map<string, WaitSection>();
    for (const task of waitingTasks) {
      // A task can be held by both at once. It is filed under the blocker task,
      // because that is the wait that ends on its own — listing it under the
      // person too would show one row twice and offer to release it from a
      // wait that isn't the one actually holding it.
      // Filed under the first blocker still open: with several, that's the
      // one it's waiting on right now. None open, and it's here for a person.
      const blocker = blockerOf(task, id => byId.get(id));
      if (blocker) {
        const key = blocker.id;
        if (!byTask.has(key)) byTask.set(key, { kind: 'task', key, blocker, data: [] });
        byTask.get(key)!.data.push(task);
        continue;
      }
      const person = task.waitingOnPersonId ? resolvePerson(task.waitingOnPersonId) : undefined;
      if (!person) continue;
      const key = person.id;
      if (!byPerson.has(key)) byPerson.set(key, { kind: 'person', key, person, data: [] });
      byPerson.get(key)!.data.push(task);
    }
    // Tasks first, then people in the user's own People order. Deliberately not
    // interleaved: the two answer the same question but there is no shared key
    // to sort a task and a person by, and inventing one would mean ranking
    // people against tasks.
    return [
      ...Array.from(byTask.values()),
      ...Array.from(byPerson.values()).sort((a, b) =>
        (a.kind === 'person' ? a.person.sortOrder : 0) - (b.kind === 'person' ? b.person.sortOrder : 0)),
    ];
  }, [waitingTasks, tasks, people]);

  /**
   * A heading is emitted only for a half that has something in it, so a screen
   * holding only drifting tasks doesn't carry an empty "Waiting" label — and a
   * screen holding both still says which rows are which, which is the whole
   * reason the two halves can share one screen.
   */
  const rows = useMemo<StuckRow[]>(() => {
    const out: StuckRow[] = [];
    if (waitSections.length > 0) {
      out.push({ kind: 'heading', key: 'h:waiting', label: 'Waiting', tone: 'blue', count: waitingTasks.length });
      for (const section of waitSections) {
        out.push({ kind: 'wait', key: `wait:${section.kind}:${section.key}`, section });
      }
    }
    if (driftEntries.length > 0) {
      out.push({ kind: 'heading', key: 'h:drifting', label: 'Drifting', tone: 'coral', count: driftEntries.length });
      for (const entry of driftEntries) {
        out.push({ kind: 'drift', key: `drift:${entry.task.id}`, entry });
      }
    }
    return out;
  }, [waitSections, driftEntries, waitingTasks.length]);
  const edges = useMemo(
    () => cardEdgesByKey(rows, row => row.key, row => (row.kind === 'heading' ? 'heading' : 'row')),
    [rows],
  );

  const subtitle = useMemo(() => {
    const parts: string[] = [];
    if (waitingTasks.length > 0) parts.push(`${waitingTasks.length} waiting`);
    if (driftEntries.length > 0) parts.push(`${driftEntries.length} drifting`);
    return parts.length > 0 ? joinAnd(parts) : undefined;
  }, [waitingTasks.length, driftEntries.length]);

  const release = useCallback((task: Task) => {
    haptics.tap();
    animateLayout();
    // Both, always: a task held by a person and a task alike leaves this screen
    // by the same button, and clearing only the one the row happened to be
    // filed under would leave it waiting on the other with nothing on screen.
    const snapshot = { ...task };
    // The answer gate goes too: released means shown whatever the question
    // is answered, not still waiting on it.
    updateTask(task.id, { ...blockerFields([]), waitingOnPersonId: null, answerGate: null });
    // What it was waiting on is gone from the row once released, so the
    // only way back from a slip is here.
    setLastAction({
      label: 'Released',
      undo: () => updateTask(snapshot.id, snapshot),
      redo: redoRestoringRows([task.id]),
    });
  }, [updateTask, setLastAction]);

  const finishBlocker = (blocker: Task) => {
    if (hasMission(blocker)) {
      haptics.tap();
      enqueue([blocker.id]);
      return;
    }
    if (asksOnCompletion(blocker)) {
      haptics.tap();
      setPromptTask(blocker);
      return;
    }
    haptics.success();
    animateLayout();
    completeTask(blocker.id);
  };

  // With a key the sheet drafts the steps; without one it is the same sheet
  // with only the field for typing them (`manual`).
  const breakUp = (task: Task) => {
    haptics.tap();
    setBreakdownId(task.id);
  };

  const actionsFor = (task: Task): { primary: PostponeCheckAction; secondary: PostponeCheckAction[] } => ({
    primary: {
      key: 'today',
      label: 'Do it today',
      // Dating it to today is what clears the count — postponeOutcome reads a
      // pull back to today as 'resolved' — so this needs no bookkeeping of its
      // own, exactly as the picker's Today chip needs none.
      onPress: () => {
        haptics.success();
        animateLayout();
        updateTask(
          task.id,
          { dueDate: noonToday().toISOString(), deferUntil: null },
          { markSeenOnBecomeVisible: true },
        );
      },
    },
    secondary: [
      { key: 'break', label: 'Break it up', onPress: () => breakUp(task) },
      {
        key: 'drop',
        label: 'Drop it',
        // At once, like the picker's own Drop it: nothing is deleted, and
        // archiveTask puts an undo on the bar.
        onPress: () => {
          haptics.tap();
          animateLayout();
          archiveTask(task.id);
        },
      },
      // A bounty is aimed at exactly these tasks (see "Bounties" in
      // utils/rewards.ts), so it's offered here as well as in the editor.
      ...(rewardsEnabled && canPostBounty(task, isListItem(task))
        ? [{
            key: 'bounty',
            label: `Post +${bountyCoinsFor({ ...task, bountyPushes: 0 })} bounty`,
            onPress: () => {
              const result = postBounty(task.id);
              if (result === 'posted') {
                haptics.success();
              } else if (result === 'full') {
                haptics.warning();
                Alert.alert(
                  bountyLimit === 1 ? 'You already have a bounty out' : `You already have ${bountyLimit} bounties out`,
                  'Finish or withdraw one first, or allow more on the Rewards screen.',
                );
              }
            },
          }]
        : []),
      {
        key: 'mute',
        label: 'Stop asking',
        onPress: () => {
          haptics.tap();
          animateLayout();
          updateTask(task.id, { postponeMuted: true });
        },
      },
    ],
  });

  const renderWaitSection = (section: WaitSection) => {
    if (section.kind === 'person') {
      const name = displayNameOf(section.person);
      return (
        <View style={styles.waitSection}>
          <View style={styles.blockerHeader}>
            {/* No checkbox: nobody completes a person, so there is no
                "finish this and release them" here. The glyph is the
                same slot a blocker that is itself blocked gets, which
                keeps every header's title column aligned. */}
            <View style={styles.checkboxSlot}>
              <Ionicons name="person-outline" size={iconSize.sm} color={colors.textTertiary} />
            </View>
            <TouchableOpacity
              style={styles.blockerBody}
              onPress={() => resetToPeople(section.person.id)}
              activeOpacity={interaction.activeOpacity}
              accessible
              accessibilityRole="button"
              accessibilityLabel={`Waiting on ${name}`}
              accessibilityHint="Opens their page"
            >
              <Text style={styles.blockerOverline}>Waiting on</Text>
              <Text style={styles.blockerTitle} numberOfLines={2}>{name}</Text>
            </TouchableOpacity>
            {/* Deliberately no "N waiting" badge, unlike a blocker task.
                docs/arch/people.md rules out a header count about people,
                and a number under somebody's name reads as a tally
                against them rather than as a fact about your own list. */}
          </View>

          <View>
            <StackRail />
            {section.data.map(task => (
              <WaiterRow
                key={task.id}
                task={task}
                categoryLabel={labelForCategory(task.category, getCategoryByName)}
                dateLabel={formatTaskDate(task, dayResetTime)}
                projectTitle={task.projectId ? projectTitlesById.get(task.projectId) ?? null : null}
                waitingLabel={waitingSinceLabel(task)}
                onPress={openEditor}
                onRelease={release}
                styles={styles}
                colors={colors}
              />
            ))}
          </View>
        </View>
      );
    }

    const blockerTitle = displayTitleFor(section.blocker);
    // A blocker waiting on something else can't be ticked off from here:
    // it isn't actionable yet, which is the whole meaning of being
    // blocked, and every list in the app already refuses to show it as
    // work. Its slot carries the same hourglass its own row does, so the
    // header still lines up with the ones that do offer the box.
    const blockedItself = isTaskBlocked(section.blocker);
    const wait = describeBlockerWait(section.blocker, { blockedItself, dayResetTime });
    const releasing = section.data.filter(t =>
      liveBlockersOf(t, resolveBlocker).length === 1 && !isWaitingOnPerson(t, resolvePerson)).length;
    return (
      <View style={styles.waitSection}>
        <View style={styles.blockerHeader}>
          {blockedItself ? (
            <View style={styles.checkboxSlot}>
              <Ionicons name="hourglass-outline" size={iconSize.sm} color={colors.textTertiary} />
            </View>
          ) : (
            <TouchableOpacity
              style={styles.checkbox}
              onPress={() => finishBlocker(section.blocker)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: false }}
              // Only the ones this is the last hold on: a task also waiting
              // on another task or on a person just moves on to that.
              accessibilityLabel={`Complete ${blockerTitle}, releasing ${releasing} ${releasing === 1 ? 'task' : 'tasks'}`}
            />
          )}
          <TouchableOpacity
            style={styles.blockerBody}
            onPress={() => openEditor(section.blocker)}
            activeOpacity={interaction.activeOpacity}
            accessible
            accessibilityRole="button"
            accessibilityLabel={`Waiting on ${blockerTitle}, ${wait.text}`}
            accessibilityHint="Opens the blocking task"
          >
            <Text style={styles.blockerOverline}>Waiting on</Text>
            <Text style={styles.blockerTitle} numberOfLines={2}>{blockerTitle}</Text>
            <Text style={[styles.blockerWhen, wait.late && styles.blockerWhenLate]} numberOfLines={1}>
              {wait.text}
            </Text>
          </TouchableOpacity>
          <View style={styles.waitCount}>
            <Text style={styles.waitCountText}>{section.data.length} waiting</Text>
          </View>
        </View>

        <View>
            <StackRail />
          {section.data.map(task => (
            <WaiterRow
              key={task.id}
              task={task}
              categoryLabel={labelForCategory(task.category, getCategoryByName)}
              dateLabel={formatTaskDate(task, dayResetTime)}
              projectTitle={task.projectId ? projectTitlesById.get(task.projectId) ?? null : null}
              waitingLabel={waitingSinceLabel(task)}
              onPress={openEditor}
              onRelease={release}
              styles={styles}
              colors={colors}
            />
          ))}
        </View>
      </View>
    );
  };

  const renderDriftRow = (entry: DriftEntry) => {
    const { primary, secondary } = actionsFor(entry.task);
    const categoryLabel = labelForCategory(entry.task.category, getCategoryByName);
    const projectTitle = entry.task.projectId ? projectTitlesById.get(entry.task.projectId) ?? null : null;
    const title = displayTitleFor(entry.task);
    return (
      <View style={styles.driftRow}>
        <TouchableOpacity
          activeOpacity={interaction.activeOpacity}
          onPress={() => openEditor(entry.task)}
          accessibilityRole="button"
          accessibilityLabel={[`Open ${title}`, categoryLabel, projectTitle].filter(Boolean).join(', ')}
        >
          <Text style={styles.driftTitle} numberOfLines={2}>{title}</Text>
          <View style={styles.driftFacts}>
            {/* The count first because it's the fact the user has lost track
                of; the date is context for it, and absent on a run that
                started before the stamp shipped. */}
            <Text style={styles.driftMeta}>Moved {entry.count} times</Text>
            {entry.since && <Text style={styles.driftMeta}>First put off {format(new Date(entry.since), 'MMM d')}</Text>}
            {rewardsEnabled && isBountyLive(entry.task) && <Text style={styles.driftMeta}>+{bountyCoinsFor(entry.task)} bounty</Text>}
          </View>
          {(categoryLabel || projectTitle) && (
            <View style={styles.metaRow}>
              {categoryLabel && (
                <View style={styles.metaChip}>
                  <CategoryFactIcon category={entry.task.category} color={colors.textSecondary} />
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
          )}
        </TouchableOpacity>
        <PostponeCheckActions primary={primary} secondary={secondary} />
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Stuck" subtitle={subtitle} actions={withScreenSettings(undefined, screenSettings.action)} />
      <ScreenSettingsSheet {...screenSettings.sheet} />

      <PageColors>
      <FlatList
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        refreshControl={pullSearch.refreshControl}
        data={rows}
        keyExtractor={row => row.key}
        contentContainerStyle={rows.length === 0 ? styles.emptyContainer : { paddingBottom: Math.max(tabBarHeight + spacing.md, scrollTop.clearance) }}
        renderItem={({ item }) => {
          if (item.kind === 'heading') {
            return <SectionHeading title={item.label} tone={item.tone} count={item.count} />;
          }
          return (
            <SectionCardRow
              {...(edges.get(item.key) ?? MIDDLE_ROW)}
              lineInset={item.kind === 'wait' ? listRow.text : spacing.md}
            >
              {item.kind === 'wait' ? renderWaitSection(item.section) : renderDriftRow(item.entry)}
            </SectionCardRow>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="file-tray-full-outline"
            title="Nothing is stuck"
            // Says why it can be empty on an install that has been rescheduling
            // things for years: the drift counting only starts when it starts,
            // and a blank screen otherwise reads as broken rather than as clean.
            subtitle={`Tasks waiting on another task or a person appear here, and so do tasks moved to a later day ${threshold} or more times. Counting starts at a task’s first move, so this stays empty for a while.`}
            bottomOffset={tabBarHeight}
          />
        }
      />
      </PageColors>

      {shownPromptTask && (
        <DeliverablePromptSheet
          visible={promptTask !== null}
          task={shownPromptTask}
          onConfirm={(value, reasoning) => {
            const id = shownPromptTask.id;
            setPromptTask(null);
            animateLayout();
            completeTask(id, { deliverableValue: value, deliverableReasoning: reasoning });
          }}
          // Same as the row's: cancelling takes the tap back rather than
          // completing the task with no answer.
          onCancel={() => setPromptTask(null)}
        />
      )}
      <DeliverablePromptQueue {...queueProps} />

      <LazySheet open={editorVisible} warm>
        <TaskEditor
          visible={editorVisible}
          task={editingTask}
          onClose={closeTaskEditor}
        />
      </LazySheet>
      {shownBreakdownId && (
        <TaskBreakdownSheet
          visible={breakdownId !== null}
          taskId={shownBreakdownId}
          manual={!anthropicApiKey}
          onClose={() => setBreakdownId(null)}
        />
      )}
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

interface WaiterRowProps {
  task: Task;
  categoryLabel: string | null;
  dateLabel: string | null;
  /** The project it's filed under, which Drift rows already showed. */
  projectTitle: string | null;
  /**
   * How long this task has been waiting on its person ("Waiting 10 days").
   * On the task, not on the person's heading: that would be a tally about
   * somebody (see docs/arch/people.md); this is a fact about your own task.
   */
  waitingLabel: string | null;
  // Each takes the task it acts on rather than the screen closing over it once
  // per row, so one stable function serves every row and the memo holds.
  onPress: (task: Task) => void;
  onRelease: (task: Task) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}

function waitingSinceLabel(task: Task): string | null {
  if (!task.waitingOnPersonId || !task.waitingOnPersonSince) return null;
  const days = differenceInCalendarDays(getCurrentDayStart(), getDayStart(new Date(task.waitingOnPersonSince)));
  if (days <= 0) return 'Waiting since today';
  return `Waiting ${days} ${days === 1 ? 'day' : 'days'}`;
}

const WaiterRow = React.memo(function WaiterRow({ task, categoryLabel, dateLabel, projectTitle, waitingLabel, onPress, onRelease, styles, colors }: WaiterRowProps) {
  const title = displayTitleFor(task);
  return (
    <View style={styles.waiter}>
      <TouchableOpacity
        style={styles.cardBody}
        onPress={() => onPress(task)}
        activeOpacity={interaction.activeOpacity}
        accessible
        accessibilityRole="button"
        accessibilityLabel={[title, projectTitle, categoryLabel, dateLabel, waitingLabel].filter(Boolean).join(', ')}
      >
        <Text style={styles.taskTitle} numberOfLines={2}>{title}</Text>
        {(categoryLabel || dateLabel || projectTitle || waitingLabel) && (
          <View style={styles.metaRow}>
            {waitingLabel && (
              <View style={styles.metaChip}>
                <Ionicons name="hourglass-outline" size={iconSize.xs} color={colors.textSecondary} />
                <Text style={styles.metaText} numberOfLines={1}>{waitingLabel}</Text>
              </View>
            )}
            {projectTitle && (
              <View style={styles.metaChip}>
                <Ionicons name="briefcase-outline" size={iconSize.xs} color={colors.textSecondary} />
                <Text style={styles.metaText} numberOfLines={1}>{projectTitle}</Text>
              </View>
            )}
            {categoryLabel && (
              <View style={styles.metaChip}>
                <CategoryFactIcon category={task.category} color={colors.textSecondary} />
                <Text style={styles.metaText} numberOfLines={1}>{categoryLabel}</Text>
              </View>
            )}
            {dateLabel && (
              <View style={styles.metaChip}>
                <Ionicons name="calendar-outline" size={iconSize.xs} color={colors.textSecondary} />
                <Text style={styles.metaText} numberOfLines={1}>{dateLabel}</Text>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>
      <HoverTouchable
        style={styles.releaseButton}
        onPress={() => onRelease(task)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel={`Stop ${title} waiting`}
      >
        <Ionicons name="arrow-forward" size={iconSize.sm} color={colors.accent} />
      </HoverTouchable>
    </View>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  emptyContainer: { flexGrow: 1 },
  // A blocker and what waits on it: the last of those clears the hairline under it.
  waitSection: { paddingBottom: spacing.xs },
  blockerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: listRow.gap,
    paddingTop: spacing.smd,
    paddingBottom: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  // The blocker's own completion box, drawn the same way TaskItem draws one —
  // a rounded square in the completion green, empty because a blocker that
  // was ticked wouldn't be blocking anything and the section would be gone.
  checkbox: {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    borderRadius: checkboxRadius(CHECKBOX_SIZE),
    borderCurve: 'continuous',
    borderWidth: border.md,
    borderColor: colors.green,
    flexShrink: 0,
  },
  checkboxSlot: {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  blockerBody: { flex: 1, minWidth: 0 },
  blockerOverline: { color: colors.textSecondary, fontSize: font.smd, lineHeight: lineHeight.smd },
  blockerTitle: {
    color: colors.text,
    fontSize: font.lg,
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.semibold,
  },
  blockerWhen: { color: colors.textSecondary, fontSize: font.smd, lineHeight: lineHeight.smd, marginTop: 1 },
  // Orange is reserved for the one date a task can actually be late for — see
  // describeBlockerWait, which only ever sets `late` for a blown deadline.
  blockerWhenLate: { color: colors.orangeText, fontWeight: fontWeight.medium },
  waitCount: { minHeight: listRow.line, justifyContent: 'center', flexShrink: 0 },
  waitCountText: { color: colors.textSecondary, fontSize: font.smd },
  // Under its blocker's title, on the rail (StackRail), like a stack's rows.
  waiter: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.smd,
    marginLeft: STACK_INDENT,
    paddingVertical: listRow.padY,
    paddingHorizontal: spacing.md,
  },
  cardBody: { flex: 1, minWidth: 0 },
  taskTitle: {
    color: colors.text,
    fontSize: font.lg,
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.medium,
  },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xxs },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  metaText: { color: colors.textSecondary, fontSize: font.smd },
  releaseButton: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  driftRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    gap: spacing.sm,
  },
  driftTitle: { color: colors.text, fontSize: font.lg, lineHeight: lineHeight.md, fontWeight: fontWeight.medium },
  driftFacts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.smd, marginTop: spacing.xxs },
  driftMeta: { color: colors.textSecondary, fontSize: font.smd, lineHeight: lineHeight.smd },
});
