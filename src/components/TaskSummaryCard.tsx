import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, lineHeight, type Colors } from '../theme';
import { HelpText } from './HelpText';
import type { SummaryPart } from '../utils/taskSummary';

interface Props {
  parts: SummaryPart[];
  /** A value in the sentence was tapped: open the row it came from. */
  onPressPart: (key: string) => void;
}

/**
 * The task editor's sentence about the task (`buildTaskSummary`), each value
 * in it a link to the row it came from: bold, with a gold underline. It sits
 * under the title and is set nearly as large, since it is the whole form read
 * back. Renders nothing when there's nothing to say.
 */
export function TaskSummaryCard({ parts, onPressPart }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (parts.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.sentence}>
        {parts.map((p, i) => (p.key
          ? (
            <Text
              key={i}
              style={styles.value}
              onPress={() => onPressPart(p.key!)}
              suppressHighlighting={false}
              accessibilityRole="link"
            >
              {p.text}
            </Text>
          )
          : p.text))}
      </Text>
      <HelpText style={styles.help}>Tap an underlined part to change it.</HelpText>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  block: { marginHorizontal: spacing.md, marginBottom: spacing.lg, gap: spacing.xs },
  // Tall lines, so the underlines sit clear of the words below them.
  sentence: { color: colors.text, fontSize: font.xl, lineHeight: 32, letterSpacing: font.xl * -0.015 },
  value: {
    fontWeight: fontWeight.bold,
    textDecorationLine: 'underline',
    textDecorationColor: colors.done,
  },
  help: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm },
});
