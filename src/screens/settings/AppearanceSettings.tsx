import React, { useMemo } from 'react';
import { Platform, View, Text, TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSettingsStore, type FabHand, type TodayWideLayout } from '../../store/useSettingsStore';
import { GLANCE_IDS, type GlanceId, type GlanceMode } from '../../utils/glanceStrip';
import { deviceHasWideWindows } from '../../utils/deviceKind';
import { useColors } from '../../theme/ThemeContext';
import { interaction, type ThemeMode } from '../../theme';
import { APP_FONT_OPTIONS, resolveFontFace, type AppFont } from '../../theme/fonts';
import { useFontPreviewsLoaded } from '../../theme/AppFont';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { haptics } from '../../utils/haptics';
import { TEXT_SIZE_STEPS } from '../../utils/textSize';
import { SettingsSegments } from './SettingsSegments';
import { type SegmentOption } from '../../components/SegmentedControl';
import { makeSettingsStyles } from './settingsStyles';

const THEME_OPTIONS: SegmentOption<ThemeMode>[] = [
  // The stored values predate the names: 'darkPurple' is Dark and 'dark' is
  // Black (see `ThemeMode`), kept because the setting syncs between devices.
  { value: 'light', label: 'Light', icon: 'sunny' },
  { value: 'darkPurple', label: 'Dark', icon: 'moon' },
  { value: 'dark', label: 'Black', icon: 'contrast' },
  { value: 'system', label: 'System', icon: 'phone-portrait' },
];

const TODAY_WIDE_LAYOUT_OPTIONS: SegmentOption<TodayWideLayout>[] = [
  { value: 'board', label: 'Board', icon: 'grid-outline' },
  { value: 'list', label: 'List', icon: 'list-outline' },
];
const GLANCE_MODE_OPTIONS: SegmentOption<GlanceMode>[] = [
  { value: 'chip', label: 'Chip' },
  { value: 'open', label: 'Open' },
  { value: 'hidden', label: 'Hidden' },
];
/** Planned hours sit in the header, beside the date, where the others have a chip. */
const GLANCE_DAY_OPTIONS: SegmentOption<GlanceMode>[] = GLANCE_MODE_OPTIONS.map(o => (
  o.value === 'chip' ? { ...o, label: 'Header' } : o
));

/** The four cards at the top of Today, as Settings names them, with the line under each. */
const GLANCE_ROWS: Record<GlanceId, { entryId: string; icon: keyof typeof Ionicons.glyphMap; label: string; hint: string }> = {
  onCall: { entryId: 'glanceOnCall', icon: 'call-outline', label: 'On call', hint: 'Only on a day you are on call.' },
  biostats: { entryId: 'glanceBiostats', icon: 'pulse-outline', label: 'Biostats', hint: 'Steps and nutrition. Which readings it shows is set in Apple Health and Automations.' },
  meals: { entryId: 'glanceMeals', icon: 'restaurant-outline', label: 'Meals', hint: 'Only while Show the day’s meals is set to the top of Today.' },
  day: { entryId: 'glanceDay', icon: 'time-outline', label: 'Planned hours', hint: 'What is done and planned today, and the hours of events left.' },
};
const TEXT_SIZE_OPTIONS: SegmentOption<number>[] = TEXT_SIZE_STEPS.map(s => ({ value: s.value, label: s.label }));

const FAB_HAND_OPTIONS: SegmentOption<FabHand>[] = [
  { value: 'right', label: 'Right', icon: 'hand-right-outline' },
  { value: 'left', label: 'Left', icon: 'hand-left-outline' },
];

