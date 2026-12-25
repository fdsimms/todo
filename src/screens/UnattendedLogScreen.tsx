import React, { useMemo, useState, useCallback } from 'react';
import { View, Text, SectionList, StyleSheet, Alert } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { useShallow } from 'zustand/react/shallow';
import { useUnattendedStore } from '../store/useUnattendedStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { InlineAction } from '../components/InlineAction';
import { agentUndoLabel, agentUndoPlan, revertBatch, revertableInBatch, type AgentUndo, type AgentUndoReaders } from '../utils/agentUndo';
import { agentUndoReaders, applyAgentUndo } from '../utils/agentUndoRun';
import { useProjectStore } from '../store/useProjectStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useMoodStore } from '../store/useMoodStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { HubPills } from '../components/HubPills';
import { EmptyState } from '../components/EmptyState';
import { ActivitySourceSheet } from '../components/ActivitySourceSheet';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading } from '../components/SectionHeading';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { spacing, font, lineHeight, fontWeight, iconSize, radius, interaction, sectionCard, flattenOverlay, type Colors } from '../theme';
import { rowEdges } from '../utils/sectionCards';
import { pastDayHeading } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { GENERATED_KIND_SPECS } from '../utils/generatedTasks';
import { LEDGER_MAX_DAYS } from '../utils/retention';
import {
  AGENT_FILTER,
  AGENT_SOURCE,
  UNATTENDED_ACTION_SPECS,
  describeUnattendedEntry,
  filterUnattended,
  hasAgentEntries,
  unattendedDays,
  unattendedIcon,
  unattendedKinds,
  unattendedSummary,
} from '../utils/unattendedLedger';
import type { ActivityFilter } from '../utils/unattendedLedger';
import type { UnattendedEntry } from '../types';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from '../components/HoverTouchable';

/**
 * What the app did while nobody was looking.
 *
 * Twenty generators, the expiry sweep and the completed-task purge write and
 * delete rows unattended, and until this there was no account of any of it: a
 * task appeared on Today and the only way to work out which generator wrote it
 * was to recognise the wording. This is the answer to "where did that come
 * from" and to "what took the other one".
 *
 * A History hub member rather than a Settings page, because it is a record of
 * things that happened, which is what that hub is. The generator *switches*
 * are on Automations (the sparkles button, which links back here); this says
 * what they did, and names each one in the same words its switch uses so the
 * two can be read against each other.
 *
 * `src/utils/unattendedLedger.ts` decides how a row reads and
 * `UnattendedEntry` in types holds the three rules deciding what gets one.
 */
