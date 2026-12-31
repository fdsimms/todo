import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTaskStore } from '../store/useTaskStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { pageTitle, sheetHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { EmptyState } from './EmptyState';
import { SheetHeaderButton } from './SheetHeaderButton';
import type { Task, TaskGroup } from '../types';
import { hasMission } from '../utils/missions';
import { useRewardStore } from '../store/useRewardStore';
import { formatCoinChange, formatCoins, netCoinsForTask } from '../utils/rewards';
import { isAnsweredByRecord } from '../utils/recordTasks';
import { BUTTON_LABEL } from '../copy/shared';
import { CheckInChoice } from './CheckInChoice';
import { PressableScale } from './PressableScale';
import { withHeldRows, type HeldRow } from '../utils/heldRows';
import { taskById } from '../utils/taskRows';
import { skipLandsOn } from '../utils/taskSkip';
import { skipsWholeChain } from '../utils/chain';
import { formatScheduledDate, occurrenceMoment } from '../utils/dateUtils';
import { useSettingsStore } from '../store/useSettingsStore';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The tasks to review, already filtered — see morningCheckInTasks. */
  tasks: Task[];
}

interface SheetGroup {
  key: string;
  label: string;
  tasks: Task[];
}

type AnswerKind = 'yes' | 'someoneElse' | 'skip' | 'missed' | 'kept' | 'leave';

/** How long an answered row stays, showing what was tapped, before it moves. */
const ANSWER_HOLD_MS = 500;

interface Held extends HeldRow<Task> {
  kind: AnswerKind;
}

/**
 * What was said about one task, kept here because answering it removes it from
 * `tasks`: by the time the Answered card draws, the task row is no longer there.
 */
interface Answer {
  taskId: string;
  title: string;
  kind: AnswerKind;
  /** Coins this answer earned (positive) or cost (negative); 0 when none, or rewards are off. */
  coins: number;
  /** A skip rewrites the whole row, so taking it back puts this copy back. Unused by the other three. */
  before: Task | null;
  /** The charge a kept answer wrote, so Undo can take it back. */
  entryId?: string;
}

/** The section a task sits under in the list and in the review: its stack, else its category. */
function groupOfTask(task: Task, groups: readonly TaskGroup[]): { key: string; label: string } {
  return {
    key: task.groupId ?? `category:${task.category ?? ''}`,
    label: task.groupId
      ? (groups.find(g => g.id === task.groupId)?.title ?? 'Stack')
      : (task.category ?? 'No category'),
  };
}

const ANSWER_DISPLAY: Record<AnswerKind, { label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }> = {
  yes: { label: 'Did it', icon: 'checkmark' },
  someoneElse: { label: 'Someone else did it', icon: 'people-outline' },
  skip: { label: 'Skipped', icon: 'play-skip-forward-outline' },
  missed: { label: 'Missed', icon: 'close' },
  kept: { label: 'Didn’t do it, kept', icon: 'close' },
  leave: { label: 'Left it', icon: 'remove-outline' },
};

/**
 * Shown once a day if anything qualifies (see morningCheckIn.ts): recurring
 * tasks whose day has already passed with nothing said about them yet. Lets
 * the user answer "did you get to this?" for each one instead of leaving it to
 * just sit there looking overdue, or to quietly roll over unresolved.
 *
 * Yes backdates the completion to the day the task was actually due — see
 * completeTask's `completedAt` option — so it reads as done last night, not
 * done the moment this sheet was answered, and streaks land the same way
 * completing it on time would have. Someone else did it backdates the same way
 * and closes the occurrence with no coins and the streak untouched. Skip moves
 * to the next date with nothing recorded, and Missed hands it to markMissed,
 * which stamps the miss on that same day (missedMoment in taskCompletion.ts).
 * These are the same four ways the row's checkbox hold menu closes a repeating
 * task (CompletionOptionsMenu), so a task is never offered fewer here. Leave it
 * is the fifth and touches nothing: the task stays as it is and moves to the
 * Answered card until the sheet closes. The sheet opens once a day, so a task
 * left here is asked about again at the next check-in.
 *
 * "Didn't do it, keep it" takes coins and leaves the task open (keptCharge.ts).
 * It is shown only when rewards are on and the task can be charged for that day.
 *
 * A tap is written at once, but the row stays for ANSWER_HOLD_MS with the
 * tapped button filled, then moves. Without that the next row, with the same
 * buttons, slid into its place and the tap looked like it had done nothing.
 *
 * An answered task moves to an Answered card under the open ones, showing what
 * was said (and the coins it earned or cost) with an Undo that reopens the task
 * and puts it back in the list above.
 *
 * Every tap commits straight through to the store, the same reasoning
 * RuleListSheet gives for skipping an unsaved-changes guard: there's nothing
 * staged here to lose on a swipe-down, so `close` needs no confirm.
 */
