import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, radius, spacing, type Colors } from '../theme';
import { InlineAction } from './InlineAction';
import { NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { haptics } from '../utils/haptics';
import { piecePortion, takesPieceWeight, withPieceWeight } from '../utils/pieceWeight';
import type { FoodNutrition } from '../types';

const toNumber = (text: string) => Number(text.trim().replace(',', '.'));

/**
 * "Weight of one" under a food's amount: weigh any number of pieces and save,
 * and "piece" becomes a unit for that food. Keyed by the food at the call site,
 * so a half-typed weight never carries to another one.
 */
export function PieceWeightRow({ panel, savable, onSave, onFocusInput }: {
  panel: FoodNutrition;
  /** Whether the food is saved in the catalog, where the weight has to be kept. */
  savable: boolean;
  /** `count` is how many were weighed, for the amount to start on. */
  onSave: (panel: FoodNutrition, count: number) => void;
  onFocusInput: (target: number) => void;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState('1');
  const [grams, setGrams] = useState('');
  if (!takesPieceWeight(panel)) return null;

  const saved = piecePortion(panel);
  const next = withPieceWeight(panel, toNumber(count), toNumber(grams));
  const each = next ? Math.round((toNumber(grams) / toNumber(count)) * 10) / 10 : null;

  if (!open) {
    return (
      <InlineAction
        label={saved ? 'Change weight of one' : 'Weight of one'}
        icon={saved ? 'create-outline' : 'add'}
        variant="neutral"
        style={styles.opener}
        onPress={() => { haptics.tap(); setOpen(true); }}
      />
    );
  }
  if (!savable) {
    return <Text style={[styles.hint, styles.opener]}>Add this food to your catalog below, then you can save what one weighs.</Text>;
  }
  const field = (value: string, onChange: (text: string) => void, label: string, placeholder: string) => (
    <TextField
      style={styles.input}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={colors.textTertiary}
      keyboardType="decimal-pad"
      inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
      onFocus={e => { if (typeof e.nativeEvent.target === 'number') onFocusInput(e.nativeEvent.target); }}
      accessibilityLabel={label}
    />
  );
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        {field(count, setCount, 'Number of pieces weighed', 'e.g. 7')}
        <Text style={styles.words}>{toNumber(count) === 1 ? 'piece weighs' : 'pieces weigh'}</Text>
        {field(grams, setGrams, 'Weight in grams', 'e.g. 70')}
        <Text style={styles.words}>g</Text>
      </View>
      <View style={styles.row}>
        <Text style={[styles.hint, styles.each]}>{each === null ? '' : `${each} g each`}</Text>
        <InlineAction
          label={BUTTON_LABEL.save}
          disabled={!next}
          haptic
          onPress={() => {
            if (!next) return;
            setOpen(false);
            setGrams('');
            onSave(next, toNumber(count));
          }}
        />
      </View>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  opener: { alignSelf: 'flex-start', marginTop: spacing.sm },
  box: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    gap: spacing.xs,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  words: { color: colors.textSecondary, fontSize: font.sm },
  hint: { color: colors.textTertiary, fontSize: font.xs },
  each: { flex: 1 },
});
