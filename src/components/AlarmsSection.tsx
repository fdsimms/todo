import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import type { Alarm } from '../types';
import { Toggle } from './Toggle';
import { InlineAction } from './InlineAction';
import { DeleteSwipeRow } from './DeleteSwipeRow';
import { CardSection } from './CardSection';
import { SectionHeading } from './SectionHeading';
import { EmptyNote } from './EmptyNote';
import { useBannerInset, useCardColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, sectionCard, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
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
  sortAlarms,
} from '../utils/alarms';
import { describeMission, missionKeyForAlarm } from '../utils/missions';
import { alarmCard, type AlarmCardNote } from '../utils/morningAlarm';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';

interface Props {
  /** Opens the alarm editor on an alarm, or on a new one. */
  onEditAlarm: (alarm: Alarm | null) => void;
  /** Opens the quick alarm card on a length, in minutes. */
  onQuickAlarm: (minutes: number) => void;
  /** How many reminders are in the list under it, for their heading. */
  reminderCount: number;
}

/** How often the "in 28 min" lines are brought up to date while on screen. */
const REFRESH_MS = 30_000;

/**
 * The alarms half of the Alarms & Reminders screen, drawn as the reminder
 * list's header: a banner for each mission owed now, a card with the quick alarm
 * buttons, and one with every alarm and its switch. It ends with the heading of
 * the reminders' own card, whose rows are the list's.
 */