export function MorningCheckInSheet({ visible, onClose, tasks }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const completeTask = useTaskStore(s => s.completeTask);
  const markMissed = useTaskStore(s => s.markMissed);
  const keepAndCharge = useTaskStore(s => s.keepAndCharge);
  const keepChargeFor = useTaskStore(s => s.keepChargeFor);
  // Both re-render the offer: turning rewards on, or a charge synced in.
  useSettingsStore(s => s.rewardsEnabled);
  useRewardStore(s => s.entries);
  const takeBackKept = useRewardStore(s => s.takeBackKept);
  const skipNextRecurrence = useTaskStore(s => s.skipNextRecurrence);
  const uncompleteTask = useTaskStore(s => s.uncompleteTask);
  const updateTask = useTaskStore(s => s.updateTask);
  const groups = useTaskGroupStore(s => s.groups);

  // Answers given since the sheet last opened. Cleared on open rather than on
  // close, so the review doesn't empty itself while the sheet is sliding away.
  const [answers, setAnswers] = useState<Answer[]>([]);
  // Rows just answered, still drawn in the list. `heldRef` is the same set
  // readable before the next render, so a second tap can't answer twice.
  const [held, setHeld] = useState<Held[]>([]);
  const heldRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dropHolds = () => {
    heldRef.current.forEach(clearTimeout);
    heldRef.current.clear();
  };
  useEffect(() => {
    if (!visible) return;
    dropHolds();
    setHeld([]);
    setAnswers([]);
  }, [visible]);
  useEffect(() => dropHolds, []);

  // Runs the store action and reads what it did to the task's coin ledger.
  const withCoins = (task: Task, act: () => void) => {
    const before = netCoinsForTask(useRewardStore.getState().entries, task.id);
    act();
    return netCoinsForTask(useRewardStore.getState().entries, task.id) - before;
  };

  const record = (task: Task, kind: AnswerKind, coins = 0, before: Task | null = null, entryId?: string) => {
    setAnswers(prev => [
      ...prev.filter(a => a.taskId !== task.id),
      { taskId: task.id, title: task.title, kind, coins, before, entryId },
    ]);
  };

  // Takes one answer back through the same store actions the row's own undo
  // uses, and drops it from the review only if the task actually reopened:
  // uncompleteTask refuses once a later occurrence exists, and claiming an
  // undo that didn't happen would be worse than leaving the row listed.
  // The task is back in `tasks` afterward, so the list reappears under it.
  const undoAnswer = (answer: Answer) => {
    haptics.tap();
    if (answer.kind === 'leave') {
      animateLayout();
    } else if (answer.kind === 'kept') {
      if (answer.entryId) takeBackKept(answer.entryId);
      animateLayout();
    } else if (answer.kind === 'skip') {
      if (!answer.before) return;
      animateLayout();
      updateTask(answer.taskId, answer.before);
    } else {
      uncompleteTask(answer.taskId);
      const reopened = taskById(useTaskStore.getState().tasks, answer.taskId);
      if (!reopened || reopened.completed) return;
      animateLayout();
    }
    setAnswers(prev => prev.filter(a => a.taskId !== answer.taskId));
  };

  const leftIds = useMemo(() => new Set(answers.filter(a => a.kind === 'leave' || a.kind === 'kept').map(a => a.taskId)), [answers]);
  // A left or kept task is still in `tasks` (it wasn't closed), so it is filtered out
  // here rather than by the store dropping it.
  const openTasks = useMemo(() => tasks.filter(t => !leftIds.has(t.id)), [tasks, leftIds]);
  const shownTasks = useMemo(() => withHeldRows(openTasks, held), [openTasks, held]);
  const total = shownTasks.length;
  // A row still held in the list isn't listed under Answered as well.
  const answered = answers.filter(a => !held.some(h => h.row.id === a.taskId));

  const sheetGroups = useMemo(() => {
    const byKey = new Map<string, SheetGroup>();
    for (const task of shownTasks) {
      const { key, label } = groupOfTask(task, groups);
      const existing = byKey.get(key);
      if (existing) existing.tasks.push(task);
      else byKey.set(key, { key, label, tasks: [task] });
    }
    return Array.from(byKey.values());
  }, [shownTasks, groups]);

  const showAnswered = answered.length > 0;

  const answerTint = (kind: AnswerKind) =>
    kind === 'yes' ? colors.doneMark : kind === 'missed' || kind === 'kept' ? colors.red : colors.accent;

  // The day being asked about, which is the day every answer is recorded on.
  const ownDay = (task: Task) =>
    occurrenceMoment(task, useSettingsStore.getState().dayResetTime) ?? undefined;

  const ownMoment = (task: Task) => {
    const day = ownDay(task);
    return day ? new Date(day) : undefined;
  };

  // Keeps the row where it is for a moment. False when it is already held.
  // Called before the write, so the row never leaves the list in between.
  const hold = (task: Task, kind: AnswerKind) => {
    if (heldRef.current.has(task.id)) return false;
    const index = shownTasks.findIndex(t => t.id === task.id);
    setHeld(prev => [...prev, { row: task, index, kind }]);
    heldRef.current.set(task.id, setTimeout(() => {
      heldRef.current.delete(task.id);
      animateLayout();
      setHeld(prev => prev.filter(h => h.row.id !== task.id));
    }, ANSWER_HOLD_MS));
    return true;
  };

  const answerYes = (task: Task) => {
    if (!hold(task, 'yes')) return;
    haptics.success();
    const coins = withCoins(task, () => completeTask(task.id, { completedAt: ownDay(task) }));
    record(task, 'yes', coins);
  };

  const answerSomeoneElse = (task: Task) => {
    if (!hold(task, 'someoneElse')) return;
    haptics.impactMedium();
    completeTask(task.id, { byOther: true, completedAt: ownDay(task) });
    record(task, 'someoneElse');
  };

  // The date the skip writes, in words a screen reader can say after "Moves to".
  const skipTarget = (task: Task) => {
    const iso = skipLandsOn(task, useSettingsStore.getState().dayResetTime, { wholeChain: skipsWholeChain(task) });
    return iso ? formatScheduledDate(iso).replace(/^(Today|Tomorrow)$/, w => w.toLowerCase()) : 'the next date';
  };

  const answerSkip = (task: Task) => {
    if (!hold(task, 'skip')) return;
    haptics.tap();
    const before = taskById(useTaskStore.getState().tasks, task.id) ?? task;
    skipNextRecurrence(task.id, { wholeChain: skipsWholeChain(task) });
    record(task, 'skip', 0, { ...before });
  };

  const answerMissed = (task: Task) => {
    if (!hold(task, 'missed')) return;
    haptics.impactMedium();
    const coins = withCoins(task, () => markMissed(task.id));
    record(task, 'missed', coins);
  };

  const answerKept = (task: Task) => {
    if (!hold(task, 'kept')) return;
    haptics.impactMedium();
    let entryId: string | null = null;
    const coins = withCoins(task, () => { entryId = keepAndCharge(task.id, ownMoment(task)); });
    record(task, 'kept', coins, null, entryId ?? undefined);
  };

  const answerLeave = (task: Task) => {
    if (!hold(task, 'leave')) return;
    haptics.tap();
    record(task, 'leave');
  };

  const renderChoice = (
    kind: AnswerKind,
    pickedKind: AnswerKind | undefined,
    label: string,
    icon: React.ComponentProps<typeof Ionicons>['name'],
    tint: string,
    [fill, onFill]: [string, string],
    onPress: () => void,
    accessibilityLabel: string,
  ) => (
    <CheckInChoice
      key={kind}
      label={label}
      icon={icon}
      tint={tint}
      fill={fill}
      onFill={onFill}
      picked={pickedKind === kind}
      faded={pickedKind !== undefined && pickedKind !== kind}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
    />
  );

  const doneFill: [string, string] = [colors.done, colors.onDone];
  const accentFill: [string, string] = [colors.accentFill, colors.onAccent];
  const redFill: [string, string] = [colors.redFill, colors.onFill];

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <SheetHeaderButton label={BUTTON_LABEL.done} onPress={onClose} minWidth={56} />
        </View>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>Morning check-in</Text>
          <Text style={styles.subtitle}>
            {total === 0
              ? showAnswered
                ? "You’re all caught up. Here’s what you answered."
                : "You’re all caught up."
              : "Repeating tasks from yesterday are still unanswered. Did you get to them?"}
          </Text>
        </View>

        <ScrollView contentContainerStyle={total === 0 && !showAnswered ? styles.listEmpty : styles.list}>
          {total === 0 && !showAnswered && (
            <EmptyState
              icon="checkmark-circle-outline"
              title="Nothing to review"
              subtitle="Everything from yesterday is accounted for."
            />
          )}
          {sheetGroups.map(group => (
            <View key={group.key} style={styles.groupBlock}>
              <Text style={styles.groupLabel}>{group.label}</Text>
              <View style={styles.card}>
                {group.tasks.map((task, i) => {
                  const picked = held.find(h => h.row.id === task.id)?.kind;
                  // The charge is already written while the row is held, so the button keeps what it said.
                  const keepCoins = picked === 'kept'
                    ? -(answers.find(a => a.taskId === task.id)?.coins ?? 0)
                    : keepChargeFor(task.id, ownMoment(task));
                  return (
                  <View key={task.id}>
                    <View style={styles.row}>
                      <View style={styles.rowHead}>
                        <Text style={[styles.rowTitle, styles.rowHeadTitle]}>{task.title}</Text>
                        <TouchableOpacity
                          activeOpacity={interaction.activeOpacity}
                          onPress={() => answerLeave(task)}
                          hitSlop={8}
                          style={[styles.leaveBtn, picked === 'leave' && styles.leavePicked]}
                          accessibilityRole="button"
                          accessibilityLabel={`Leave ${task.title} as it is. Nothing changes, and it comes up again at the next check-in.`}
                        >
                          <Text style={[styles.undoText, picked === 'leave' && styles.leavePickedText]}>Leave it</Text>
                        </TouchableOpacity>
                      </View>
                      <View style={styles.choice}>
                        {/* Yesterday's mission can't be done now, and
                            completeTask refuses a tick the mission didn't
                            make, so a task with one has no Did it. Someone
                            else and a miss are the exceptions it allows. */}
                        {!hasMission(task) && renderChoice('yes', picked, 'Did it', 'checkmark', colors.doneMark, doneFill, () => answerYes(task), `Did ${task.title}`)}
                        {/* A task only its own record can complete has no
                            someone-else answer, as in the hold menu. */}
                        {!isAnsweredByRecord(task) && renderChoice('someoneElse', picked, 'Someone else', 'people-outline', colors.accent, accentFill, () => answerSomeoneElse(task), `Someone else did ${task.title}. No coins, and your streak is unchanged.`)}
                        {renderChoice('skip', picked, 'Skip', 'play-skip-forward-outline', colors.accent, accentFill, () => answerSkip(task), `Skip ${task.title}. Moves to ${skipTarget(task)} and nothing is recorded.`)}
                        {renderChoice('missed', picked, 'Missed', 'close', colors.red, redFill, () => answerMissed(task), `Didn’t do ${task.title}`)}
                      </View>
                      {keepCoins !== null && (
                        <PressableScale
                          style={[
                            styles.keepBtn,
                            { opacity: picked !== undefined && picked !== 'kept' ? 0.3 : 1 },
                            picked === 'kept' && styles.keepPicked,
                          ]}
                          onPress={() => answerKept(task)}
                          accessibilityLabel={`Didn’t do ${task.title}. Keep it on my list and take ${formatCoins(keepCoins)}.`}
                        >
                          <Text style={[styles.keepText, picked === 'kept' && styles.keepPickedText]}>
                            {`Didn’t do it, keep it on my list (${formatCoinChange(-keepCoins)})`}
                          </Text>
                        </PressableScale>
                      )}
                    </View>
                    {i < group.tasks.length - 1 && <View style={styles.sep} />}
                  </View>
                  );
                })}
              </View>
            </View>
          ))}
          {showAnswered && (
            <View style={styles.groupBlock}>
              <Text style={styles.groupLabel}>Answered</Text>
              <View style={styles.card}>
                {answered.map((a, i) => (
                  <View key={a.taskId}>
                    <View style={styles.answeredRow}>
                      <View style={styles.answeredBody}>
                        <Text style={styles.rowTitle}>{a.title}</Text>
                        <View style={styles.answerLine}>
                          <Ionicons name={ANSWER_DISPLAY[a.kind].icon} size={iconSize.sm} color={answerTint(a.kind)} />
                          <Text style={styles.answerText}>{ANSWER_DISPLAY[a.kind].label}</Text>
                          {a.coins !== 0 && (
                            <Text style={[styles.answerText, { color: a.coins > 0 ? colors.text : colors.redText }]}>
                              {formatCoinChange(a.coins)}
                            </Text>
                          )}
                        </View>
                      </View>
                      <TouchableOpacity
                        activeOpacity={interaction.activeOpacity}
                        onPress={() => undoAnswer(a)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Undo “${ANSWER_DISPLAY[a.kind].label}” for ${a.title}`}
                      >
                        <Text style={styles.undoText}>Undo</Text>
                      </TouchableOpacity>
                    </View>
                    {i < answered.length - 1 && <View style={styles.sep} />}
                  </View>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      </View>
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.lg,
    },
    titleBlock: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
    title: { ...pageTitle(colors) },
    subtitle: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.sm },
    list: { padding: spacing.md, paddingBottom: spacing.xl },
    listEmpty: { flexGrow: 1, padding: spacing.md, paddingBottom: spacing.xl },
    groupBlock: { marginBottom: spacing.md },
    groupLabel: { ...sheetHead(colors), marginBottom: spacing.xs },
    card: { backgroundColor: colors.bgSecondary, borderRadius: radius.md },
    sep: { height: border.hairline, backgroundColor: colors.separator, marginLeft: spacing.md },
    // The title takes the whole line and the answers sit under it, so a long
    // task name is never squeezed by the buttons beside it.
    row: {
      gap: spacing.smd,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    rowTitle: { color: colors.text, fontSize: font.md },
    // The title takes the row and the short fixed action sits beside it.
    rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
    rowHeadTitle: { flex: 1, minWidth: 0 },
    choice: { flexDirection: 'row', gap: spacing.sm },
    answeredRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.smd,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    answeredBody: { flex: 1, minWidth: 0, gap: spacing.xs },
    undoText: { color: colors.accent, fontSize: font.sm, fontWeight: fontWeight.semibold },
    answerLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
    answerText: { color: colors.textSecondary, fontSize: font.sm },
    // The padding is taken back by the margins, so filling it moves nothing.
    leaveBtn: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      marginHorizontal: -spacing.sm,
      marginVertical: -spacing.xs,
      borderRadius: radius.full,
    },
    keepBtn: {
      minHeight: 44,
      borderRadius: radius.md,
      borderWidth: border.hairline,
      borderColor: colors.red,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    keepText: { color: colors.redText, fontSize: font.sm, fontWeight: fontWeight.semibold, textAlign: 'center' },
    keepPicked: { backgroundColor: colors.redFill, borderColor: colors.redFill },
    keepPickedText: { color: colors.onFill },
    leavePicked: { backgroundColor: colors.accentFill },
    leavePickedText: { color: colors.onAccent },
  });
}
