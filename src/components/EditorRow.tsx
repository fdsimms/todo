import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, interaction, lineHeight, type Colors } from '../theme';
import { disclosureValue } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { useSettingsStore } from '../store/useSettingsStore';
import { RotatingChevron } from './RotatingChevron';
import { HoverTouchable } from './HoverTouchable';
import { BusyIcon } from './BusyIcon';

interface Props {
  icon: string;
  label: string;
  /** The current value — replaces the hint once something is set. One of several facts holds one per line. */
  value?: string;
  /** One-liner explaining what the row does, shown while it has no value. */
  hint?: string;
  /** One-liner shown below a set value, for a value that needs a caveat attached. */
  caption?: string;
  /**
   * Set for rows whose controls unfold in place rather than opening a picker:
   * swaps the disclosure chevron for an up/down one.
   */
  expanded?: boolean;
  /** What the picker needs is being read: a spinner takes the chevron's place. */
  busy?: boolean;
  onPress: () => void;
  onClear?: () => void;
}

/**
 * The standard "icon — label — value ›" row shared by every editor sheet.
 * Lives here rather than in each editor so the task, project and template
 * forms can't drift apart in padding, chevron or clear-button behaviour.
 */
export function EditorRow({ icon, label, value, hint, caption, expanded, busy = false, onPress, onClear }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const hideHelpText = useSettingsStore(s => s.hideHelpText);

  // A row that opens a picker points forward; one whose controls unfold in
  // place turns its chevron as it opens.
  const chevron = busy
    ? <BusyIcon size={14} color={colors.textSecondary} />
    : expanded === undefined
    ? <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
    : <RotatingChevron open={expanded} size={14} color={colors.textSecondary} />;

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={() => { haptics.tap(); onPress(); }}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={`${label}${value ? `: ${value.replace(/\n/g, ', ')}` : ''}${caption && value ? `. ${caption}` : ''}`}
      accessibilityState={expanded === undefined && !busy ? undefined : { expanded, busy }}
    >
      <Ionicons name={icon as never} size={18} color={value ? colors.accent : colors.textSecondary} />
      <View style={[styles.content, !value && styles.contentNoValue]}>
        <Text style={styles.label}>{label}</Text>
        {!!hint && !value && !hideHelpText && <Text style={styles.hint}>{hint}</Text>}
        {!!caption && !!value && <Text style={styles.hint}>{caption}</Text>}
      </View>
      {value ? (
        <View style={styles.valueRow}>
          <Text style={styles.value} numberOfLines={Math.max(2, value.split('\n').length)}>{value}</Text>
          {onClear && (
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={onClear}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Clear ${label.toLowerCase()}`}
            >
              <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
            </HoverTouchable>
          )}
          {chevron}
        </View>
      ) : (
        chevron
      )}
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.md, paddingVertical: 13,
  },
  // Grows to push the value column to the right when there's room, but never
  // shrinks below the label's natural width — a long value should give way
  // first (it wraps, then truncates), not force the label to
  // wrap mid-word.
  content: { flexGrow: 1, flexShrink: 0 },
  // With no value on the row, there's nothing on the other side competing
  // for space (see `content`'s own comment) — so the hint below the label
  // needs to be free to shrink to the row's actual width, or it lays out at
  // its own unwrapped width and overflows past the screen edge instead of
  // wrapping.
  contentNoValue: { flexShrink: 1 },
  label: { color: colors.text, fontSize: font.lg },
  hint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, marginTop: 1 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1 },
  value: { ...disclosureValue(colors), fontSize: font.lg, flexShrink: 1, textAlign: 'right' },
});