export function AppearanceSettings() {
  const themeMode = useSettingsStore(s => s.themeMode);
  const setThemeMode = useSettingsStore(s => s.setThemeMode);
  const fabHand = useSettingsStore(s => s.fabHand);
  const setFabHand = useSettingsStore(s => s.setFabHand);
  const textSize = useSettingsStore(s => s.textSize);
  const setTextSize = useSettingsStore(s => s.setTextSize);
  const appFont = useSettingsStore(s => s.appFont);
  const setAppFont = useSettingsStore(s => s.setAppFont);
  const appFontRandomize = useSettingsStore(s => s.appFontRandomize);
  const setAppFontRandomize = useSettingsStore(s => s.setAppFontRandomize);
  const appFontPool = useSettingsStore(s => s.appFontPool);
  const setAppFontPool = useSettingsStore(s => s.setAppFontPool);
  const todayGlanceModes = useSettingsStore(s => s.todayGlanceModes);
  const setTodayGlanceMode = useSettingsStore(s => s.setTodayGlanceMode);
  const hapticsEnabled = useSettingsStore(s => s.hapticsEnabled);
  const setHapticsEnabled = useSettingsStore(s => s.setHapticsEnabled);
  const shakeToUndoEnabled = useSettingsStore(s => s.shakeToUndoEnabled);
  const setShakeToUndoEnabled = useSettingsStore(s => s.setShakeToUndoEnabled);
  const beatSoundEnabled = useSettingsStore(s => s.beatSoundEnabled);
  const setBeatSoundEnabled = useSettingsStore(s => s.setBeatSoundEnabled);
  const pushupSoundEnabled = useSettingsStore(s => s.pushupSoundEnabled);
  const setPushupSoundEnabled = useSettingsStore(s => s.setPushupSoundEnabled);
  const restChimeEnabled = useSettingsStore(s => s.restChimeEnabled);
  const setRestChimeEnabled = useSettingsStore(s => s.setRestChimeEnabled);
  const confirmBeforeDeleting = useSettingsStore(s => s.confirmBeforeDeleting);
  const setConfirmBeforeDeleting = useSettingsStore(s => s.setConfirmBeforeDeleting);
  const hideHelpText = useSettingsStore(s => s.hideHelpText);
  const mirroringMode = useSettingsStore(s => s.mirroringMode);
  const setMirroringMode = useSettingsStore(s => s.setMirroringMode);
  const tipsEnabled = useSettingsStore(s => s.tipsEnabled);
  const setTipsEnabled = useSettingsStore(s => s.setTipsEnabled);
  const setHideHelpText = useSettingsStore(s => s.setHideHelpText);
  const todayWideLayout = useSettingsStore(s => s.todayWideLayout);
  const setTodayWideLayout = useSettingsStore(s => s.setTodayWideLayout);
  const sidebarCollapsed = useSettingsStore(s => s.sidebarCollapsed);
  const setSidebarCollapsed = useSettingsStore(s => s.setSidebarCollapsed);
  // Any edge dragged on this device (PaneDivider), for the reset row below.
  const panesResized = useSettingsStore(s => s.sidebarWidth !== null || s.listPaneWidth !== null || s.boardPaneWidth !== null);
  // An iPad or a Mac: a phone never draws the sidebar or two panes these set.
  const wideWindows = deviceHasWideWindows(Platform.OS === 'ios' && Platform.isPad);

  const fontPreviewsLoaded = useFontPreviewsLoaded();
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);

  const handleToggleRandomize = (on: boolean) => {
    // Turning it on with nothing checked would randomize over an empty pool
    // forever (pickRandomAppFont just leaves appFont where it was) — seed it
    // with the font already showing so there's something to switch away from.
    if (on && appFontPool.length === 0) setAppFontPool([appFont]);
    setAppFontRandomize(on);
  };

  const toggleAppFontInPool = (id: AppFont) => {
    setAppFontPool(
      appFontPool.includes(id) ? appFontPool.filter(f => f !== id) : [...appFontPool, id]
    );
  };

  return (
    <>
      {/* entryId on the section, not a row: the control here *is* the
          segmented control. Same for Typeface below. */}
      <SettingsSection label="Theme" entryId="theme">
        <SettingsSegments
          options={THEME_OPTIONS}
          selected={themeMode}
          onSelect={setThemeMode}
          accessibilityLabelFor={o => `${o.label} theme`}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="fabHand"
          icon="add-circle-outline"
          iconColor={colors.accent}
          label="Add button"
          hint="Which corner the + button appears in on every list."
          tight
        />
        <SettingsSegments
          attached
          options={FAB_HAND_OPTIONS}
          selected={fabHand}
          onSelect={setFabHand}
          accessibilityLabelFor={o => `Add button on the ${o.label.toLowerCase()}`}
        />
      </SettingsSection>

      {/* entryId on the section: the control here is the segmented control, as for Theme. */}
      <SettingsSection
        label="Text size"
        entryId="textSize"
        footer="Applies on top of the iPhone or iPad text size in Settings, and on this device only. On a Mac, ⌘+ and ⌘- change it and ⌘0 resets it."
      >
        <SettingsSegments
          options={TEXT_SIZE_OPTIONS}
          selected={textSize}
          onSelect={setTextSize}
          accessibilityLabelFor={o => `${o.label} text size`}
        />
      </SettingsSection>

      <SettingsSection
        label="Typeface"
        entryId="typeface"
        footer={
          appFontRandomize
            ? 'Picks a random checked font each time you reopen the app.'
            : 'Applies to every screen. The fonts are bundled with the app, so nothing downloads.'
        }
      >
        <SettingsRow
          entryId="appFontRandomize"
          icon="shuffle-outline"
          iconColor={appFontRandomize ? colors.accent : undefined}
          label="Randomize"
          toggle={appFontRandomize}
          onPress={() => handleToggleRandomize(!appFontRandomize)}
        />
        <View style={styles.sep} />
        {APP_FONT_OPTIONS.map((opt, i) => {
          const selected = appFontRandomize ? appFontPool.includes(opt.id) : appFont === opt.id;
          // Naming a family here is what stops the patched Text applying
          // the *selected* font to this row, so each option previews
          // itself. Undefined for System, which flattens over the
          // injected family and lands back on the real platform default.
          const family = fontPreviewsLoaded ? resolveFontFace(opt.id, '400') : undefined;
          return (
            <React.Fragment key={opt.id}>
              {i > 0 && <View style={styles.sep} />}
              <TouchableOpacity
                style={styles.row}
                onPress={() => (appFontRandomize ? toggleAppFontInPool(opt.id) : setAppFont(opt.id))}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole={appFontRandomize ? 'checkbox' : 'radio'}
                accessibilityState={appFontRandomize ? { checked: selected } : { selected }}
                accessibilityLabel={`${opt.label} typeface`}
              >
                <Text
                  style={[styles.fontSample, selected && styles.fontSampleActive, { fontFamily: family }]}
                >
                  Aa
                </Text>
                <View style={styles.rowContent}>
                  <Text
                    style={[styles.fontName, selected && styles.fontNameActive, { fontFamily: family }]}
                  >
                    {opt.label}
                  </Text>
                  <Text style={styles.rowHint}>{opt.hint}</Text>
                </View>
                {appFontRandomize ? (
                  <Ionicons
                    name={selected ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={selected ? colors.accent : colors.textTertiary}
                  />
                ) : (
                  selected && <Ionicons name="checkmark" size={18} color={colors.accent} />
                )}
              </TouchableOpacity>
            </React.Fragment>
          );
        })}
      </SettingsSection>

      <SettingsSection
        label="Top of Today"
        footer="A chip shows one figure and opens its card when you tap it, and the header shows planned hours the same way. Open keeps the card showing instead. This is set on each device."
      >
        {GLANCE_IDS.map((id, i) => {
          const row = GLANCE_ROWS[id];
          return (
            <React.Fragment key={id}>
              {i > 0 && <View style={styles.sep} />}
              <SettingsRow
                entryId={row.entryId}
                icon={row.icon}
                iconColor={todayGlanceModes[id] === 'hidden' ? undefined : colors.accent}
                label={row.label}
                hint={row.hint}
                tight
              />
              <SettingsSegments
                attached
                options={id === 'day' ? GLANCE_DAY_OPTIONS : GLANCE_MODE_OPTIONS}
                selected={todayGlanceModes[id]}
                onSelect={mode => setTodayGlanceMode(id, mode)}
                accessibilityLabelFor={o => `${row.label} on Today as ${o.label.toLowerCase()}`}
              />
            </React.Fragment>
          );
        })}
      </SettingsSection>

      {wideWindows && (
        <SettingsSection
          label="Wide windows"
          footer="For a window wide enough for the sidebar and a second pane: an iPad held sideways, or a Mac. Drag the edge of the sidebar or a pane to make it wider or narrower, and drag the sidebar’s edge all the way in to fold it to icons. Double-tap an edge to put it back."
        >
          <SettingsRow
            entryId="todayWideLayout"
            icon="grid-outline"
            iconColor={colors.accent}
            label="Today on a wide window"
            hint={todayWideLayout === 'board'
              ? 'Shows each category in columns across the window. A task opens in a pane on the right.'
              : 'Shows one list beside the rest of your day, hour by hour. On a Mac, each task takes one line.'}
            tight
          />
          <SettingsSegments
            attached
            options={TODAY_WIDE_LAYOUT_OPTIONS}
            selected={todayWideLayout}
            onSelect={setTodayWideLayout}
            accessibilityLabelFor={o => `Today as a ${o.label.toLowerCase()}`}
          />
          <View style={styles.sep} />
          <SettingsRow
            entryId="sidebarCollapsed"
            icon="albums-outline"
            iconColor={sidebarCollapsed ? colors.accent : undefined}
            label="Icons only in the sidebar"
            hint="Shows the sidebar as a narrow column of icons, so screens get more room. ⌃⌘S switches it on a Mac"
            toggle={sidebarCollapsed}
            onPress={() => setSidebarCollapsed(!sidebarCollapsed)}
          />
          {panesResized && (
            <>
              <View style={styles.sep} />
              <SettingsRow
                icon="refresh-outline"
                label="Reset pane widths"
                labelColor={colors.accent}
                hint="Puts the sidebar and every pane back to the width the window decides"
                onPress={() => {
                  haptics.tap();
                  const store = useSettingsStore.getState();
                  store.setSidebarWidth(null);
                  store.setListPaneWidth(null);
                  store.setBoardPaneWidth(null);
                }}
              />
            </>
          )}
        </SettingsSection>
      )}

      <SettingsSection label="Feedback">
        <SettingsRow
          entryId="haptics"
          icon="phone-portrait-outline"
          iconColor={hapticsEnabled ? colors.accent : undefined}
          label="Haptic feedback"
          hint="Vibrates when you complete a task, drag a row, or swipe"
          toggle={hapticsEnabled}
          // The row's own tick runs before the flip, so switching haptics on
          // would be silent: tick again once they're on, to confirm it.
          onPress={() => {
            const next = !hapticsEnabled;
            setHapticsEnabled(next);
            if (next) haptics.tap();
          }}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="shakeToUndo"
          icon="phone-portrait-outline"
          iconColor={shakeToUndoEnabled ? colors.accent : undefined}
          label="Shake to undo"
          hint="Shake your phone right after completing, deleting or rescheduling to undo it"
          toggle={shakeToUndoEnabled}
          onPress={() => setShakeToUndoEnabled(!shakeToUndoEnabled)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="mirroringMode"
          icon="laptop-outline"
          iconColor={mirroringMode ? colors.accent : undefined}
          label="iPhone Mirroring"
          hint="For using the app from a Mac, where you can click but not shake the phone. Shows buttons for swipe actions, offers Undo after every change, lets Return accept a suggestion found in a task’s title, and turns on keyboard shortcuts (⌘/ lists them)"
          toggle={mirroringMode}
          onPress={() => setMirroringMode(!mirroringMode)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="beatSound"
          icon="musical-notes-outline"
          iconColor={beatSoundEnabled ? colors.accent : undefined}
          label="Sound when Today is clear"
          hint="Plays three notes when you finish the last task on Today. Follows the silent switch"
          toggle={beatSoundEnabled}
          onPress={() => setBeatSoundEnabled(!beatSoundEnabled)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="pushupSound"
          icon="barbell-outline"
          iconColor={pushupSoundEnabled ? colors.accent : undefined}
          label="Sound for each pushup"
          hint="Plays a note for each pushup an alarm or a task asks for, higher as you get closer to done. Follows the silent switch"
          toggle={pushupSoundEnabled}
          onPress={() => setPushupSoundEnabled(!pushupSoundEnabled)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="restChime"
          icon="timer-outline"
          iconColor={restChimeEnabled ? colors.accent : undefined}
          label="Sound when a rest ends"
          hint="Plays two notes when the rest between sets runs out. Follows the silent switch, except with headphones connected, where it always plays"
          toggle={restChimeEnabled}
          onPress={() => setRestChimeEnabled(!restChimeEnabled)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="confirmBeforeDeleting"
          icon="trash-outline"
          iconColor={confirmBeforeDeleting ? colors.accent : undefined}
          label="Confirm before deleting"
          hint="Shows an alert before a delete that can’t be undone, like a recipe. Anything you can undo is deleted right away"
          toggle={confirmBeforeDeleting}
          onPress={() => setConfirmBeforeDeleting(!confirmBeforeDeleting)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="hideHelpText"
          icon="information-circle-outline"
          iconColor={hideHelpText ? colors.accent : undefined}
          label="Hide help text"
          hint="Hides the line that explains what each setting and editor field does, so only the labels show"
          toggle={hideHelpText}
          onPress={() => setHideHelpText(!hideHelpText)}
        />
        <View style={styles.sep} />
        <SettingsRow
          entryId="tipsEnabled"
          icon="bulb-outline"
          iconColor={tipsEnabled ? colors.accent : undefined}
          label="Tips"
          hint="Shows one tip a day on the screen it applies to, until you have seen them all. When off, the Tips screen still lists all of them"
          toggle={tipsEnabled}
          onPress={() => setTipsEnabled(!tipsEnabled)}
        />
      </SettingsSection>
    </>
  );
}
