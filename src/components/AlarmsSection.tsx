import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import type { Alarm } from '../types';
import { Toggle } from './Toggle';
import { InlineAction } from './InlineAction';
import { DeleteSwipeRow } from './DeleteSwipeRow';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { useAlarmStore } from '../store/useAlarmStore';
import { useAlarmSwitchToastStore } from '../store/useAlarmSwitchToastStore';
import { useMissionStore } from '../store/useMissionStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useFreshNow } from '../hooks/useFreshNow';
import { formatTimeOfDay } from '../utils/dateUtils';
import {
  QUICK_ALARM_MINUTES,
  alarmCountdown,
  alarmMissionLine,
  alarmSubtitle,
  alarmToggleMessage,
  describeQuickLength,
  describeRingDay,
  isSpent,
  skippableRing,
  skippedRing,
  sortAlarms,
} from '../utils/alarms';
import { describeMission, missionKeyForAlarm } from '../utils/missions';
import { alarmDetails } from '../utils/morningAlarm';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';

interface Props {
  /** Opens the alarm editor on an alarm, or on a new one. */
  onEditAlarm: (alarm: Alarm | null) => void;
  /** Opens the quick alarm card on a length, in minutes. */
  onQuickAlarm: (minutes: number) => void;
}

/** How often the "in 28 min" lines are brought up to date while on screen. */
const REFRESH_MS = 30_000;

/**
 * The alarms half of the Alarms & Reminders screen, drawn as the reminder
 * list's header: a banner for each mission owed now, the quick alarm buttons,
 * and every alarm with its switch. The task reminders follow it, under their
 * own label.
 */
