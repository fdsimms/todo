import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSheetOpening } from '../hooks/useSheetOpening';
import { Alert, Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SegmentedControl } from './SegmentedControl';
import { InlineAction } from './InlineAction';
import { TextField } from './TextField';
import { NutrientFieldsCard } from './NutrientFieldsCard';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import type { NutrientKey } from '../types';
import { INGREDIENT_UNITS, MAX_PANEL_INGREDIENTS, PANEL_UNITS, type SupplementPanel } from '../utils/medicationSettings';
import {
  applyLabelToSupplementForm,
  buildSupplementPanel,
  emptyIngredientForm,
  invalidSupplementFields,
  servingFromLabelText,
  supplementFormChanges,
  supplementFormFrom,
  type SupplementForm,
} from '../utils/supplementDose';
import { haptics } from '../utils/haptics';
import { alertPermissionOff } from '../utils/permissionAlert';
import { canReadTextOnDevice } from '../utils/receiptOcr';
import { readLabelPhoto } from '../utils/labelOcr';
import { pickRecipePhoto } from '../utils/recipePhoto';
import { afterMenuDismissed } from '../utils/sheetModal';
import { confirmDiscard } from '../utils/confirmDiscard';
import {
  describeAIError, nutritionLabelPhotoAiAvailable, readLabelPhotoWithAi,
} from '../services/aiSuggestions';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useActionMenu } from '../hooks/useActionMenu';
import { HelpText } from './HelpText';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';

/**
 * What one serving of a supplement contains, typed in from its label.
 *
 * Every dose of the medication recorded after this adds these figures to the
 * day, as a food log entry (`supplementDose.ts`), and writes them to Apple
 * Health with the rest of a day's nutrients. Past doses are left as they were.
 *
 * Same posture as `NutritionPanelSheet`, and the same fields (`NutrientFieldsCard`):
 * a blank field is unknown, a typed 0 is stated, and a field that can't be
 * read blocks the save rather than being dropped. Nothing is stored until
 * Save, so the swipe-down is guarded.
 */

interface Props {
  visible: boolean;
  /** The medication's name, for the header. */
  name: string;
  /** The panel being corrected, or null to type a new one. */
  panel: SupplementPanel | null;
  onClose: () => void;
  /** Null clears the panel. */
  onSave: (panel: SupplementPanel | null) => void;
}

const UNIT_OPTIONS = PANEL_UNITS.map(unit => ({ value: unit, label: unit }));
const INGREDIENT_UNIT_OPTIONS = INGREDIENT_UNITS.map(unit => ({ value: unit, label: unit }));