export function UnattendedLogScreen() {
  const pullSearch = usePullToSearch();
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('UnattendedLog', 'Activity settings');
  const entries = useUnattendedStore(useShallow(s => s.entries));
  const clearAll = useUnattendedStore(s => s.clearAll);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const colors = useColors();
  const cardColors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rowStyles = useMemo(() => makeRowStyles(cardColors), [cardColors]);

  const [kind, setKind] = useState<ActivityFilter>(null);
  const [sourceOpen, setSourceOpen] = useState(false);

  // What an agent's entry is about is read back from the store that owns it, so
  // the undo is offered only while that record is still how the agent left it
  // (agentUndo.ts). The slices are subscribed to so a row re-judges itself when
  // one changes, and read only when an agent row is in the list.
  const hasAgentRows = useMemo(() => hasAgentEntries(entries), [entries]);
  const tasks = useTaskStore(s => s.tasks);
  const projects = useProjectStore(s => s.projects);
  const groceryEntries = useGroceryStore(s => s.listEntries);
  const groceryItems = useGroceryStore(s => s.items);
  const itemBoxes = useGroceryStore(s => s.itemProducts);
  const leftovers = useLeftoverStore(s => s.leftovers);
  const meals = useMealPlanStore(s => s.entries);
  const foods = useFoodLogStore(s => s.entries);
  const moods = useMoodStore(s => s.logs);
  const doses = useMedicationStore(s => s.logs);
  const titleRules = useSettingsStore(s => s.titleRules);
  const weatherRules = useSettingsStore(s => s.weatherRules);
  const eventRules = useSettingsStore(s => s.eventRules);
  const healthRules = useSettingsStore(s => s.healthRules);
  const screenTimeRules = useSettingsStore(s => s.screenTimeRules);
  // Notes live in a synced setting rather than a store, so an undo bumps this
  // to make the rows read again.
  const [undoCount, setUndoCount] = useState(0);
  const readers = useMemo(
    () => (hasAgentRows ? agentUndoReaders() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasAgentRows, tasks, projects, groceryEntries, groceryItems, itemBoxes, leftovers, meals, foods, moods, doses, titleRules, weatherRules, eventRules, healthRules, screenTimeRules, undoCount],
  );

  // The newest row of each confirmed agent call that changed more than one
  // thing still open to an undo carries "Undo all", so one action per request
  // rather than one on every row of it.
  const batchHeads = useMemo(() => {
    const heads = new Map<string, number>();
    if (!readers) return heads;
    const planFor = (e: UnattendedEntry) => agentUndoPlan(e, readers);
    const seen = new Set<string>();
    for (const e of entries) {
      // The head has to be a row that shows an undo of its own, or the button
      // would have nowhere to sit.
      if (!e.batchId || seen.has(e.batchId)) continue;
      if (planFor(e).kind === 'none') continue;
      seen.add(e.batchId);
      const n = revertableInBatch(entries, e.batchId, planFor);
      if (n >= 2) heads.set(e.id, n);
    }
    return heads;
  }, [entries, readers]);

  const handleRevertBatch = useCallback((entry: UnattendedEntry, count: number) => {
    const batchId = entry.batchId;
    if (!batchId) return;
    Alert.alert(
      `Undo ${count} changes?`,
      'Puts back everything Claude changed in this request, except anything you changed since.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Undo all',
          onPress: () => {
            // Read from the stores at each step, so the second of two edits to
            // one task is judged against the task the first one just restored.
            const result = revertBatch(
              useUnattendedStore.getState().entries,
              batchId,
              e => agentUndoPlan(e, agentUndoReaders()),
              applyAgentUndo,
            );
            setUndoCount(n => n + 1);
            haptics.success();
            if (result.skipped > 0) {
              Alert.alert(
                `Undid ${result.reverted}`,
                `${result.skipped} ${result.skipped === 1 ? 'change was' : 'changes were'} left as ${result.skipped === 1 ? 'it is' : 'they are'} because ${result.skipped === 1 ? 'it' : 'they'} changed since.`,
              );
            }
          },
        },
      ],
    );
  }, []);

  const handleRevert = useCallback((entry: UnattendedEntry, plan: AgentUndo) => {
    if (plan.kind === 'none') return;
    const copy = undoCopy(entry, plan);
    Alert.alert(copy.title, copy.message, [
      { text: BUTTON_LABEL.cancel, style: 'cancel' },
      {
        text: agentUndoLabel(plan) ?? 'Undo',
        style: copy.destructive ? 'destructive' : 'default',
        onPress: () => { applyAgentUndo(plan); setUndoCount(n => n + 1); haptics.success(); },
      },
    ]);
  }, []);

  const kinds = useMemo(() => unattendedKinds(entries), [entries]);
  const filtered = useMemo(() => filterUnattended(entries, kind), [entries, kind]);

  const sections = useMemo(
    () => unattendedDays(filtered, dayResetTime).map(day => ({
      key: day.dayKey,
      ...pastDayHeading(day.dayKey, new Date(), dayResetTime),
      data: day.entries,
    })),
    [filtered, dayResetTime],
  );

  // Only the generators actually present are offered: a filter listing all
  // twenty would mostly be rows that select nothing. Claude's rows go first
  // when there are any, since they are the ones with no generator to name.
  const sourceOptions = useMemo(
    () => [
      ...(hasAgentRows ? [{ key: AGENT_FILTER, label: AGENT_SOURCE }] : []),
      ...kinds.map(k => ({ key: k, label: GENERATED_KIND_SPECS[k].label })),
    ],
    [kinds, hasAgentRows],
  );
  const filterLabel = kind === null
    ? 'All sources'
    : kind === AGENT_FILTER ? AGENT_SOURCE : GENERATED_KIND_SPECS[kind].label;

  const navigation = useNavigation();
  const openAutomations = useCallback(() => {
    navigation.navigate('Automations' as never);
  }, [navigation]);

  const handleClear = useCallback(() => {
    confirmDelete({
      title: 'Clear activity?',
      message: 'This removes the record of what the app did. It changes no tasks.',
      confirmLabel: 'Clear',
      onConfirm: () => { haptics.warning(); clearAll(); setKind(null); },
    });
  }, [clearAll]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Activity"
        subtitle={entries.length === 0 ? undefined : unattendedSummary(filtered)}
        actions={withScreenSettings([
          ...(entries.length > 0
            ? [{ icon: 'trash-outline' as const, onPress: handleClear, accessibilityLabel: 'Clear activity' }]
            : []),
          { icon: 'sparkles-outline', onPress: openAutomations, accessibilityLabel: 'Automations' },
        ], screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <PageColors>
      <HubPills hub="history" active="UnattendedLog" />

      {sourceOptions.length > 1 && (
        <View style={styles.filter}>
          <HoverTouchable
            style={[styles.sourceButton, kind !== null && styles.sourceButtonActive]}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setSourceOpen(true); }}
            accessibilityRole="button"
            accessibilityLabel={`Source: ${filterLabel}`}
          >
            <Ionicons name="funnel-outline" size={iconSize.sm} color={kind === null ? colors.textSecondary : colors.accent} />
            <Text style={[styles.sourceText, kind !== null && styles.sourceTextActive]} numberOfLines={1}>
              {filterLabel}
            </Text>
            <Ionicons name="chevron-down" size={iconSize.sm} color={colors.textSecondary} />
          </HoverTouchable>
        </View>
      )}
      <ActivitySourceSheet
        visible={sourceOpen && sourceOptions.length > 1}
        onClose={() => setSourceOpen(false)}
        options={sourceOptions}
        selected={kind}
        onSelect={key => setKind(key as ActivityFilter)}
      />

      <SectionList
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        refreshControl={pullSearch.refreshControl}
        sections={sections}
        keyExtractor={item => item.id}
        contentContainerStyle={
          sections.length === 0
            ? styles.emptyContainer
            : { paddingBottom: Math.max(tabBarHeight + spacing.xl, scrollTop.clearance) }
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <SectionHeading title={section.title} aside={section.date} tone={section.isToday ? 'gold' : 'gray'} count={section.data.length} />
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <SectionCardRow {...rowEdges(index, section.data.length, true)} lineInset={ROW_TEXT_INSET}>
            <ActivityRow
              entry={item}
              readers={item.actor === 'agent' ? readers : null}
              onRevert={handleRevert}
              batchCount={batchHeads.get(item.id) ?? 0}
              onRevertBatch={handleRevertBatch}
              styles={rowStyles}
              colors={cardColors}
            />
          </SectionCardRow>
        )}
        ListFooterComponent={
          sections.length === 0 ? null : (
            <Text style={styles.footer}>
              Activity is kept for {LEDGER_MAX_DAYS} days.
            </Text>
          )
        }
        ListEmptyComponent={
          kind !== null ? (
            <EmptyState
              icon="funnel-outline"
              title="Nothing from this source"
              subtitle="This source hasn’t added or cleared anything in the days shown."
              bottomOffset={tabBarHeight}
            />
          ) : (
            <EmptyState
              icon="time-outline"
              title="Nothing yet"
              subtitle="Tasks the app adds or clears on its own, with the setting that did it. Includes changes Claude makes through your sync server."
              bottomOffset={tabBarHeight}
            />
          )
        }
      />
      </PageColors>
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

