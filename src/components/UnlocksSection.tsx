import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { format } from 'date-fns/format';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { CoinEntry, RewardUnlock, Task } from '../types';
import { useUnlockStore, type UnlockDraft } from '../store/useUnlockStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useAppGroupStore } from '../store/useAppGroupStore';
import { useProjectStore } from '../store/useProjectStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { allGroups, resolveGroupId } from '../utils/appGroups';
import { AppGroupChecklist } from './AppGroupChecklist';
import { CardSection } from './CardSection';
import { RootColors, useCardColors, useTheme } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { confirmDelete } from '../utils/confirmDelete';
import { formatHHMM, getCurrentDayStart, getLogicalDayKey, getLogicalTomorrowKey } from '../utils/dateUtils';
import { hhmmToDate } from '../utils/clockTime';
import { displayTitleFor } from '../utils/visibilityUtils';
import { MAX_GLYPH_CHARS } from '../utils/rewards';
import {
  DEFAULT_UNLOCK_SHARE,
  MAX_PLAY_HOURS,
  MAX_UNLOCK_SHARE,
  MIN_UNLOCK_SHARE,
  PLAY_EXTRA_MINUTES,
  UNLOCK_SHARE_STEP,
  describePlayMinutes,
  formatPlayClock,
  joinPhrases,
  playState,
  statusOfUnlock,
  planUnlockEdit,
  withPendingChange,
} from '../utils/rewardUnlocks';
import { BUTTON_LABEL } from '../copy/shared';
import { useClockTimeToken } from '../hooks/useClockTimeToken';
import { useFreshNow } from '../hooks/useFreshNow';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import { CountStepper } from './CountStepper';
import { EmptyNote } from './EmptyNote';
import { FormField } from './FormField';
import { HabitPickerSheet } from './HabitPickerSheet';
import { InlineAction } from './InlineAction';
import { SheetHeaderButton } from './SheetHeaderButton';
import { TaskRelationPickerSheet } from './TaskRelationPickerSheet';
import { TextField } from './TextField';
import { Toggle } from './Toggle';
import { UnlockLeaveOutSheet } from './UnlockLeaveOutSheet';
import { UnlockWorkSheet } from './UnlockWorkSheet';
import { LockedProgress, UnlockHead, unlockSubtitle } from './UnlockProgress';
import { HoverTouchable } from './HoverTouchable';
import { FactLines } from './FactLines';

/**
 * The Rewards screen's Unlocks section: treats opened by the day's work
 * instead of bought with coins (see `src/utils/rewardUnlocks.ts`). Each is a
 * full-width card rather than a grid tile, since it resets every day and
 * isn't bought: locked with the work still to do, open with its code and a
 * Start button, or playing with the day's timer. Editing swaps the card for
 * a form in place, the same way a reward's tile is edited.
 */
interface Props {
  tasks: readonly Task[];
  entries: readonly CoinEntry[];
  /** Habits rewards guard: left out of the habit picker, since a habit has one link. */
  guardedByRewards: ReadonlySet<string>;
}

/** One-tap icons in the form. Anything else is typed into the field beside them. */
const UNLOCK_GLYPHS = ['🎮', '🕹️', '📺', '🎬', '📱', '🛋️', '📖', '🎧'];

/** The play time stepper's step and range, in minutes. */
const PLAY_STEP = 30;

type Draft = { mode: 'new' } | { mode: 'edit'; id: string };

const EMPTY_DRAFT: UnlockDraft = {
  title: '',
  glyph: null,
  sharePct: DEFAULT_UNLOCK_SHARE,
  requiredTaskIds: [],
  playMinutes: 120,
  freeOnWeekends: false,
  freeOnVacation: false,
  ignoreAfter: null,
  ignoreList: null,
  guardsTaskId: null,
  blockGroupId: null,
  pin: null,
};

