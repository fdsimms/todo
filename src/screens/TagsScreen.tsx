import React, { useState, useMemo, useRef, useCallback } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  Keyboard,
  StyleSheet,
  type GestureResponderEvent,
} from 'react-native';
import { SheetModal } from '../components/SheetModal';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAnswerFirstCompletion } from '../hooks/useAnswerFirstCompletion';
import { DeliverablePromptQueue } from '../components/DeliverablePromptQueue';
import { useTaskStore } from '../store/useTaskStore';
import { bulkSetCategoryOffering } from '../utils/generatedCategoryPrompt';
import { bulkAddTagsAsking, bulkSetPriorityAsking, bulkSetDifficultyAsking } from '../utils/bulkScopePrompt';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskSelection } from '../hooks/useTaskSelection';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useElevatedCellRenderer } from '../hooks/useElevatedCellRenderer';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { PaintSelectionProvider } from '../components/PaintSelection';
import { useShallow } from 'zustand/react/shallow';
import { projectMoveTargets } from '../utils/projectList';
import { useProjectStore } from '../store/useProjectStore';
import { TaskItem } from '../components/TaskItem';
import { TaskEditor, type TaskDraft } from '../components/TaskEditor';
import { QuickAddModal } from '../components/QuickAddModal';
import { LazySheet } from '../components/LazySheet';
import { normalizeTagName } from '../utils/tagRename';
import { BUTTON_LABEL } from '../copy/shared';
import { ScreenHeader } from '../components/ScreenHeader';
import { HubPills } from '../components/HubPills';
import { EmptyState } from '../components/EmptyState';
import { WhichToUseSheet } from '../components/WhichToUseSheet';
import { useWhichToUse } from '../hooks/useWhichToUse';
import { WHICH_TO_USE_LABEL } from '../utils/organizeGuide';
import { BulkActionBar } from '../components/BulkActionBar';
import { QuickAddNameSheet } from '../components/QuickAddNameSheet';
import { NameSheet, type NameRequest } from '../components/NameSheet';
import { Fab, FAB_SIZE } from '../components/Fab';
import { DetailHeader } from '../components/DetailHeader';
import {
  SpotlightOverlay,
  SpotlightProvider,
  SpotlightElevatedView,
  useSpotlightProgress,
} from '../components/SpotlightOverlay';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { confirmBulkSetWhen } from '../utils/scheduleMovePrompt';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { tagColor } from '../utils/tagColor';
import type { Task } from '../types';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { reuseUnchangedLists } from '../utils/stableLists';
import { HoverTouchable } from '../components/HoverTouchable';
import { taskById } from '../utils/taskRows';

// One shared empty array for a task with no subtasks — a fresh `[]` per row per
// render is exactly the identity churn the grouping below exists to avoid.
const NO_SUBTASKS: Task[] = [];

