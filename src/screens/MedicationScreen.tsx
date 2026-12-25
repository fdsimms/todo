import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import { format } from 'date-fns/format';
import type { MedicationLog, Task } from '../types';
import { factLines } from '../utils/factLines';
import { FactLines } from '../components/FactLines';
import { useMedicationStore } from '../store/useMedicationStore';
import { useMilestoneStore } from '../store/useMilestoneStore';
import { useTaskStore } from '../store/useTaskStore';
import { PageColors, useCardColors } from '../theme/ThemeContext';
import { spacing, radius, border, checkboxRadius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyOf, getCurrentDayStart } from '../utils/dateUtils';
import {
  describeDose,
  dosesOnDay,
  formatDose,
  medicationFor,
  medicationStats,
  milestoneOffers,
  repeatDose,
  scheduledDosesToday,
  taskSupplyFor,
  type MedicationStat,
} from '../utils/medicationLog';
import {
  describeSupplyLeft,
  limitStatus,
  prefsFor,
  defaultUsualDose,
  formatCapAmount,
  supplyRemaining,
  wantsRefill,
  type MedicationRefill,
  type MedicationSettingsMap,
} from '../utils/medicationSettings';
import { describeSupply } from '../utils/supply';
import { completesThroughQueue } from '../utils/bulkCompletion';
import { confirmWithinLimit, recordDose, unrecordDose } from '../utils/doseRecording';
import {
  medicationExportCsv,
  medicationExportFileName,
  medicationExportSummary,
} from '../utils/medicationExport';
import {
  writeExportFile, shareCsvFile, discardBackupFile, canShare,
} from '../utils/backupFile';
import { ScreenHeader } from '../components/ScreenHeader';
import { Beats } from '../components/Beats';
import { HelpText } from '../components/HelpText';
import { CardSection } from '../components/CardSection';
import { HubPills } from '../components/HubPills';
import { EmptyState } from '../components/EmptyState';
import { InlineAction } from '../components/InlineAction';
import { PressableScale } from '../components/PressableScale';
import { SwipeableRow } from '../components/SwipeableRow';
import { SwipeActionButtons } from '../components/SwipeActionButtons';
import { SheetUndoBar } from '../components/SheetUndoBar';
import { MedicationLogSheet } from '../components/MedicationLogSheet';
import { useDeletedDoseUndo } from '../hooks/useDeletedDoseUndo';
import { MedicationAddSheet } from '../components/MedicationAddSheet';
import { MedicationSummarySheet } from '../components/MedicationSummarySheet';
import { DeliverablePromptQueue } from '../components/DeliverablePromptQueue';
import { useAnswerFirstCompletion } from '../hooks/useAnswerFirstCompletion';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { FabMenu, type FabMenuItem, useFabClearance } from '../components/Fab';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { useActionMenu } from '../hooks/useActionMenu';
import { useLingering } from '../hooks/useLingering';
import { BUTTON_LABEL } from '../copy/shared';
import { LazySheet } from '../components/LazySheet';
import { useClockTimeToken } from '../hooks/useClockTimeToken';
import { animateLayout } from '../utils/layoutAnimation';
import { useFreshNow } from '../hooks/useFreshNow';
import { HoverTouchable } from '../components/HoverTouchable';

/** How many recent doses the list shows at first, and how many more each tap adds. */
const RECENT_PAGE = 25;

/** How long the "Recorded" undo stays up. Same as `UndoBar`'s. */
const UNDO_MS = 6000;

/** What the add button's hold offers. The last sits closest to the button. */
const ADD_MENU: FabMenuItem[] = [
  { key: 'medication', label: 'Add a medication', icon: 'medkit-outline' },
  { key: 'dose', label: 'Record a dose', icon: 'add-circle-outline' },
];

/** The box a dose is checked off in, larger than a task's since it is the row's whole job. */
const CHECK_SIZE = 26;

/**
 * What you have taken — see `src/utils/medicationLog.ts` for every rule,
 * including why the scheduled half of this lives on tasks instead and what
 * this screen deliberately does not draw.
 *
 * Top to bottom: Today (every dose taken today, as-needed ones included, then
 * the scheduled doses still due, read off their tasks rather than kept as a
 * second list), the milestone offers for medicines just started, What you take
 * (a row per medication, opening its page, with a quick button on the as-needed
 * ones, and a swipe left that archives it as stopped), Archived, and Recent.
 *
 * A medication's row says what you'd check it for: the usual dose, the last day
 * you took it, and anything the limit or the supply has to say now. How many
 * doses there have been is on its own page.
 */