export function AlarmsSection({ onEditAlarm, onQuickAlarm }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const alarms = useAlarmStore(useShallow(s => s.alarms));
  const owed = useMissionStore(useShallow(s => s.owed));
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const weekStartsOn = useSettingsStore(s => s.weekStartsOn);
  const now = useFreshNow(REFRESH_MS);

  const sorted = useMemo(() => sortAlarms(alarms, now), [alarms, now]);
  const owedAlarmIds = useMemo(() => new Set(owed.filter(o => o.source === 'alarm').map(o => o.id)), [owed]);

  return (
    <View>
      {owed.map(o => (
        <View key={o.key} style={styles.banner}>
          <View style={styles.bannerText}>
            <Text style={styles.bannerTitle} numberOfLines={2}>{o.title}</Text>
            <Text style={styles.bannerBody}>{o.mission ? `Rings until you do ${describeMission(o.mission)}` : 'Rings until you answer its focus session'}</Text>
          </View>
          <TouchableOpacity
            style={styles.bannerButton}
            onPress={() => { haptics.tap(); useMissionStore.getState().show(o.key); }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityLabel={`Start the mission for ${o.title}`}
          >
            <Text style={styles.bannerButtonText}>Start</Text>
          </TouchableOpacity>
        </View>
      ))}

      <Text style={styles.label}>Quick alarm</Text>
      <View style={[styles.card, styles.quick]}>
        <InlineAction label="Custom…" onPress={() => onQuickAlarm(30)} />
        {QUICK_ALARM_MINUTES.map(m => (
          <InlineAction key={m} label={describeQuickLength(m)} variant="neutral" onPress={() => onQuickAlarm(m)} />
        ))}
      </View>

      <Text style={styles.label}>Alarms</Text>
      {sorted.map(alarm => (
        <AlarmRow
          key={alarm.id}
          alarm={alarm}
          now={now}
          owed={owedAlarmIds.has(alarm.id)}
          use24Hour={use24Hour}
          weekStartsOn={weekStartsOn}
          onPress={onEditAlarm}
          styles={styles}
          colors={colors}
        />
      ))}
      <Text style={styles.label}>Upcoming reminders</Text>
    </View>
  );
}

interface RowProps {
  alarm: Alarm;
  now: Date;
  /** Its mission is owed right now, so the switch gives way to the mission. */
  owed: boolean;
  use24Hour: boolean;
  weekStartsOn: 0 | 1;
  onPress: (alarm: Alarm) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}

function AlarmRow({ alarm, now, owed, use24Hour, weekStartsOn, onPress, styles, colors }: RowProps) {
  const clock = formatTimeOfDay(new Date(2000, 0, 1, alarm.hour, alarm.minute), use24Hour);
  // "7:00 AM" is drawn as a large time with a small meridiem, the way the
  // Clock app draws it; a 24-hour time is one piece.
  const split = clock.match(/^(.*\d)\s*([^\d\s]+)$/);
  const live = alarm.enabled && !isSpent(alarm, now);
  const subtitle = alarmSubtitle(alarm, now, weekStartsOn);
  const missionLine = alarmMissionLine(alarm, now);
  const countdown = alarmCountdown(alarm, now);
  const details = alarmDetails(alarm, now, at => formatTimeOfDay(at, use24Hour));

  // While its mission is owed the row opens the mission rather than the
  // editor, and has no switch: Give up is the way out (missions.ts).
  const press = () => {
    haptics.tap();
    if (owed) useMissionStore.getState().show(missionKeyForAlarm(alarm.id));
    else onPress(alarm);
  };
  const toggle = () => {
    haptics.tap();
    const now = new Date();
    const before = useAlarmStore.getState().alarms.find(a => a.id === alarm.id);
    useAlarmStore.getState().setEnabled(alarm.id, !live, now);
    const after = useAlarmStore.getState().alarms.find(a => a.id === alarm.id);
    // Say when it rings (or that it is off), with an Undo (AlarmSwitchToast).
    if (before && after && after !== before) {
      useAlarmSwitchToastStore.getState().announce(before, after, alarmToggleMessage(after, now));
    }
  };
  // "Skip today" (or tomorrow, or the weekday) for the alarm's next ring,
  // "Undo skip" once it is skipped. No alert: the row says "Skipping today" and
  // Undo is right there.
  const skipping = skippedRing(alarm, now) !== null;
  const nextRing = owed ? null : skippableRing(alarm, now);
  const skipDay = nextRing ? describeRingDay(nextRing, now) : '';
  const skip = () => {
    haptics.tap();
    useAlarmStore.getState().skipNext(alarm.id, now);
  };
  const undoSkip = () => {
    haptics.tap();
    useAlarmStore.getState().undoSkip(alarm.id);
  };

  // The same question the editor's Delete asks (AlarmEditorSheet).
  const remove = () => confirmDelete({
    title: 'Delete this alarm?',
    message: 'It won’t ring again.',
    onConfirm: () => useAlarmStore.getState().deleteAlarm(alarm.id),
  });

  return (
    <DeleteSwipeRow
      style={styles.swipeCard}
      faceColor={colors.bgSecondary}
      enabled={!owed}
      onDelete={remove}
      accessibilityLabel={`Delete the ${clock} alarm`}
    >
    <View style={styles.row}>
      <View style={styles.rowMain}>
        <TouchableOpacity
          onPress={press}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={[clock, subtitle, missionLine].filter(Boolean).join(', ')}
          accessibilityHint={owed ? 'Opens its mission' : 'Edits the alarm'}
        >
          {subtitle !== '' && <Text style={[styles.subtitle, !live && styles.dimSecondary]}>{subtitle}</Text>}
          <Text style={[styles.time, !live && styles.dim]}>
            {split ? split[1] : clock}
            {split && <Text style={styles.meridiem}> {split[2]}</Text>}
          </Text>
          {details && (
            <View style={styles.missionRow}>
              {details.icons.map(name => (
                <Ionicons key={name} name={name} size={iconSize.xs} color={live ? colors.textSecondary : colors.textTertiary} />
              ))}
              {details.text !== '' && <View style={styles.divider} />}
              {details.text !== '' && <Text style={[styles.mission, !live && styles.dimSecondary]}>{details.text}</Text>}
            </View>
          )}
        </TouchableOpacity>
        {(nextRing !== null || skipping) && (
          <InlineAction
            label={skipping ? 'Undo skip' : `Skip ${skipDay}`}
            icon={skipping ? 'arrow-undo-outline' : 'play-skip-forward-outline'}
            variant={skipping ? 'neutral' : 'accent'}
            onPress={skipping ? undoSkip : skip}
            accessibilityLabel={skipping ? `Undo skipping the ${clock} alarm` : `Skip the ${clock} alarm ${skipDay}`}
            style={styles.skipAction}
          />
        )}
      </View>
      {owed ? (
        <View style={styles.ringing}>
          <Text style={styles.ringingText}>Ringing</Text>
        </View>
      ) : (
        <TouchableOpacity
          onPress={toggle}
          activeOpacity={interaction.activeOpacity}
          hitSlop={8}
          accessibilityRole="switch"
          accessibilityState={{ checked: live }}
          accessibilityLabel={`Alarm at ${clock}`}
          accessibilityValue={countdown ? { text: `Rings ${countdown}` } : undefined}
          style={styles.switchColumn}
        >
          <Toggle value={live} look="settings" />
          {countdown !== null && <Text style={styles.countdown}>{countdown}</Text>}
        </TouchableOpacity>
      )}
    </View>
    </DeleteSwipeRow>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  label: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    marginHorizontal: spacing.lg + spacing.xs,
  },
  card: {
    marginHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
  },
  quick: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    padding: spacing.smd,
  },
  // One card per alarm, the way the reference draws them. The card's margins
  // and radius are on its swipe row, and the row inside is flush.
  swipeCard: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.smd,
    borderRadius: radius.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bgSecondary,
  },
  rowMain: { flex: 1, minWidth: 0 },
  switchColumn: { alignItems: 'flex-end', gap: spacing.xsm },
  countdown: { color: colors.textSecondary, fontSize: font.sm },
  skipAction: { alignSelf: 'flex-start', marginTop: spacing.sm },
  // A hero number, one of the literal sizes the font scale isn't for.
  time: { color: colors.text, fontSize: 34, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
  meridiem: { fontSize: font.lg },
  dim: { color: colors.textTertiary },
  subtitle: { color: colors.accentText, fontSize: font.sm, fontWeight: fontWeight.semibold },
  dimSecondary: { color: colors.textTertiary },
  missionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, marginTop: spacing.xs },
  divider: { width: StyleSheet.hairlineWidth, height: spacing.smd, backgroundColor: colors.textTertiary },
  mission: { color: colors.textSecondary, fontSize: font.sm },
  ringing: {
    borderRadius: radius.full,
    backgroundColor: colors.warningBg,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xs,
  },
  ringingText: { color: colors.warningText, fontSize: font.sm, fontWeight: fontWeight.semibold },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.smd,
    borderRadius: radius.md,
    backgroundColor: colors.warningBg,
  },
  bannerText: { flex: 1, minWidth: 0 },
  bannerTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  bannerBody: { color: colors.text, fontSize: font.sm, marginTop: spacing.xxs },
  bannerButton: {
    borderRadius: radius.sm,
    backgroundColor: colors.accentFill,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: 'center',
  },
  bannerButtonText: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
});
