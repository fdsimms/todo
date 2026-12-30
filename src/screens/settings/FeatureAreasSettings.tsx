import React, { useMemo, useState } from 'react';
import { View, Text } from 'react-native';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useColors } from '../../theme/ThemeContext';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { SettingsSegments } from './SettingsSegments';
import { makeSettingsStyles } from './settingsStyles';
import { SIMPLE_AREAS, SIMPLE_AREA_LABELS, SIMPLE_FEATURES, simpleFeaturesIn } from '../../utils/simpleMode';
import { DEFAULT_TAB_ROUTES, NAV_MENU_ROWS, type NavDestination } from '../../utils/navHubs';
import { TabSlotPickerSheet, TAB_SLOT_NAMES } from '../../components/TabSlotPickerSheet';
import { haptics } from '../../utils/haptics';
import { FirstRunSheet } from '../../components/FirstRunSheet';

const DESTINATION_BY_ROUTE: ReadonlyMap<string, NavDestination> = new Map(
  NAV_MENU_ROWS.flatMap(row => row.kind === 'screen' ? [row.destination] : row.hub.members)
    .map(d => [d.route, d] as const)
);

/**
 * The two switches that reshape the rest of the app: `kitchenEnabled` (the
 * whole groceries/recipes/meal-plan area, its tab and its drawer hub) and
 * `simpleMode` (every advanced feature `SIMPLE_FEATURES` names), plus
 * `rewardsEnabled` (coins, bounties and the difficulty field), which had no way
 * off once the Rewards screen's own Turn on button was pressed, and
 * `workoutsEnabled` (the Workouts screen, docs/arch/workouts.md), and
 * `writingEnabled` (the Writing hub: Journal, Dreams, Notes).
 *
 * This used to be the last section of Tasks & projects, the group that was
 * already the widest in Settings — eleven sections deep, so the two controls
 * that decide what the rest of the app even shows sat behind more scrolling
 * than the housekeeping around them. A dedicated group puts them where their
 * reach argues they belong: found first, not found last.
 */
