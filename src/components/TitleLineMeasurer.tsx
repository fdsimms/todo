import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { useTitleLines } from '../hooks/useTitleLines';

/** A title and the width it will be drawn at. */
export interface MeasuredTitle {
  title: string;
  width: number;
}

/**
 * Finds out how titles wrap before the page they are on is drawn, so a page
 * slides in with its striped tails (`EventTail`) already in place. It lays the
 * titles out where nothing shows and files the counts where the timelines look
 * (`useTitleLines`); a title already counted isn't drawn again.
 */
export function TitleLineMeasurer({ titles, style, name }: {
  titles: readonly MeasuredTitle[];
  /** The timeline's own title style. */
  style: StyleProp<TextStyle>;
  /** The same style name the timeline reads its counts by. */
  name: string;
}) {
  const { linesOf, note } = useTitleLines(name);
  const missing = new Map<string, MeasuredTitle>();
  for (const item of titles) {
    if (linesOf(item.title, item.width) === undefined) missing.set(`${Math.round(item.width)}|${item.title}`, item);
  }
  if (missing.size === 0) return null;
  return (
    <View style={styles.offstage} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[...missing].map(([key, { title, width }]) => (
        <Text
          key={key}
          style={[style, styles.title, { width }]}
          onTextLayout={e => note(title, width, e.nativeEvent.lines.length)}
        >
          {title}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Takes no room and paints nothing, but still lays its titles out.
  offstage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    opacity: 0,
  },
  title: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
