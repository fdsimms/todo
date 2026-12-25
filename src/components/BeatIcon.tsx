import React from 'react';
import { StyleSheet, Text, type ColorValue, type StyleProp, type TextStyle } from 'react-native';
import { BEAT_FONT } from '../theme/fonts';
import { beatGlyph, type BeatIconName } from '../utils/beatIcon';

interface Props {
  name: BeatIconName;
  size: number;
  color: ColorValue;
  /**
   * The filled drawing. For the thing you are on (the current tab, a filter that
   * is on) and for a mark that stands for a section. Everything else is the outline.
   */
  solid?: boolean;
  style?: StyleProp<TextStyle>;
}

/**
 * The app's own icons, drawn to go with the app icon: thick round lines and solid
 * dots. They are a font built from `scripts/beat-icons/drawings.json`, which also
 * writes the widgets' copies, so an icon looks the same in both. To add or change
 * one, edit that file and run `scripts/beat-icons/build.py`.
 *
 * The font's line is exactly its size, so this is a `size` square with the drawing
 * centered in it, as an Ionicon's is, and either can stand in for the other. Loaded
 * before the first frame (`preloadIconFont`).
 */
export const BeatIcon = React.memo(function BeatIcon({ name, size, color, solid = false, style }: Props) {
  return (
    <Text
      // The size is the caller's, whatever the text size: an icon is laid out in a fixed box.
      allowFontScaling={false}
      // Whatever it is on says what it is; read out, a glyph is noise.
      accessible={false}
      style={[styles.glyph, { fontSize: size, color }, style]}
    >
      {beatGlyph(name, solid)}
    </Text>
  );
});

/**
 * An icon inside a line of text, at that text's size and in its color. For a
 * category's icon in front of its name. The box is centered on a capital letter.
 */
export function BeatGlyph({ name, solid = false }: { name: BeatIconName; solid?: boolean }) {
  return <Text style={styles.glyph}>{beatGlyph(name, solid)}</Text>;
}

const styles = StyleSheet.create({
  // The weight is named so a bold line around it can't have iOS look for a bold face.
  glyph: { fontFamily: BEAT_FONT, fontWeight: 'normal', fontStyle: 'normal' },
});