/** What the confirmation says, per kind of undo. Plain about what is put back and what is lost. */
function undoCopy(entry: UnattendedEntry, plan: Exclude<AgentUndo, { kind: 'none' }>): { title: string; message: string; destructive: boolean } {
  const t = `"${entry.title}"`;
  switch (plan.kind) {
    case 'delete': return { title: 'Remove this task?', message: `Claude added ${t}. Removing it deletes the task.`, destructive: true };
    case 'uncomplete': return { title: 'Reopen this task?', message: `Claude completed ${t}. Reopening it also removes the next occurrence it created, if any.`, destructive: false };
    case 'restore': return { title: 'Undo this change?', message: `Puts ${t} back the way it was before Claude changed it.`, destructive: false };
    case 'restoreDeletedTask': return { title: 'Restore this task?', message: `Claude deleted ${t}. This puts it back as it was, with its checklist.`, destructive: false };
    case 'restoreProject': return { title: 'Undo this change?', message: `Puts the project ${t} back the way it was before Claude changed it.`, destructive: false };
    case 'restoreRules': return { title: 'Undo this change?', message: `Puts the ${entry.title.toLowerCase()} back the way they were before Claude changed them.`, destructive: false };
    case 'groceryRemove': return { title: 'Remove from the list?', message: `Claude added ${t} to the grocery list. This takes it back off.`, destructive: false };
    case 'groceryCheck': return { title: 'Undo this change?', message: plan.checked ? `Checks ${t} off again.` : `Puts ${t} back on the list, unchecked.`, destructive: false };
    case 'removeRecord': {
      const what = plan.subject === 'meal' ? 'meal' : plan.subject === 'food' ? 'food log entry' : plan.subject === 'mood' ? 'mood check-in' : 'medication dose';
      return { title: `Remove this ${what}?`, message: `Claude added this ${what}. Removing it deletes it, including anything you changed on it since.`, destructive: true };
    }
    case 'noteRemove': return { title: 'Remove this note?', message: `Removes the note ${t} from Notes for Claude.`, destructive: true };
    case 'noteAdd': return { title: 'Restore this note?', message: `Puts the note ${t} back in Notes for Claude.`, destructive: false };
    case 'restorePantryItem': return { title: 'Undo this change?', message: `Puts ${t} in the pantry back the way it was before Claude changed it.`, destructive: false };
    case 'restoreCatalogItem': return { title: 'Undo this change?', message: `Puts ${t} back the way it was before Claude changed it.`, destructive: false };
    case 'restoreDeletedProject': return { title: 'Restore this project?', message: `Claude deleted the project ${t}. This puts it back with its tasks and sections.`, destructive: false };
    case 'restoreDeletedStack': return { title: 'Restore this stack?', message: `Claude deleted the stack ${t}. This puts it back with its tasks.`, destructive: false };
    case 'restoreDeletedPerson': return { title: 'Restore this person?', message: `Claude deleted ${t}. This puts them back with their notes and gift ideas.`, destructive: false };
    case 'restoreDeletedItem': return { title: 'Restore this item?', message: `Claude deleted ${t} from your grocery catalog. This puts it back with its aisle, brands, prices, stores, substitutes and receipt names.`, destructive: false };
    case 'restoreLeftover': return { title: 'Undo this change?', message: `Puts the leftover ${t} back the way it was before Claude changed it.`, destructive: false };
    case 'removeLeftover': return { title: 'Remove this leftover?', message: `Claude logged ${t}. Removing it deletes it, including anything you changed on it since.`, destructive: true };
    case 'cancelCalendarRequest': {
      if (!plan.proposed) return { title: 'Don’t add this event?', message: `Claude asked to add ${t} to your calendar, and it hasn’t been added yet. This stops it from being added.`, destructive: false };
      // A suggestion still waiting in the Inbox: skipping it is the same as tapping Skip there.
      const suggested = plan.what === 'alarm' ? `an alarm for ${t}`
        : plan.what === 'deadline' ? `putting the deadline for ${t} on your calendar`
          : `adding ${t} to your calendar`;
      return { title: 'Skip this suggestion?', message: `Claude suggested ${suggested}. This takes it off your Inbox without doing it.`, destructive: false };
    }
  }
}

