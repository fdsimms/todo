import React from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { spacing } from '../theme';

/** One fact, or one with a style of its own on top of the row's (a use-by day in its tint). */
export type Fact = string | { text: string; style: StyleProp<TextStyle> };

/**
 * A row's facts, one per line, each cut off on its own when it is too long
 * rather than wrapping into the next. The lines come from `factLines`
 * (`src/utils/factLines.ts`); `style` is the text style the one line had.
 */
export function FactLines({ facts, style, numberOfLines = 1 }: {
  facts: readonly Fact[];
  style?: StyleProp<TextStyle>;
  /** How many lines one fact may take. */
  numberOfLines?: number;
}) {
  return (
    <>
      {facts.map((fact, i) => (
        <Text key={i} style={typeof fact === 'string' ? style : [style, fact.style]} numberOfLines={numberOfLines}>
          {typeof fact === 'string' ? fact : fact.text}
        </Text>
      ))}
    </>
  );
}

/**
 * Short facts side by side with a gap between them ("Home  10m  #balcony"),
 * each kept whole: one that doesn't fit moves to the next line rather than
 * breaking. For a row where a line per fact would be too tall; anything longer
 * than a few words goes through `FactLines`.
 */
export function FactRow({ facts, style, rowStyle, numberOfLines }: {
  facts: readonly Fact[];
  style?: StyleProp<TextStyle>;
  rowStyle?: StyleProp<ViewStyle>;
  /** How many lines one fact may take. */
  numberOfLines?: number;
}) {
  if (facts.length === 0) return null;
  return (
    <View style={[styles.row, rowStyle]}>
      <FactLines facts={facts} style={style} numberOfLines={numberOfLines} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.smd },
});
