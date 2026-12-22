import React from 'react';
import { StyleProp, Text, TextStyle } from 'react-native';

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
