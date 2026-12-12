import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, interaction, spacing, type Colors } from '../theme';
import { useGroceryStore } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { pantryStanding, type PantryStanding } from '../utils/pantryStanding';
import type { PantryReviewAnswer } from '../utils/pantryReview';
import { SegmentedControl } from './SegmentedControl';
import { Toggle } from './Toggle';
import { haptics } from '../utils/haptics';

interface Props {
  itemId: string;
  /**
   * What the person has picked in this sheet, or null for nothing picked. Not
   * the item's current answer: that is shown by the control itself and never
   * flows back through here, so a null `value` means the sheet writes nothing.
   */
  value: PantryReviewAnswer | null;
  onChange: (answer: PantryReviewAnswer | null) => void;
  /**
   * Whether the answer also puts the item on the grocery list, or undefined for
   * the default: the "Running low adds to the list" setting for "Running low",
   * off for "Out of it". Shown only while one of those two is the shown answer,
   * since it means nothing for the other two.
   */
  addToList?: boolean;
  onAddToListChange?: (on: boolean) => void;
  /**
   * The box the logged food named, when it did. With it, a switch that puts the
   * item on the list also asks whether the list should name that box or any
   * box of the item. Without one there is nothing to choose between.
   */
  productId?: string | null;
  /** True for "Any <item>", false or undefined for "This one". */
  anyProduct?: boolean;
  onAnyProductChange?: (any: boolean) => void;
  /** Names the group for screen readers. */
  label?: string;
  surface?: 'page' | 'card';
  style?: StyleProp<ViewStyle>;
}

const OPTIONS: { value: PantryReviewAnswer | null; label: string }[] = [
  { value: 'have', label: 'Still have it' },
  { value: 'new', label: 'Bought more' },
  { value: 'low', label: 'Running low' },
  { value: 'out', label: 'Out of it' },
];

/**
 * The "what is the stock of this item" answer shared by the two sheets that log
 * a food (Describe and the scanned-package portion sheet). "Bought more" is the
 * pantry review's `new`: you restocked, so the old packet's claims go.
 *
 * **It shows where the item stands now and starts with nothing picked.** The
 * old control opened on "No change", which said nothing about the item. Now the
 * status sits beside the label and, when the row already carries one of the
 * three answers, that segment is raised. Tapping the raised one back to itself
 * is a no-op by design: `onChange` only reports a *different* answer, so the
 * sheet's write (`answerPantryReview`) happens only for something the person
 * changed, never for a standing the row already held.
 */
export function PantryAnswerField({ itemId, value, onChange, addToList, onAddToListChange, productId, anyProduct, onAnyProductChange, label = 'Pantry', surface, style }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const item = useGroceryStore(s => s.items.find(i => i.id === itemId));
  const runningLowAddsToList = useSettingsStore(s => s.runningLowAddsToList);
  const itemProducts = useGroceryStore(s => s.itemProducts);
  const standing: PantryStanding | null = useMemo(
    () => (item ? pantryStanding(item, new Date(), itemProducts.filter(p => p.itemId === itemId)) : null),
    [item, itemProducts, itemId]
  );

  // The home list, the one "Running low" and "Out of it" join (see answerPantryReview).
  const onHomeList = useGroceryStore(s => s.listEntries.some(e => e.itemId === itemId && e.listId === null));
  const shown = value ?? standing?.answer ?? null;
  const dot =
    standing?.tone === 'good' ? colors.green
    : standing?.tone === 'warn' ? colors.orange
    : standing?.tone === 'bad' ? colors.red
    : colors.textTertiary;
  const addsToList =
    value === 'low' ? (addToList ?? runningLowAddsToList)
    : value === 'out' ? (addToList ?? false)
    : false;

  return (
    <View style={[styles.root, style]}>
      <View style={styles.header}>
        <Text style={styles.label}>PANTRY</Text>
        {standing && (
          <View style={styles.status} accessibilityLabel={`Currently: ${standing.text}`}>
            <View style={[styles.dot, { backgroundColor: dot }]} />
            <Text style={styles.statusText} numberOfLines={1}>{standing.text}</Text>
          </View>
        )}
      </View>
      <SegmentedControl<PantryReviewAnswer | null>
        options={OPTIONS}
        value={shown}
        onChange={v => onChange(v === (standing?.answer ?? null) ? null : v)}
        columns={2}
        label={label}
        surface={surface}
      />
      {standing?.boughtCaption && <Text style={styles.bought}>{standing.boughtCaption}</Text>}
      {(shown === 'low' || shown === 'out') && onAddToListChange && (onHomeList ? (
        <Text style={styles.switchLabel}>Already on the grocery list</Text>
      ) : (
        <TouchableOpacity
          style={styles.switchRow}
          activeOpacity={interaction.activeOpacity}
          onPress={() => {
            haptics.tap();
            const on = !addsToList;
            // Already marked low (or out), so that answer isn't a change the
            // sheet would write. Turning the switch on picks it, which is what
            // makes the sheet add the item; turning it off puts the pick back.
            if (standing?.answer === shown) onChange(on ? shown : null);
            onAddToListChange(on);
          }}
          accessibilityRole="switch"
          accessibilityState={{ checked: addsToList }}
          accessibilityLabel="Add to grocery list"
        >
          <Text style={styles.switchLabel}>Add to grocery list</Text>
          <Toggle value={addsToList} />
        </TouchableOpacity>
      ))}
      {!!productId && !!item && !onHomeList && addsToList && onAnyProductChange && (
        <SegmentedControl<'this' | 'any'>
          options={[
            { value: 'this', label: 'This one' },
            { value: 'any', label: `Any ${item.name}` },
          ]}
          value={anyProduct ? 'any' : 'this'}
          onChange={v => onAnyProductChange(v === 'any')}
          label={`Which ${item.name} to add`}
          surface={surface}
        />
      )}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { gap: spacing.xsm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.smd },
  label: { color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold, letterSpacing: 0.8 },
  // The status takes what the label leaves and truncates, so a long purchase
  // line can't push the label itself off the row.
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { color: colors.text, fontSize: font.xs, fontWeight: fontWeight.medium, flexShrink: 1 },
  bought: { color: colors.textSecondary, fontSize: font.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.smd },
  switchLabel: { color: colors.text, fontSize: font.sm, flexShrink: 1 },
});
