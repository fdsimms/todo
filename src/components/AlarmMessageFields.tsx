import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { TextField } from './TextField';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, iconSize, interaction, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { useCalendarStore } from '../store/useCalendarStore';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { messageChoices } from '../utils/alarmMessage';
import { formatTimeOfDay } from '../utils/dateUtils';
import { haptics } from '../utils/haptics';

interface Props {
  text: string;
  /** A picked event's time, dropped as soon as the text is typed over. */
  detail: string | null;
  onChange: (text: string, detail: string | null) => void;
  /** The morning the alarm rings, whose events and tasks are offered. */
  day: Date;
  /** How `day` is named over them: "tomorrow", or a weekday. */
  dayName: string;
  excludeTaskId?: string | null;
}

/**
 * The message an alarm wakes you to (`Alarm.message`): a field to type it in,
 * and that morning's events and tasks to fill it from.
 */
export function AlarmMessageFields({ text, detail, onChange, day, dayName, excludeTaskId = null }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const events = useCalendarStore(useShallow(s => s.events));
  const tasks = useTaskStore(s => s.tasks);
  const use24 = useSettingsStore(s => s.use24HourTime);
  const choices = useMemo(
    () => messageChoices(events, tasks, day, at => formatTimeOfDay(at, use24), excludeTaskId),
    [events, tasks, day, use24, excludeTaskId],
  );

  return (
    <View>
      <TextField
        style={styles.input}
        value={text}
        onChangeText={t => onChange(t, null)}
        placeholder="e.g. Bring the passport"
        placeholderTextColor={colors.textTertiary}
        returnKeyType="done"
        maxLength={60}
        accessibilityLabel="Alarm message"
      />
      {choices.length > 0 && (
        <>
          <Text style={styles.label}>From {dayName}</Text>
          <View style={styles.list}>
            {choices.map((c, i) => {
              const picked = c.text === text && c.detail === detail;
              return (
                <TouchableOpacity
                  key={c.key}
                  style={[styles.row, i > 0 && styles.divider]}
                  onPress={() => { haptics.tap(); onChange(c.text, c.detail); }}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityState={{ selected: picked }}
                >
                  <Ionicons
                    name={picked ? 'checkmark' : c.kind === 'event' ? 'calendar-outline' : 'checkbox-outline'}
                    size={iconSize.sm}
                    color={colors.accentText}
                  />
                  <Text style={styles.main} numberOfLines={2}>{c.text}</Text>
                  {c.detail !== null && <Text style={styles.side}>{c.detail}</Text>}
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  input: {
    color: colors.text, fontSize: font.md, minHeight: 44, borderRadius: radius.md,
    backgroundColor: colors.bgTertiary, paddingHorizontal: spacing.smd,
  },
  label: { ...fieldLabel(colors), marginTop: spacing.md, marginBottom: spacing.xs },
  list: { borderRadius: radius.md, backgroundColor: colors.bgTertiary },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.smd, paddingVertical: 10, minHeight: 44 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  main: { flex: 1, color: colors.text, fontSize: font.md },
  side: { color: colors.textSecondary, fontSize: font.sm },
});