const ActivityRow = React.memo(function ActivityRow({
  entry, readers, onRevert, batchCount, onRevertBatch, styles, colors,
}: {
  entry: UnattendedEntry;
  /** How to read back what an agent's entry is about, as it stands now. Null for every other row. */
  readers: AgentUndoReaders | null;
  onRevert: (entry: UnattendedEntry, plan: AgentUndo) => void;
  /** How many of this request's changes can still be undone, on the request's newest row only; 0 elsewhere. */
  batchCount: number;
  onRevertBatch: (entry: UnattendedEntry, count: number) => void;
  styles: ReturnType<typeof makeRowStyles>;
  colors: Colors;
}) {
  const spec = UNATTENDED_ACTION_SPECS[entry.action];
  const plan = readers ? agentUndoPlan(entry, readers) : null;
  const revertLabel = plan ? agentUndoLabel(plan) : null;
  // Only the one action that put something in front of the user is tinted.
  // Drawing a tidy-up in the accent colour would make it look like news.
  const tint = spec.adds ? colors.accent : colors.textSecondary;
  return (
    <View style={styles.row}>
      <View style={[styles.rowIcon, { backgroundColor: tint + '1A' }]}>
        <Ionicons name={unattendedIcon(entry) as never} size={iconSize.sm} color={tint} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {entry.title || describeUnattendedEntry(entry)}
        </Text>
        {/*
          Only where the title is a task's. A purge has no title, so the line
          above is already its description — "Completed task cleanup removed 40
          completed tasks" over a second line reading "Purged" says the same
          thing twice and makes the tallest row in the list taller still.
        */}
        {entry.title !== '' && (
          <Text style={styles.rowMeta} numberOfLines={1}>
            {`${spec.verb}: ${describeUnattendedEntry(entry)}`}
          </Text>
        )}
        {/*
          Under the text rather than beside it, so the title keeps the row's
          width. Offered only while the task is still how Claude left it;
          otherwise the reason it is not, in the meta style.
        */}
        {plan && revertLabel ? (
          <View style={styles.rowActions}>
            <InlineAction
              label={revertLabel}
              icon="arrow-undo-outline"
              variant="neutral"
              surface="card"
              onPress={() => onRevert(entry, plan)}
              accessibilityLabel={`${revertLabel}: ${entry.title}`}
            />
            {batchCount >= 2 && (
              <InlineAction
                label={`Undo all ${batchCount}`}
                icon="arrow-undo-outline"
                variant="neutral"
                surface="card"
                onPress={() => onRevertBatch(entry, batchCount)}
                accessibilityLabel={`Undo all ${batchCount} changes Claude made in this request`}
              />
            )}
          </View>
        ) : plan && plan.kind === 'none' && plan.reason ? (
          <Text style={styles.rowMeta}>{plan.reason}</Text>
        ) : null}
      </View>
      <Text style={styles.rowTime}>{format(new Date(entry.at), 'HH:mm')}</Text>
    </View>
  );
});

