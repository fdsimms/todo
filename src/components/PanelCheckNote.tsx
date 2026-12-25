import React, { useMemo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { FoodNutrition } from '../types';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import { unreviewedPanelWarnings } from '../utils/nutritionSanity';
import { InlineAction } from './InlineAction';

interface Props {
  /** The panel about to be logged from. */
  panel: FoodNutrition | null | undefined;
  /** What the food is called, for the button's spoken label. */
  foodName: string;
  /**
   * Opens the panel to correct it. Left out where the sheet already has its own
   * "Edit nutrition facts" beside this, or where there is no row to write to.
   */
  onEdit?: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Says, where a food is being logged, that its figures look wrong and why.
 *
 * `NutritionPanelSheet` asks this when a person saves a panel, but a barcode's
 * or a database's figures reach the food log without that sheet ever opening,
 * so a misprinted label used to be logged with nothing said.
 *
 * A note and not a question: it stops nothing and changes no figure, because
 * the packet in the person's hand is what settles it. Renders nothing for a
 * panel a person has already saved (`unreviewedPanelWarnings`).
 *
 * Not `HelpText`: it is a warning about this food, so Hide help text must not
 * take it away.
 */
export function PanelCheckNote({ panel, foodName, onEdit, style }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const warnings = useMemo(() => (panel ? unreviewedPanelWarnings(panel) : []), [panel]);
  if (warnings.length === 0) return null;

  return (
    <View style={[styles.note, style]}>
      <Ionicons name="warning-outline" size={iconSize.sm} color={colors.warningText} style={styles.icon} />
      <View style={styles.body}>
        <Text style={styles.title}>Check these figures</Text>
        {warnings.map(w => <Text key={w.key} style={styles.text}>{w.message}</Text>)}
        {onEdit && (
          <View style={styles.actions}>
            <InlineAction
              label="Edit nutrition facts"
              icon="create-outline"
              variant="neutral"
              onPress={onEdit}
              accessibilityLabel={`Edit nutrition facts of ${foodName}`}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.warningBg,
    borderRadius: radius.md,
    padding: spacing.smd,
  },
  // Optically on the first line's cap height rather than the line box.
  icon: { marginTop: 2 },
  body: { flex: 1, gap: spacing.xs },
  title: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.text },
  text: { fontSize: font.sm, color: colors.text },
  actions: { flexDirection: 'row', marginTop: spacing.sm, justifyContent: 'flex-end' },
});
