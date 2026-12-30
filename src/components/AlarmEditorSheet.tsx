import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { Alarm, AlarmMission } from '../types';
import { InlineAction } from './InlineAction';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { TextField } from './TextField';
import { MissionPicker } from './MissionPicker';
import { AlarmMessageFields } from './AlarmMessageFields';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { format } from 'date-fns/format';
import { SavedFocusEditorSheet } from './SavedFocusEditorSheet';
import { PillGroup, type PillGroupOption } from './PillGroup';
import { HelpText } from './HelpText';
import { AlarmSoundRows } from './AlarmSoundRows';
import { RingtonePickerSheet } from './RingtonePickerSheet';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, interaction, type Colors } from '../theme';
import { fieldLabel, rowRun } from '../theme/textStyles';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useAlarmStore } from '../store/useAlarmStore';
import { useSavedFocusStore } from '../store/useSavedFocusStore';
import { describeFilter } from '../utils/savedFocus';
import { useSettingsStore } from '../store/useSettingsStore';
import { describeRepeat, nextFireAt, scheduleFields } from '../utils/alarms';
import { soundChoiceFrom } from '../utils/alarmSounds';
import { MISSION_GIVE_UP_HOLD_MS, MISSION_RING_SPACING_SECONDS } from '../utils/missions';
import { confirmDiscard } from '../utils/confirmDiscard';
import { changedList } from '../utils/editorChangeSummary';
import { confirmDelete } from '../utils/confirmDelete';
import { haptics } from '../utils/haptics';
import { BUTTON_LABEL } from '../copy/shared';

interface Props {
  visible: boolean;
  /** The alarm to edit, or null for a new one. */
  alarm: Alarm | null;
  onClose: () => void;
}

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface Draft {
  hour: number;
  minute: number;
  label: string;
  repeatDays: number[];
  mission: AlarmMission | null;
  savedFocusId: string | null;
  sound: string | null;
  soundPool: string[];
  messageText: string;
  messageDetail: string | null;
  /** For the next ring only; a repeating alarm can keep one for every ring. */
  messageOnce: boolean;
}

const MESSAGE_WHEN: SegmentOption<'once' | 'always'>[] = [
  { value: 'once', label: 'Next time only' },
  { value: 'always', label: 'Every time' },
];

function draftFor(alarm: Alarm | null): Draft {
  if (alarm) {
    return {
      hour: alarm.hour, minute: alarm.minute, label: alarm.label, repeatDays: alarm.repeatDays,
      mission: alarm.mission, savedFocusId: alarm.savedFocusId, sound: alarm.sound, soundPool: alarm.soundPool,
      messageText: alarm.message?.text ?? '', messageDetail: alarm.message?.detail ?? null,
      messageOnce: alarm.message ? alarm.message.date !== null : true,
    };
  }
  return { hour: 7, minute: 0, label: '', repeatDays: [], mission: null, savedFocusId: null, sound: null, soundPool: [], messageText: '', messageDetail: null, messageOnce: true };
}

const messageChanged = (a: Draft, b: Draft) =>
  a.messageText.trim() !== b.messageText.trim() || a.messageDetail !== b.messageDetail
  || (a.messageText.trim() !== '' && a.messageOnce !== b.messageOnce);

/** What differs between two drafts, in the editor's own words. Empty when nothing does. */
const changedDraft = (a: Draft, b: Draft) => changedList([
  ['time', a.hour !== b.hour || a.minute !== b.minute],
  ['label', a.label.trim() !== b.label.trim()],
  ['repeat days', [...a.repeatDays].sort().join() !== [...b.repeatDays].sort().join()],
  ['message', messageChanged(a, b)],
  ['mission', JSON.stringify(a.mission) !== JSON.stringify(b.mission)],
  ['focus session', a.savedFocusId !== b.savedFocusId],
  ['sound', a.sound !== b.sound || a.soundPool.join() !== b.soundPool.join()],
]);

/**
 * Adds or edits an alarm of its own (utils/alarms.ts): the time, the label,
 * the days it repeats on, and its mission. Saving switches it on. A page
 * sheet that stages its fields until Save, so a swipe down asks before
 * throwing an edit away (CLAUDE.md, the pageSheet `onRequestClose` rule).
 */