export function TagsScreen() {
  const pullSearch = usePullToSearch();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const whichToUse = useWhichToUse();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  const allTags = useTaskStore(useShallow(s => s.allTags()));
  const applyPendingImport = useTaskStore(s => s.applyPendingImport);
  const dismissPendingImport = useTaskStore(s => s.dismissPendingImport);
  const tasksByTag = useTaskStore(s => s.tasksByTag);
  const addTag = useTaskStore(s => s.addTag);
  const deleteTag = useTaskStore(s => s.deleteTag);
  const bulkCompleteTasks = useTaskStore(s => s.bulkCompleteTasks);
  const bulkMarkMissed = useTaskStore(s => s.bulkMarkMissed);
  const bulkSkipRecurrence = useTaskStore(s => s.bulkSkipRecurrence);
  const bulkMoveToProject = useTaskStore(s => s.bulkMoveToProject);
  const projects = useProjectStore(useShallow(s => s.projects));
  const moveTargets = useMemo(() => projectMoveTargets(projects), [projects]);
  const rewardsEnabled = useSettingsStore(s => s.rewardsEnabled);
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<NameRequest | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  // True while a subtask inside the expanded row is mid-drag; the list has to
  // stop scrolling for the duration (see TaskItem.onSubtaskDragStateChange).
  const [draggingSubtask, setDraggingSubtask] = useState(false);
  const [quickAddVisible, setQuickAddVisible] = useState(false);
  // A new task started from a tag's own page, already carrying the tag.
  const [taskQuickAddVisible, setTaskQuickAddVisible] = useState(false);
  const [editorDraft, setEditorDraft] = useState<Partial<TaskDraft> | null>(null);
  // Stable, so the closed (memoized) editor doesn't re-render with this screen.
  const closeTaskEditor = useCallback(() => {
    setEditorVisible(false);
    setExpandedTaskId(null);
    setEditorDraft(null);
  }, []);
  const tagSeed = useMemo(() => (selectedTag ? { tags: [selectedTag] } : undefined), [selectedTag]);
  const onTaskQuickAddClose = useCallback(() => setTaskQuickAddVisible(false), []);
  const onTaskQuickAddOpenFull = useCallback((draft: TaskDraft) => {
    setTaskQuickAddVisible(false);
    setEditingTask(null);
    setEditorDraft(draft);
    setEditorVisible(true);
  }, []);
  const allTasks = useWorkModeTasks(useWithoutLockedTasks(useTaskStore(s => s.tasks)));
  const {
    selectionMode,
    selectedIds,
    enterSelectionMode,
    toggleSelection,
    exitSelection,
    selectAll,
    deselectAll,
    handleBulkDelete,
    completableCount,
    painting,
    paintProps,
  } = useTaskSelection(allTasks);

  // Bulk completion asks before it drops an answer — see
  // useAnswerFirstCompletion. Selection is left alone until something actually
  // happens: `complete` runs on every path out of the confirm except Cancel,
  // so backing out leaves the selection exactly as it was rather than making
  // the user rebuild it.
  const { requestComplete, queueProps } = useAnswerFirstCompletion();
  const handleBulkComplete = () => {
    const ids = Array.from(selectedIds);
    requestComplete({
      ids,
      complete: skipIds => {
        bulkCompleteTasks(ids.filter(id => !skipIds.includes(id)));
        exitSelection();
      },
    });
  };
  // The list this serves sits inside the tag detail SheetModal this screen
  // renders itself, so the hook is called from outside that sheet: `ownsSheet`,
  // or it reads its own sheet as a cover and switches keyboard handling off
  // for exactly as long as the sheet is open (see the hook's doc comment).
  const keyboardScroll = useKeyboardInsetScroll<FlatList>({ ownsSheet: true, refreshing: pullSearch.pulling });
  const sheetScrollTop = useListScrollToTop(keyboardScroll);
  // Lifts the expanded row's cell above the row below it — this list is a
  // genuine FlatList, unlike Today/Later/a project's own list, so the row
  // itself can't just carry a zIndex style the way ReorderableList's
  // rowElevated does (see useElevatedCellRenderer).
  const elevatedCell = useElevatedCellRenderer<Task>(t => t.id, expandedTaskId);
  // Extra bottom padding so the last rows aren't hidden behind the floating BulkActionBar.
  const selectionListPadding = selectionMode ? tabBarHeight + spacing.sm + bulkBarHeight + spacing.sm : undefined;

  // Collapse any expanded task when navigating away from this tab so it
  // isn't still expanded when the user comes back.
  useFocusEffect(
    useCallback(() => {
      return () => setExpandedTaskId(null);
    }, [])
  );

  const spotlightActive = expandedTaskId !== null && !selectionMode;
  // Every scrim on the screen shares this one animation — see SpotlightOverlay.
  const spotlightProgress = useSpotlightProgress(spotlightActive);

  // The spotlight overlay sits behind the elevated list (zIndex 10), so it
  // never sees taps over the list; the wrapper's onTouchEnd below catches
  // them instead. Raw touch events fire on release regardless of whether the
  // list itself claimed the gesture as a scroll, so without this distance
  // check, scrolling the list would dismiss the spotlight just like an
  // intentional tap outside it.
  const listTouchStart = useRef<{ x: number; y: number } | null>(null);
  const handleListTouchStart = (e: GestureResponderEvent) => {
    const touch = e.nativeEvent.touches[0];
    listTouchStart.current = touch ? { x: touch.pageX, y: touch.pageY } : null;
  };
  const handleListTouchEnd = (e: GestureResponderEvent) => {
    const start = listTouchStart.current;
    const touch = e.nativeEvent.changedTouches[0];
    const moved = start && touch ? Math.hypot(touch.pageX - start.x, touch.pageY - start.y) : 0;
    if (moved < interaction.tapMoveThreshold) setExpandedTaskId(null);
  };

  // Every subtask on this screen, grouped once. Each row used to filter the
  // whole task list for its own children inline, which is O(tasks) per row and
  // — worse — handed the memoized row a fresh array on every render.
  const subtasksPrev = useRef<Map<string, Task[]> | null>(null);
  const subtasksByParent = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of allTasks) {
      if (!t.parentId) continue;
      const list = map.get(t.parentId);
      if (list) list.push(t);
      else map.set(t.parentId, [t]);
    }
    return (subtasksPrev.current = reuseUnchangedLists(subtasksPrev.current, map));
  }, [allTasks]);
  const subtasksOf = (id: string): Task[] => subtasksByParent.get(id) ?? NO_SUBTASKS;

  // The row handlers take the row's own id rather than closing over it, so one
  // callback serves every row — TaskItem is memoized and a fresh arrow per row
  // per render defeats its shallow compare silently, putting every mounted row
  // back to re-rendering on each store write. Empty deps throughout: the expand
  // toggle reaches state only through the functional form of setState, and the
  // editor resolves its task from the store at call time rather than capturing
  // it, so neither can read a stale value from its frozen closure.
  const handleRowPress = useCallback((id: string) => {
    setExpandedTaskId(prev => {
      // A tap landing while a *different* row is spotlighted just dismisses
      // that one, rather than expanding the row that was tapped.
      if (prev !== null && prev !== id) return null;
      return prev === id ? null : id;
    });
  }, []);

  /**
   * The one way out of the tag sheet, and the one place that also closes what
   * is nested inside it. `SheetModal` holds a sheet's closing edge while
   * anything is presented from it, so clearing only `selectedTag` would leave
   * this sheet held open behind an editor nobody can see past.
   */
  const closeTagDetail = useCallback(() => {
    setEditorVisible(false);
    setTaskQuickAddVisible(false);
    setSelectedTag(null);
    if (selectionMode) exitSelection();
  }, [selectionMode, exitSelection]);

  const handleRowEdit = useCallback((id: string) => {
    const task = taskById(useTaskStore.getState().tasks, id);
    if (!task) return;
    setEditingTask(task);
    setEditorVisible(true);
  }, []);

  const handleRowSwipeSelect = useCallback((id: string) => {
    setExpandedTaskId(null);
    enterSelectionMode(id);
  }, [enterSelectionMode]);

  const handleOpenProject = useCallback((projectId: string) => {
    navigation.navigate({ name: 'ProjectDetail', params: { projectId } } as never);
  }, [navigation]);

  const tagTasks = selectedTag ? tasksByTag(selectedTag) : [];

  // Tags are always stored lowercase, so "Errands" and "errands" can't split
  // into two entries.
  const handleAddTag = (name: string) => {
    animateLayout();
    addTag(name.toLowerCase());
  };

  // Renaming reaches every task with the tag, finished ones too, and every
  // rule, view and template that names it (renameTag). Onto a tag that
  // already exists it is a merge, which can't be split again, so that asks.
  const handleRenameTag = (tag: string) => {
    haptics.tap();
    setRenaming({
      title: 'Rename tag',
      initial: tag,
      placeholder: 'Tag name',
      hint: 'Every task with this tag gets the new name, finished ones included.',
      saveLabel: 'Rename',
      // The one name renameTag turns away that isn't the same tag: "#" alone.
      refusal: typed => (normalizeTagName(typed) ? null : 'Type a name after the #.'),
      onSave: typed => {
        const to = normalizeTagName(typed);
        if (!to || to === tag) return;
        const rename = () => {
          if (!useTaskStore.getState().renameTag(tag, to)) return;
          haptics.success();
          animateLayout();
          setSelectedTag(cur => (cur === tag ? to : cur));
        };
        if (!useTaskStore.getState().allTags().includes(to)) { rename(); return; }
        Alert.alert(
          `Merge into “${to}”?`,
          `There’s already a tag called “${to}”. Every task tagged “${tag}” will be tagged “${to}” instead, and the two can’t be separated again.`,
          [
            { text: BUTTON_LABEL.cancel, style: 'cancel' },
            { text: 'Merge', style: 'destructive', onPress: rename },
          ],
        );
      },
    });
  };

  const handleDeleteTag = (tag: string) => {
    haptics.warning();
    confirmDelete({
      title: 'Delete tag',
      message: `Remove “${tag}” from all tasks?`,
      undoable: true,
      onConfirm: () => {
        animateLayout();
        deleteTag(tag);
      },
    });
  };

  return (
    <SpotlightProvider progress={spotlightProgress}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <ScreenHeader
          title="Tags"
          subtitle={allTags.length > 0 ? `${allTags.length} ${allTags.length === 1 ? 'tag' : 'tags'}` : undefined}
          actions={[whichToUse.action]}
        />
        <WhichToUseSheet {...whichToUse.sheet} />
        <HubPills hub="organize" active="Tags" />

        <FlatList
          ref={scrollTop.ref}
          {...scrollTop.listProps}
          refreshControl={pullSearch.refreshControl}
          data={allTags}
          keyExtractor={t => t}
          contentContainerStyle={allTags.length === 0 ? styles.emptyContainer : styles.list}
          ListFooterComponent={
            allTags.length === 0
              ? null
              : <View style={{ height: tabBarHeight + FAB_SIZE + spacing.xl }} />
          }
          ListEmptyComponent={
            <EmptyState
              icon="pricetag"
              title="No tags yet"
              subtitle="Tags work across categories. A task can have as many as you like."
              actionLabel="New tag"
              onAction={() => setQuickAddVisible(true)}
              secondaryActionLabel={WHICH_TO_USE_LABEL}
              secondaryActionIcon="help-circle-outline"
              onSecondaryAction={whichToUse.open}
              bottomOffset={tabBarHeight}
            />
          }
          renderItem={({ item: tag }) => {
            const count = tasksByTag(tag).length;
            const color = tagColor(tag);
            return (
              <TouchableOpacity
                style={styles.tagRow}
                onPress={() => {
                  setExpandedTaskId(null);
                  setSelectedTag(tag);
                }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`${tag}, ${count} ${count === 1 ? 'task' : 'tasks'}`}
                accessibilityHint="Shows tasks with this tag"
              >
                <View style={[styles.tagIcon, { backgroundColor: color + '22' }]}>
                  <Ionicons name="pricetag" size={18} color={color} />
                </View>
                <Text style={styles.tagName}>{tag}</Text>
                <Text style={styles.tagCount}>{count}</Text>
                <HoverTouchable
                  onPress={() => handleDeleteTag(tag)}
                  style={styles.deleteButton}
                  activeOpacity={interaction.activeOpacity}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete tag ${tag}`}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
                </HoverTouchable>
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
              </TouchableOpacity>
            );
          }}
        />

        <Fab
          onPress={() => setQuickAddVisible(true)}
          accessibilityLabel="Add tag"
        />

        <QuickAddNameSheet
          visible={quickAddVisible}
          placeholder="New tag…"
          noun="tag"
          autoCapitalize="none"
          onSubmit={handleAddTag}
          onClose={() => setQuickAddVisible(false)}
        />

        {/* Tag detail modal. Rows are TaskItem, whose own inline title/subtask
            fields can still hold focus when the sheet closes. SheetModal holds
            the close until the keyboard is gone; the dismiss here only starts
            it moving sooner. Full screen rather than a page sheet because an
            expanded row's subtasks are a SortableList, and a page sheet's
            dismissal pan cancels every drag inside it (CLAUDE.md, drag and
            drop). The root already pads for the top inset itself. */}
        <SheetModal
          visible={selectedTag !== null}
          animationType="slide"
          presentationStyle="fullScreen"
          onRequestClose={() => { Keyboard.dismiss(); closeTagDetail(); }}
        >
          <View style={[styles.detailRoot, { paddingTop: insets.top + spacing.md }]}>
            <DetailHeader
              title={selectedTag ?? ''}
              backIcon="close"
              onBack={() => { Keyboard.dismiss(); closeTagDetail(); }}
              leading={selectedTag ? (
                <View style={[styles.tagIconSm, { backgroundColor: tagColor(selectedTag) + '22' }]}>
                  <Ionicons name="pricetag" size={14} color={tagColor(selectedTag)} />
                </View>
              ) : undefined}
              actions={selectedTag && !selectionMode ? (
                <View style={styles.detailActions}>
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => handleRenameTag(selectedTag)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Rename ${selectedTag}`}
                  >
                    <Ionicons name="create-outline" size={22} color={colors.textSecondary} />
                  </HoverTouchable>
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); Keyboard.dismiss(); setTaskQuickAddVisible(true); }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Add a task tagged ${selectedTag}`}
                  >
                    <Ionicons name="add" size={24} color={colors.accent} />
                  </HoverTouchable>
                </View>
              ) : undefined}
            />

            <SpotlightOverlay
              visible={spotlightActive}
              onPress={() => setExpandedTaskId(null)}
            />
            <SpotlightElevatedView
              active={spotlightActive}
              style={styles.listWrapper}
              elevatedStyle={styles.listWrapperElevated}
              // The list sits above the spotlight overlay, so the overlay can't
              // see taps here — catch any touch in the list area instead. The
              // expanded card stops propagation so its own controls keep working.
              onTouchStart={spotlightActive ? handleListTouchStart : undefined}
              onTouchEnd={spotlightActive ? handleListTouchEnd : undefined}
            >
            <PaintSelectionProvider {...paintProps}>
              <FlatList
                ref={sheetScrollTop.ref}
                scrollEnabled={!painting && !draggingSubtask}
                data={tagTasks}
                keyExtractor={t => t.id}
                CellRendererComponent={elevatedCell}
                {...keyboardScroll.props}
                {...sheetScrollTop.listProps}
                contentContainerStyle={[{ flexGrow: 1 }, selectionListPadding !== undefined && { paddingBottom: selectionListPadding }]}
                renderItem={({ item }) => {
                  const subs = subtasksOf(item.id);
                  return (
                    <TaskItem
                      task={item}
                      onApplyImport={applyPendingImport}
                      onDismissImport={dismissPendingImport}
                      onPress={handleRowPress}
                      expanded={expandedTaskId === item.id}
                      spotlightDisabled={expandedTaskId !== null && expandedTaskId !== item.id && !selectionMode}
                      onEdit={handleRowEdit}
                      subtaskCount={subs.length}
                      subtaskDoneCount={subs.filter(t => t.completed).length}
                      subtasks={subs}
                      onSubtaskDragStateChange={setDraggingSubtask}
                      selectionMode={selectionMode}
                      selected={selectedIds.has(item.id)}
                      onSelect={toggleSelection}
                      onSwipeSelect={handleRowSwipeSelect}
                      showProject
                      onOpenProject={handleOpenProject}
                    />
                  );
                }}
                // The footer is only a tap target for dismissing an expanded
                // row, so it has no job on an empty list — and its minHeight
                // would push the empty state off centre.
                ListFooterComponent={
                  tagTasks.length === 0
                    ? null
                    : <TouchableOpacity style={[styles.listFooter, { minHeight: Math.max(120, sheetScrollTop.clearance) }]} activeOpacity={1} onPress={() => setExpandedTaskId(null)} />
                }
                ListFooterComponentStyle={tagTasks.length === 0 ? undefined : styles.listFooterCell}
                ListEmptyComponent={
                  <EmptyState
                    icon="pricetag-outline"
                    title="No active tasks"
                    subtitle="Tasks with this tag show up here. Completed ones are in the Logbook."
                    actionLabel="Add a task"
                    onAction={() => { haptics.tap(); setTaskQuickAddVisible(true); }}
                  />
                }
              />
            </PaintSelectionProvider>
            <ScrollToTopButton {...sheetScrollTop.buttonProps} />
            </SpotlightElevatedView>

            {selectionMode && (
              <BulkActionBar
                selectedCount={selectedIds.size}
                totalCount={tagTasks.length}
                existingTags={allTags}
                onComplete={handleBulkComplete}
                completableCount={completableCount}
                onDelete={handleBulkDelete}
                onSetWhen={(date, segs) => confirmBulkSetWhen(Array.from(selectedIds), date, segs, exitSelection)}
                onSetCategory={category => bulkSetCategoryOffering(Array.from(selectedIds), category, exitSelection)}
                onAddTags={tags => bulkAddTagsAsking(Array.from(selectedIds), tags, exitSelection)}
                onSetPriority={p => bulkSetPriorityAsking(Array.from(selectedIds), p, exitSelection)}
                onSetDifficulty={rewardsEnabled ? d => bulkSetDifficultyAsking(Array.from(selectedIds), d, exitSelection) : undefined}
                onMarkMissed={() => { bulkMarkMissed(Array.from(selectedIds)); exitSelection(); }}
                onSkip={() => { bulkSkipRecurrence(Array.from(selectedIds)); exitSelection(); }}
                moveToProject={{
                  projects: moveTargets,
                  onMove: projectId => { animateLayout(); bulkMoveToProject(Array.from(selectedIds), projectId); exitSelection(); },
                }}
                onSelectAll={() => selectAll(tagTasks.map(t => t.id))}
                onDeselectAll={deselectAll}
                onCancel={exitSelection}
                bottomInset={tabBarHeight}
                onHeightChange={setBulkBarHeight}
              />
            )}
          </View>

          {/* Both are nested inside the tag sheet rather than sitting beside
              it, because both are only ever raised from inside it: the editor
              from a row's pencil (onEdit above), the prompt queue from this
              bulk bar's Complete. As siblings they asked the screen's root
              view controller to present a second sheet while it was already
              presenting this one, which iOS refuses silently — the pencil did
              nothing and the flow wedged, and a bulk completion asked its
              deliverable questions of nobody. Nested rather than hidden so the
              list's scroll offset, the expanded row and the selection survive;
              a hidden sheet's children unmount. See SheetModal. */}
          <DeliverablePromptQueue {...queueProps} />

          {/* Raised from this sheet's header, so it presents from here too. */}
          <NameSheet request={renaming} onClose={() => setRenaming(null)} />

          <LazySheet open={editorVisible} warm>
            <TaskEditor
              visible={editorVisible}
              task={editingTask}
              initialDraft={editorDraft ?? undefined}
              onClose={closeTaskEditor}
            />
          </LazySheet>

          <LazySheet open={taskQuickAddVisible}>
            <QuickAddModal
              visible={selectedTag !== null && taskQuickAddVisible}
              onClose={onTaskQuickAddClose}
              onOpenFull={onTaskQuickAddOpenFull}
              seed={tagSeed}
              seedLabel={selectedTag ? `#${selectedTag}` : null}
            />
          </LazySheet>
        </SheetModal>
        <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
      </View>
    </SpotlightProvider>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  list: {
    paddingTop: spacing.sm,
  },
  // The empty state centres with `flex: 1`, so it needs a full-height content
  // container and none of the list's own padding. See TemplateDetailScreen.
  emptyContainer: { flexGrow: 1 },
  // Same inset-grouped card footprint as TaskItem rows.
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    marginHorizontal: spacing.md,
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
    gap: spacing.md,
  },
  tagIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagName: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.medium,
  },
  tagCount: {
    color: colors.textTertiary,
    fontSize: font.sm,
  },
  deleteButton: {
    padding: 4,
  },
  listWrapper: { flex: 1 },
  listWrapperElevated: { zIndex: 10 },
  // The footer stretches to fill any space left below the last task so a tap
  // anywhere under the list dismisses the expanded-task spotlight.
  listFooterCell: { flexGrow: 1 },
  listFooter: { flexGrow: 1, minHeight: 120 },
  detailRoot: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  detailActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tagIconSm: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
