import React, { useMemo } from 'react';
import { Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, spacing, type Colors } from '../theme';
import { PressableScale } from './PressableScale';
import { haptics } from '../utils/haptics';
import { navigateToTab } from '../navigation/navigationRef';
import { menuLabelFor } from '../utils/navHubs';

/**
 * "‹ Calendar": the way back to the tab a link was tapped on. A tab has no
 * back button of its own, so a screen opened from another one (the Calendar's
 * "Open in Later", a meal row's "Open meal plan") shows this in its header's
 * top line. Small enough to share that line with an overline.
 */
export function BackChip({ tab, onPress }: { tab: string; onPress?: () => void }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const label = menuLabelFor(tab);
  return (
    <PressableScale
      style={styles.chip}
      onPress={() => { haptics.tap(); onPress?.(); navigateToTab(tab); }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={`Back to ${label}`}
    >
      <Ionicons name="chevron-back" size={font.sm + 2} color={colors.accent} />
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
    </PressableScale>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -spacing.xs, marginRight: spacing.sm },
  label: { color: colors.accentText, fontSize: font.sm, fontWeight: fontWeight.medium },
});
