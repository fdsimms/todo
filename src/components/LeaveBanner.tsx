import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, iconSize, interaction, type Colors } from '../theme';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useCalendarStore } from '../store/useCalendarStore';
import { useTravelTimeStore } from '../store/useTravelTimeStore';
import { useLeaveBannerStore } from '../store/useLeaveBannerStore';
import { useBulkBarPresenceStore } from '../store/useBulkBarPresenceStore';
import { useFabPresenceStore } from '../store/useFabPresenceStore';
import { useFloatingBarStore } from '../store/useFloatingBarStore';
import { useFocusedRouteStore } from '../store/useFocusedRouteStore';
import { useScreenFooterStore } from '../store/useScreenFooterStore';
import { useBottomBarHeight } from '../hooks/useBottomBarHeight';
import { FAB_SIZE } from './Fab';
import { GlassLayer, glassSupported } from './GlassLayer';
import { REST_BANNER_CLEARANCE } from '../utils/restBannerLayout';
import { isFullPageMode, resetToLocateTask } from '../navigation/navigationRef';
import { alreadyThereCheckFor } from '../utils/leaveLiveActivity';
import { buildLeaveBanner } from '../utils/leaveBanner';
import { isDemoModeActive } from '../utils/demoState';
import { openTasksOf } from '../utils/openTasks';
import { haptics } from '../utils/haptics';

/**
 * "Leave for Dentist, leave by 6:40 PM, in 12 min": a floating card for the
 * last 30 minutes before leaving, on every screen. The Live Activity covers the
 * Lock Screen but isn't drawn while the app is open, so without this the
 * countdown is invisible exactly when the app is in front (mid-workout, say).
 * What it says and when is `buildLeaveBanner`; this only places it.
 *
 * Placement is `CookingBar`'s: above the tab bar, stopping short of the add
 * button's corner, and stacked above any other floating bar that is up
 * (`useFloatingBarStore`). On a full-page mode there is no tab bar and the
 * workout's rest banner rests at the bottom, so it sits above that
 * (`REST_BANNER_CLEARANCE`). It stays up there, unlike the cook timer's bar,
 * because leaving on time matters most when you are deep in one.
 */
export function LeaveBanner() {
  const { colors, shadows } = useTheme();
  const insets = useSafeAreaInsets();
  const barHeight = useBottomBarHeight();
  const styles = makeStyles(colors);

  const enabled = useSettingsStore(s => s.leaveBanner && s.travelTasks && s.calendarReadEnabled);
  const travelEstimates = useSettingsStore(s => s.travelEstimates);
  const travelMode = useSettingsStore(s => s.travelMode);
  const travelEventPrefs = useSettingsStore(s => s.travelEventPrefs);
  const travelWalkUnderMinutes = useSettingsStore(s => s.travelWalkUnderMinutes);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const fabHand = useSettingsStore(s => s.fabHand);
  const tasks = useTaskStore(s => s.tasks);
  const events = useCalendarStore(s => s.events);
  const estimates = useTravelTimeStore(s => s.estimates);
  const dismissed = useLeaveBannerStore(s => s.dismissed);
  const dismiss = useLeaveBannerStore(s => s.dismiss);

  // The window opening and the countdown both move with the clock, not a store.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, [enabled]);

  const banner = useMemo(() => {
    if (!enabled || isDemoModeActive()) return null;
    return buildLeaveBanner(openTasksOf(tasks), events, new Date(nowMs), {
      enabled,
      check: alreadyThereCheckFor({ travelEstimates, travelMode, travelEventPrefs, travelWalkUnderMinutes }, estimates),
      dismissed,
      use24Hour,
    });
  }, [enabled, tasks, events, nowMs, travelEstimates, travelMode, travelEventPrefs, travelWalkUnderMinutes, estimates, dismissed, use24Hour]);

  const onFullPage = useFocusedRouteStore(s => isFullPageMode(s.route));
  const bulkSelecting = useBulkBarPresenceStore(s => s.count > 0);
  const fabShown = useFabPresenceStore(s => s.count > 0);
  const footerHeight = useScreenFooterStore(s => s.height);
  const othersTop = useFloatingBarStore(s => Math.max(0, ...Object.entries(s.tops).filter(([id]) => id !== 'leave').map(([, top]) => top)));
  const shown = !!banner && !bulkSelecting;

  const base = onFullPage
    ? insets.bottom + REST_BANNER_CLEARANCE + spacing.xs
    : Math.max(insets.bottom + barHeight, footerHeight) + spacing.smd;
  const bottom = othersTop > 0 ? Math.max(base, othersTop + spacing.sm) : base;
  const clearance = spacing.lg + FAB_SIZE + spacing.sm;
  const sideInset = fabShown && !onFullPage ? { [fabHand === 'left' ? 'left' : 'right']: clearance } : null;

  // Its top edge, for the scroll-to-top button to rest above.
  const [ownHeight, setOwnHeight] = useState(0);
  const reportBar = useFloatingBarStore(s => s.report);
  const top = bottom + ownHeight;
  useEffect(() => {
    if (!shown || ownHeight === 0) return;
    reportBar('leave', top);
    return () => reportBar('leave', null);
  }, [shown, ownHeight, top, reportBar]);

  if (!shown || !banner) return null;

  return (
    <View style={[styles.wrap, { bottom }, sideInset]} pointerEvents="box-none">
      <View
        style={[styles.bar, glassSupported() ? styles.barGlass : shadows.fab]}
        onLayout={e => setOwnHeight(e.nativeEvent.layout.height)}
      >
        <GlassLayer interactive style={styles.glassRadius} />
        <TouchableOpacity
          style={styles.body}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); resetToLocateTask(banner.taskId); }}
          accessibilityRole="button"
          accessibilityLabel={`Leave for ${banner.eventTitle}. ${banner.leaveByLine}. ${banner.countdownLine}. Show the task`}
        >
          <Ionicons name="walk-outline" size={iconSize.md} color={colors.orangeText} />
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>Leave for {banner.eventTitle}</Text>
            <View style={styles.lineRow}>
              <Text style={styles.line}>{banner.leaveByLine}</Text>
              <Text style={styles.line}>{banner.countdownLine}</Text>
            </View>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.close}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => { haptics.tap(); dismiss(banner.key); }}
          accessibilityRole="button"
          accessibilityLabel={`Hide the reminder to leave for ${banner.eventTitle}`}
        >
          <Ionicons name="close" size={iconSize.md} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.md, right: spacing.md },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    borderWidth: border.md,
    borderColor: colors.separator,
  },
  // The glass supplies its own fill, edge and depth, so the solid card's come off together.
  barGlass: { backgroundColor: 'transparent', borderWidth: 0 },
  glassRadius: { borderRadius: radius.lg },
  body: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingVertical: spacing.smd,
    paddingLeft: spacing.md,
  },
  text: { flex: 1 },
  title: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.bold },
  line: { color: colors.textSecondary, fontSize: font.sm },
  // The two facts share a row to save one; at large text sizes the countdown wraps to its own line.
  lineRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.sm },
  close: { padding: spacing.md },
});
