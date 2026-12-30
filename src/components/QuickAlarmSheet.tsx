import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { AlarmMission } from '../types';
import { CardSheet, useCardSheet } from './CardSheet';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { CountStepper } from './CountStepper';
import { MissionPicker } from './MissionPicker';
import { AlarmSoundRows } from './AlarmSoundRows';
import { RingtonePickerSheet } from './RingtonePickerSheet';
import { AlarmMessageFields } from './AlarmMessageFields';
import { HelpText } from './HelpText';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { formatTimeOfDay } from '../utils/dateUtils';
import {
  QUICK_ALARM_CHOICES, QUICK_ALARM_MAX_MINUTES, QUICK_ALARM_MIN_MINUTES, describeQuickLength, describeRingDay,
} from '../utils/alarms';
import { soundChoiceFrom } from '../utils/alarmSounds';
import { useAlarmStore } from '../store/useAlarmStore';
import { BUTTON_LABEL } from '../copy/shared';

interface Props {
  visible: boolean;
  /** The length it opens on: the quick button tapped, or 30 minutes for Other. */
  initialMinutes: number;
  onClose: () => void;
}

const MINUTE_OPTIONS: SegmentOption<number>[] = QUICK_ALARM_CHOICES.map(m => ({ value: m, label: describeQuickLength(m) }));

/**
 * A one-off alarm any length of time from now (a stepper, or a tap on the
 * number to type one; the segments are shortcuts), with a mission if it should take one
 * to stop ("a 30-minute nap I have to do pushups to wake up from"). A card,
 * since it is one small decision (CLAUDE.md, CardSheet).
 *
 * The mission and ringtone it opens with are the last ones used here,
 * so a nap alarm that always takes pushups doesn't ask to be set up again
 * each time.
 */
