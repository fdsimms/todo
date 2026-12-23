import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeaderColors, useColors } from '../theme/ThemeContext';

/**
 * The color field a screen opens with, and the palette for what is on it. A
 * header is one or two of these stacked: `ScreenHeader`, then the tabs under it.
 *
 * `top` is for the first of them. The field runs up behind the status bar, which
 * a screen has already padded itself clear of (`paddingTop: insets.top`), so it
 * reaches back over that padding rather than asking every screen to move it.
 */
export function HeaderField({ top = false, children }: { top?: boolean; children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: colors.header }}>
      {/* Past the top edge as well, for a list that pulls the page down with it. */}
      {top && <View pointerEvents="none" style={[styles.above, { backgroundColor: colors.header, height: insets.top, top: -insets.top }]} />}
      <HeaderColors>{children}</HeaderColors>
    </View>
  );
}

const styles = StyleSheet.create({
  above: { position: 'absolute', left: 0, right: 0 },
});
