import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BottomTabBar, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, fontWeight, spacing, textScale } from '../theme';
import { TAB_BAR_HEIGHT, tabBarInsetFor } from '../utils/frameWidth';
import { openBarQuickAdd, warmBarQuickAdd } from '../components/BarQuickAdd';
import { Fab, FAB_BAR_DROP, FAB_DOCK_WIDTH } from '../components/Fab';
import { useBulkBarPresenceStore } from '../store/useBulkBarPresenceStore';
import { useFabDockStore } from '../store/useFabDockStore';
import { useSettingsStore, type FabHand } from '../store/useSettingsStore';

/**
 * The navigator's own bar, short of the end the add button sits in.
 *
 * The add button is part of its screen (it can be dragged into that screen's
 * list), so it is drawn under this bar and shows through the slot left open
 * here. The slot is kept on every screen, so the tabs are in the same place
 * wherever you are, and it is never empty: on a screen with no button the bar
 * draws one that adds a task (`BarAddButton`). That is the bar's job so a new
 * screen can't leave the hole by forgetting, and so a screen whose button comes
 * and goes (an archived list, a locked journal) needs nothing for it either.
 */
export function AppTabBar(props: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const route = props.state.routes[props.state.index].name;
  const docked = useFabDockStore(s => (s.routes[route] ?? 0) > 0);
  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { height: TAB_BAR_HEIGHT + tabBarInsetFor(insets.bottom) }]}
    >
      <BottomTabBar {...props} />
      {!docked && <BarAddButton />}
    </View>
  );
}

/**
 * Adds a task over the screen you are on. Grayed out while rows are being
 * selected: the screens with a button take theirs away then, since a tap meant
 * for the bulk bar above shouldn't open a sheet over the selection.
 */
function BarAddButton() {
  const selecting = useBulkBarPresenceStore(s => s.count > 0);
  useEffect(() => warmBarQuickAdd(), []);
  return <Fab inBar disabled={selecting} onPress={openBarQuickAdd} accessibilityLabel="Add a task" />;
}

/** The bar's own frame, for the navigator's `tabBarStyle`. */
export function tabBarFrame(safeAreaBottom: number, hand: FabHand) {
  const inset = tabBarInsetFor(safeAreaBottom);
  return {
    position: 'absolute' as const,
    height: TAB_BAR_HEIGHT + inset,
    // The tabs drop as far as the add button does, so their centers line up.
    paddingTop: FAB_BAR_DROP,
    paddingBottom: inset - FAB_BAR_DROP,
    paddingHorizontal: spacing.xs,
    ...(hand === 'left' ? { start: FAB_DOCK_WIDTH } : { end: FAB_DOCK_WIDTH }),
  };
}

/** A tab's name. Bold on the current one, since color alone is a small difference between ink and gray. */
export function TabLabel({ label, color, focused }: { label: string; color: string; focused: boolean }) {
  return (
    <Text
      style={[styles.label, { color }, focused && styles.labelFocused]}
      numberOfLines={1}
      // The bar can't grow with the text, so the text stops where the bar does.
      maxFontSizeMultiplier={textScale.fixed}
    >
      {label}
    </Text>
  );
}

/** The filled version of a menu icon when there is one, for the current tab. */
export function filledIcon(icon: string): React.ComponentProps<typeof Ionicons>['name'] {
  const filled = icon.replace(/-outline$/, '');
  return (filled in Ionicons.glyphMap ? filled : icon) as React.ComponentProps<typeof Ionicons>['name'];
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  label: { fontSize: font.xxs, fontWeight: fontWeight.medium, marginTop: spacing.xxs },
  labelFocused: { fontWeight: fontWeight.bold },
});