export function QuickAlarmSheet({ visible, initialMinutes, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const card = useCardSheet();
  const [minutes, setMinutes] = useState(initialMinutes);
  const [mission, setMission] = useState<AlarmMission | null>(null);
  const [sound, setSound] = useState<string | null>(null);
  const [soundPool, setSoundPool] = useState<string[]>([]);
  const [ringtonesOpen, setRingtonesOpen] = useState(false);
  // Not remembered for next time, unlike the mission and ringtone: a message
  // is about one ring.
  const [note, setNote] = useState<{ text: string; detail: string | null }>({ text: '', detail: null });
  const [writing, setWriting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const last = useAlarmStore.getState().lastQuickSetup();
    setMinutes(initialMinutes);
    setMission(last.mission);
    setSound(last.sound);
    setSoundPool(last.soundPool);
    setRingtonesOpen(false);
    setNote({ text: '', detail: null });
    setWriting(false);
  }, [visible, initialMinutes]);

  const ringsAt = new Date(Date.now() + minutes * 60_000);
  // For the message's events and tasks: held still while the length is.
  const ringDay = useMemo(() => new Date(Date.now() + minutes * 60_000), [minutes, writing]);
  const dismiss = (after?: () => void) => card.close(() => { onClose(); after?.(); });

  const start = () => {
    haptics.success();
    dismiss(() => {
      const store = useAlarmStore.getState();
      const added = store.addQuickAlarm(minutes, { mission, sound, soundPool });
      if (note.text.trim()) store.setMessage(added.id, note, null);
    });
  };

  return (
    <CardSheet
      name="QuickAlarmSheet"
      visible={visible}
      controller={card}
      onRequestClose={() => dismiss()}
      overlays={(
        <RingtonePickerSheet
          visible={visible && ringtonesOpen}
          multiple
          values={soundPool.length > 0 ? soundPool : sound === null ? [] : [sound]}
          onChangeValues={sounds => { const c = soundChoiceFrom(sounds); setSound(c.sound); setSoundPool(c.soundPool); }}
          onClose={() => setRingtonesOpen(false)}
        />
      )}
    >
      <View style={styles.card}>
        <View style={styles.headerRow}>
          {writing
            ? <SheetHeaderButton label="Back" role="cancel" onPress={() => setWriting(false)} minWidth={56} />
            : <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={() => dismiss()} minWidth={56} />}
          <View style={styles.headingWrap}>
            <Text style={styles.heading}>Alarm in {describeQuickLength(minutes)}</Text>
            <Text style={styles.when}>Rings at {formatTimeOfDay(ringsAt)}</Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>

        {writing ? (
          <View style={styles.body}>
            <Text style={styles.label}>Message</Text>
            <AlarmMessageFields
              text={note.text}
              detail={note.detail}
              onChange={(text, detail) => setNote({ text, detail })}
              day={ringDay}
              dayName={describeRingDay(ringDay, new Date())}
            />
            <HelpText style={styles.help}>
              {mission ? 'Shows on the wake-up screen and on the alarm.' : 'Shows on the alarm when it rings.'}
            </HelpText>
            <TouchableOpacity
              style={styles.done}
              onPress={() => { haptics.tap(); setWriting(false); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
            >
              <Text style={styles.startText}>{BUTTON_LABEL.done}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
          <View style={styles.body}>
            <Text style={styles.label}>Length</Text>
            <CountStepper
              value={minutes}
              onChange={next => { if (next !== null) setMinutes(next); }}
              min={QUICK_ALARM_MIN_MINUTES}
              max={QUICK_ALARM_MAX_MINUTES}
              step={5}
              format={n => describeQuickLength(n)}
              label="Alarm length"
              describeValue={n => describeQuickLength(n ?? minutes)}
            />
            <SegmentedControl
              options={MINUTE_OPTIONS}
              value={minutes}
              onChange={setMinutes}
              columns={3}
              surface="card"
            />
            <Text style={styles.label}>Mission</Text>
            <MissionPicker value={mission} onChange={setMission} />
            <TouchableOpacity
              style={styles.messageRow}
              onPress={() => { haptics.tap(); setWriting(true); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={note.text ? `Change the message, ${note.text}` : 'Add a message'}
            >
              <Ionicons name="chatbubble-outline" size={iconSize.sm} color={colors.accentText} />
              <Text style={styles.messageText} numberOfLines={2}>{note.text || 'Add a message'}</Text>
              <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
            </TouchableOpacity>
            <View style={styles.rows}>
              <AlarmSoundRows
                sound={sound}
                soundPool={soundPool}
                onOpenRingtones={() => setRingtonesOpen(true)}
              />
            </View>
          </View>

          <TouchableOpacity
            style={styles.start}
            onPress={start}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
          >
            <Text style={styles.startText}>Start alarm</Text>
          </TouchableOpacity>
          </>
        )}
      </View>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  card: { paddingBottom: spacing.md },
  headerRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingTop: spacing.md,
  },
  headingWrap: { flex: 1, alignItems: 'center' },
  heading: { textAlign: 'center', color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  when: { textAlign: 'center', color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
  headerSpacer: { minWidth: 56 },
  body: { paddingHorizontal: spacing.md, paddingTop: spacing.md, gap: spacing.smd },
  label: { ...fieldLabel(colors), marginTop: spacing.xs },
  rows: { marginTop: spacing.xs, borderRadius: radius.md, backgroundColor: colors.bgTertiary, overflow: 'hidden' },
  start: {
    marginTop: spacing.md, marginHorizontal: spacing.md, minHeight: 48, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentFill,
  },
  done: {
    marginTop: spacing.xs, minHeight: 48, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentFill,
  },
  messageRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, marginTop: spacing.xs,
    paddingHorizontal: spacing.smd, borderRadius: radius.md, backgroundColor: colors.bgTertiary,
  },
  messageText: { flex: 1, color: colors.text, fontSize: font.md },
  help: { color: colors.textSecondary, fontSize: font.sm },
  startText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
});
