import React, { useMemo, useState } from 'react';
import { Alert, Keyboard, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { FoodNutrition, NutrientKey } from '../types';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import { panelWarnings } from '../utils/nutritionSanity';
import { applyPanelFix, panelFix } from '../utils/panelFix';
import { NUTRIENT_LABEL, NUTRITION_BASIS_LABEL } from '../utils/foodNutrition';
import { haptics } from '../utils/haptics';
import { BUTTON_LABEL } from '../copy/shared';
import { InkButton } from './InkButton';
import { InlineAction } from './InlineAction';
import { NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { TextField } from './TextField';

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
  /**
   * Writes a corrected panel. With it the doubted figures get fields here; left
   * out where there is no row to write to. The host renders a
   * `NumberPadAccessory` for them.
   */
  onSave?: (panel: FoodNutrition) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Says, where a food is being logged, that its figures look wrong and why.
 *
 * `NutritionPanelSheet` asks this when a person saves a panel, but a barcode's
 * or a database's figures reach the food log without that sheet ever opening,
 * so a misprinted label used to be logged with nothing said.
 *
 * A note and not a question: it stops nothing and changes no figure by itself,
 * because the packet in the person's hand is what settles it. Given `onSave`,
 * the doubted figures (`panelFix`) can be corrected right here, per serving
 * where that converts; past `MAX_FIX_FIELDS` of them it only offers the full
 * sheet. Renders nothing for a
 * panel a person has already saved (`unreviewedPanelWarnings`).
 *
 * Not `HelpText`: it is a warning about this food, so Hide help text must not
 * take it away.
 */
export function PanelCheckNote({ panel, foodName, onEdit, onSave, style }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const fix = useMemo(() => (panel ? panelFix(panel) : null), [panel]);
  // Held with the panel it was typed over, so another food never inherits it.
  const [draft, setDraft] = useState<{ panel: FoodNutrition; typed: Partial<Record<NutrientKey, string>>; bad: NutrientKey[] } | null>(null);
  if (!panel || !fix) return null;
  const current = draft?.panel === panel ? draft : { panel, typed: {}, bad: [] as NutrientKey[] };
  const fields = onSave ? fix.keys : [];

  const save = () => {
    const result = applyPanelFix(panel, fix, current.typed);
    if (!result.ok) {
      haptics.error();
      setDraft({ ...current, bad: result.bad });
      return;
    }
    const commit = () => {
      haptics.success();
      Keyboard.dismiss();
      onSave!(result.panel);
    };
    const still = panelWarnings(result.panel);
    if (still.length === 0) { commit(); return; }
    haptics.warning();
    Alert.alert(
      'Check these figures',
      `${still.map(w => w.message).join('\n\n')}\n\nCheck them against the label.`,
      [
        { text: 'Edit', style: 'cancel' },
        { text: 'Save anyway', onPress: commit },
      ],
    );
  };

  return (
    <View style={[styles.note, style]}>
      <Ionicons name="warning-outline" size={iconSize.sm} color={colors.warningText} style={styles.icon} />
      <View style={styles.body}>
        <Text style={styles.title}>Check these figures</Text>
        {fix.warnings.map(w => <Text key={w.key} style={styles.text}>{w.message}</Text>)}
        {fields.length > 0 && (
          <Text style={styles.basis}>
            {fix.basis === 'perServing' ? 'Figures for 1 serving' : `Figures ${NUTRITION_BASIS_LABEL[fix.basis]}`}
          </Text>
        )}
        {fields.map(key => (
          <View key={key} style={styles.field}>
            <Text style={styles.fieldLabel}>{NUTRIENT_LABEL[key].label}</Text>
            <TextField
              style={[styles.input, current.bad.includes(key) && styles.inputBad]}
              value={current.typed[key] ?? fix.values[key] ?? ''}
              onChangeText={text => setDraft({
                panel, typed: { ...current.typed, [key]: text }, bad: current.bad.filter(k => k !== key),
              })}
              keyboardType="decimal-pad"
              inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
              accessibilityLabel={`${NUTRIENT_LABEL[key].label} of ${foodName} in ${NUTRIENT_LABEL[key].unit}`}
              selectTextOnFocus
            />
            <Text style={styles.unit}>{NUTRIENT_LABEL[key].unit}</Text>
          </View>
        ))}
        {current.bad.length > 0 && (
          <Text style={styles.error}>Enter a number, or leave the field blank.</Text>
        )}
        {(onEdit || fields.length > 0) && (
          <View style={styles.actions}>
            {onEdit && (
              <InlineAction
                label={fields.length > 0 ? 'All nutrition facts' : 'Edit nutrition facts'}
                icon="create-outline"
                variant="neutral"
                onPress={onEdit}
                accessibilityLabel={`Edit nutrition facts of ${foodName}`}
              />
            )}
            {fields.length > 0 && (
              <InkButton label={BUTTON_LABEL.save} onPress={save} accessibilityLabel={`Save figures of ${foodName}`} />
            )}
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
  basis: { fontSize: font.xs, color: colors.textSecondary },
  field: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fieldLabel: { flex: 1, fontSize: font.sm, color: colors.text },
  input: {
    width: 96,
    textAlign: 'right',
    color: colors.text,
    fontSize: font.md,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderWidth: border.thin,
    borderColor: colors.separator,
  },
  inputBad: { borderColor: colors.red },
  unit: { fontSize: font.sm, color: colors.textSecondary, minWidth: 26 },
  error: { fontSize: font.sm, color: colors.redText },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm, justifyContent: 'flex-end' },
});
