import React, { useContext, useEffect, useId, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationRouteContext } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderBandStore } from '../store/useHeaderBandStore';
import { HeaderColors, useColors } from '../theme/ThemeContext';

/**
 * The color field a screen opens with, and the palette for what is on it. A
 * header is one or two of these stacked: `ScreenHeader`, then the tabs under it.
 *
 * `top` is for the first of them. The field runs up behind the status bar, which
 * a screen has already padded itself clear of (`paddingTop: insets.top`), so it
 * reaches back over that padding rather than asking every screen to move it.
 * `headerInsets.test.ts` fails a screen that draws a header without padding.
 *
 * Beside a centered column on a wide window, `AppFrame` carries the color on out
 * to the window's edges, from the height each field reports here.
 */
export function HeaderField({ top = false, children }: { top?: boolean; children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const route = useContext(NavigationRouteContext)?.name;
  const id = useId();
  // Reported again on every mount: a blurred tab's effects are torn down and run
  // again (`FreezeWhenBlurred`) without its views being laid out a second time.
  const height = useRef<number | null>(null);
  useEffect(() => {
    if (!route) return;
    if (height.current !== null) useHeaderBandStore.getState().report(route, id, height.current);
    return () => useHeaderBandStore.getState().report(route, id, null);
  }, [route, id]);
  return (
    <View
      style={{ backgroundColor: colors.header }}
      onLayout={e => {
        height.current = e.nativeEvent.layout.height;
        if (route) useHeaderBandStore.getState().report(route, id, height.current);
      }}
    >
      {/* Past the top edge as well, for a list that pulls the page down with it. */}
      {top && <View pointerEvents="none" style={[styles.above, { backgroundColor: colors.header, height: insets.top, top: -insets.top }]} />}
      <HeaderColors>{children}</HeaderColors>
    </View>
  );
}

const styles = StyleSheet.create({
  above: { position: 'absolute', left: 0, right: 0 },
});