export function FeatureAreasSettings() {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);

  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const setKitchenEnabled = useSettingsStore(s => s.setKitchenEnabled);
  const rewardsEnabled = useSettingsStore(s => s.rewardsEnabled);
  const setRewardsEnabled = useSettingsStore(s => s.setRewardsEnabled);
  const workoutsEnabled = useSettingsStore(s => s.workoutsEnabled);
  const setWorkoutsEnabled = useSettingsStore(s => s.setWorkoutsEnabled);
  const writingEnabled = useSettingsStore(s => s.writingEnabled);
  const setWritingEnabled = useSettingsStore(s => s.setWritingEnabled);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const setSimpleMode = useSettingsStore(s => s.setSimpleMode);
  const tabRoutes = useSettingsStore(s => s.tabRoutes);
  const showTabNames = useSettingsStore(s => s.showTabNames);
  const setShowTabNames = useSettingsStore(s => s.setShowTabNames);
  const reopenLastScreen = useSettingsStore(s => s.reopenLastScreen);
  const setReopenLastScreen = useSettingsStore(s => s.setReopenLastScreen);
  const setTabSlot = useSettingsStore(s => s.setTabSlot);
  const clearTabSlot = useSettingsStore(s => s.clearTabSlot);
  const resetTabRoutes = useSettingsStore(s => s.resetTabRoutes);
  const [pickingSlot, setPickingSlot] = useState<number | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const isDefaultTabs = tabRoutes.length === DEFAULT_TAB_ROUTES.length
    && tabRoutes.every((route, i) => route === DEFAULT_TAB_ROUTES[i]);
  /** One tab slot's row: the screen it holds, opening the picker for that slot. */
  const slotRow = (slot: number) => {
    const destination = DESTINATION_BY_ROUTE.get(tabRoutes[slot]);
    return {
      icon: destination?.icon ?? 'ellipse-outline',
      iconColor: colors.accent,
      label: TAB_SLOT_NAMES[slot],
      value: destination?.label ?? 'None',
      chevron: true,
      onPress: () => { haptics.tap(); setPickingSlot(slot); },
    };
  };

  return (
    <>
    <SettingsSection
      label="Feature areas"
      footer="Turning a switch off deletes nothing, and turning it back on restores every feature as you left it. A task or item that already uses a hidden feature keeps showing it."
    >
      <SettingsRow
        entryId="kitchenEnabled"
        icon="beat-cart"
        iconColor={kitchenEnabled ? colors.accent : undefined}
        label="Groceries & meals"
        hint="Groceries, recipes, the meal plan, the pantry and the food log. When off, they are hidden from the menu and the tab bar"
        toggle={kitchenEnabled}
        onPress={() => setKitchenEnabled(!kitchenEnabled)}
      />
      <View style={styles.sep} />
      <SettingsRow
        entryId="rewardsEnabled"
        icon="beat-coin"
        iconColor={rewardsEnabled ? colors.accent : undefined}
        label="Coins and rewards"
        hint="Finishing a task earns coins you can spend on rewards you set. When off, no coins are earned or shown"
        toggle={rewardsEnabled}
        onPress={() => setRewardsEnabled(!rewardsEnabled)}
      />
      <View style={styles.sep} />
      <SettingsRow
        entryId="workoutsEnabled"
        icon="beat-barbell"
        iconColor={workoutsEnabled ? colors.accent : undefined}
        label="Workouts"
        hint="Workouts and their history. When off, they are hidden from the menu and the tab bar"
        toggle={workoutsEnabled}
        onPress={() => setWorkoutsEnabled(!workoutsEnabled)}
      />
      <View style={styles.sep} />
      <SettingsRow
        entryId="writingEnabled"
        icon="beat-pencil"
        iconColor={writingEnabled ? colors.accent : undefined}
        label="Writing"
        hint="Journal, Dreams and Notes. When off, they are hidden from the menu and the tab bar, and the journal and dream reminders pause"
        toggle={writingEnabled}
        onPress={() => setWritingEnabled(!writingEnabled)}
      />
      <View style={styles.sep} />
      <SettingsRow
        entryId="simpleMode"
        icon="contract-outline"
        iconColor={simpleMode ? colors.accent : undefined}
        label="Simplified mode"
        hint={`Hides ${SIMPLE_FEATURES.length} advanced features. When off, every feature is available`}
        toggle={simpleMode}
        onPress={() => setSimpleMode(!simpleMode)}
      />
      <View style={styles.sep} />
      <SettingsRow
        entryId="firstRunSetup"
        icon="help-circle-outline"
        label="Run setup again"
        action="Run"
        hint="Asks the first-launch questions again: groceries and meals, simplified mode, reminders, workouts, and coins and rewards."
        onPress={() => { haptics.tap(); setSetupOpen(true); }}
      />
      <View style={styles.sep} />
      {/* The list is the setting's only honest description: "hides advanced
          features" is not something anyone can act on without knowing which. */}
      <SettingsRow icon="list-outline" label="What simplified mode hides" />
      <View style={styles.simpleList}>
        {SIMPLE_AREAS.map(area => (
          <View key={area} style={styles.simpleArea}>
            <Text style={styles.simpleAreaLabel}>{SIMPLE_AREA_LABELS[area]}</Text>
            <Text style={styles.simpleAreaFeatures}>
              {simpleFeaturesIn(area).map(f => f.label).join(', ')}
            </Text>
          </View>
        ))}
      </View>
    </SettingsSection>

    {/* Which screens have a button of their own along the bottom. Any screen
        the menu reaches can be one; see normalizeTabRoutes for the rules. */}
    <SettingsSection
      label="Tab bar"
      footer="Choose three to five screens to show beside More in the bottom bar. More opens the menu, which lists every screen that isn’t already in the bar. Touch and hold a tab that belongs to a group, like Groceries, then drag to another screen in that group to open it."
    >
      <SettingsRow entryId="tabRoutes" {...slotRow(0)} />
      <View style={styles.sep} />
      <SettingsRow {...slotRow(1)} />
      <View style={styles.sep} />
      <SettingsRow {...slotRow(2)} />
      <View style={styles.sep} />
      <SettingsRow {...slotRow(3)} />
      <View style={styles.sep} />
      <SettingsRow {...slotRow(4)} />
      <View style={styles.sep} />
      <SettingsRow
        entryId="showTabNames"
        icon="text-outline"
        iconColor={showTabNames ? colors.accent : undefined}
        label="Show tab names"
        hint="Puts each screen’s name under its icon. When off, the bottom bar shows icons only"
        toggle={showTabNames}
        onPress={() => setShowTabNames(!showTabNames)}
      />
      {!isDefaultTabs && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="refresh-outline"
            label="Use the default tabs"
            action="Reset"
            hint="Today, Groceries and Projects"
            onPress={() => { haptics.tap(); resetTabRoutes(); }}
          />
        </>
      )}
    </SettingsSection>

    {/* What a cold launch shows. The app has always reopened on the last
        screen, which nothing said and nothing turned off. */}
    <SettingsSection
      label="Open the app on"
      entryId="openAppOn"
      footer="Last screen reopens the screen you were on when the app closed. Today always opens Today. This applies the next time the app opens."
    >
      <SettingsSegments
        label="Which screen the app opens on"
        options={[
          { value: false, label: 'Today' },
          { value: true, label: 'Last screen' },
        ]}
        selected={reopenLastScreen}
        onSelect={setReopenLastScreen}
      />
    </SettingsSection>
    <FirstRunSheet visible={setupOpen} onClose={() => setSetupOpen(false)} rerun />
    <TabSlotPickerSheet
      visible={pickingSlot !== null}
      onClose={() => setPickingSlot(null)}
      slot={pickingSlot ?? 0}
      tabRoutes={tabRoutes}
      onSelect={route => { if (pickingSlot !== null) setTabSlot(pickingSlot, route); }}
      onClear={() => { if (pickingSlot !== null) clearTabSlot(pickingSlot); }}
    />
    </>
  );
}