export function UnlocksSection({ tasks, entries, guardedByRewards }: Props) {
  const timeToken = useClockTimeToken();
  const colors = useCardColors();
  const { isDark } = useTheme();
  const use24HourTime = useSettingsStore(s => s.use24HourTime);
  const [cutoffPickerOpen, setCutoffPickerOpen] = useState(false);
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const unlocks = useUnlockStore(s => s.unlocks);
  const customGroups = useAppGroupStore(s => s.groups);
  const groupsMeta = useAppGroupStore(s => s.meta);
  const vacation = useSettingsStore(s => s.vacationMode);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  // What Today shows: the work the share is a share of.
  const onToday = useTaskStore(useShallow(s => [...s.visibleTasks(), ...s.upcomingTodayTasks()]));
  const taskById = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);

  // A second's tick while a timer runs, and a minute's otherwise, so the
  // countdown moves and a day boundary is noticed.
  const [tickMs, setTickMs] = useState(60_000);
  const now = useFreshNow(tickMs);
  const todayKey = getLogicalDayKey(now, dayResetTime);
  const anyRunning = unlocks.some(u => playState(u, now, todayKey).running);
  useEffect(() => { setTickMs(anyRunning ? 1000 : 60_000); }, [anyRunning]);

  const world = useMemo(
    () => ({ entries, tasks, onToday, todayStart: getCurrentDayStart(), todayKey, vacation }),
    [entries, tasks, onToday, todayKey, vacation],
  );

  // ==== the form ====
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fields, setFields] = useState<UnlockDraft>(EMPTY_DRAFT);
  const [habitPickerOpen, setHabitPickerOpen] = useState(false);
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const [leaveOutOpen, setLeaveOutOpen] = useState(false);
  // The unlock the "what counts" sheet is about stays set after it closes, so its list holds while it slides away.
  const [whatCountsId, setWhatCountsId] = useState<string | null>(null);
  const [whatCountsOpen, setWhatCountsOpen] = useState(false);
  const stackTitles = useTaskGroupStore(useShallow(s => Object.fromEntries(s.groups.map(g => [g.id, g.title]))));
  const projectTitles = useProjectStore(useShallow(s => Object.fromEntries(s.projects.map(p => [p.id, p.title]))));
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  // The code field in the editor starts hidden each time the editor opens.
  const [pinFieldShown, setPinFieldShown] = useState(false);
  useEffect(() => { setPinFieldShown(false); }, [draft]);
  const editingId = draft?.mode === 'edit' ? draft.id : null;
  const set = <K extends keyof UnlockDraft>(key: K, value: UnlockDraft[K]) => setFields(f => ({ ...f, [key]: value }));
  const openDraft = (next: Draft, from?: RewardUnlock) => {
    haptics.tap();
    animateLayout();
    // The form shows what was last asked for, so a change held for tomorrow is still on screen.
    const asked = from ? withPendingChange(from) : null;
    setFields(asked ? {
      title: asked.title, glyph: asked.glyph, sharePct: asked.sharePct, requiredTaskIds: asked.requiredTaskIds,
      playMinutes: asked.playMinutes, freeOnWeekends: asked.freeOnWeekends, freeOnVacation: asked.freeOnVacation,
      ignoreAfter: asked.ignoreAfter ?? null, ignoreList: asked.ignoreList ?? null, guardsTaskId: asked.guardsTaskId, blockGroupId: asked.blockGroupId ?? null, pin: asked.pin,
    } : EMPTY_DRAFT);
    setDraft(next);
  };
  const closeDraft = () => {
    animateLayout();
    setDraft(null);
  };
  // A locked unlock can't be opened by editing it: a change that makes it easier
  // to open is saved and counts from tomorrow (`planUnlockEdit`). Only dropping its
  // app block can't be held back, so that one blocks Save.
  const editingUnlock = editingId ? unlocks.find(u => u.id === editingId) : undefined;
  const editingLocked = !!editingUnlock && statusOfUnlock(editingUnlock, world).status.kind === 'locked';
  const plan = editingUnlock && editingLocked ? planUnlockEdit(editingUnlock, fields, true, getLogicalTomorrowKey(new Date(), dayResetTime)) : null;
  const canSave = fields.title.trim().length > 0 && (plan?.refused.length ?? 0) === 0;
  const save = () => {
    if (!canSave || !draft) return;
    haptics.success();
    if (draft.mode === 'edit') useUnlockStore.getState().updateUnlock(draft.id, fields, editingLocked);
    else useUnlockStore.getState().addUnlock(fields);
    closeDraft();
  };
  const remove = (unlock: RewardUnlock) => {
    confirmDelete({
      title: `Delete “${unlock.title}”?`,
      message: 'Its timer and code go with it. No coins were spent on it.',
      onConfirm: () => {
        closeDraft();
        useUnlockStore.getState().deleteUnlock(unlock.id);
      },
    });
  };
  // A habit has one link: a reward that guards it, or one unlock.
  const habitExcluded = useMemo(
    () => new Set([...guardedByRewards, ...unlocks.filter(u => u.id !== editingId && u.guardsTaskId).map(u => u.guardsTaskId!)]),
    [guardedByRewards, unlocks, editingId],
  );

  const renderForm = () => {
    const habit = fields.guardsTaskId ? taskById.get(fields.guardsTaskId) : undefined;
    return (
      <View style={styles.unlock}>
        <View style={styles.draftHeader}>
          <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={closeDraft} minWidth={56} />
          <Text style={styles.draftHeaderTitle} numberOfLines={1}>{draft?.mode === 'edit' ? 'Edit unlock' : 'New unlock'}</Text>
          <SheetHeaderButton label={draft?.mode === 'edit' ? BUTTON_LABEL.save : 'Add'} onPress={save} disabled={!canSave} minWidth={56} />
        </View>
        <TextField
          style={styles.input}
          value={fields.title}
          onChangeText={t => set('title', t)}
          placeholder="e.g. Switch"
          placeholderTextColor={colors.textTertiary}
          autoFocus={draft?.mode === 'new'}
          returnKeyType="next"
          accessibilityLabel="Unlock"
        />

        <FormField label="Icon">
        <View style={styles.presetRow}>
          {UNLOCK_GLYPHS.map(g => (
            <HoverTouchable
              key={g}
              style={[styles.presetChip, fields.glyph === g && styles.presetChipActive]}
              onPress={() => { haptics.tap(); set('glyph', fields.glyph === g ? null : g); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityState={{ selected: fields.glyph === g }}
              accessibilityLabel={`Icon ${g}`}
            >
              <Text style={styles.glyphChipText}>{g}</Text>
            </HoverTouchable>
          ))}
        </View>
        <TextField
          style={[styles.input, styles.glyphInput]}
          value={fields.glyph ?? ''}
          onChangeText={text => set('glyph', Array.from(text).slice(0, MAX_GLYPH_CHARS).join('') || null)}
          placeholder="e.g. 🎮"
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel="Icon"
        />
        </FormField>

        <FormField label="Unlocks after" hint="Counted in coins, so hard tasks count for more. A day with nothing on it is unlocked.">
        <View style={styles.stepRow}>
          <CountStepper
            value={fields.sharePct}
            onChange={n => set('sharePct', n ?? fields.sharePct)}
            min={MIN_UNLOCK_SHARE}
            max={MAX_UNLOCK_SHARE}
            step={UNLOCK_SHARE_STEP}
            format={n => `${n}%`}
            label="Share of today’s work"
          />
          <Text style={styles.stepUnit}>of today’s work</Text>
        </View>
        </FormField>

        <FormField label="Also needs" hint="Only on the days they’re due. Any repeat of the task counts.">
        <View style={styles.chipRow}>
          {fields.requiredTaskIds.map(id => {
            const task = taskById.get(id);
            const title = task ? displayTitleFor(task) : 'A task that’s gone';
            return (
              <HoverTouchable
                key={id}
                style={styles.taskChip}
                onPress={() => { haptics.tap(); set('requiredTaskIds', fields.requiredTaskIds.filter(x => x !== id)); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${title}`}
              >
                <Text style={styles.taskChipText} numberOfLines={1}>{title}</Text>
                <Ionicons name="close" size={iconSize.xs} color={colors.textSecondary} />
              </HoverTouchable>
            );
          })}
          <InlineAction label="Add a task" icon="add" variant="neutral" onPress={() => { haptics.tap(); setTaskPickerOpen(true); }} />
        </View>
        </FormField>

        <FormField label="Play for" hint="A timer you start once it’s unlocked, with a notification when today’s time is up.">
        <CountStepper
          value={fields.playMinutes}
          onChange={n => set('playMinutes', n)}
          min={PLAY_STEP}
          max={MAX_PLAY_HOURS * 60}
          step={PLAY_STEP}
          allowNull
          start={120}
          emptyLabel="No limit"
          format={describePlayMinutes}
          label="Play time a day"
          style={styles.stepper}
        />
        </FormField>

        <FormField label="Unlocked all day on">
        {([['freeOnWeekends', 'Weekends'], ['freeOnVacation', 'Vacation']] as const).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={styles.switchRow}
            onPress={() => { haptics.tap(); set(key, !fields[key]); }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="switch"
            accessibilityState={{ checked: fields[key] }}
            accessibilityLabel={`Unlocked all day on ${label.toLowerCase()}`}
          >
            <Text style={styles.switchLabel}>{label}</Text>
            <Toggle value={fields[key]} />
          </TouchableOpacity>
        ))}
        </FormField>

        <FormField label="Leave out later tasks" hint="Tasks that start at or after this time don’t count toward the percentage, so a bedtime routine doesn’t hold it down all day.">
        <View style={styles.chipRow}>
          {fields.ignoreAfter ? (
            <>
              <View style={styles.taskChip}>
                <Ionicons name="moon-outline" size={iconSize.xs} color={colors.textSecondary} />
                {Platform.OS === 'ios' ? (
                  <>
                    <Text style={styles.taskChipText}>From</Text>
                    {/* The compact picker is the value and the control, so there is no separate time label or Change button on iOS. */}
                    <DateTimePicker
                      value={hhmmToDate(fields.ignoreAfter)}
                      mode="time"
                      display="compact"
                      themeVariant={isDark ? 'dark' : 'light'}
                      onChange={(e, d) => {
                        if (e.type === 'dismissed' || !d) return;
                        set('ignoreAfter', `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
                      }}
                    />
                  </>
                ) : (
                  <Text style={styles.taskChipText}>From {formatHHMM(fields.ignoreAfter, use24HourTime)}</Text>
                )}
              </View>
              {Platform.OS !== 'ios' ? (
                <InlineAction label="Change" variant="neutral" onPress={() => { haptics.tap(); setCutoffPickerOpen(true); }} />
              ) : null}
              <InlineAction label="Remove" variant="neutral" onPress={() => { haptics.tap(); setCutoffPickerOpen(false); set('ignoreAfter', null); }} />
            </>
          ) : (
            <InlineAction label="Set a time" icon="moon-outline" variant="neutral" onPress={() => { haptics.tap(); set('ignoreAfter', '20:00'); setCutoffPickerOpen(true); }} />
          )}
        </View>
        {fields.ignoreAfter && cutoffPickerOpen && Platform.OS !== 'ios' ? (
          <DateTimePicker
            value={hhmmToDate(fields.ignoreAfter)}
            mode="time"
            display="default"
            themeVariant={isDark ? 'dark' : 'light'}
            onChange={(e, d) => {
              setCutoffPickerOpen(false);
              if (e.type === 'dismissed' || !d) return;
              set('ignoreAfter', `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
            }}
          />
        ) : null}
        </FormField>

        <FormField label="Leave out" hint="Tasks in these stacks, categories and projects don’t count toward the percentage, done or not.">
        <View style={styles.chipRow}>
          {([
            ['stackIds', 'layers-outline', (id: string) => stackTitles[id] ?? 'A stack that’s gone'],
            ['categories', 'folder-outline', (name: string) => name],
            ['projectIds', 'briefcase-outline', (id: string) => projectTitles[id] ?? 'A project that’s gone'],
          ] as const).flatMap(([kind, icon, labelOf]) =>
            (fields.ignoreList?.[kind] ?? []).map(key => (
              <HoverTouchable
                key={`${kind}:${key}`}
                style={styles.taskChip}
                onPress={() => {
                  haptics.tap();
                  const current = fields.ignoreList!;
                  const next = { ...current, [kind]: current[kind].filter(x => x !== key) };
                  set('ignoreList', next.categories.length + next.stackIds.length + next.projectIds.length > 0 ? next : null);
                }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Stop leaving out ${labelOf(key)}`}
              >
                <Ionicons name={icon} size={iconSize.xs} color={colors.textSecondary} />
                <Text style={styles.taskChipText} numberOfLines={1}>{labelOf(key)}</Text>
                <Ionicons name="close" size={iconSize.xs} color={colors.textSecondary} />
              </HoverTouchable>
            )))}
          <InlineAction label="Add" icon="add" variant="neutral" onPress={() => { haptics.tap(); setLeaveOutOpen(true); }} />
        </View>
        </FormField>

        <FormField label="Linked habit" hint="An “Avoid this” habit for doing it while it’s locked. Logging a slip on it while it’s unlocked asks first.">
        <View style={styles.chipRow}>
          {habit ? (
            <>
              <View style={styles.taskChip}>
                <Ionicons name="shield-checkmark-outline" size={iconSize.xs} color={colors.textSecondary} />
                <Text style={styles.taskChipText} numberOfLines={1}>{displayTitleFor(habit)}</Text>
              </View>
              <InlineAction label="Unlink" variant="neutral" onPress={() => { haptics.tap(); set('guardsTaskId', null); }} />
            </>
          ) : (
            <InlineAction label="Choose a habit" icon="shield-checkmark-outline" variant="neutral" onPress={() => { haptics.tap(); setHabitPickerOpen(true); }} />
          )}
        </View>
        </FormField>

        {Platform.OS === 'ios' ? (
          <FormField label="Blocks apps while locked" hint="Blocks this group of apps until it’s unlocked, such as your console’s companion app. Groups are set up in Screen Time settings.">
            <AppGroupChecklist
              groups={allGroups(customGroups, groupsMeta)}
              selectedIds={fields.blockGroupId ? [resolveGroupId(customGroups, fields.blockGroupId, groupsMeta)] : []}
              onToggle={groupId => { haptics.tap(); set('blockGroupId', fields.blockGroupId && resolveGroupId(customGroups, fields.blockGroupId, groupsMeta) === groupId ? null : groupId); }}
              bare
            />
          </FormField>
        ) : null}

        {editingLocked && editingUnlock?.pin ? (
          // A saved code stays hidden and fixed while it's locked, or opening the editor
          // would be a way to read or swap it without unlocking.
          <FormField label="Code" hint="Hidden and can’t be changed while it’s locked.">
            <Text style={styles.pinValue} accessibilityLabel="Code, hidden while locked">• • • •</Text>
          </FormField>
        ) : (
        <FormField label="Code" hint="Such as a console’s parental controls PIN. Hidden until you show it.">
        <View style={styles.pinEdit}>
          <TextField
            style={[styles.input, styles.pinEditInput]}
            value={fields.pin ?? ''}
            onChangeText={t => set('pin', t || null)}
            placeholder="e.g. 4817"
            placeholderTextColor={colors.textTertiary}
            autoCorrect={false}
            autoCapitalize="none"
            secureTextEntry={!pinFieldShown}
            textContentType="none"
            autoComplete="off"
            accessibilityLabel="Code, such as a parental controls PIN"
          />
          <InlineAction
            label={pinFieldShown ? 'Hide' : 'Show'}
            variant="neutral"
            onPress={() => { haptics.tap(); setPinFieldShown(v => !v); }}
            accessibilityLabel={pinFieldShown ? 'Hide the code' : 'Show the code'}
          />
          {fields.pin ? <CopyCodeButton code={fields.pin} label="Copy the code" /> : null}
        </View>
        </FormField>
        )}

        {plan && plan.refused.length > 0 && (
          <Text style={styles.meta}>{`While it’s locked you can’t ${joinPhrases(plan.refused)}. You can once it’s unlocked.`}</Text>
        )}
        {plan && plan.deferred.length > 0 && (
          <Text style={styles.meta}>{`While it’s locked, changes that ${joinPhrases(plan.deferred)} start tomorrow.`}</Text>
        )}

        {draft?.mode === 'edit' && (() => {
          const editing = unlocks.find(u => u.id === draft.id);
          if (!editing) return null;
          if (editingLocked) return <Text style={styles.meta}>It can’t be deleted while it’s locked.</Text>;
          return (
            <View style={styles.formActions}>
              <InlineAction label={BUTTON_LABEL.delete} icon="trash-outline" variant="neutral" onPress={() => remove(editing)} accessibilityLabel={`Delete ${editing.title}`} />
            </View>
          );
        })()}
      </View>
    );
  };

  // ==== a card ====
  const renderCard = (unlock: RewardUnlock) => {
    const { status, required } = statusOfUnlock(unlock, world);
    const open = status.kind !== 'locked';
    const play = playState(unlock, now, todayKey);
    const shown = revealed.has(unlock.id);
    const habit = unlock.guardsTaskId ? taskById.get(unlock.guardsTaskId) : undefined;
    const store = useUnlockStore.getState();
    return (
      <View key={unlock.id} style={styles.unlock}>
        <UnlockHead
          unlock={unlock}
          subtitle={unlockSubtitle(unlock, status, play.running, timeToken)}
          trailing={<InlineAction icon="create-outline" variant="neutral" onPress={() => openDraft({ mode: 'edit', id: unlock.id }, unlock)} accessibilityLabel={`Edit ${unlock.title}`} />}
        />

        {status.kind === 'locked' && (
          <LockedProgress
            sharePct={unlock.sharePct}
            share={status.share}
            coinsShort={status.coinsShort}
            pendingTitles={status.pending.map(t => displayTitleFor(t))}
            onSeeWhatCounts={() => { setWhatCountsId(unlock.id); setWhatCountsOpen(true); }}
          />
        )}
        {status.kind === 'open' && !play.running && (
          <FactLines
            style={[styles.status, styles.statusOk]}
            numberOfLines={2}
            facts={[
              `${Math.floor(status.share * 100)}% of today’s work done`,
              ...(required.done.length > 0 ? [`${required.done.map(t => displayTitleFor(t)).join(', ')} done`] : []),
            ]}
          />
        )}

        {open && unlock.pin && (
          <View style={styles.pin}>
            <View style={styles.pinText}>
              <Text style={styles.meta}>Code</Text>
              <Text style={styles.pinValue} selectable={shown}>{shown ? unlock.pin : '• • • •'}</Text>
            </View>
            <InlineAction
              label={shown ? 'Hide' : 'Show'}
              variant="neutral"
              onPress={() => {
                haptics.tap();
                setRevealed(prev => {
                  const next = new Set(prev);
                  if (next.has(unlock.id)) next.delete(unlock.id); else next.add(unlock.id);
                  return next;
                });
              }}
              accessibilityLabel={shown ? `Hide the code for ${unlock.title}` : `Show the code for ${unlock.title}`}
            />
            <CopyCodeButton code={unlock.pin} label={`Copy the code for ${unlock.title}`} />
          </View>
        )}

        {open && unlock.playMinutes !== null && (play.running ? (
          <View style={styles.timerBlock}>
            <Text style={styles.timer} accessibilityLabel={`${formatPlayClock(play.remainingMs ?? 0)} left`}>
              {formatPlayClock(play.remainingMs ?? 0)}
            </Text>
            <Text style={styles.timerMeta}>
              {`left of ${describePlayMinutes(Math.round((play.allowanceMs ?? 0) / 60_000))}${play.endsAt ? `, until ${format(play.endsAt, timeToken)}` : ''}`}
            </Text>
            <View style={styles.actionsCentered}>
              <InlineAction label="Stop" variant="neutral" onPress={() => { haptics.tap(); store.stopPlay(unlock.id); }} />
              <InlineAction label={`+${PLAY_EXTRA_MINUTES} min`} onPress={() => { haptics.tap(); store.addPlayTime(unlock.id, PLAY_EXTRA_MINUTES); }} />
            </View>
          </View>
        ) : (play.remainingMs ?? 0) > 0 ? (
          <View style={styles.actions}>
            <InlineAction
              label="Start playing"
              icon="play"
              onPress={() => { haptics.success(); store.startPlay(unlock.id); }}
              accessibilityLabel={`Start playing ${unlock.title}`}
            />
            <Text style={styles.meta}>{`${formatPlayClock(play.remainingMs ?? 0)} left today`}</Text>
          </View>
        ) : (
          <View style={styles.actions}>
            <Text style={styles.meta}>Today’s time is used up.</Text>
            <InlineAction label={`+${PLAY_EXTRA_MINUTES} min`} variant="neutral" onPress={() => { haptics.tap(); store.addPlayTime(unlock.id, PLAY_EXTRA_MINUTES); }} />
          </View>
        ))}

        {habit && <Text style={styles.meta}>{`Linked habit: ${displayTitleFor(habit)}`}</Text>}
      </View>
    );
  };

  return (
    <>
      <CardSection title="Unlocks today" tone="teal">
        {unlocks.length === 0 && draft?.mode !== 'new' && (
          <View style={styles.emptyNote}>
            <EmptyNote icon="lock-open-outline" style={styles.noteOnCard}>
              Something you get once you’ve done enough of the day’s work, like an hour of a game. It costs no coins.
            </EmptyNote>
          </View>
        )}
        {unlocks.map(u => (u.id === editingId ? <React.Fragment key={u.id}>{renderForm()}</React.Fragment> : renderCard(u)))}
        {draft?.mode === 'new' && renderForm()}
        {draft?.mode !== 'new' && (
          <View style={styles.addRow}>
            <InlineAction label="New unlock" icon="add" onPress={() => openDraft({ mode: 'new' })} />
          </View>
        )}
      </CardSection>
      <RootColors>
        <HabitPickerSheet
          visible={habitPickerOpen}
          onClose={() => setHabitPickerOpen(false)}
          value={fields.guardsTaskId}
          onSelect={id => set('guardsTaskId', id)}
          excludeIds={habitExcluded}
        />
        <UnlockLeaveOutSheet
          visible={leaveOutOpen}
          onClose={() => setLeaveOutOpen(false)}
          value={fields.ignoreList ?? null}
          onChange={next => set('ignoreList', next)}
        />
        <UnlockWorkSheet
          visible={whatCountsOpen}
          onClose={() => setWhatCountsOpen(false)}
          unlock={unlocks.find(u => u.id === whatCountsId) ?? null}
          world={world}
        />
        <TaskRelationPickerSheet
          visible={taskPickerOpen}
          onClose={() => setTaskPickerOpen(false)}
          relation="unlockNeeds"
          taskId={null}
          excludeIds={fields.requiredTaskIds}
          onSelect={id => set('requiredTaskIds', [...fields.requiredTaskIds, id])}
        />
      </RootColors>
    </>
  );
}

/** Copies a saved code and shows "Copied" for a moment. */
function CopyCodeButton({ code, label }: { code: string; label: string }) {
  const { copy, copied } = useCopyToClipboard();
  return (
    <InlineAction
      label={copied ? 'Copied' : 'Copy'}
      variant="neutral"
      onPress={() => copy(code)}
      accessibilityLabel={label}
    />
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    emptyNote: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
    noteOnCard: { marginTop: 0 },
    // One unlock, a row of the section's card.
    unlock: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd, gap: spacing.sm },
    status: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
    statusOk: { color: colors.greenText },
    meta: { color: colors.textSecondary, fontSize: font.xs },
    pin: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.smd,
      padding: spacing.smd,
      borderRadius: radius.sm,
      backgroundColor: colors.bgSunken,
    },
    pinText: { flex: 1 },
    pinEdit: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    pinEditInput: { flex: 1 },
    pinValue: { color: colors.text, fontSize: font.xl, fontWeight: fontWeight.bold, letterSpacing: 4, fontVariant: ['tabular-nums'] },
    timerBlock: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs },
    // A hero number, which is one of the things a literal font size is for.
    timer: { color: colors.text, fontSize: 40, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
    timerMeta: { color: colors.textSecondary, fontSize: font.sm },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    actionsCentered: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
    addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
    // The form, matching the reward form's fields.
    draftHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs, marginBottom: spacing.sm },
    draftHeaderTitle: { flex: 1, textAlign: 'center', color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
    input: {
      color: colors.text,
      fontSize: font.md,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.smd,
      borderRadius: radius.sm,
      backgroundColor: colors.bgTertiary,
    },
    glyphInput: { alignSelf: 'flex-start', minWidth: 96 },
    presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    presetChip: {
      paddingHorizontal: 14,
      minHeight: interaction.pillHeight,
      justifyContent: 'center',
      borderRadius: radius.full,
      backgroundColor: colors.bgTertiary,
    },
    presetChipActive: { backgroundColor: colors.accentFill },
    glyphChipText: { fontSize: font.md },
    stepRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    stepUnit: { color: colors.textSecondary, fontSize: font.md },
    stepper: { alignSelf: 'flex-start' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xsm },
    taskChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      maxWidth: '100%',
      paddingHorizontal: spacing.smd,
      minHeight: interaction.pillHeight,
      borderRadius: radius.full,
      backgroundColor: colors.bgTertiary,
    },
    taskChipText: { color: colors.text, fontSize: font.sm, flexShrink: 1 },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
    switchLabel: { color: colors.text, fontSize: font.md },
    formActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.smd, justifyContent: 'flex-end' },
  });
}
