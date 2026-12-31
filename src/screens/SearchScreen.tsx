// The Search tab: tasks, stacks, projects and the rest of the app as you
// type, with occurrences folded into one row, recent searches, and actions run
// from the query itself. One component of ~520 lines of logic and render:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
//
// The result rows (SearchResultItem, StackResultItem, ElsewhereResultItem,
// ProjectResultItem) are above it.
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  AppState,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CategoryName } from '../components/CategoryMark';
import { NamedIcon } from '../components/CoinIcon';
import { useTaskStore } from '../store/useTaskStore';
import { useProjectStore, projectProgress } from '../store/useProjectStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useShallow } from 'zustand/react/shallow';
import { TaskEditor, type TaskDraft } from '../components/TaskEditor';
import { QuickAddModal } from '../components/QuickAddModal';
import { TaskGroupEditor } from '../components/TaskGroupEditor';
import type { Task, TaskGroup } from '../types';
import type { SearchResult, GroupSearchResult, ProjectSearchResult } from '../utils/fuzzySearch';
import { fuzzySearch, ranksAsActive, searchGroups, searchProjects } from '../utils/fuzzySearch';
import { collapseOccurrences, formatOccurrenceCount, type CollapsedOccurrence } from '../utils/searchCollapse';
import { displayTitleFor, groupRoster, isQuotaPartial, quotaNextDueLabel } from '../utils/visibilityUtils';
import { peopleOn, groupMentionTokens } from '../utils/peopleRegistry';
import { matchPersonMentions } from '../utils/parseTaskInput';
import { mergeRanges } from '../utils/ranges';
import { asksOnCompletion, formatTaskDeliverable } from '../utils/deliverables';
import { formatQuotaProgress } from '../utils/quotaUnit';
import { hoursUnlockLabel } from '../utils/dateUtils';
import { tagColor } from '../utils/tagColor';
import { CardSection } from '../components/CardSection';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading, type SectionTone } from '../components/SectionHeading';
import { PageColors, useCardColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, iconSize, interaction, sectionCard, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { MIDDLE_ROW, cardEdgesByKey } from '../utils/sectionCards';
import { ScreenHeader } from '../components/ScreenHeader';
import { TaskCheckbox, TASK_CHECKBOX_SIZE } from '../components/TaskCheckbox';
import { SearchField } from '../components/SearchField';
import { EmptyState } from '../components/EmptyState';
import { InlineAction } from '../components/InlineAction';
import { HighlightedText } from '../components/HighlightedText';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useStableCallback } from '../hooks/useStableCallback';
import { useEventTaskContext } from '../hooks/useEventTaskContext';
import { useOnCallSwapContext } from '../hooks/useOnCallSwapContext';
import { format } from 'date-fns/format';
import { useFilterField } from '../hooks/useFilterField';
import { useElsewhereSearch } from '../hooks/useElsewhereSearch';
import { SearchSnippet } from '../components/SearchSnippet';
import { useSearchActionReceipts, useSearchActions, useUsualFoodActions } from '../hooks/useSearchActions';
import { SearchActionRow } from '../components/SearchActionRow';
import { openFoodAddFor, openMoodLogFor } from '../utils/searchActionRun';
import { logsFood } from '../utils/searchFood';
import { UsualFoodRows } from '../components/UsualFoodRows';
import { haptics } from '../utils/haptics';
import type { SearchAction } from '../utils/searchActions';
import { openElsewhereResult } from '../navigation/openSearchResult';
import {
  describeElsewhere, sectionPreview, type ElsewhereResult, type ElsewhereSections,
} from '../utils/searchElsewhere';
import { LazySheet } from '../components/LazySheet';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { HoverTouchable } from '../components/HoverTouchable';
import { FactRow } from '../components/FactLines';

// How long the field waits for typing to pause before the expensive
// fuzzySearch recompute runs. The TextInput's own value/onChangeText stay
// bound to the raw `query` state below regardless — this only delays the
// results useMemo, so fast typing never desyncs the controlled input from
// what's on screen while still keeping the recompute off every keystroke.
const SEARCH_DEBOUNCE_MS = 180;

/**
 * Memoized, and every result row below it is, for one reason: this list
 * re-renders on each keystroke once the query settles, and each row does
 * range-highlighting work of its own. The memo only holds if the props keep
 * their identity, so `onPress` takes what it opens rather than the screen
 * closing over it per row.
 */
