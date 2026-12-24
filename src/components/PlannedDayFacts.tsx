import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { flattenOverlay, font, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { rowMeta } from '../theme/textStyles';
import { RotatingChevron } from './RotatingChevron';

/** A planned day against the Stay under limits. */
export interface DayLimitLine {
  label: string;
  items: { text: string; over: boolean }[];
  overCount: number;
  note: string;
}

interface Props {
  limits?: DayLimitLine;
  /** The limits' own numbers are showing. */
  limitsOpen: boolean;
  onToggleLimits: () => void;
  produce?: string;
  skipped?: string | null;
}

/**
 * What a day on the meal plan says about itself, under its heading and above its
 * meals: the nutrition limits, its produce and the meals it skips. A component of its
 * own so it reads the section card's colors (`SectionCardRow`), not the screen's.
 */
export function PlannedDayFacts({ limits, limitsOpen, onToggleLimits, produce, skipped }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const over = !!limits && limits.overCount > 0;
  const summary = !limits ? '' : over
    ? `${limits.label}: over ${limits.overCount} nutrition ${limits.overCount === 1 ? 'limit' : 'limits'}`
    : `${limits.label}: under all nutrition limits`;
  return (
    <View style={styles.wrap}>
      {limits && (
        <TouchableOpacity
          style={styles.limitSummary}
          onPress={onToggleLimits}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 6, bottom: 6, left: 0, right: 16 }}
          accessibilityRole="button"
          accessibilityState={{ expanded: limitsOpen }}
          accessibilityLabel={`${summary}. ${limitsOpen ? 'Hide' : 'Show'} details`}
        >
          <Text style={[styles.line, over && styles.over]}>{summary}</Text>
          <RotatingChevron open={limitsOpen} size={iconSize.xs} color={over ? colors.redText : colors.textSecondary} />
        </TouchableOpacity>
      )}
      {limits && limitsOpen && (
        <View style={styles.chips}>
          {limits.items.map(item => (
            <View key={item.text} style={[styles.chip, item.over && styles.chipOver]}>
              <Text style={[styles.chipText, item.over && styles.over]}>{item.text}</Text>
            </View>
          ))}
        </View>
      )}
      {limits && limitsOpen && limits.note !== '' && <Text style={styles.note}>{limits.note}</Text>}
      {!!produce && <Text style={styles.line}>{produce}</Text>}
      {!!skipped && <Text style={styles.line}>{skipped}</Text>}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  wrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxs,
    backgroundColor: colors.bg,
  },
  // Gray while the day fits its limits, red text once the plan goes past one.
  line: { ...rowMeta(colors) },
  over: { color: colors.redText },
  limitSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm, marginVertical: spacing.xsm },
  chip: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chipOver: { backgroundColor: flattenOverlay(colors.red + '26', colors.bg) },
  chipText: { color: colors.textSecondary, fontSize: font.xs },
  note: { color: colors.textSecondary, fontSize: font.xs, marginBottom: spacing.xsm },
});