export function AlarmsSection({ onEditAlarm, onQuickAlarm, reminderCount }: Props) {
  const colors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bannerInset = useBannerInset();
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
        <View key={o.key} style={[styles.banner, { marginHorizontal: bannerInset }]}>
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

      <CardSection title="Quick alarm" tone="blue">
        <View style={styles.quick}>
          <InlineAction label="Custom…" onPress={() => onQuickAlarm(30)} />
          {QUICK_ALARM_MINUTES.map(m => (
            <InlineAction key={m} label={describeQuickLength(m)} variant="neutral" onPress={() => onQuickAlarm(m)} />
          ))}
        </View>
      </CardSection>

      <CardSection title="Alarms" tone="coral" count={sorted.length || undefined}>
        {sorted.length === 0 && (
          <View style={styles.empty}>
            <EmptyNote icon="alarm-outline" style={styles.emptyNote}>No alarms yet. Tap + to add one.</EmptyNote>
          </View>
        )}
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
      </CardSection>

      <SectionHeading title="Upcoming reminders" tone="purple" count={reminderCount || undefined} />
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
  const live = alarm.enabled && !isSpent(alarm, now);
  const subtitle = alarmSubtitle(alarm, now, weekStartsOn);
  const missionLine = alarmMissionLine(alarm, now);
  const countdown = alarmCountdown(alarm, now);
  const noteLabels = (n: AlarmCardNote) => n.kind === 'only' ? `${n.title}, usual time ${n.usual}` : `Skipping ${n.day.toLowerCase()}`;
  const imported = useAlarmStore(useShallow(s => s.sounds));
  const card = alarmCard(alarm, now, at => formatTimeOfDay(at, use24Hour), imported);
  // The big time is the next ring: a one-night time shows here, and the usual
  // one is in a note under it (alarmCard).
  const clock = formatTimeOfDay(card.time, use24Hour);
  // "7:00 AM" is drawn as a large time with a small meridiem, the way the
  // Clock app draws it; a 24-hour time is one piece.
  const split = clock.match(/^(.*\d)\s*([^\d\s]+)$/);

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
      faceColor={colors.bg}
      enabled={!owed}
      onDelete={remove}
      accessibilityLabel={`Delete the ${clock} alarm`}
    >
    <View style={styles.alarm}>
      <View style={styles.body}>
        <View style={styles.row}>
          <View style={styles.rowMain}>
            <TouchableOpacity
              onPress={press}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={[clock, subtitle, missionLine, card.message, ...card.notes.map(noteLabels)].filter(Boolean).join(', ')}
              accessibilityHint={owed ? 'Opens its mission' : 'Edits the alarm'}
            >
              {card.label !== '' && <Text style={[styles.name, !live && styles.dimSecondary]}>{card.label}</Text>}
              {card.caption !== null && <Text style={[styles.caption, !live && styles.dimSecondary]}>{card.caption}</Text>}
              <Text style={[styles.time, !live && styles.dim]}>
                {split ? split[1] : clock}
                {split && <Text style={styles.meridiem}> {split[2]}</Text>}
              </Text>
              {card.repeatDays !== null && (
                <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  {weekdayOrder(weekStartsOn).map(day => {
                    const on = card.repeatDays!.includes(day);
                    return (
                      <View key={day} style={[styles.dot, on ? (live ? styles.dotOn : styles.dotOnDim) : styles.dotOff]}>
                        <Text style={[styles.dotText, on && live && styles.dotTextOn]}>{WEEKDAY_LETTERS[day]}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </TouchableOpacity>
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
        {(card.once !== null || card.mission !== null || card.sound !== null || card.message !== null || nextRing !== null) && (
          <View style={styles.chips}>
            {card.once !== null && <FactChip icon="repeat-outline" text={card.once} live={live} styles={styles} colors={colors} />}
            {card.mission !== null && <FactChip icon="barbell-outline" text={card.mission} live={live} styles={styles} colors={colors} />}
            {card.sound !== null && <FactChip icon="volume-high-outline" text={card.sound} live={live} styles={styles} colors={colors} />}
            {card.message !== null && <FactChip icon="chatbubble-outline" text={card.message} live={live} styles={styles} colors={colors} />}
            {nextRing !== null && (
              <InlineAction
                label={`Skip ${skipDay}`}
                icon="play-skip-forward-outline"
                onPress={skip}
                accessibilityLabel={`Skip the ${clock} alarm ${skipDay}`}
              />
            )}
          </View>
        )}
      </View>
      {card.notes.map(note => (
        <NoteBand key={note.kind} note={note} live={live} onUndoSkip={undoSkip} undoLabel={`Undo skipping the ${clock} alarm`} styles={styles} />
      ))}
    </View>
    </DeleteSwipeRow>
  );
}

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Sunday to Saturday, or Monday to Sunday, the way the week starts in Settings. */
function weekdayOrder(weekStartsOn: 0 | 1): number[] {
  return [0, 1, 2, 3, 4, 5, 6].map(i => (i + weekStartsOn) % 7);
}

/** One fact about an alarm (its mission, its sound, that it is a one-off) with its icon. */
function FactChip({ icon, text, live, styles, colors }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  text: string;
  live: boolean;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  return (
    <View style={styles.chip}>
      <Ionicons name={icon} size={iconSize.xs} color={live ? colors.textSecondary : colors.textTertiary} />
      <Text style={[styles.chipText, !live && styles.dimSecondary]}>{text}</Text>
    </View>
  );
}

/**
 * The block under an alarm for one ring that differs from
 * the rest: a time of its own ("Today only", and the usual time), or a skipped
 * ring (its day, the time it would have rung, and the way to take the skip back).
 */
function NoteBand({ note, live, onUndoSkip, undoLabel, styles }: {
  note: AlarmCardNote;
  live: boolean;
  onUndoSkip: () => void;
  undoLabel: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  if (note.kind === 'only') {
    return (
      <View style={styles.band}>
        <View style={styles.bandText}>
          <Text style={[styles.bandTitle, !live && styles.dimSecondary]}>{note.title}</Text>
          <Text style={styles.bandBody}>{`Your usual time is ${note.usual}`}</Text>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.band}>
      <View style={styles.bandText}>
        <Text style={[styles.bandDay, !live && styles.dimSecondary]}>{note.day}</Text>
        <View style={styles.skippedLine}>
          <Text style={styles.skippedTime}>{note.time}</Text>
          <Text style={[styles.bandTitle, !live && styles.dimSecondary]}>Skipped</Text>
        </View>
      </View>
      <InlineAction label="Undo skip" icon="arrow-undo-outline" variant="neutral" onPress={onUndoSkip} accessibilityLabel={undoLabel} />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  quick: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smd,
    paddingBottom: spacing.sm,
  },
  empty: { padding: spacing.md, paddingBottom: spacing.smd },
  emptyNote: { marginTop: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  alarm: { backgroundColor: colors.bg },
  body: { paddingVertical: spacing.md, paddingHorizontal: spacing.md, gap: spacing.smd },
  rowMain: { flex: 1, minWidth: 0 },
  switchColumn: { alignItems: 'flex-end', gap: spacing.xsm },
  countdown: { color: colors.textSecondary, fontSize: font.sm },
  // A hero number, one of the literal sizes the font scale isn't for.
  time: { color: colors.text, fontSize: 34, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
  meridiem: { fontSize: font.lg },
  dim: { color: colors.textTertiary },
  dimSecondary: { color: colors.textTertiary },
  name: { color: colors.accentText, fontSize: font.md, fontWeight: fontWeight.semibold },
  caption: { ...fieldLabel(colors), marginTop: spacing.xxs },
  dots: { flexDirection: 'row', gap: spacing.xsm, marginTop: spacing.smd },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: colors.accentFill },
  dotOnDim: { backgroundColor: colors.bgQuaternary },
  dotOff: { backgroundColor: colors.bgTertiary },
  dotText: { color: colors.textTertiary, fontSize: font.xs, fontWeight: fontWeight.semibold },
  dotTextOn: { color: colors.onAccent },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xsm,
  },
  chipText: { color: colors.text, fontSize: font.sm },
  band: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginHorizontal: spacing.sm,
    marginBottom: spacing.smd,
    paddingVertical: spacing.smd,
    // With the margin, its text lines up with the time above it.
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.accentSubtle,
  },
  bandText: { flex: 1, minWidth: 0, gap: spacing.xxs },
  bandTitle: { color: colors.accentText, fontSize: font.md, fontWeight: fontWeight.semibold },
  bandBody: { color: colors.text, fontSize: font.sm },
  bandDay: { color: colors.accentText, fontSize: font.xs, fontWeight: fontWeight.semibold },
  skippedLine: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.smd },
  skippedTime: { color: colors.textSecondary, fontSize: font.lg, fontWeight: fontWeight.bold, textDecorationLine: 'line-through' },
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
    marginTop: sectionCard.gap,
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