const SearchResultItem = React.memo(function SearchResultItem({ result, onPress, onOpenProject, onOpenCategory, onTicked, styles, colors }: {
  result: CollapsedOccurrence<SearchResult>;
  onPress: (task: Task) => void;
  /** Opens the project a result is filed under, from its chip. */
  onOpenProject: (projectId: string) => void;
  onOpenCategory: (category: string) => void;
  onTicked: (taskId: string) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  const { task, titleMatches, projectName, projectMatches, notesExcerpt, occurrenceCount } = result;
  const isCompleted = task.completed;
  // A daily target closed out short of its count (see rolloverQuotas) is still
  // `completed`, but a plain green checkmark would read as the same full
  // finish an on-target row gets. Same distinction Logbook's row draws.
  const partial = isQuotaPartial(task);

  const completedDate = task.completedAt
    ? format(new Date(task.completedAt), 'MMM d')
    : null;

  const displayTitle = displayTitleFor(task);
  // An "@name" mention stays literal in the title (see matchPersonMentions'
  // doc comment) and is tinted the same as a matched query term — merged
  // into one range set since the two can overlap (searching "kelsey" with
  // "@Kelsey" in the title), and HighlightedText needs disjoint ranges.
  const titleRanges = useMemo(
    () => mergeRanges([...titleMatches, ...matchPersonMentions(displayTitle, peopleOn(task), groupMentionTokens(task.personIds)).map((m): [number, number] => [m.start, m.end])]),
    [titleMatches, displayTitle, task.personIds]
  );
  const answer = formatTaskDeliverable(task);
  // An "every N hours" task never carries a dueDate (see hoursUnlockLabel's
  // own comment), so the "Due" chip below never fires for one — this is the
  // only fact this row has to say when it comes back.
  const hoursUnlock = isCompleted ? null : hoursUnlockLabel(task);
  // A daily target on pace sits in Later until its next unit falls due, and
  // "Due Oct 3" doesn't say when that is.
  const quotaNext = isCompleted ? null : quotaNextDueLabel(task);
  // What this row stands for besides itself, when it's one date of a repeat
  // (see collapseOccurrences). Null on an ordinary one-off, which is most rows.
  const countLabel = formatOccurrenceCount(occurrenceCount);
  // Which calendar event a rule wrote this row for; null on any other task.
  // An on-call swap task says when its event is, or that it no longer clashes.
  const onCallSwap = useOnCallSwapContext(task);
  const eventContext = useEventTaskContext(task) ?? onCallSwap?.label ?? null;

  const a11yLabel = [
    displayTitle,
    eventContext,
    projectName ? `in ${projectName}` : null,
    task.category ? `in ${task.category}` : null,
    task.archived ? 'archived' : null,
    isCompleted
      ? partial
        ? `fell short at ${formatQuotaProgress(task.progressCount, task.targetCount!, task.targetUnit)}${completedDate ? `, ${completedDate}` : ''}`
        : `completed${completedDate ? ` ${completedDate}` : ''}`
      : null,
    isCompleted && asksOnCompletion(task) ? (answer !== null ? `answered ${answer}` : 'no answer') : null,
    !isCompleted && task.dueDate ? `due ${format(new Date(task.dueDate), 'MMM d')}` : null,
    hoursUnlock ? `unlocks ${hoursUnlock}` : null,
    quotaNext ? `next ${quotaNext}` : null,
    countLabel ? `and ${countLabel}` : null,
  ].filter(Boolean).join(', ');

  return (
    // The card itself is a plain View with two touchables inside it, rather
    // than one touchable wrapping the box — same shape the Logbook row uses,
    // and for the same reason: a TouchableOpacity is `accessible` by default,
    // so a checkbox nested inside one is collapsed into the row's single
    // element and never announced. They also do different things (tick vs.
    // open), which is exactly what two elements are for.
    <View style={styles.resultRow}>
      <View style={styles.statusIcon}>
        <TaskCheckbox task={task} taskLabel={displayTitle} onTicked={onTicked} />
      </View>

      <TouchableOpacity
        style={styles.resultContent}
        onPress={() => onPress(task)}
        activeOpacity={interaction.activeOpacity}
        // The content column only hugs its own text, so this puts the row's
        // vertical padding and its trailing inset back into the tap target.
        // Nothing on the left: that side is the checkbox's, which claims out to
        // the card edge.
        hitSlop={{ top: 12, bottom: 12, right: spacing.md }}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
      >
        <HighlightedText
          text={displayTitle}
          ranges={titleRanges}
          style={[styles.resultTitle, isCompleted && styles.resultTitleDone]}
          highlightStyle={styles.highlight}
          numberOfLines={2}
        />

        <View style={styles.resultMeta}>
          {task.archived && (
            <Text style={styles.archivedLabel}>Archived</Text>
          )}
          {/* Ahead of the tags and dates, and highlighted like the title: a
              result can match on its project's name alone (fuzzySearch scores
              it), and until now that row gave no hint why it was in the list. */}
          {/* Tappable: a result found on a list or project opened only the
              task, with no way from here to the list it lives on. */}
          {projectName && task.projectId && (
            <HoverTouchable
              style={styles.projectChip}
              onPress={() => onOpenProject(task.projectId!)}
              hitSlop={6}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={`Open ${projectName}`}
            >
              <Ionicons
                name="briefcase-outline"
                size={iconSize.xs}
                color={colors.textSecondary}
              />
              <HighlightedText
                text={projectName}
                ranges={projectMatches}
                style={styles.metaText}
                highlightStyle={styles.highlight}
                numberOfLines={1}
              />
            </HoverTouchable>
          )}
          {/* Plain text with its emoji rather than a chip of its own: the
              project-chip-then-category pairing NewTasksBanner already uses.
              A title can be too generic to place on its own ("Follow up"),
              and a task with no project has only this to say where it lives. */}
          {/* Opens the category's page, the way the project chip above opens
              the project. */}
          {task.category && (
            <TouchableOpacity
              onPress={() => onOpenCategory(task.category!)}
              hitSlop={6}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={`Open category ${task.category}`}
            >
              <Text style={styles.metaText} numberOfLines={1}><CategoryName name={task.category} /></Text>
            </TouchableOpacity>
          )}
          {task.tags.slice(0, 3).map(tag => (
            <View key={tag} style={[styles.tagDot, { backgroundColor: tagColor(tag) }]} />
          ))}
          {task.tags.length > 0 && (
            <Text style={styles.metaText}>{task.tags.slice(0, 2).join(', ')}</Text>
          )}
          {isCompleted && completedDate && (
            <Text style={styles.completedLabel}>Done {completedDate}</Text>
          )}
          {/* What the task was completed with, for a decision task (see
              Task.deliverableKind). Search is how anyone finds a task they
              finished months ago, so without this the row you came for is
              found and still doesn't tell you what you decided. Same pill the
              Logbook entry uses, including the "No answer" fallback and the
              lack of a "?" in an answered one (#1735: it read as the decision
              still being open) — gated on isCompleted, since an *outstanding*
              decision task hasn't failed to answer anything, it just hasn't
              run yet. */}
          {isCompleted && asksOnCompletion(task) && (
            answer !== null ? (
              <View style={styles.answerPill}>
                <Text style={styles.answerText} numberOfLines={1}>{answer}</Text>
              </View>
            ) : (
              <Text style={styles.metaText}>No answer</Text>
            )
          )}
          {!isCompleted && task.dueDate && (
            <Text style={styles.metaText}>Due {format(new Date(task.dueDate), 'MMM d')}</Text>
          )}
          {hoursUnlock && (
            <Text style={styles.metaText}>Unlocks {hoursUnlock}</Text>
          )}
          {quotaNext && (
            <Text style={styles.metaText}>Next {quotaNext}</Text>
          )}
          {eventContext && (
            <Text style={styles.metaText} numberOfLines={1}>{eventContext}</Text>
          )}
          {/* Last of the chips and first of the wrapping ones: it's the least
              specific fact on the row, but it's the one that explains why the
              other twenty occurrences aren't here. */}
          {countLabel && (
            <View style={styles.countPill}>
              <Text style={styles.countText}>{countLabel}</Text>
            </View>
          )}
          {/* The excerpt replaces the start-of-notes preview when the notes
              are why the task matched, so the match is the part on screen. */}
          {notesExcerpt ? (
            <HighlightedText
              text={notesExcerpt.text}
              ranges={notesExcerpt.ranges}
              style={styles.notesPreview}
              highlightStyle={styles.notesHighlight}
              numberOfLines={1}
            />
          ) : task.notes.length > 0 && (
            <Text style={styles.notesPreview} numberOfLines={1}>{task.notes}</Text>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
});

const StackResultItem = React.memo(function StackResultItem({ result, onPress, styles, colors }: {
  result: GroupSearchResult;
  onPress: (group: TaskGroup) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  const { group, titleMatches, memberTitles, memberCount } = result;
  const memberLabel = memberCount === 0
    ? 'No tasks yet'
    : `${memberCount} ${memberCount === 1 ? 'task' : 'tasks'}`;
  // The rest of the roster, past the three memberTitles already fetched —
  // never rendered as a hard count past that many, since fuzzySearch's own
  // preview is already capped there.
  const preview = memberTitles.length > 0
    ? memberTitles.join(', ') + (memberCount > memberTitles.length ? '…' : '')
    : null;

  const a11yLabel = [group.title, memberLabel, preview ? `including ${preview}` : null]
    .filter(Boolean).join(', ');

  return (
    <TouchableOpacity
      style={styles.resultRow}
      onPress={() => onPress(group)}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
    >
      <View style={styles.statusIcon}>
        <View style={[styles.stackIcon, { backgroundColor: colors.accentSubtle }]}>
          <Ionicons name="layers-outline" size={iconSize.sm} color={colors.accent} />
        </View>
      </View>

      <View style={styles.resultContent}>
        <HighlightedText
          text={group.title}
          ranges={titleMatches}
          style={styles.resultTitle}
          highlightStyle={styles.highlight}
          numberOfLines={2}
        />

        <View style={styles.resultMeta}>
          <Text style={styles.metaText}>{memberLabel}</Text>
          {preview && (
            <Text style={styles.notesPreview} numberOfLines={1}>{preview}</Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
});

/**
 * A match that isn't a task, stack or project: a screen, a setting, a person,
 * a recipe or a grocery item. The section header above it names the kind, so
 * the meta line only says what tells two of a kind apart.
 */
const ElsewhereResultItem = React.memo(function ElsewhereResultItem({ result, onPress, styles, colors }: {
  result: ElsewhereResult;
  onPress: (result: ElsewhereResult) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  const described = describeElsewhere(result);
  // Written text: only the matched word is shown, and the row says nothing
  // else aloud either (SearchSnippet).
  const written = result.kind === 'journal' || result.kind === 'mood' ? result : null;
  const label = written
    ? `${described.accessibilityKind}${written.snippet ? `, contains ${written.snippet.match}` : ''}`
    : `${result.title}, ${described.accessibilityKind}`;
  return (
    <TouchableOpacity
      style={styles.resultRow}
      onPress={() => onPress(result)}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.statusIcon}>
        <View style={[styles.stackIcon, { backgroundColor: colors.accentSubtle }]}>
          <NamedIcon name={described.icon} size={iconSize.sm} color={colors.accent} />
        </View>
      </View>
      <View style={styles.resultContent}>
        {written ? (
          <SearchSnippet snippet={written.snippet} />
        ) : (
          <HighlightedText
            text={result.title}
            ranges={result.ranges}
            style={styles.resultTitle}
            highlightStyle={styles.highlight}
            numberOfLines={2}
          />
        )}
        {described.sectionMeta.length > 0 && (
          <View style={styles.resultMeta}>
            <FactRow style={styles.metaText} facts={described.sectionMeta} />
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
});

const ProjectResultItem = React.memo(function ProjectResultItem({ result, onPress, styles, colors }: {
  result: ProjectSearchResult;
  onPress: (projectId: string) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  const { project, titleMatches, progress } = result;
  // Same sentence the Projects page's own row says, so a project found here
  // and the same project found there read alike.
  const progressLabel = progress.total === 0
    ? 'No tasks yet'
    : `${progress.done}/${progress.total} done`;
  const state = project.archived ? 'Archived' : project.completed ? 'Completed' : null;

  const a11yLabel = [project.title, progressLabel, state].filter(Boolean).join(', ');

  return (
    <TouchableOpacity
      style={styles.resultRow}
      onPress={() => onPress(project.id)}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
    >
      <View style={styles.statusIcon}>
        <View style={[styles.stackIcon, { backgroundColor: colors.accentSubtle }]}>
          <Ionicons name="briefcase-outline" size={iconSize.sm} color={colors.accent} />
        </View>
      </View>

      <View style={styles.resultContent}>
        <HighlightedText
          text={project.title}
          ranges={titleMatches}
          style={styles.resultTitle}
          highlightStyle={styles.highlight}
          numberOfLines={2}
        />

        <View style={styles.resultMeta}>
          <Text style={styles.metaText}>{progressLabel}</Text>
          {project.category !== null && (
            <Text style={styles.metaText} numberOfLines={1}>{project.category}</Text>
          )}
          {/* Why an archived or completed project is down here rather than at
              the top, said on the row instead of left to be inferred from the
              order. */}
          {state !== null && <Text style={styles.metaText}>{state}</Text>}
          {project.notes.length > 0 && (
            <Text style={styles.notesPreview} numberOfLines={1}>{project.notes}</Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
});

const NO_ROSTERS = new Map<string, Task[]>();

export function SearchScreen() {
  // ==== layout, navigation and stores ====
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const tabBarHeight = useBottomTabBarHeight();
  // A locked project's tasks are not findable until it is unlocked.
  const tasks = useWorkModeTasks(useWithoutLockedTasks(useTaskStore(s => s.tasks)));
  const projects = useProjectStore(s => s.projects);
  const groups = useTaskGroupStore(s => s.groups);
  // Everything this screen draws but the page itself is on a card.
  const colors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // ==== the query field, and the sheets it opens ====
  const searchFilter = useFilterField();
  const query = searchFilter.query;
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorInitialDraft, setEditorInitialDraft] = useState<Partial<TaskDraft> | null>(null);
  // Stable, so the memoized editor isn't re-rendered on every keystroke here.
  const closeEditor = useCallback(() => { setEditorVisible(false); setEditorInitialDraft(null); }, []);
  const [quickAddVisible, setQuickAddVisible] = useState(false);
  const [editingGroup, setEditingGroup] = useState<TaskGroup | null>(null);
  const [groupEditorVisible, setGroupEditorVisible] = useState(false);

  // ==== a query handed over from quick search ====
  // Handed a query by quick search (see QuickSearchModal's footer row).
  // `at` is stamped fresh on every handoff, so searching the same term twice
  // still lands — same trick as resetToToday in navigationRef.ts.
  //
  // Applied during render rather than from an effect because this screen
  // stays mounted in the tab navigator: an effect only runs after the frame
  // is committed, so the user would see one frame of the previous query
  // before it swapped.
  const [handledQueryAt, setHandledQueryAt] = useState<number | undefined>(undefined);
  if (route.params?.at !== undefined && route.params.at !== handledQueryAt) {
    setHandledQueryAt(route.params.at);
    searchFilter.seed(route.params.query ?? '');
  }

  // Retyping a query you just typed would make the handoff a net loss, so the
  // field arrives focused and ready to be refined.
  //
  // Once per hand-off, which the ref holds: a tab coming back from frozen runs
  // its effects again with nothing changed (see FreezeWhenBlurred), and without
  // it every later return to Search raised the keyboard for a hand-off made
  // long before.
  const focusedForQueryAt = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (handledQueryAt === undefined || focusedForQueryAt.current === handledQueryAt) return;
    const timer = setTimeout(() => {
      focusedForQueryAt.current = handledQueryAt;
      searchFilter.inputRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [handledQueryAt]);

  // This screen stays mounted in the tab navigator, so a query left over from
  // the last visit would otherwise still be sitting there next time the tab
  // opens — same "reset on the way out" CalendarScreen uses for its expanded
  // row. Cleared on blur rather than on focus so a handoff from quick search
  // (the `at` effect above) never races this and gets its own query wiped.
  // Only on the way to another tab, though: opening a result that is pushed
  // over this one (a project, a recipe, a person, Settings) blurs it too, and
  // Back from there should land on the results you came from, not an empty
  // field. The root stack's top route says which it was.
  useFocusEffect(useCallback(() => () => {
    const root = navigation.getParent()?.getState();
    if (root && root.routes[root.index]?.name !== 'MainTabs') return;
    searchFilter.clear();
  }, [navigation]));

  // KeyboardAvoidingView only checks the keyboard's real state once, in its
  // own componentDidMount — after that it trusts keyboardWillShow/
  // keyboardWillHide to stay correctly paired for as long as it's mounted.
  // This screen never unmounts (it's a persistent tab), and iOS can drop or
  // duplicate one of those notifications across a background/foreground
  // cycle, leaving its bottom padding stuck applied for a keyboard that
  // isn't actually up any more — which shoves the results/EmptyState area
  // up under the search bar, sometimes for a frame and sometimes for good,
  // since nothing else ever tells it to recheck. Remounting on resume
  // re-runs that mount-time check against the keyboard's real state.
  const [keyboardResyncKey, setKeyboardResyncKey] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') setKeyboardResyncKey(k => k + 1);
    });
    return () => sub.remove();
  }, []);

  // ==== the debounced query and stack rosters ====
  const projectNamesById = useMemo(
    () => new Map(projects.map(p => [p.id, p.title])),
    [projects]
  );

  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);

  // Same collapse StacksScreen uses for its own rows: the roster (one entry
  // per series, no completion tombstones), never the raw groupId-matching
  // rows — see groupRoster. Only built once there is a query for it to
  // answer: a stack's whole history is in here, and the screen sat building it
  // on every task write and every return to the tab with nothing typed.
  const hasQuery = debouncedQuery.trim() !== '';
  const rosterByGroupId = useMemo(() => {
    if (!hasQuery) return NO_ROSTERS;
    const children = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.groupId) continue;
      const list = children.get(t.groupId);
      if (list) list.push(t);
      else children.set(t.groupId, [t]);
    }
    const rosters = new Map<string, Task[]>();
    for (const [groupId, list] of children) {
      rosters.set(groupId, groupRoster(list));
    }
    return rosters;
  }, [tasks, hasQuery]);

  // ==== held ticks and recent searches ====
  // Tasks ticked from these results, kept in the Active section so the tick
  // reads as one — the same hold Today's list keeps over a just-completed row
  // (completionHoldIds). Without it a task ticked near the top of a long list
  // jumps to a Completed section that may be several screens down, which looks
  // like the row vanished rather than like it got done. Dropped when the query
  // moves on: those are new results, and nothing is being held in them.
  const [heldIds, setHeldIds] = useState<ReadonlySet<string>>(new Set());
  const recentSearches = useSettingsStore(useShallow(s => s.recentSearches));
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const pushRecentSearch = useSettingsStore(s => s.pushRecentSearch);
  const clearRecentSearches = useSettingsStore(s => s.clearRecentSearches);

  const hold = useCallback(
    (taskId: string) => setHeldIds(prev => new Set(prev).add(taskId)),
    []
  );
  // The same set back when it is already empty, which it nearly always is: this
  // also runs each time the tab is shown again, and a fresh empty set re-ran
  // the whole search below for nothing.
  useEffect(() => setHeldIds(prev => (prev.size === 0 ? prev : new Set())), [debouncedQuery]);

  // ==== task, stack and project results ====
  // Collapsed the same way the quick-search card collapses, and for the same
  // reason: a daily task is one thing on many days, and reading its rows back
  // one per line buried the rest of the matches under thirty copies of it.
  // The Logbook's own search is deliberately left uncollapsed — history is
  // where every occurrence should be its own line.
  const results: CollapsedOccurrence<SearchResult>[] = useMemo(
    () => collapseOccurrences(
      fuzzySearch(tasks, debouncedQuery, projectNamesById, heldIds),
      tasks,
      heldIds
    ),
    [tasks, debouncedQuery, projectNamesById, heldIds]
  );

  const groupResults: GroupSearchResult[] = useMemo(
    () => searchGroups(groups, debouncedQuery, rosterByGroupId),
    [groups, debouncedQuery, rosterByGroupId]
  );

  // Only computed for the projects that actually matched, rather than for the
  // whole board on every keystroke: projectProgress filters the entire task
  // list and walks a previousOccurrenceId chain per member, and a search runs
  // on every debounced change.
  const projectResults: ProjectSearchResult[] = useMemo(() => {
    const matched = searchProjects(projects, debouncedQuery, new Map());
    const progress = new Map(matched.map(r => [r.project.id, projectProgress(r.project.id, tasks)]));
    return matched.map(r => ({ ...r, progress: progress.get(r.project.id)! }));
  }, [projects, debouncedQuery, tasks]);

  // ==== results from elsewhere in the app ====
  // Screens, settings, people, recipes and groceries, searchable where the
  // side menu still offers them (see useElsewhereSearch).
  const elsewhere = useElsewhereSearch(debouncedQuery, true);
  // Which of those sections the user opened past their first few rows. A new
  // query is a new set of results, so it starts folded again.
  const [expandedSections, setExpandedSections] = useState<ReadonlySet<keyof ElsewhereSections>>(new Set());
  useEffect(() => setExpandedSections(prev => (prev.size === 0 ? prev : new Set())), [debouncedQuery]);
  const expandSection = useCallback((section: keyof ElsewhereSections) => {
    setExpandedSections(prev => new Set(prev).add(section));
  }, []);
  const elsewhereCount = elsewhere.goTo.length + elsewhere.people.length
    + elsewhere.recipes.length + elsewhere.groceries.length + elsewhere.diary.length;

  // ==== actions from the query ====
  // Things the query can do rather than find ("take aleve", "buy milk"); see
  // searchActions.ts. A row that ran stays put with an Undo, cleared with the
  // query.
  const { actions, onSubmit: submitAction, descriptions: actionDescriptions, describe: describeAction } = useSearchActions(debouncedQuery, true);
  const { receipts, run: runReceipt, undo: undoAction, followUp: followUpAction } = useSearchActionReceipts(debouncedQuery);
  const runAction = useCallback((action: SearchAction) => {
    if (action.kind === 'mood') {
      haptics.tap();
      openMoodLogFor(action);
      return;
    }
    if (action.kind === 'food' && (action.open || !logsFood(action))) {
      haptics.tap();
      openFoodAddFor(action);
      return;
    }
    void runReceipt(action);
  }, [runReceipt]);
  // Read again on each visit: this tab stays mounted behind the others.
  const usual = useUsualFoodActions(useIsFocused() && query.trim().length === 0);

  // ==== result sections ====
  const isActive = (r: SearchResult) => ranksAsActive(r.task, heldIds);
  const activeResults = results.filter(isActive);
  // Open but on a branch that wasn't taken (Task.answerGate): their own
  // section, since "Completed" would say something untrue about them.
  const notNeededResults = results.filter(r => !isActive(r) && !r.task.completed);
  const completedResults = results.filter(r => !isActive(r) && r.task.completed);

  const listData: ListItem[] = useMemo(() => {
    if (results.length === 0 && groupResults.length === 0 && projectResults.length === 0
      && elsewhereCount === 0 && actions.length === 0) {
      return [];
    }
    const items: ListItem[] = [];
    // Ahead of everything: a query that reads as something to do ("buy milk")
    // was typed to do it, and there are never more than a few.
    if (actions.length > 0) {
      items.push({ type: 'sectionHeader', label: 'Actions', tone: 'gold' });
      actions.forEach(action => items.push({ type: 'action', action }));
    }
    const pushSection = (section: keyof ElsewhereSections, label: string, tone: SectionTone) => {
      const all = elsewhere[section];
      if (all.length === 0) return;
      const { shown, hidden } = sectionPreview(all, expandedSections.has(section));
      items.push({ type: 'sectionHeader', label, tone });
      shown.forEach(r => items.push({ type: 'elsewhere', result: r }));
      if (hidden > 0) items.push({ type: 'showMore', section, hidden });
    };
    // Screens and settings first: a query that names a place is asking to go
    // there, and there are rarely more than one or two.
    pushSection('goTo', 'Go to', 'gray');
    // Stacks lead: a title match on a stack is almost always a navigational
    // lookup ("where's my packing list"), so it surfaces before the task
    // results rather than being buried under Active/Completed.
    if (groupResults.length > 0) {
      items.push({ type: 'sectionHeader', label: 'Stacks', tone: 'teal' });
      groupResults.forEach(r => items.push({ type: 'groupResult', result: r }));
    }
    // Same argument as the stacks above, one container out: a title match on a
    // project is a navigational lookup ("where did I put the kitchen stuff"),
    // and its own tasks are almost certainly in the Active section below.
    if (projectResults.length > 0) {
      items.push({ type: 'sectionHeader', label: 'Projects', tone: 'purple' });
      projectResults.forEach(r => items.push({ type: 'projectResult', result: r }));
    }
    if (activeResults.length > 0) {
      items.push({ type: 'sectionHeader', label: 'Active', tone: 'blue' });
      activeResults.forEach(r => items.push({ type: 'result', result: r }));
    }
    // After live tasks and before finished ones: the app is a task list
    // first, so these never push active work down the screen, but they're
    // more likely to be what was meant than a task done months ago.
    pushSection('people', 'People', 'rose');
    pushSection('recipes', 'Recipes', 'coral');
    pushSection('groceries', 'Groceries', 'green');
    pushSection('diary', 'Journal and mood notes', 'teal');
    if (notNeededResults.length > 0) {
      items.push({ type: 'sectionHeader', label: 'Not needed', tone: 'gray' });
      notNeededResults.forEach(r => items.push({ type: 'result', result: r }));
    }
    if (completedResults.length > 0) {
      items.push({ type: 'sectionHeader', label: 'Completed', tone: 'gray' });
      completedResults.forEach(r => items.push({ type: 'result', result: r }));
    }
    return items;
    // heldIds too: it's what decides which section a completed row sits in.
  }, [results, groupResults, projectResults, heldIds, elsewhere, elsewhereCount, expandedSections, actions]);

  const edges = useMemo(
    () => cardEdgesByKey(listData, listItemKey, item => (item.type === 'sectionHeader' ? 'heading' : 'row')),
    [listData],
  );

  // ==== remembering a query ====
  // A query is worth keeping once it has actually found something: recorded
  // when a result is opened, and when the field is submitted. Deliberately not
  // on every keystroke — the field is debounced but still runs a search per
  // character, and storing those would fill the list with the prefixes of one
  // word ("m", "mi", "mil", "milk") instead of the searches themselves.
  const rememberQuery = useCallback(() => pushRecentSearch(query), [query]);
  // Return runs a lone action the query asked for in words, once the debounce
  // has caught up so it can't run one for a query already typed past.
  const handleSubmit = () => {
    if (submitAction && query === debouncedQuery && !receipts.has(submitAction.key)) {
      runAction(submitAction);
      return;
    }
    rememberQuery();
  };

  // ==== open handlers and quick add ====
  // The three below are handed to memoized rows, so they have to keep their
  // identity across a render the query didn't change — see the note on
  // `SearchResultItem`. Each takes what it opens rather than being closed over
  // it, which is what lets one function serve every row.
  const openTask = useCallback((task: Task) => {
    rememberQuery();
    setEditingTask(task);
    setEditorVisible(true);
  }, [rememberQuery]);

  const openGroup = useCallback((group: TaskGroup) => {
    rememberQuery();
    setEditingGroup(group);
    setGroupEditorVisible(true);
  }, [rememberQuery]);

  const openCategory = useCallback((category: string) => {
    rememberQuery();
    (navigation as any).navigate('CategoryDetail', { category });
  }, [rememberQuery, navigation]);

  const openProject = useCallback((projectId: string) => {
    rememberQuery();
    (navigation as any).navigate('ProjectDetail', { projectId });
  }, [rememberQuery, navigation]);

  const openElsewhere = useCallback((result: ElsewhereResult) => {
    rememberQuery();
    openElsewhereResult(navigation, result);
  }, [rememberQuery, navigation]);

  const handleQuickAddOpenFull = (draft: TaskDraft) => {
    setQuickAddVisible(false);
    setEditingTask(null);
    setEditorInitialDraft(draft);
    setEditorVisible(true);
  };
  // Stable, because QuickAddModal is memoized and stays mounted while hidden:
  // a fresh prop each render would re-render the hidden sheet with this screen.
  const onQuickAddClose = useStableCallback(() => setQuickAddVisible(false));
  const onQuickAddOpenFull = useStableCallback(handleQuickAddOpenFull);

  // ==== rows and the empty state ====
  const renderItem = ({ item }: { item: ListItem }) => (item.type === 'sectionHeader' ? (
    <SectionHeading title={item.label} tone={item.tone} />
  ) : (
    <SectionCardRow {...(edges.get(listItemKey(item)) ?? MIDDLE_ROW)} lineInset={RESULT_TEXT_INSET}>
      {renderRow(item)}
    </SectionCardRow>
  ));
  const renderRow = (item: Exclude<ListItem, { type: 'sectionHeader' }>) => {
    if (item.type === 'action') {
      return (
        <SearchActionRow
          action={item.action}
          description={actionDescriptions.get(item.action.key)!}
          describe={describeAction}
          receipt={receipts.get(item.action.key) ?? null}
          layout="list"
          onRun={runAction}
          onUndo={undoAction}
          onFollowUp={followUpAction}
        />
      );
    }
    if (item.type === 'elsewhere') {
      return (
        <ElsewhereResultItem
          result={item.result}
          onPress={openElsewhere}
          styles={styles}
          colors={colors}
        />
      );
    }
    if (item.type === 'showMore') {
      return (
        <View style={styles.showMoreRow}>
          <InlineAction
            label={`Show ${item.hidden} more`}
            variant="neutral"
            onPress={() => expandSection(item.section)}
          />
        </View>
      );
    }
    if (item.type === 'groupResult') {
      return (
        <StackResultItem
          result={item.result}
          onPress={openGroup}
          styles={styles}
          colors={colors}
        />
      );
    }
    if (item.type === 'projectResult') {
      return (
        <ProjectResultItem
          result={item.result}
          onPress={openProject}
          styles={styles}
          colors={colors}
        />
      );
    }
    return (
      <SearchResultItem
        result={item.result}
        onPress={openTask}
        onOpenProject={openProject}
        onOpenCategory={openCategory}
        onTicked={hold}
        styles={styles}
        colors={colors}
      />
    );
  };

  const showEmpty = query.trim().length > 0 && results.length === 0
    && groupResults.length === 0 && projectResults.length === 0 && elsewhereCount === 0
    && actions.length === 0;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Search" />

      <PageColors>
      <SearchField
        style={styles.searchBar}
        placeholder="Search everything"
        field={searchFilter}
        onSubmitEditing={handleSubmit}
      />

      {/* EmptyState centers its "Create task" button vertically in whatever
          height it's given — on iOS that height doesn't shrink for the
          keyboard on its own, so with the search field still focused (the
          common case: you typed a query, got no results) the button centered
          on the full screen height landed underneath the keyboard, out of
          reach. KeyboardAvoidingView pads the bottom by the keyboard's
          height, so EmptyState re-centers above it instead. */}
      <KeyboardAvoidingView
        key={keyboardResyncKey}
        style={styles.keyboardAvoiding}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {showEmpty ? (
          <EmptyState
            key="no-results"
            icon="search-outline"
            title="No results"
            subtitle={`Nothing matches “${query}”`}
            actionLabel="New task"
            onAction={() => setQuickAddVisible(true)}
            bottomOffset={tabBarHeight}
          />
        ) : query.trim().length === 0 ? (
          recentSearches.length > 0 || usual.actions.length > 0 ? (
            <ScrollView key="idle" keyboardShouldPersistTaps="handled">
            <UsualFoodRows
              view={usual}
              receipts={receipts}
              layout="list"
              onRun={runAction}
              onUndo={undoAction}
              onFollowUp={followUpAction}
            />
            {recentSearches.length > 0 && (
            <CardSection
              title="Recent"
              lineInset={RECENT_TEXT_INSET}
              right={(
                <TouchableOpacity
                  onPress={clearRecentSearches}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel="Clear recent searches"
                >
                  <Text style={styles.recentsClear}>Clear</Text>
                </TouchableOpacity>
              )}
            >
              {recentSearches.map(q => (
                <TouchableOpacity
                  key={q}
                  style={styles.recentRow}
                  onPress={() => searchFilter.seed(q)}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel={`Search again for ${q}`}
                >
                  <Ionicons name="time-outline" size={iconSize.sm} color={colors.textSecondary} />
                  <Text style={styles.recentText} numberOfLines={1}>{q}</Text>
                </TouchableOpacity>
              ))}
            </CardSection>
            )}
            </ScrollView>
          ) : (
            <EmptyState
              key="prompt"
              icon="search-outline"
              title="Search everything"
              subtitle={kitchenEnabled
                ? 'Tasks, stacks, projects, people, recipes, groceries, screens and settings'
                : 'Tasks, stacks, projects, people, screens and settings'}
              bottomOffset={tabBarHeight}
            />
          )
        ) : (
          <FlatList
            ref={scrollTop.ref}
            {...scrollTop.listProps}
            data={listData}
            keyExtractor={listItemKey}
            renderItem={renderItem}
            contentContainerStyle={{ paddingBottom: scrollTop.clearance }}
            // The action rows' receipts live outside `listData`, and a row that
            // just ran has to redraw as "Recorded …" with its Undo.
            extraData={receipts}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          />
        )}
      </KeyboardAvoidingView>
      </PageColors>

      <LazySheet open={editorVisible} warm>
        <TaskEditor
          visible={editorVisible}
          task={editingTask}
          initialDraft={editorInitialDraft}
          onClose={closeEditor}
        />
      </LazySheet>

      <LazySheet open={groupEditorVisible}>
        <TaskGroupEditor
          visible={groupEditorVisible}
          group={editingGroup}
          onClose={() => { setGroupEditorVisible(false); setEditingGroup(null); }}
        />
      </LazySheet>

      <LazySheet open={quickAddVisible}>
        <QuickAddModal
          visible={quickAddVisible}
          onClose={onQuickAddClose}
          onOpenFull={onQuickAddOpenFull}
          initialTitle={query}
        />
      </LazySheet>
      <ScrollToTopButton {...scrollTop.buttonProps} />
    </View>
  );
}

type ListItem =
  | { type: 'sectionHeader'; label: string; tone: SectionTone }
  | { type: 'result'; result: CollapsedOccurrence<SearchResult> }
  | { type: 'groupResult'; result: GroupSearchResult }
  | { type: 'projectResult'; result: ProjectSearchResult }
  | { type: 'elsewhere'; result: ElsewhereResult }
  | { type: 'showMore'; section: keyof ElsewhereSections; hidden: number }
  | { type: 'action'; action: SearchAction };

function listItemKey(item: ListItem): string {
  switch (item.type) {
    case 'sectionHeader': return `h-${item.label}`;
    case 'groupResult': return `g-${item.result.group.id}`;
    case 'projectResult': return `p-${item.result.project.id}`;
    case 'elsewhere': return `e-${item.result.key}`;
    case 'showMore': return `m-${item.section}`;
    case 'action': return `a-${item.action.key}`;
    default: return item.result.task.id;
  }
}

/** Where a row's words start, which is where the hairline between two rows does. */
const RESULT_TEXT_INSET = spacing.md + TASK_CHECKBOX_SIZE + spacing.sm;
const RECENT_TEXT_INSET = spacing.md + iconSize.sm + spacing.sm;

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  keyboardAvoiding: { flex: 1 },

  searchBar: {
    marginHorizontal: sectionCard.inset,
    marginTop: spacing.sm,
  },

  showMoreRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },

  // The empty-field state: what you searched for last, offered back in a card
  // like the results', one line each because a query is one line.
  recentsClear: {
    color: colors.sections.gray.ink,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
    paddingTop: 3,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  recentText: { ...rowTitle(colors), flex: 1 },

  // Same flat footprint as TaskItem rows.
  resultRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.bg,
    paddingVertical: spacing.smd,
    paddingRight: spacing.md,
    gap: spacing.sm,
  },
  statusIcon: {
    marginLeft: spacing.md,
    paddingTop: 1,
  },
  // Same slot the checkbox sits in, for a stack result's icon badge.
  stackIcon: {
    width: TASK_CHECKBOX_SIZE,
    height: TASK_CHECKBOX_SIZE,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultContent: { flex: 1, gap: 3 },
  resultTitle: { ...rowTitle(colors) },
  resultTitleDone: {
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  highlight: {
    color: colors.accent,
    fontWeight: '700',
  },
  resultMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  // Same icon + label pairing TaskItem's meta chips use, at this row's own
  // meta colour. flexShrink so a long project name gives way to the tags and
  // dates rather than wrapping the row on its own.
  projectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  tagDot: { width: 7, height: 7, borderRadius: 4 },
  metaText: { ...rowMeta(colors) },
  // The same tinted pill the Logbook entry wears, so a decision looks like one
  // wherever it's read back. The "?" needs the enclosure: loose in a meta row
  // it reads as uncertainty about the value beside it rather than as a label
  // on it.
  answerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.xsm,
    paddingVertical: 1,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
    flexShrink: 1,
  },
  answerText: { color: colors.accent, fontSize: font.xs, fontWeight: fontWeight.medium, flexShrink: 1 },
  completedLabel: { color: colors.greenText, fontSize: font.xs },
  // The neutral twin of answerPill, and the same shape the quick-search card's
  // count wears. Enclosed rather than loose: "4 more dates" sitting next to
  // "Due Aug 26" otherwise reads as a qualifier on that date.
  countPill: {
    paddingHorizontal: spacing.xsm,
    paddingVertical: 1,
    borderRadius: radius.full,
    backgroundColor: colors.bgSunken,
  },
  countText: { ...rowMeta(colors) },
  archivedLabel: { color: colors.orangeText, fontSize: font.xs, fontWeight: fontWeight.semibold },
  notesPreview: { ...rowMeta(colors), flex: 1 },
  notesHighlight: { color: colors.accent, fontWeight: fontWeight.semibold },
});