export function MedicationScreen() {
  const timeToken = useClockTimeToken();
  const actionMenu = useActionMenu();
  const pullSearch = usePullToSearch();
  // Everything this screen styles itself is on a card.
  const colors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  const navigation = useNavigation<{ navigate: (screen: string, params?: object) => void }>();
  const logs = useMedicationStore(s => s.logs);
  const archived = useMedicationStore(s => s.archived);
  const registered = useMedicationStore(s => s.registered);
  const settings = useMedicationStore(s => s.settings);
  const milestoneDismissed = useMedicationStore(s => s.milestoneDismissed);
  const dismissMilestoneOffer = useMedicationStore(s => s.dismissMilestoneOffer);
  const archiveMedication = useMedicationStore(s => s.archiveMedication);
  const milestones = useMilestoneStore(s => s.milestones);
  const addMilestone = useMilestoneStore(s => s.addMilestone);
  const completeTask = useTaskStore(s => s.completeTask);
  const { enqueue, queueProps } = useAnswerFirstCompletion();

  // The scheduled doses on today: open medication tasks that are on Today.
  // Read through the store's own selector so this lists exactly what Today
  // does and nothing it is withholding.
  const dueTasks = useTaskStore(useShallow(s => s.visibleTasks().filter(
    t => !t.completed && !t.parentId && medicationFor(t) !== null,
  )));
  // Live medication tasks carrying a supply, so a scheduled medicine's row can
  // say what its task's own count is.
  const supplyTasks = useTaskStore(useShallow(s => s.tasks.filter(
    t => !t.completed && !t.archived && !t.parentId && t.supplyCount !== null && medicationFor(t) !== null,
  )));

  const [sheetOpen, setSheetOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [editing, setEditing] = useState<MedicationLog | null>(null);
  const [sharing, setSharing] = useState(false);
  const [recentLimit, setRecentLimit] = useState(RECENT_PAGE);
  const [undo, setUndo] = useState<MedicationLog | null>(null);
  const deletedDose = useDeletedDoseUndo();
  // Both bars are held on screen while they drop away (useLingering).
  const undoShown = useLingering(undo);
  const deletedShown = useLingering(deletedDose.deleted);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Re-read the clock each minute, so "OK again at 4:15 PM" goes away when
  // 4:15 comes rather than when something else re-renders the screen.
  const now = useFreshNow(60_000);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const allStats = useMemo(() => medicationStats(logs, registered, settings), [logs, registered, settings]);
  const stats = useMemo(() => allStats.filter(s => !archived.includes(s.key)), [allStats, archived]);
  // As-needed medications are their own list: they are reached for, not
  // taken on a schedule, so mixing them in hides which ones are routine.
  const regularStats = useMemo(() => stats.filter(s => !s.asNeeded), [stats]);
  const asNeededStats = useMemo(() => stats.filter(s => s.asNeeded), [stats]);
  const archivedStats = useMemo(() => allStats.filter(s => archived.includes(s.key)), [allStats, archived]);
  const recent = useMemo(() => logs.slice(0, recentLimit), [logs, recentLimit]);
  const today = dayKeyOf(getCurrentDayStart());
  const takenToday = useMemo(
    () => logs.filter(l => l.dayKey === today)
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt)),
    [logs, today],
  );
  const offers = useMemo(
    () => milestoneOffers(logs, milestones.map(m => m.label), milestoneDismissed, today),
    [logs, milestones, milestoneDismissed, today],
  );

  /**
   * Hand the whole log to the share sheet as CSV.
   *
   * No range picker, unlike the mood export's sheet: that one has windows
   * because a mood log accumulates several entries a day for years, where a
   * medication record is the thing a clinician wants whole. The summary is
   * confirmed before anything is written rather than after, which is the half
   * of that sheet worth keeping here: what is about to leave the device gets
   * said in words first.
   */
  const shareCsv = async () => {
    if (logs.length === 0 || sharing) return;
    const confirmed = await new Promise<boolean>(resolve => {
      Alert.alert('Share your medication log', medicationExportSummary(logs), [
        { text: BUTTON_LABEL.cancel, style: 'cancel', onPress: () => resolve(false) },
        { text: 'Share', onPress: () => resolve(true) },
      ]);
    });
    if (!confirmed) return;

    setSharing(true);
    let uri: string | null = null;
    try {
      if (!(await canShare())) {
        Alert.alert('Can’t share from this device', 'This device cannot open a share sheet.');
        return;
      }
      uri = writeExportFile(medicationExportCsv(logs), medicationExportFileName(new Date()));
      await shareCsvFile(uri, 'Share your medication log');
    } catch {
      Alert.alert('Couldn’t export', 'The file couldn’t be written. Try again.');
    } finally {
      // Deleted the moment the share sheet closes, exactly as the mood export
      // and the backup do: a health record accumulating in the app's own
      // storage would be a second copy of the most sensitive thing here.
      if (uri) discardBackupFile(uri);
      setSharing(false);
    }
  };

  /** The two ways out: a summary to read, or every dose as a spreadsheet. */
  const share = () => {
    if (logs.length === 0 || sharing) return;
    haptics.tap();
    actionMenu.open({
      title: 'Share',
      actions: [
        { key: 'summary', label: 'Summary for a visit', icon: 'document-text-outline', onPress: () => setSummaryOpen(true) },
        { key: 'csv', label: 'Full log (CSV)', icon: 'download-outline', onPress: () => { void shareCsv(); } },
      ],
    });
  };

  // A swipe runs on release, so the alert is the only chance to back out of one
  // made by accident. Cancel leaves the row where it was.
  const confirmStop = (name: string) => {
    haptics.tap();
    Alert.alert(
      `Stop taking ${name}?`,
      'It moves to Archived. Your doses stay in your log, and recording another dose brings it back.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Stop taking', onPress: () => archiveMedication(name) },
      ],
    );
  };

  const showUndo = (log: MedicationLog) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(log);
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  };

  const quickRecord = async (stat: MedicationStat) => {
    haptics.tap();
    const dose = repeatDose(logs, stat.name, defaultUsualDose(prefsFor(settings, stat.name)));
    if (!(await confirmWithinLimit(stat.name, new Date(), dose))) return;
    const log = recordDose(dose);
    if (!log) return;
    haptics.success();
    showUndo(log);
  };

  const dismissQuickRecordUndo = () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
  };

  const undoQuickRecord = () => {
    if (!undo) return;
    haptics.tap();
    unrecordDose(undo);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
  };

  const completeDue = useCallback((task: Task) => {
    if (completesThroughQueue(task)) {
      haptics.tap();
      enqueue([task.id]);
      return;
    }
    haptics.success();
    // Through the task store like any other completion, which records the
    // dose and puts its own entry on the undo bar.
    completeTask(task.id);
  }, [completeTask, enqueue]);

  // Today's taken rows whose task is a finished completion, which is the only
  // kind a tap can reopen. A daily target's unit logs belong to a task that
  // is still open, so they have no single check to take back here.
  const undoableTaskIds = useMemo(() => {
    const ids = new Set(takenToday.map(l => l.taskId).filter((id): id is string => id !== null));
    const done = new Set<string>();
    for (const t of useTaskStore.getState().tasks) {
      if (t.completed && ids.has(t.id)) done.add(t.id);
    }
    return done;
  }, [takenToday]);

  /**
   * Swiping a taken row right reopens its task, which removes the dose it
   * recorded (`uncompleteTask`), so a check made by mistake can be taken back
   * after the undo bar has gone. It is a swipe rather than a tap: the row
   * reads as a finished record, and a stray tap on it used to delete the dose
   * with nothing said.
   */
  const undoTaken = (log: MedicationLog) => {
    if (log.taskId === null || !undoableTaskIds.has(log.taskId)) return;
    useTaskStore.getState().uncompleteTask(log.taskId);
  };

  const openDetail = (stat: MedicationStat) => {
    haptics.tap();
    navigation.navigate('MedicationDetail', { medicationKey: stat.key });
  };

  const openNew = () => { setEditing(null); setSheetOpen(true); };
  const openEdit = (log: MedicationLog) => { haptics.tap(); setEditing(log); setSheetOpen(true); };
  const closeSheet = () => { setSheetOpen(false); setEditing(null); };

  const dueCount = useMemo(() => scheduledDosesToday(takenToday, dueTasks.map(t => t.id)), [takenToday, dueTasks]);

  // One answer for all of them: they are one list, asking one thing.
  const dismissOffers = () => {
    haptics.tap();
    animateLayout();
    offers.forEach(offer => dismissMilestoneOffer(offer.name));
  };

  // A section that lists doses carries its own way to record one.
  const recordAction = (tone: 'gold' | 'gray') => (
    <HoverTouchable
      onPress={() => { haptics.tap(); openNew(); }}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel="Record a dose"
    >
      <Ionicons name="add-circle" size={iconSize.lg} color={colors.sections[tone].ink} />
    </HoverTouchable>
  );

  const header = (
    <>
      <ScreenHeader
        title="Medications"
        overline={dueCount.total > 0 ? `${dueCount.done} of ${dueCount.total} taken today` : undefined}
        subtitle={allStats.length > 0 ? `${stats.length} ${archivedStats.length > 0 ? 'current' : 'recorded'}` : undefined}
        actions={[
          // Only once there is something to share, the same condition the mood
          // screen's own share action carries.
          ...(logs.length > 0 ? [{
            icon: 'share-outline' as const,
            onPress: share,
            loading: sharing,
            accessibilityLabel: 'Share your medication log',
          }] : []),
        ]}
      >
        {dueCount.total > 0 && (
          <Beats total={dueCount.total} done={dueCount.done} label={`${dueCount.done} of ${dueCount.total} taken today`} style={styles.beats} />
        )}
      </ScreenHeader>
      <PageColors><HubPills hub="health" active="Medications" /></PageColors>
    </>
  );

  const sheets = (
    <>
      <LazySheet open={sheetOpen}>
        <MedicationLogSheet visible={sheetOpen} log={editing} onClose={closeSheet} onDeleted={deletedDose.remember} />
      </LazySheet>
      <LazySheet open={addOpen}>
        <MedicationAddSheet visible={addOpen} onClose={() => setAddOpen(false)} onAdded={key => navigation.navigate('MedicationDetail', { medicationKey: key })} />
      </LazySheet>
      <LazySheet open={summaryOpen}>
        <MedicationSummarySheet visible={summaryOpen} onClose={() => setSummaryOpen(false)} />
      </LazySheet>
      <DeliverablePromptQueue {...queueProps} />
    </>
  );

  // A dose is what nearly every press is for, so the tap records one and a hold
  // opens the menu.
  const addButton = (
    <FabMenu
      items={ADD_MENU}
      tapKey="dose"
      onSelect={key => (key === 'medication' ? setAddOpen(true) : openNew())}
      accessibilityLabel="Record a dose"
    />
  );

  if (logs.length === 0 && registered.length === 0 && dueTasks.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        <EmptyState
          icon="medkit-outline"
          title="No medications yet"
          subtitle="Add a medication by name, or record a dose and it is added for you. Use a repeating task for anything you take on a schedule: checking it off records the dose."
          actionLabel="Add a medication"
          onAction={() => { haptics.tap(); setAddOpen(true); }}
          bottomOffset={tabBarHeight}
        />
        </PageColors>
        {addButton}
        {sheets}
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {header}
      <PageColors>
      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        refreshControl={pullSearch.refreshControl}
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + fabClearance, scrollTop.clearance) }}
      >
        {(dueTasks.length > 0 || takenToday.length > 0) && (
          <CardSection
            title="Today"
            tone="gold"
            count={dueCount.total > 0 ? `${dueCount.done} of ${dueCount.total}` : undefined}
            right={recordAction('gold')}
            lineInset={spacing.md + CHECK_SIZE + spacing.smd}
          >
              {takenToday.map(log => {
                const undoable = log.taskId !== null && undoableTaskIds.has(log.taskId);
                // A dose with no task behind it has no check to take back, so a
                // tap opens it to edit or delete, the way it does under Recent.
                const detached = log.taskId === null;
                const undoAction = {
                  onUndo: () => undoTaken(log),
                  accessibilityLabel: `Undo ${log.name} taken`,
                };
                return (
                  // Always mounted, enabled only when there is a check to take back.
                  <SwipeableRow key={log.id} enabled={undoable} undoAction={undoAction}>
                    <TouchableOpacity
                      style={styles.todayRow}
                      activeOpacity={detached ? interaction.activeOpacity : 1}
                      disabled={!detached}
                      onPress={() => openEdit(log)}
                      // Off when the check below is its own control, or VoiceOver couldn't reach it.
                      accessible={!undoable}
                      accessibilityRole={detached ? 'button' : undefined}
                      accessibilityLabel={`${log.name} taken`}
                    >
                      {undoable ? (
                        <HoverTouchable
                          onPress={() => { haptics.tap(); undoTaken(log); }}
                          hitSlop={8}
                          activeOpacity={interaction.activeOpacity}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: true }}
                          accessibilityLabel={`${log.name} taken`}
                          accessibilityHint="Double tap to mark it not taken"
                        >
                          <View style={[styles.check, styles.checkDone]}><Ionicons name="checkmark" size={iconSize.sm + 2} color={colors.onDone} /></View>
                        </HoverTouchable>
                      ) : (
                        <View style={[styles.check, styles.checkDone]}><Ionicons name="checkmark" size={iconSize.sm + 2} color={colors.onDone} /></View>
                      )}
                      <View style={styles.rowText}>
                        <Text style={styles.name} numberOfLines={1}>{log.name}</Text>
                        <FactLines
                          style={styles.meta}
                          facts={factLines([describeDose(log), `Taken at ${format(new Date(log.takenAt), timeToken)}`])}
                        />
                      </View>
                      <SwipeActionButtons enabled={undoable} undoAction={undoAction} />
                    </TouchableOpacity>
                  </SwipeableRow>
                );
              })}
              {dueTasks.map(task => {
                const dose = medicationFor(task)!;
                const amount = formatDose(dose);
                return (
                  <TouchableOpacity
                    key={task.id}
                    style={styles.todayRow}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => completeDue(task)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: false }}
                    accessibilityLabel={`Mark ${dose.name} taken${amount ? `, ${amount}` : ''}`}
                  >
                    <View style={styles.check} />
                    <View style={styles.rowText}>
                      <Text style={styles.name} numberOfLines={1}>{dose.name}</Text>
                      {amount && <Text style={styles.meta}>{amount}</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}
          </CardSection>
        )}

        {offers.length > 0 && (
          <CardSection
            title={offers.length === 1 ? 'New medication' : 'New medications'}
            tone="purple"
            right={(
              <HoverTouchable
                onPress={dismissOffers}
                hitSlop={8}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel="Not now, don’t add milestones for these"
              >
                <Text style={[styles.headingAction, { color: colors.sections.purple.ink }]}>Not now</Text>
              </HoverTouchable>
            )}
          >
            <HelpText style={[styles.meta, styles.inset]}>
              Add the day you started as a milestone to compare how you felt before and after.
            </HelpText>
            {offers.map(offer => (
              <View key={offer.key} style={styles.row}>
                <View style={styles.rowText}>
                  <Text style={styles.name} numberOfLines={2}>{offer.name}</Text>
                  <Text style={styles.meta}>Started {format(new Date(`${offer.firstDayKey}T12:00:00`), 'MMM d')}</Text>
                </View>
                <InlineAction
                  label="Add milestone"
                  icon="flag-outline"
                  onPress={() => {
                    haptics.success();
                    animateLayout();
                    addMilestone(`Started ${offer.name}`, new Date(`${offer.firstDayKey}T12:00:00`));
                  }}
                  accessibilityLabel={`Add a milestone for starting ${offer.name}`}
                />
              </View>
            ))}
          </CardSection>
        )}

        {allStats.length > 0 && (regularStats.length > 0 || stats.length === 0) && (
          <CardSection title="What you take" tone="teal">
              {stats.length === 0 && (
                <Text style={[styles.meta, styles.inset]}>
                  Everything is archived. Record a dose to bring a medication back.
                </Text>
              )}
              {regularStats.map(stat => (
                <MedicationRow
                  key={stat.key}
                  stat={stat}
                  today={today}
                  now={now}
                  logs={logs}
                  settings={settings}
                  supplyTask={taskSupplyFor(supplyTasks, stat.name)}
                  styles={styles}
                  colors={colors}
                  onPress={() => openDetail(stat)}
                  onStop={() => confirmStop(stat.name)}
                />
              ))}
          </CardSection>
        )}

        {asNeededStats.length > 0 && (
          <CardSection title="As needed" tone="blue">
              {asNeededStats.map(stat => (
                <MedicationRow
                  key={stat.key}
                  stat={stat}
                  today={today}
                  now={now}
                  logs={logs}
                  settings={settings}
                  supplyTask={taskSupplyFor(supplyTasks, stat.name)}
                  styles={styles}
                  colors={colors}
                  onPress={() => openDetail(stat)}
                  onRecord={() => { void quickRecord(stat); }}
                  onStop={() => confirmStop(stat.name)}
                />
              ))}
          </CardSection>
        )}

        {archivedStats.length > 0 && (
          <CardSection title="Archived">
              {archivedStats.map(stat => (
                <MedicationRow
                  key={stat.key}
                  stat={stat}
                  today={today}
                  now={now}
                  logs={logs}
                  settings={settings}
                  supplyTask={null}
                  archivedRow
                  styles={styles}
                  colors={colors}
                  onPress={() => openDetail(stat)}
                />
              ))}
          </CardSection>
        )}

        {recent.length > 0 && (
          <CardSection title="Recent" right={recordAction('gray')}>
              {recent.map(log => (
                <TouchableOpacity
                  key={log.id}
                  style={styles.row}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => openEdit(log)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${log.name} on ${format(new Date(log.takenAt), 'MMM d')}`}
                >
                  <View style={styles.rowText}>
                    <Text style={styles.name} numberOfLines={1}>{log.name}</Text>
                    <FactLines
                      style={styles.meta}
                      facts={factLines([describeDose(log), format(new Date(log.takenAt), `EEE, MMM d 'at' ${timeToken}`)])}
                    />
                  </View>
                </TouchableOpacity>
              ))}
              {logs.length > recentLimit && (
                <View style={styles.row}>
                  <Text style={[styles.meta, styles.rowText]}>
                    Showing {recentLimit} of {logs.length}.
                  </Text>
                  <InlineAction
                    label="Show more"
                    variant="neutral"
                    surface="page"
                    onPress={() => { haptics.tap(); setRecentLimit(n => n + RECENT_PAGE * 2); }}
                  />
                </View>
              )}
          </CardSection>
        )}
      </ScrollView>
      </PageColors>
      {undoShown.value && (
        <SheetUndoBar
          label={`Recorded ${[undoShown.value.name, formatDose(undoShown.value)].filter(Boolean).join(' ')}`}
          onUndo={undoQuickRecord}
          onDismiss={dismissQuickRecordUndo}
          bottom={tabBarHeight + spacing.md}
          leaving={undoShown.leaving}
          onLeft={undoShown.onLeft}
        />
      )}
      {deletedShown.value && (
        <SheetUndoBar
          label={`Deleted ${[deletedShown.value.name, formatDose(deletedShown.value)].filter(Boolean).join(' ')}`}
          onUndo={deletedDose.undo}
          onDismiss={deletedDose.dismiss}
          bottom={tabBarHeight + spacing.md}
          leaving={deletedShown.leaving}
          onLeft={deletedShown.onLeft}
        />
      )}
      {addButton}
      {sheets}
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
      {actionMenu.element}
    </View>
  );
}

/**
 * The lines under a medication's name that say where it stands now: held
 * back by the limit you set, how much of that limit is used, and what's left
 * of its supply. Empty when none of those apply.
 */
function statusParts(
  stat: MedicationStat,
  logs: readonly MedicationLog[],
  refills: readonly MedicationRefill[],
  settings: MedicationSettingsMap,
  supplyTask: Task | null,
  now: Date,
  timeToken: string,
): { text: string; warn: boolean }[] {
  const { limit, supply } = prefsFor(settings, stat.name);
  const parts: { text: string; warn: boolean }[] = [];
  if (limit) {
    const status = limitStatus(logs, stat.name, limit, now);
    if (status.nextOkAt) {
      parts.push({ text: `Within your limit again at ${format(status.nextOkAt, timeToken)}`, warn: true });
    } else if (status.maxPer24h !== null && status.inLast24h > 0) {
      parts.push({ text: `${status.inLast24h} of ${status.maxPer24h} in 24 hours`, warn: false });
    } else if (status.maxAmount24h && status.amountInLast24h) {
      parts.push({ text: `${status.amountInLast24h.toLocaleString('en-US', { maximumFractionDigits: 2 })} of ${formatCapAmount(status.maxAmount24h)} in 24 hours`, warn: false });
    }
  }
  const remaining = supplyRemaining(logs, refills, stat.name, supply);
  if (supply && remaining !== null) {
    parts.push({ text: describeSupplyLeft(remaining, supply.unit), warn: wantsRefill(remaining, supply) || remaining === 0 });
  } else if (supplyTask) {
    const text = describeSupply(supplyTask);
    if (text) parts.push({ text, warn: (supplyTask.supplyCount ?? 0) <= supplyTask.supplyReorderAt });
  }
  return parts;
}

/**
 * One medication: its usual dose and where it stands now, with the last day it
 * was taken at the end of the row.
 *
 * Tapping the row opens the medication's page. The round button records the
 * last dose again, and is offered only on an as-needed medicine: a scheduled
 * one is recorded by checking off its task, and a second way in would be the
 * "same fact twice" this log exists not to ask for. It is an icon of fixed
 * width rather than a labelled pill, so the name keeps the row.
 */
function MedicationRow({
  stat, today, now, logs, settings, supplyTask, archivedRow, styles, colors, onPress, onRecord, onStop,
}: {
  stat: MedicationStat;
  today: string;
  now: Date;
  logs: readonly MedicationLog[];
  settings: MedicationSettingsMap;
  supplyTask: Task | null;
  archivedRow?: boolean;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  onPress: () => void;
  onRecord?: () => void;
  onStop?: () => void;
}) {
  const timeToken = useClockTimeToken();
  // An archived medication is not one you are taking now, so neither its limit
  // nor its supply is a live question.
  const refills = useMedicationStore(s => s.refills);
  const status = archivedRow ? [] : statusParts(stat, logs, refills, settings, supplyTask, now, timeToken);

  const last = !stat.lastTakenAt ? null
    : dosesOnDay(logs, today, stat.key) > 0 ? 'Today' : format(new Date(stat.lastTakenAt), 'MMM d');

  const row = (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.medBody}
        activeOpacity={interaction.activeOpacity}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={[
          `${stat.name}, open its page`,
          stat.typicalDose ? `Usually ${stat.typicalDose}` : null,
          last ? `Last taken ${last}` : null,
          ...status.map(part => part.text),
        ].filter(Boolean).join('. ')}
      >
        <View style={styles.rowText}>
          <Text style={styles.name} numberOfLines={2}>{stat.name}</Text>
          {stat.doses === 0
            ? <Text style={styles.meta}>No doses recorded yet</Text>
            : stat.typicalDose !== null && <Text style={styles.meta}>Usually {stat.typicalDose}</Text>}
          {status.map((part) => (
            <Text key={part.text} style={[styles.meta, part.warn && { color: colors.warningText }]}>
              {part.text}
            </Text>
          ))}
        </View>
        {last !== null && <Text style={styles.meta}>{last}</Text>}
        {!onRecord && <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />}
      </TouchableOpacity>
      {onRecord && (
        <PressableScale
          style={styles.recordButton}
          hitSlop={5}
          onPress={onRecord}
          accessibilityLabel={`Record a dose of ${stat.name}`}
        >
          <Ionicons name="add" size={iconSize.md} color={colors.accentText} />
        </PressableScale>
      )}
    </View>
  );

  return (
    // Always mounted, so a row doesn't remount when its swipe turns off.
    <SwipeableRow
      enabled={!!onStop}
      stopAction={onStop ? { onStop, accessibilityLabel: `Stopped taking ${stat.name}` } : undefined}
    >
      {row}
    </SwipeableRow>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  scroll: { flex: 1 },
  beats: { marginTop: spacing.sm },
  // Level with the heading it is beside.
  headingAction: { fontSize: font.md, fontWeight: fontWeight.semibold, paddingTop: 3 },
  // Rows run to the card's edges and are opaque, since a swiped one slides over its panel.
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd, minHeight: 56,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd, backgroundColor: colors.bg,
  },
  todayRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd, minHeight: 52,
    paddingHorizontal: spacing.md, paddingVertical: 10, backgroundColor: colors.bg,
  },
  check: {
    width: CHECK_SIZE, height: CHECK_SIZE, borderRadius: checkboxRadius(CHECK_SIZE),
    borderWidth: border.lg, borderColor: colors.controlBorder, alignItems: 'center', justifyContent: 'center',
  },
  checkDone: { backgroundColor: colors.done, borderColor: colors.doneEdge },
  rowText: { flex: 1, minWidth: 0 },
  name: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
  inset: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  medBody: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  recordButton: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
