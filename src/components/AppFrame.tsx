import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { useFocusedRouteStore } from '../store/useFocusedRouteStore';
import { CARD_PAGE_ROUTES, columnCapFor } from '../utils/columnCap';
import { useWidePrefs } from '../hooks/useWidePrefs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sidebarWidthFor } from '../utils/frameWidth';
import { useCardPageStore } from '../store/useCardPageStore';
import { headerBandHeight, useHeaderBandStore } from '../store/useHeaderBandStore';

/**
 * Draws its children in one centered column, usually no wider than
 * `MAX_CONTENT_WIDTH`, on the background of the page in it. On a phone the column is the
 * whole window, so this is a pair of Views that change nothing. On an iPad or a
 * resized Mac window it is what keeps a row from stretching across the display.
 *
 * A screen with two panes lifts the cap when the window has room for both, and
 * a list or a dashboard raises it once the sidebar shows (`columnCapFor`), so
 * pass `followRoute` for the app's own column.
 *
 * Touches inside it report `pageX` from the window's left edge, so anything
 * that turns one into a position in here subtracts `useFrameWidth().left`.
 * Whatever is positioned from window coordinates (a popover opened from a
 * long press) is drawn outside the frame instead.
 */
export function AppFrame({ children, followRoute = false }: { children: React.ReactNode; followRoute?: boolean }) {
  const colors = useColors();
  // Only the app's own column follows the route; a sheet's frame has no screen
  // to ask, and subscribing every one would re-render it on each tab switch.
  const route = useFocusedRouteStore(s => (followRoute ? s.route : null));
  const { width } = useWindowDimensions();
  const widePrefs = useWidePrefs();
  // Always a number, never `undefined`: a prop going from 720 to undefined is
  // "unset" in the style diff, and a native view can keep the old cap, which left
  // two panes squeezed into one column's width.
  const maxWidth = columnCapFor(width, route, widePrefs);
  const cardViewOnShow = useCardPageStore(s => route !== null && s.routes.has(route));
  const isCardPage = route !== null && (CARD_PAGE_ROUTES.has(route) || cardViewOnShow);
  const backgroundColor = isCardPage ? colors.page : colors.bg;
  return (
    <View style={[styles.window, { backgroundColor }]}>
      {followRoute && width - sidebarWidthFor(width, widePrefs) > maxWidth && <HeaderBand route={route} />}
      <View style={[styles.column, { maxWidth }]}>{children}</View>
    </View>
  );
}

/**
 * The header's color either side of the column, as far down as the header of the
 * screen in it goes (`useHeaderBandStore`). Its own component so that measuring a
 * header re-renders this and not the app.
 */
function HeaderBand({ route }: { route: string | null }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const height = useHeaderBandStore(s => headerBandHeight(s.fields, route));
  if (height === 0) return null;
  return <View pointerEvents="none" style={[styles.band, { height: insets.top + height, backgroundColor: colors.header }]} />;
}

const styles = StyleSheet.create({
  window: { flex: 1, alignItems: 'center' },
  column: { flex: 1, width: '100%' },
  band: { position: 'absolute', top: 0, left: 0, right: 0 },
});