export function SupplementPanelSheet({ visible, name, panel, onClose, onSave }: Props) {
  const actionMenu = useActionMenu();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });

  const [form, setForm] = useState<SupplementForm>(() => supplementFormFrom(panel));
  const [bad, setBad] = useState<readonly string[]>([]);
  const [empty, setEmpty] = useState(false);
  // What the sheet opened saying, so the discard guard compares against the
  // panel as it was rather than against a blank form.
  const baseline = useRef<SupplementPanel | null>(panel);
  // Resolved once: whether Vision is linked can't change while the app runs.
  const canPhotograph = useMemo(() => canReadTextOnDevice(), []);
  const [reading, setReading] = useState(false);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // Which opening a photo read belongs to, so a read that lands after the sheet
  // closed or reopened on another medication is dropped.
  const openings = useSheetOpening(visible, name);
  const formRef = useRef(form);
  useEffect(() => { formRef.current = form; }, [form]);

  useEffect(() => {
    if (!visible) return;
    setForm(supplementFormFrom(panel));
    baseline.current = panel;
    setBad([]);
    setEmpty(false);
    setReading(false);
    setPhotoNote(null);
    setPhotoError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const handlePhoto = useCallback(async (source: 'camera' | 'library') => {
    const opening = openings.begin();
    const stillHere = () => openings.isCurrent(opening);
    // Started from the action menu, which is still leaving; the system
    // picker can't present until it has.
    await afterMenuDismissed();
    const picked = await pickRecipePhoto(source);
    if (!stillHere() || picked.status === 'canceled') return;
    if (picked.status === 'denied') {
      alertPermissionOff(
        source === 'camera' ? 'Camera access is off' : 'Photo access is off',
        'Turn it on in Settings to read a label from a photo, or type the figures in.',
      );
      return;
    }
    if (picked.status === 'failed') {
      setPhotoError(picked.message);
      return;
    }
    setReading(true);
    setPhotoError(null);
    try {
      let read = await readLabelPhoto(picked.photo.sourceUri);
      if (!stillHere()) return;
      let aiFailure: string | null = null;
      if (!read && nutritionLabelPhotoAiAvailable()) {
        try {
          read = await readLabelPhotoWithAi(picked.photo);
        } catch (e) {
          aiFailure = describeAIError(e);
        }
        if (!stillHere()) return;
      }
      if (!read) {
        haptics.warning();
        setPhotoNote(null);
        setPhotoError(aiFailure
          ? `Claude couldn’t read that photo either: ${aiFailure}`
          : 'Couldn’t read a supplement facts panel in that photo. Try again with the whole panel in frame and more light, or type the figures in below.');
        return;
      }
      haptics.success();
      const next = applyLabelToSupplementForm(formRef.current, read);
      setForm(next);
      setBad([]);
      setEmpty(false);
      const filled = Object.keys(read.columns[0].amounts).length;
      const servingRead = servingFromLabelText(read.servingText) !== null;
      setPhotoNote(
        `Filled in ${filled} ${filled === 1 ? 'figure' : 'figures'}`
        + `${servingRead ? ' and the serving' : ''}. Check them against the bottle before saving.`
        + `${servingRead ? '' : ' The serving size wasn\u2019t read, so check it too.'}`
        + `${read.columns.length > 1 ? ' This label prints more than one column. The first was used.' : ''}`,
      );
    } finally {
      if (stillHere()) setReading(false);
    }
  }, []);

  const startPhoto = () => {
    actionMenu.open({
      title: 'Read the label',
      message: 'Photograph the supplement facts and the figures on it will fill in the fields below.',
      actions: [
        { key: 'camera', label: 'Take a photo', icon: 'camera-outline', onPress: () => { void handlePhoto('camera'); } },
        { key: 'library', label: 'Choose a photo', icon: 'images-outline', onPress: () => { void handlePhoto('library'); } },
      ],
    });
  };

  const setAmount = (key: NutrientKey, text: string) => {
    setForm(f => ({ ...f, amounts: { ...f.amounts, [key]: text } }));
    setBad(b => (b.includes(key) ? b.filter(k => k !== key) : b));
    setEmpty(false);
  };

  const setOther = (index: number, patch: Partial<SupplementForm['others'][number]>) => {
    setForm(f => ({ ...f, others: f.others.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
    setBad(b => (b.includes(`other${index}`) ? b.filter(k => k !== `other${index}`) : b));
    setEmpty(false);
  };

  const addOther = () => {
    haptics.tap();
    setForm(f => (f.others.length >= MAX_PANEL_INGREDIENTS ? f : { ...f, others: [...f.others, emptyIngredientForm()] }));
  };

  const removeOther = (index: number) => {
    haptics.tap();
    setForm(f => ({ ...f, others: f.others.filter((_, i) => i !== index) }));
    // The rows after it shift up, so a mark on any of them would land on the wrong row.
    setBad(b => b.filter(k => !k.startsWith('other')));
  };

  const handleSave = () => {
    const invalid = invalidSupplementFields(form);
    if (invalid.length > 0) {
      haptics.error();
      setBad(invalid);
      return;
    }
    const built = buildSupplementPanel(form);
    if (!built) {
      // Nothing typed. Saving would mean "remove it", and that is its own
      // button, so this says what is missing instead of guessing.
      haptics.error();
      setEmpty(true);
      return;
    }
    haptics.success();
    Keyboard.dismiss();
    onSave(built);
    onClose();
  };

  const handleRemove = () => {
    Alert.alert(
      `Remove the nutrients for ${name}?`,
      'Doses you record from now on will not add anything to the day. Doses already recorded keep what they added.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => { Keyboard.dismiss(); onSave(null); onClose(); },
        },
      ],
    );
  };

  const handleCancel = () => {
    const changed = supplementFormChanges(form, baseline.current);
    if (!changed) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); }, { changed });
  };

  return (
    <SheetModal name="Supplement nutrients" visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title={name}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={64} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.save} onPress={handleSave} minWidth={64} />}
        />
        <View style={styles.flex}>
          <ScrollView
            ref={keyboardScroll.ref}
            style={styles.flex}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            {...keyboardScroll.props}
            keyboardDismissMode="interactive"
          >
            <Text style={styles.intro}>
              Copy the figures from the supplement facts on the label. Skip anything the label
              doesn’t list, and only type 0 where the label says 0.
            </Text>

            {canPhotograph && (
              <View style={styles.photoRow}>
                <InlineAction
                  label={reading ? 'Reading the label…' : 'Read from a photo'}
                  icon="camera-outline"
                  onPress={startPhoto}
                  disabled={reading}
                />
              </View>
            )}
            {!!photoError && <Text style={styles.photoError}>{photoError}</Text>}
            {!!photoNote && <Text style={styles.hint}>{photoNote}</Text>}

            <Text style={styles.groupLabel}>Serving</Text>
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>The figures below are for</Text>
              <View style={styles.numberRow}>
                <TextField
                  style={[styles.numberInput, bad.includes('servingAmount') && styles.inputBad]}
                  value={form.servingAmount}
                  onChangeText={t => {
                    setForm(f => ({ ...f, servingAmount: t }));
                    setBad(b => b.filter(k => k !== 'servingAmount'));
                  }}
                  keyboardType="decimal-pad"
                  inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                  accessibilityLabel="Serving size on the label"
                  selectTextOnFocus
                />
              </View>
              <SegmentedControl
                label="Serving unit"
                options={UNIT_OPTIONS}
                value={form.servingUnit}
                columns={3}
                onChange={unit => { setForm(f => ({ ...f, servingUnit: unit })); }}
                surface="card"
              />
              <HelpText style={styles.hint}>
                Use the serving size the label states, such as 2 tablets. A dose recorded in
                this unit adds that many servings. Any other dose adds one serving.
              </HelpText>
            </View>

            <Text style={styles.groupLabel}>Nutrients</Text>
            <NutrientFieldsCard amounts={form.amounts} bad={bad} onChange={setAmount} primary="micro" />

            <Text style={styles.groupLabel}>Other ingredients</Text>
            <View style={styles.card}>
              {form.others.map((row, i) => (
                <View key={i} style={[styles.ingredient, i > 0 && styles.ingredientDivider]}>
                  <View style={styles.numberRow}>
                    <TextField
                      style={[styles.numberInput, bad.includes(`other${i}`) && styles.inputBad]}
                      value={row.name}
                      onChangeText={t => setOther(i, { name: t })}
                      placeholder="e.g. Saffron extract"
                      placeholderTextColor={colors.textTertiary}
                      autoCapitalize="sentences"
                      accessibilityLabel={`Ingredient ${i + 1} name`}
                    />
                    <HoverTouchable
                      onPress={() => removeOther(i)}
                      activeOpacity={interaction.activeOpacity}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${row.name.trim() || `ingredient ${i + 1}`}`}
                    >
                      <Ionicons name="close" size={iconSize.md} color={colors.textSecondary} />
                    </HoverTouchable>
                  </View>
                  <View style={styles.numberRow}>
                    <TextField
                      style={[styles.numberInput, styles.amountInput, bad.includes(`other${i}`) && styles.inputBad]}
                      value={row.amount}
                      onChangeText={t => setOther(i, { amount: t })}
                      placeholder="Amount"
                      placeholderTextColor={colors.textTertiary}
                      keyboardType="decimal-pad"
                      inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                      accessibilityLabel={`Ingredient ${i + 1} amount`}
                      selectTextOnFocus
                    />
                    <View style={styles.flex}>
                      <SegmentedControl
                        label={`Ingredient ${i + 1} unit`}
                        options={INGREDIENT_UNIT_OPTIONS}
                        value={row.unit}
                        onChange={unit => setOther(i, { unit })}
                        surface="card"
                      />
                    </View>
                  </View>
                </View>
              ))}
              {form.others.length < MAX_PANEL_INGREDIENTS && (
                <View style={styles.removeRow}>
                  <InlineAction label="Add ingredient" icon="add" variant="neutral" onPress={addOther} />
                </View>
              )}
              <HelpText style={styles.hint}>
                For anything the label lists that the nutrients above don’t cover, such as an herb
                or an amino acid. It shows with each dose you record. It isn’t added to the food log.
              </HelpText>
            </View>

            {empty && (
              <Text style={styles.error}>
                Enter at least one nutrient or ingredient from the label, or cancel to leave this as it was.
              </Text>
            )}
            {bad.some(k => !k.startsWith('other')) && (
              <Text style={styles.error}>
                {bad.length === 1 ? 'One field' : `${bad.length} fields`} couldn’t be read as a
                number. Fix or clear {bad.length === 1 ? 'it' : 'them'}, so nothing is stored
                that the label didn’t say.
              </Text>
            )}
            {bad.some(k => k.startsWith('other')) && (
              <Text style={styles.error}>
                Each ingredient needs a name and an amount above 0. Fill it in or remove it.
              </Text>
            )}
            <HelpText style={styles.hint}>
              Applies to doses you record from now on. Past doses keep what they added.
            </HelpText>
            {!!panel && (
              <View style={[styles.removeRow, styles.removeAllRow]}>
                <InlineAction label="Remove nutrients" icon="trash-outline" variant="neutral" onPress={handleRemove} />
              </View>
            )}
          </ScrollView>
        </View>
        <NumberPadAccessory />
      </View>
      {actionMenu.element}
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    body: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
    intro: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 18, marginBottom: spacing.sm },
    groupLabel: {
    ...sheetHead(colors),
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
    card: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.md,
    },
    fieldLabel: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    numberRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    numberInput: {
      flex: 1,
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
    ingredient: { gap: spacing.sm },
    ingredientDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, paddingTop: spacing.md },
    amountInput: { flex: 0, minWidth: 96, maxWidth: 120 },
    hint: { color: colors.textSecondary, fontSize: font.xs, lineHeight: 16 },
    error: { color: colors.redText, fontSize: font.sm, lineHeight: 18, marginTop: spacing.md },
    removeRow: { marginTop: spacing.md, alignItems: 'flex-start' },
    removeAllRow: { alignItems: 'flex-end' },
    photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
    photoError: { color: colors.redText, fontSize: font.xs, lineHeight: 16, marginBottom: spacing.sm },
  });
}