export function AlarmEditorSheet({ visible, alarm, onClose }: Props) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const [draft, setDraft] = useState<Draft>(() => draftFor(alarm));
  const [opened, setOpened] = useState<Draft>(() => draftFor(alarm));
  const [ringtonesOpen, setRingtonesOpen] = useState(false);
  const savedSessions = useSavedFocusStore(s => s.sessions);
  // The saved session being edited from here: undefined closed, null a new one.
  const [editingSaved, setEditingSaved] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!visible) return;
    const start = draftFor(alarm);
    setDraft(start);
    setOpened(start);
    setRingtonesOpen(false);
    setEditingSaved(undefined);
  }, [visible, alarm]);

  const pickedFocus = savedSessions.find(s => s.id === draft.savedFocusId) ?? null;
  const focusOptions: PillGroupOption[] = [
    { key: 'none', label: 'None', pinned: true, selected: draft.savedFocusId === null, onPress: () => { haptics.tap(); patch({ savedFocusId: null }); } },
    ...savedSessions.map(s => ({
      key: s.id,
      label: s.name,
      selected: draft.savedFocusId === s.id,
      onPress: () => { haptics.tap(); patch({ savedFocusId: s.id }); },
    })),
  ];

  const patch = (next: Partial<Draft>) => setDraft(d => ({ ...d, ...next }));
  const time = new Date(2000, 0, 1, draft.hour, draft.minute);
  // The morning the alarm as drafted next rings, whose events and tasks the
  // message can be filled from. Kept as a day key so the date object is stable.
  const nextRing = nextFireAt({
    ...(alarm ?? { override: null, skippedOn: null }),
    ...scheduleFields(draft.hour, draft.minute, draft.repeatDays, new Date()),
  } as Alarm, new Date()) ?? new Date();
  const ringDayMs = new Date(nextRing.getFullYear(), nextRing.getMonth(), nextRing.getDate()).getTime();
  const ringDay = useMemo(() => new Date(ringDayMs), [ringDayMs]);
  const dayOrder = [0, 1, 2, 3, 4, 5, 6].map(i => (i + weekStartsOn) % 7);

  const handleCancel = () => {
    const changed = changedDraft(draft, opened);
    if (!changed) {
      onClose();
      return;
    }
    confirmDiscard(onClose, { changed });
  };

  const handleSave = () => {
    haptics.success();
    const { messageText, messageDetail, messageOnce, ...rest } = draft;
    // Left out when untouched, so a message for one morning keeps that morning.
    const message = messageChanged(draft, opened)
      ? { text: messageText, detail: messageDetail, once: messageOnce }
      : undefined;
    useAlarmStore.getState().saveAlarm({ id: alarm?.id, ...rest, message });
    onClose();
  };

  const handleDelete = () => {
    if (!alarm) return;
    confirmDelete({
      title: 'Delete this alarm?',
      message: 'It won’t ring again.',
      onConfirm: () => {
        useAlarmStore.getState().deleteAlarm(alarm.id);
        onClose();
      },
    });
  };

  const toggleDay = (day: number) => {
    haptics.tap();
    patch({ repeatDays: draft.repeatDays.includes(day) ? draft.repeatDays.filter(d => d !== day) : [...draft.repeatDays, day] });
  };

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title={alarm ? 'Edit Alarm' : 'New Alarm'}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.save} onPress={handleSave} minWidth={64} />}
        />
        <ScrollView
          ref={keyboardScroll.ref}
          style={styles.body}
          contentContainerStyle={styles.bodyContent}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          <View style={styles.card}>
            <DateTimePicker
              value={time}
              mode="time"
              display="spinner"
              onChange={(_e, d) => { if (d) patch({ hour: d.getHours(), minute: d.getMinutes() }); }}
              themeVariant={isDark ? 'dark' : 'light'}
              style={styles.wheel}
            />
          </View>

          <Text style={styles.label}>Label</Text>
          <View style={styles.card}>
            <TextField
              style={styles.input}
              value={draft.label}
              onChangeText={t => patch({ label: t })}
              placeholder="e.g. Wake up"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="done"
              maxLength={60}
              accessibilityLabel="Alarm label"
            />
          </View>

          <Text style={styles.label}>Message</Text>
          <View style={styles.card}>
            <AlarmMessageFields
              text={draft.messageText}
              detail={draft.messageDetail}
              onChange={(messageText, messageDetail) => patch({ messageText, messageDetail })}
              day={ringDay}
              dayName={format(ringDay, 'EEEE')}
            />
            {draft.repeatDays.length > 0 && draft.messageText.trim() !== '' && (
              <View style={styles.when}>
                <SegmentedControl
                  options={MESSAGE_WHEN}
                  value={draft.messageOnce ? 'once' : 'always'}
                  onChange={v => patch({ messageOnce: v === 'once' })}
                  surface="card"
                />
              </View>
            )}
            <HelpText style={[styles.hint, styles.focusHint]}>
              {draft.mission ? 'Shows on the wake-up screen and on the alarm.' : 'Shows on the alarm when it rings.'}
            </HelpText>
          </View>

          <View style={styles.labelRow}>
            <Text style={styles.label}>Repeat</Text>
            <Text style={styles.repeatValue}>{describeRepeat(draft.repeatDays, weekStartsOn)}</Text>
          </View>
          <View style={[styles.card, styles.days]}>
            {dayOrder.map(day => {
              const on = draft.repeatDays.includes(day);
              return (
                <TouchableOpacity
                  key={day}
                  style={[styles.day, on && styles.dayOn]}
                  onPress={() => toggleDay(day)}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={DAY_NAMES[day]}
                >
                  <Text style={[styles.dayText, on && styles.dayTextOn]}>{DAY_LETTERS[day]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.label}>Mission</Text>
          <View style={styles.card}>
            <Text style={styles.hint}>
              With a mission, the alarm keeps ringing every {MISSION_RING_SPACING_SECONDS} seconds until the mission is done, even if you stop it. If you can’t do it, holding Give up for {Math.round(MISSION_GIVE_UP_HOLD_MS / 1000)} seconds stops it, and Activity records that you gave up.
            </Text>
            <MissionPicker value={draft.mission} onChange={mission => patch({ mission })} />
          </View>

          <Text style={styles.label}>When it stops</Text>
          <View style={styles.card}>
            <PillGroup
              noun="focus session"
              options={focusOptions}
              onCreate={undefined}
            />
            {pickedFocus && <Text style={styles.focusPicked}>{describeFilter(pickedFocus.filter)}</Text>}
            <View style={styles.focusActions}>
              <InlineAction label="New focus session" icon="add" onPress={() => setEditingSaved(null)} />
              {draft.savedFocusId !== null && savedSessions.some(s => s.id === draft.savedFocusId) && (
                <InlineAction label="Edit" variant="neutral" onPress={() => setEditingSaved(draft.savedFocusId)} />
              )}
            </View>
            <HelpText style={[styles.hint, styles.focusHint]}>
              Turning this alarm off opens a sheet to start the focus session you pick. With a mission, it opens once the mission is done.
            </HelpText>
          </View>

          <Text style={styles.label}>Sound</Text>
          <View style={styles.rowsCard}>
            <AlarmSoundRows
              sound={draft.sound}
              soundPool={draft.soundPool}
              onOpenRingtones={() => setRingtonesOpen(true)}
            />
          </View>

          {alarm && (
            <TouchableOpacity
              style={[styles.card, styles.delete]}
              onPress={handleDelete}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
            >
              <Text style={styles.deleteText}>Delete Alarm</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>
      {/* Inside this sheet's Modal, never beside it ("Two sibling Modals"). */}
      <RingtonePickerSheet
        visible={visible && ringtonesOpen}
        multiple
        values={draft.soundPool.length > 0 ? draft.soundPool : draft.sound === null ? [] : [draft.sound]}
        onChangeValues={sounds => patch(soundChoiceFrom(sounds))}
        onClose={() => setRingtonesOpen(false)}
      />
      <SavedFocusEditorSheet
        visible={visible && editingSaved !== undefined}
        session={savedSessions.find(s => s.id === editingSaved) ?? null}
        onSaved={id => patch({ savedFocusId: id })}
        onClose={() => setEditingSaved(undefined)}
      />
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1 },
  bodyContent: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  wheel: { alignSelf: 'center' },
  label: {
    ...fieldLabel(colors),
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    marginLeft: spacing.md,
  },
  labelRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  repeatValue: { color: colors.accentText, fontSize: font.sm, marginRight: spacing.md },
  input: { color: colors.text, fontSize: font.md, minHeight: 24, padding: 0 },
  when: { marginTop: spacing.smd },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  day: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOn: { backgroundColor: colors.accentFill },
  dayText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  dayTextOn: { color: colors.onAccent },
  focusPicked: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.smd },
  focusActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.smd },
  hint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18, marginBottom: spacing.smd },
  // Under the buttons rather than above a picker: space above it, none below, so the card's bottom padding matches its top.
  focusHint: { marginTop: spacing.smd, marginBottom: 0 },
  rowsCard: { ...rowRun(spacing.md) },
  delete: { marginTop: spacing.lg, alignItems: 'center' },
  deleteText: { color: colors.redText, fontSize: font.md },
});