const ROW_ICON = 32;
/** Where a row's text starts, which is where the hairline between two does. */
const ROW_TEXT_INSET = spacing.md + ROW_ICON + spacing.smd;

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.page },
    filter: { paddingHorizontal: sectionCard.inset, paddingTop: spacing.smd, flexDirection: 'row' },
    // One trigger in place of a pill per source; the set runs to a dozen or more.
    sourceButton: {
      flexShrink: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xsm,
      minHeight: 36,
      paddingHorizontal: spacing.smd,
      borderRadius: radius.full,
      backgroundColor: colors.card,
    },
    sourceButtonActive: { backgroundColor: flattenOverlay(colors.accentSubtle, colors.card) },
    sourceText: { flexShrink: 1, color: colors.textSecondary, fontSize: font.sm, fontWeight: fontWeight.medium },
    sourceTextActive: { color: colors.accentText },
    emptyContainer: { flexGrow: 1 },
    // The page behind the strip, since iOS keeps the day's heading at the top while
    // its rows scroll under it, and they would show past the strip's corners.
    sectionHeader: { backgroundColor: colors.page },
    footer: {
      fontSize: font.xs,
      color: colors.textTertiary,
      textAlign: 'center',
      paddingTop: spacing.md,
    },
  });
}

/** What is inside a day's card, from `useCardColors`. */
function makeRowStyles(colors: Colors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: spacing.smd,
      paddingHorizontal: spacing.md,
      gap: spacing.smd,
    },
    rowIcon: {
      width: ROW_ICON,
      height: ROW_ICON,
      borderRadius: ROW_ICON / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // flex: 1 with nothing else claiming width ahead of it, so the title wins
    // the row — the time beside it is short and fixed, which is the only kind
    // of sibling a data-derived string may share a row with.
    rowBody: { flex: 1 },
    rowActions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.smd, justifyContent: 'flex-end', gap: spacing.sm },
    rowTitle: {
      fontSize: font.md,
      lineHeight: lineHeight.md,
      color: colors.text,
    },
    rowMeta: {
      fontSize: font.xs,
      color: colors.textSecondary,
      marginTop: spacing.xxs,
    },
    rowTime: { fontSize: font.xs, color: colors.textTertiary },
  });
}
