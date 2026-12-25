import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SectionCardRow } from './SectionCard';
import { InlineAction } from './InlineAction';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, lineHeight, spacing } from '../theme';
import { rowMeta } from '../theme/textStyles';

/** Says the day in view is marked as not fully logged, with the way back. */
export function UnloggedDayCard({ onUndo }: { onUndo: () => void }) {
  const colors = useColors();
  return (
    <SectionCardRow first last line={false}>
      <View style={styles.block}>
        <Text style={[styles.title, { color: colors.text }]}>Not fully logged</Text>
        <Text style={rowMeta(colors)}>This day is left out of averages.</Text>
        <InlineAction label="Undo" onPress={onUndo} haptic style={styles.undo} />
      </View>
    </SectionCardRow>
  );
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.sm, gap: spacing.xs },
  title: { fontSize: font.md, lineHeight: lineHeight.md, fontWeight: fontWeight.semibold },
  undo: { alignSelf: 'flex-end', marginTop: spacing.sm },
});
