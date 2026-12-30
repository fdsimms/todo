import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSheetOpening } from '../hooks/useSheetOpening';
import {
  Alert,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, interaction, radius, spacing, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import { type FoodNutrition, type FoodPortion, type NutrientKey } from '../types';
import { NUTRITION_BASIS_LABEL } from '../utils/foodNutrition';
import {
  applyFoodNutrition,
  applyLabelReading,
  buildPanelNutrition,
  foodNutritionFieldCount,
  gramsToServingWeight,
  invalidPanelFields,
  labelColumnFieldCount,
  panelFormChanges,
  panelFormFrom,
  preferPerServing,
  relabelPanelBasis,
  statedServingMl,
  switchPanelBasis,
  readPanelNumber,
  servingWeightToGrams,
  type PanelFieldKey,
  type PanelForm,
  type ServingWeightUnit,
} from '../utils/nutritionPanelForm';
import { panelWarnings } from '../utils/nutritionSanity';
import { packSizeGrams, servingsIn } from '../utils/scanPortion';
import { ratioFromBatch } from '../utils/cookedState';
import { canReadTextOnDevice } from '../utils/receiptOcr';
import { readLabelPhoto, type LabelReading } from '../utils/labelOcr';
import { pickRecipePhoto, type RecipePhoto } from '../utils/recipePhoto';
import { afterMenuDismissed } from '../utils/sheetModal';
import {
  describeAIError, nutritionLabelPhotoAiAvailable, readLabelPhotoWithAi,
} from '../services/aiSuggestions';
import { haptics } from '../utils/haptics';
import { alertPermissionOff } from '../utils/permissionAlert';
import { confirmDiscard } from '../utils/confirmDiscard';
import { InlineAction } from './InlineAction';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { NutrientFieldsCard } from './NutrientFieldsCard';
import { NutritionBarcodeScanSheet } from './NutritionBarcodeScanSheet';
import { NutritionSearchSheet } from './NutritionSearchSheet';
import { SegmentedControl } from './SegmentedControl';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetHeader } from './SheetHeader';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { TextField } from './TextField';
import { useActionMenu } from '../hooks/useActionMenu';
import { HelpText } from './HelpText';
import { RotatingChevron } from './RotatingChevron';
import { BUTTON_LABEL } from '../copy/shared';

/**
 * Typing in a label panel by hand, for the food no database has.
 *
 * **This is what makes the rest of the feature safe to ship.** Barcode lookup
 * and FoodData Central between them miss store brands, deli counters, bakeries,
 * food from another country, and every packet whose barcode scans to nothing.
 * Those foods would otherwise be permanently un-loggable.
 *
 * **The layout follows the label, because that is what somebody is copying
 * from.** Serving size and weight first, since they apply whichever basis is
 * picked, then calories, then the rest in the order a panel prints them
 * (`NUTRIENT_KEYS`). Reading down the packet and down the screen should be
 * the same movement.
 *
 * **The basis selector heads the NUTRIENTS section, not the serving.** It answers
 * "which column of the label are these figures from", so it sits directly over
 * the figures it describes and says in a line what to type. Per serving is the
 * first option, since it is the US label's one column. `servingGrams` is
 * unrelated to `basis` (see that field's own doc comment in `types/index.ts`):
 * it describes the food, so the SERVING card holds only facts about the food
 * and nothing in it scopes the figures.
 *
 * **There is no NOVA control here.** Nobody copying a packet knows what the group
 * is, and it is not printed on one. A barcode scan or an earlier edit still
 * carries it: `panelFormFrom` seeds `novaGroup` and `buildPanelNutrition` writes
 * it back, so saving this sheet never drops a group a source stated.
 *
 * **Every field is blank by default and stays blank if nothing is typed.** A
 * placeholder of "0" would read as a value already saved and would quietly
 * destroy the record's one load-bearing distinction: a blank field is "the
 * label didn't say", a typed 0 is "the label said zero". The placeholders start
 * with "e.g." for the same reason the copy rule in CLAUDE.md says so, and are
 * examples for that specific nutrient rather than a repeated stand-in.
 *
 * **A field it can't read blocks the save rather than being dropped.** The
 * alternative stores a panel the person believes has a figure in it and
 * doesn't. See `readPanelNumber`.
 *
 * **Nothing is written until Save, so the swipe-down is guarded.** Ten typed
 * fields behind a `pageSheet` is exactly the silent-data-loss case CLAUDE.md
 * documents, and the iOS pull-down calls `onRequestClose` rather than Cancel.
 *
 * **The packet can fill the form in, and that changes nothing about the save.**
 * "Read from a photo" hands a photograph of the panel to `labelOcr.ts` and lays
 * what it read into these same fields, where the person checks it against the
 * packet still in their hand and commits it with the Save that was already
 * here. That is what makes an imperfect read acceptable: there is no path from
 * a photograph to a stored figure that does not pass through a person looking
 * at it. The button is absent rather than disabled where Vision cannot run,
 * since there is no second opinion to offer and a control that would only ever
 * refuse is worse than no control.
 *
 * **A panel Vision can't transcribe — a curved tub, a steep angle, glare on
 * the wrap — gets one more try from Claude**, when a key is configured for
 * `nutritionLabelPhoto` (`aiSuggestions.ts`'s `readLabelPhotoWithAi`). Same
 * photo, same fields, same person checking the result before Save; the two
 * paths differ only in who read the panel. Attempted only when there's a key
 * to spend it on, so "the photo didn't read" stays the whole story for
 * everyone who hasn't set one up — a real failure on the fallback itself
 * (a timeout, a rate limit) gets its own message rather than being folded
 * into that one.
 *
 * **A barcode can fill the form in too, and that changes nothing about the
 * save either.** "Scan a barcode" hands a decoded GTIN to
 * `NutritionBarcodeScanSheet`, which asks the same barcode databases
 * `BarcodeScanSheet` does and lays whatever nutrition they had into these same
 * fields via `applyFoodNutrition` — the camera-scanned sibling of
 * `applyLabelReading`. Same review, same Save; only the source of the numbers
 * differs.
 *
 * **A food database search can fill it in too, for the food with no label to
 * copy.** "Search foods" opens `NutritionSearchSheet`, the same ranked list the
 * catalog sheet offers, and lays the chosen food's figures into these fields via
 * `applyFoodNutrition`. Same review, same Save. The one difference from a barcode
 * is the portion table (a cup of this weighs so many grams), which has no field
 * here: it is held in `pickedPortions` and laid over what Save writes, since
 * dropping it would cost a recipe its cup-to-gram coverage.
 *
 * **Serving folds to one row while the figures are per 100 g or per 100 ml.**
 * Neither basis is scoped by the serving, so the two fields only describe the
 * food, and two fields with two help paragraphs pushed the calories row off the
 * first screen. The row opens by itself when it holds a value or one failed to
 * read, and under "per serving" it is always open, since there it is the
 * figures' own scope.
 *
 * **A g/oz toggle on Serving weight is the one piece of arithmetic done for
 * you** (`servingWeightToGrams`): a label with no metric figure needs no mental
 * multiplication. **Moving the basis selector converts the typed figures**
 * (`switchPanelBasis`), and says under the selector what it did. 1 g stands in
 * for 1 ml when only one is stated. With neither, the selector stays put and
 * asks for the size; saying the figures already are in that basis is a separate
 * button. The selector reads as a unit switch, so relabeling figures in place
 * read as a bug. A barcode or search fill
 * is shown per serving too when that converts exactly (`preferPerServing`), and
 * stays in the source's basis when it can't, since nobody picked that tab. A
 * button that rewrote figures on request (the old "Recalculate") stays gone,
 * along with any dividing of whole-package totals.
 *
 * **Package weight is typed the same way, and only a barcode's plain mass pack
 * size ever fills it for you** (`packSizeGrams`; a photo never does). It is what lets a scan offer "the whole package"
 * when the source stated no pack size (`servingsPerPackage`). It has its own
 * unit state, kept apart from `form.packageGrams` for the reason Serving
 * weight's is, and it is left alone by a photo read, a column switch, a food
 * search pick, or a barcode that stated no mass size, since none of them says
 * anything about the package.
 */

interface Props {
  visible: boolean;
  /** What this food is called, for the header. */
  foodName: string;
  /**
   * Said under the intro when the figures will apply more widely than the
   * title suggests, e.g. a label saved with no brand ("Saved for any brand of
   * vegan salmon."). Content rather than help, so it is not hidden with the
   * help text setting.
   */
  scopeNote?: string;
  /** The panel being corrected, or null to type a new one. */
  nutrition: FoodNutrition | null;
  onClose: () => void;
  /** Called with the typed panel, or null when every figure was cleared. */
  onSave: (nutrition: FoodNutrition | null) => void;
  /**
   * Opens the camera as soon as the sheet has presented, for a caller whose
   * button already said "photograph": the person has just chosen the photo, so
   * making them find "Read from a photo" is a second tap for the same decision.
   * Cancelling the camera leaves the form to type into, as before. Ignored
   * where Vision can't run, since there is nothing to read the photo with.
   */
  openCamera?: boolean;
  /**
   * A label photo already taken (by the food log's camera), read as soon as the
   * sheet has presented. Takes the place of `openCamera`: the picture exists, so
   * there is nothing to open. Read once per opening, and ignored where Vision
   * can't run and no key is set, the same as a photo picked here.
   */
  initialPhoto?: RecipePhoto | null;
}

// Per serving first: it is the US label's one column and what a blank form opens on.
const BASIS_OPTIONS = (['perServing', 'per100g', 'per100ml'] as const).map(value => ({
  value,
  label: NUTRITION_BASIS_LABEL[value],
}));

const WEIGHT_UNIT_OPTIONS: { value: ServingWeightUnit; label: string }[] = [
  { value: 'g', label: 'g' },
  { value: 'oz', label: 'oz' },
];

const COOKED_STATE_OPTIONS: { value: PanelForm['cookedState']; label: string }[] = [
  { value: 'raw', label: 'Raw' },
  { value: 'cooked', label: 'Cooked' },
];

/** What an unlabelled column is called, by position. A panel never prints more. */
const COLUMN_ORDINAL = ['First column', 'Second column', 'Third column'];

export function NutritionPanelSheet({ visible, foodName, scopeNote, nutrition, onClose, onSave, openCamera, initialPhoto }: Props) {
  const actionMenu = useActionMenu();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });

  const [form, setForm] = useState<PanelForm>(() => panelFormFrom(nutrition));
  // What the sheet opened saying, so the discard guard compares against the
  // panel as it was rather than against a blank form.
  const baseline = useRef<PanelForm>(panelFormFrom(nutrition));
  // Computed on a save attempt rather than as you type: a half-typed "2." is
  // not yet an error, and flagging it mid-keystroke would flicker red.
  const [bad, setBad] = useState<readonly PanelFieldKey[]>([]);
  const [reading, setReading] = useState(false);
  // Why the last photograph produced nothing, when it produced nothing. A
  // successful read says so through the column row below instead.
  const [photoError, setPhotoError] = useState<string | null>(null);
  // The last successful read, kept so the person can move between a panel's
  // columns and watch the fields follow. Cleared on reopen with everything
  // else: a column control about a packet photographed yesterday is worse
  // than none.
  const [label, setLabel] = useState<LabelReading | null>(null);
  const [column, setColumn] = useState(0);
  // Resolved once rather than per render: whether Vision is linked cannot
  // change while the app is running. See `canReadTextOnDevice`.
  const canPhotograph = useMemo(() => canReadTextOnDevice(), []);
  // Whether the barcode camera sheet is open, and what its last successful
  // scan found — cleared alongside the photo's own `label` on reopen, and by
  // whichever of the two runs next, so only the most recent source's note is
  // ever on screen.
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  // What the last move of the basis selector did to the typed figures. Cleared by
  // anything else that changes them, so it never describes figures that moved on.
  const [basisNote, setBasisNote] = useState<string | null>(null);
  // The basis that was picked and couldn't be converted to yet.
  const [pendingBasis, setPendingBasis] = useState<FoodNutrition['basis'] | null>(null);
  // The figures before the last conversion, so correcting the serving volume
  // converts them again from what they were rather than on top of themselves.
  const [origin, setOrigin] = useState<Pick<PanelForm, 'basis' | 'amounts'> | null>(null);
  const forgetConversion = () => { setBasisNote(null); setPendingBasis(null); setOrigin(null); };
  const [foodSearching, setFoodSearching] = useState(false);
  // The portion table of a food picked from the search, merged into the saved
  // panel; the form has no field for it. See the header note.
  const pickedPortions = useRef<FoodPortion[] | null>(null);
  const [servingOpen, setServingOpen] = useState(false);
  // Raw and cooked weights: whether the section is unfolded, and the two
  // weights of a batch the ratio can be worked out from (never stored).
  const [cookingOpen, setCookingOpen] = useState(false);
  const [batchRaw, setBatchRaw] = useState('');
  const [batchCooked, setBatchCooked] = useState('');
  // What unit Serving weight is being typed in, and the raw text in that unit
  // — kept apart from `form.servingGrams` (always grams) so typing "1" in oz
  // shows "1", not a round-tripped "1.00002". See `servingWeightToGrams`.
  const [weightUnit, setWeightUnit] = useState<ServingWeightUnit>('g');
  const [weightText, setWeightText] = useState(form.servingGrams);
  // The same pair for Package weight.
  const [packageUnit, setPackageUnit] = useState<ServingWeightUnit>('g');
  const [packageText, setPackageText] = useState(form.packageGrams);
  // Kept in step so a handler triggered from outside a keystroke (a photo
  // read, a barcode fetch, a column switch) can read the form as it stands
  // right now without being recreated on every render to stay fresh.
  const formRef = useRef(form);
  useEffect(() => { formRef.current = form; }, [form]);
  // Which opening a photo read belongs to. Reading a label takes a moment,
  // and a person can close the sheet (or the host can open it on another
  // food) while it's being read; the figures then landed in the form of
  // whatever the sheet was showing by the time they arrived. A change of food
  // starts a new opening too.
  const openings = useSheetOpening(visible, foodName);

  useEffect(() => {
    if (!visible) return;
    const opened = panelFormFrom(nutrition);
    setForm(opened);
    baseline.current = opened;
    setBad([]);
    setPhotoError(null);
    setLabel(null);
    setColumn(0);
    setReading(false);
    setScanning(false);
    setScanNote(null);
    forgetConversion();
    setFoodSearching(false);
    pickedPortions.current = null;
    setServingOpen(false);
    setCookingOpen(false);
    setBatchRaw('');
    setBatchCooked('');
    setWeightUnit('g');
    setWeightText(opened.servingGrams);
    setPackageUnit('g');
    setPackageText(opened.packageGrams);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const handlePhoto = useCallback(async (source: 'camera' | 'library') => {
    const opening = openings.begin();
    const stillHere = () => openings.isCurrent(opening);
    // Started from the action menu, which is still leaving; the system
    // picker can't present until it has.
    await afterMenuDismissed();
    const picked = await pickRecipePhoto(source);
    if (!stillHere()) return;
    if (picked.status === 'canceled') return;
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
    await readPhoto(picked.photo, stillHere);
  }, []);

  /**
   * Reads a photo already in hand into the form: on-device first, then Claude
   * where a key is set. Shared by a photo picked here and one handed in as
   * `initialPhoto`, so both read the same way and report the same failures.
   * `stillHere` is the caller's own check that the sheet hasn't moved on.
   */
  const readPhoto = useCallback(async (photo: RecipePhoto, stillHere: () => boolean) => {
    setReading(true);
    setPhotoError(null);
    try {
      // The full-resolution copy, not the downscaled one: Vision reads a local
      // file for free and a nutrition panel is set in small type, so the long
      // edge cut lands hardest on exactly the rows worth reading. Same call
      // `receiptOcr`'s path makes, for the same reason.
      let read = await readLabelPhoto(photo.sourceUri);
      if (!stillHere()) return;
      let aiFailure: string | null = null;
      // Vision transcribes for free and gets most panels; a curved tub, a
      // steep angle, or glare it couldn't see past gets a second try from
      // Claude, using the same downscaled copy already encoded for it. Only
      // attempted when there's actually a key to spend — see the doc comment
      // on `nutritionLabelPhotoAiAvailable`.
      if (!read && nutritionLabelPhotoAiAvailable()) {
        try {
          read = await readLabelPhotoWithAi(photo);
        } catch (e) {
          aiFailure = describeAIError(e);
        }
        if (!stillHere()) return;
      }
      if (!read) {
        haptics.warning();
        setLabel(null);
        setPhotoError(aiFailure
          ? `Claude couldn’t read that photo either: ${aiFailure}`
          : "Couldn’t read a nutrition panel in that photo. Try again with the whole panel in frame and more light, or type the figures in below.");
        return;
      }
      haptics.success();
      setLabel(read);
      setColumn(0);
      const next = applyLabelReading(formRef.current, read, 0);
      setForm(next);
      forgetConversion();
      // A fresh read is grams, same as every source here — see the field's own
      // reset in the `visible` effect for why this always lands back on 'g'.
      setWeightUnit('g');
      setWeightText(next.servingGrams);
      // Filling a field can only fix one that wouldn't read, never break one,
      // so anything flagged from an earlier save attempt is re-judged on the
      // next rather than left marked red under a figure that is now fine.
      setBad([]);
      // A fresh photo read is the source on screen now; a scan note from
      // earlier in this session would otherwise sit stale beside it.
      setScanNote(null);
    } finally {
      // The reopen's own reset already lowered it for a read left behind, and
      // the new opening may have a read of its own under way.
      if (stillHere()) setReading(false);
    }
  }, []);

  // After the modal's own presentation has finished: an image picker raised
  // while it is still animating in is presented from the wrong controller.
  useEffect(() => {
    if (!visible || !openCamera || !canPhotograph) return;
    const timer = setTimeout(() => { void handlePhoto('camera'); }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // A photo the food log's camera already took: nothing to present, so it is
  // read at once. After the reset and `openings` effects above, which run
  // first in the same commit.
  useEffect(() => {
    if (!visible || !initialPhoto) return;
    const opening = openings.begin();
    void readPhoto(initialPhoto, () => openings.isCurrent(opening));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /**
   * Moving to another of the panel's columns.
   *
   * The figures follow immediately rather than on a confirm, because seeing
   * them change is how a person tells which column they wanted — the two
   * differ by whatever the serving weighs, which is obvious side by side and
   * invisible in a menu of headings.
   */
  const pickColumn = useCallback((index: number) => {
    if (!label) return;
    haptics.tap();
    setColumn(index);
    const next = applyLabelReading(formRef.current, label, index);
    setForm(next);
    forgetConversion();
    setWeightUnit('g');
    setWeightText(next.servingGrams);
    setBad([]);
  }, [label]);

  const startPhoto = useCallback(() => {
    actionMenu.open({
      title: 'Read the label',
      message: 'Photograph the nutrition panel to fill in the fields below.',
      actions: [
        { key: 'camera', label: 'Take a photo', icon: 'camera-outline', onPress: () => { void handlePhoto('camera'); } },
        { key: 'library', label: 'Choose a photo', icon: 'images-outline', onPress: () => { void handlePhoto('library'); } },
      ],
    });
  }, [handlePhoto]);

  /**
   * A barcode's own figures, laid over the form the same way a photo's are.
   *
   * The sheet closes itself the moment it finds something (see
   * `NutritionBarcodeScanSheet`), so by the time this runs there is exactly
   * one panel to apply — no column picker, since a fetched record states one
   * basis rather than a photographed panel's several.
   */
  const handleBarcodeFound = useCallback((found: FoodNutrition, sourceName: string, packSize: string | null) => {
    haptics.success();
    let next = applyFoodNutrition(formRef.current, found);
    // A plain mass pack size fills Package weight; a volume or a count leaves
    // what was typed, since there is no mass to put there.
    const packGrams = packSizeGrams(packSize);
    if (packGrams !== null) {
      next = { ...next, packageGrams: String(packGrams) };
      setPackageUnit('g');
      setPackageText(String(packGrams));
    }
    const asServing = preferPerServing(next);
    next = asServing.form;
    setForm(next);
    forgetConversion();
    setBasisNote(asServing.note);
    setWeightUnit('g');
    setWeightText(next.servingGrams);
    setBad([]);
    // The barcode's figures are on screen now; a photo column picker or note
    // from earlier in this session would otherwise sit stale beside them.
    setLabel(null);
    setPhotoError(null);
    const count = foodNutritionFieldCount(found);
    setScanNote(
      `Filled in ${count} ${count === 1 ? 'figure' : 'figures'} from the barcode for `
      + `“${sourceName}”. Double-check them against the label before saving.`
      + (packGrams !== null ? ' The package weight was filled in too.' : ''),
    );
  }, []);

  /**
   * A database food's figures, laid over the form the way a barcode's are.
   * Closing is the search sheet's own doing once a food is picked.
   */
  const handleFoodPicked = useCallback((found: FoodNutrition, description: string) => {
    const asServing = preferPerServing(applyFoodNutrition(formRef.current, found));
    const next = asServing.form;
    setForm(next);
    forgetConversion();
    setBasisNote(asServing.note);
    setWeightUnit('g');
    setWeightText(next.servingGrams);
    setBad([]);
    setLabel(null);
    setPhotoError(null);
    pickedPortions.current = found.portions;
    const count = foodNutritionFieldCount(found);
    setScanNote(
      `Filled in ${count} ${count === 1 ? 'figure' : 'figures'} from the food database for `
      + `“${description}”. Check that it is the food you mean before saving.`,
    );
  }, []);

  const setAmount = (key: NutrientKey, text: string) => {
    setForm(f => ({ ...f, amounts: { ...f.amounts, [key]: text } }));
    forgetConversion();
    setBad(b => (b.includes(key) ? b.filter(k => k !== key) : b));
  };

  const setWeightAmount = (text: string) => {
    setWeightText(text);
    setForm(f => ({ ...f, servingGrams: servingWeightToGrams(text, weightUnit) }));
    setBad(b => b.filter(k => k !== 'servingGrams'));
  };

  const changeWeightUnit = (unit: ServingWeightUnit) => {
    if (unit === weightUnit) return;
    // Both directions go through grams, so this needs no separate table: it's
    // the same read `setWeightAmount` already does for whatever's on screen,
    // shown back in the other unit.
    const grams = servingWeightToGrams(weightText, weightUnit);
    setWeightUnit(unit);
    setWeightText(gramsToServingWeight(grams, unit));
  };

  const setCookedPerRaw = (text: string) => {
    setForm(f => ({ ...f, cookedPerRaw: text }));
    setBad(b => b.filter(k => k !== 'cookedPerRaw'));
  };

  // A weighed batch writes the ratio as it is typed, so the field above is
  // always the one thing Save reads.
  const setBatch = (raw: string, cooked: string) => {
    setBatchRaw(raw);
    setBatchCooked(cooked);
    const rawGrams = readPanelNumber(raw);
    const cookedGrams = readPanelNumber(cooked);
    if (typeof rawGrams !== 'number' || typeof cookedGrams !== 'number') return;
    const ratio = ratioFromBatch(rawGrams, cookedGrams);
    if (ratio !== null) setCookedPerRaw(String(ratio));
  };

  const setPackageAmount = (text: string) => {
    setPackageText(text);
    setForm(f => ({ ...f, packageGrams: servingWeightToGrams(text, packageUnit) }));
    setBad(b => b.filter(k => k !== 'packageGrams'));
  };

  const changePackageUnit = (unit: ServingWeightUnit) => {
    if (unit === packageUnit) return;
    const grams = servingWeightToGrams(packageText, packageUnit);
    setPackageUnit(unit);
    setPackageText(gramsToServingWeight(grams, unit));
  };

  const moveBasis = (from: PanelForm, basis: FoodNutrition['basis']) => {
    const switched = switchPanelBasis(from, basis);
    setForm(switched.form);
    setBasisNote(switched.note);
    setPendingBasis(switched.needs ? basis : null);
    setOrigin(switched.converted ? { basis: from.basis, amounts: from.amounts } : null);
  };

  const setServingMl = (text: string) => {
    setBad(b => b.filter(k => k !== 'servingMl'));
    const next = { ...formRef.current, servingMl: text };
    if (!origin) { setForm(next); return; }
    const again = switchPanelBasis({ ...next, ...origin }, next.basis);
    setForm(again.converted ? again.form : next);
    if (again.converted) setBasisNote(again.note);
  };

  // The serving size a conversion asks for, beside the selector that needs it.
  const byVolume = [form.basis, pendingBasis, origin?.basis].includes('per100ml');
  const needsWeight = pendingBasis !== null && !byVolume;
  // What the field shows before anyone types: the serving text's volume, else
  // the weight standing in for it (1 g as 1 ml).
  const servingMlShown = form.servingMl
    ?? String(statedServingMl(form) ?? (typeof readPanelNumber(form.servingGrams) === 'number' ? readPanelNumber(form.servingGrams) : ''));

  // What the scan will offer for the whole package, shown while it is being typed
  // so a mistyped unit (227 oz for 227 g) shows up as an absurd count at once.
  // Withheld for a per-100ml panel: a mass package has no serving count there.
  const packageGramsRead = readPanelNumber(form.packageGrams);
  const servingGramsRead = readPanelNumber(form.servingGrams);
  const servingsPerPack = form.basis !== 'per100ml'
    && typeof packageGramsRead === 'number' && typeof servingGramsRead === 'number'
    ? servingsIn(packageGramsRead, servingGramsRead)
    : null;

  // Folded only while nothing in it is set and the figures don't depend on it.
  const servingFolded = form.basis !== 'perServing'
    && !servingOpen
    && form.servingText.trim() === ''
    && weightText.trim() === ''
    && packageText.trim() === ''
    && !bad.includes('servingGrams')
    && !bad.includes('packageGrams');

  const basisCaption =
    form.basis === 'perServing'
      ? `Copy the “Amount per serving” numbers${form.servingText.trim() ? ` (for ${form.servingText.trim()})` : ''}.`
      : form.basis === 'per100g'
        ? 'Copy the “per 100 g” numbers.'
        : 'Copy the “per 100 ml” numbers.';

  const handleSave = () => {
    const invalid = invalidPanelFields(form);
    if (invalid.length > 0) {
      haptics.error();
      setBad(invalid);
      return;
    }
    const typed = buildPanelNutrition(form, nutrition);
    const built = typed && pickedPortions.current ? { ...typed, portions: pickedPortions.current } : typed;
    const warnings = built ? panelWarnings(built) : [];
    const commit = () => {
      haptics.success();
      Keyboard.dismiss();
      onSave(built);
      onClose();
    };
    if (warnings.length === 0) { commit(); return; }
    haptics.warning();
    setBad(warnings.map(w => w.key));
    Alert.alert(
      'Check these figures',
      `${warnings.map(w => w.message).join('\n\n')}\n\nCheck them against the label.`,
      [
        { text: 'Edit', style: 'cancel' },
        { text: 'Save anyway', onPress: commit },
      ],
    );
  };

  /**
   * What to call each column in the picker.
   *
   * Its own heading where the panel printed one, and its position where it did
   * not — "First column" says something true and checkable about where the
   * figures came from, where a guessed "Per 100g" would not.
   */
  const columnOptions = useMemo(
    () => (label?.columns ?? []).map((col, index) => ({
      value: String(index),
      label: col.basis ? NUTRITION_BASIS_LABEL[col.basis] : COLUMN_ORDINAL[index] ?? `Column ${index + 1}`,
    })),
    [label],
  );

  const handleCancel = () => {
    const changed = panelFormChanges(form, baseline.current);
    if (!changed) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); }, { changed });
  };

  return (
    <SheetModal name="Nutrition panel" visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title={foodName}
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
              Copy the numbers off the package label. Skip anything the label doesn’t
              list, and only type 0 where the label says 0.
            </Text>
            {!!scopeNote && <Text style={styles.scopeNote}>{scopeNote}</Text>}

            <View style={styles.photoRow}>
              <InlineAction
                label="Search foods"
                icon="search-outline"
                onPress={() => { haptics.tap(); setFoodSearching(true); }}
              />
              {canPhotograph && (
                <InlineAction
                  label={reading ? 'Reading the label…' : 'Read from a photo'}
                  icon="camera-outline"
                  variant="neutral"
                  onPress={startPhoto}
                  busy={reading}
                />
              )}
              <InlineAction
                label="Scan a barcode"
                icon="barcode-outline"
                variant="neutral"
                onPress={() => { haptics.tap(); setScanning(true); }}
              />
            </View>
            {!!photoError && <Text style={styles.photoError}>{photoError}</Text>}
            {!!scanNote && (
              <View style={styles.photoRead}>
                <Text style={styles.photoNote}>{scanNote}</Text>
              </View>
            )}

            {!!label && (
              <View style={styles.photoRead}>
                {columnOptions.length > 1 ? (
                  <>
                    <SegmentedControl
                      label="Take the figures from"
                      options={columnOptions}
                      value={String(column)}
                      onChange={value => pickColumn(Number(value))}
                      surface="page"
                    />
                    <Text style={styles.photoNote}>
                      This label has more than one column, each for a different portion.
                      Pick the one you want, then check a figure against the
                      label before saving.
                    </Text>
                  </>
                ) : (
                  <Text style={styles.photoNote}>
                    {`Filled in ${labelColumnFieldCount(label.columns[0])} ${
                      labelColumnFieldCount(label.columns[0]) === 1 ? 'figure' : 'figures'
                    }. Double-check them against the label before saving.`}
                  </Text>
                )}
              </View>
            )}

            <Text style={styles.groupLabel}>Serving</Text>
            {servingFolded ? (
              <TouchableOpacity
                style={styles.servingRow}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setServingOpen(true); }}
                accessibilityRole="button"
                accessibilityState={{ expanded: false }}
                accessibilityLabel="Serving and package weight, not set"
              >
                <Text style={styles.servingRowLabel}>Serving and package weight</Text>
                <Text style={styles.servingRowValue}>Not set</Text>
                <RotatingChevron open={false} size={14} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : (
            <View style={styles.card}>
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Serving size</Text>
                <TextField
                  style={styles.textInput}
                  value={form.servingText}
                  onChangeText={t => setForm(f => ({ ...f, servingText: t }))}
                  placeholder="e.g. 3 Tbsp"
                  placeholderTextColor={colors.textTertiary}
                  accessibilityLabel="Serving size as printed"
                />
                <HelpText style={styles.hint}>For example 3 Tbsp, 1 cup or 2 cookies. Put the weight in the next field.</HelpText>
              </View>

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Serving weight</Text>
                <View style={styles.numberRow}>
                  <TextField
                    style={[styles.numberInput, bad.includes('servingGrams') && styles.inputBad]}
                    value={weightText}
                    onChangeText={setWeightAmount}
                    placeholder={weightUnit === 'g' ? 'e.g. 30' : 'e.g. 1'}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                    accessibilityLabel={`Serving weight in ${weightUnit === 'g' ? 'grams' : 'ounces'}`}
                    selectTextOnFocus
                  />
                  <View style={styles.weightUnitToggle}>
                    <SegmentedControl
                      label="Serving weight unit"
                      options={WEIGHT_UNIT_OPTIONS}
                      value={weightUnit}
                      onChange={changeWeightUnit}
                      surface="card"
                    />
                  </View>
                </View>
                <HelpText style={styles.hint}>
                  What one serving weighs, if the label says. Leave it blank if the label
                  gives only a volume. Ounces are saved as grams.
                </HelpText>
              </View>

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Package weight</Text>
                <View style={styles.numberRow}>
                  <TextField
                    style={[styles.numberInput, bad.includes('packageGrams') && styles.inputBad]}
                    value={packageText}
                    onChangeText={setPackageAmount}
                    placeholder={packageUnit === 'g' ? 'e.g. 227' : 'e.g. 8'}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                    accessibilityLabel={`Package weight in ${packageUnit === 'g' ? 'grams' : 'ounces'}`}
                    selectTextOnFocus
                  />
                  <View style={styles.weightUnitToggle}>
                    <SegmentedControl
                      label="Package weight unit"
                      options={WEIGHT_UNIT_OPTIONS}
                      value={packageUnit}
                      onChange={changePackageUnit}
                      surface="card"
                    />
                  </View>
                </View>
                <HelpText style={styles.hint}>
                  What the whole package weighs, if the label says. Lets you log all of
                  it in one tap. Leave it blank if the label gives only a volume.
                </HelpText>
                {servingsPerPack !== null && (
                  <Text style={styles.derived}>{`About ${servingsPerPack} servings per package`}</Text>
                )}
              </View>
            </View>
            )}

            {form.basis !== 'per100ml' && (
              <>
                <Text style={styles.groupLabel}>Raw and cooked</Text>
                {form.cookedPerRaw.trim() === '' && !cookingOpen ? (
                  <TouchableOpacity
                    style={styles.servingRow}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); setCookingOpen(true); }}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: false }}
                    accessibilityLabel="Raw and cooked weights, not set"
                  >
                    <Text style={styles.servingRowLabel}>Raw and cooked weights</Text>
                    <Text style={styles.servingRowValue}>Not set</Text>
                    <RotatingChevron open={false} size={14} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : (
                  <View style={styles.card}>
                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>These numbers are for</Text>
                      <SegmentedControl
                        label="These numbers are for"
                        options={COOKED_STATE_OPTIONS}
                        value={form.cookedState}
                        onChange={cookedState => setForm(f => ({ ...f, cookedState }))}
                        surface="card"
                      />
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>Cooked weight per 1 g raw</Text>
                      <TextField
                        style={[styles.textInput, bad.includes('cookedPerRaw') && styles.inputBad]}
                        value={form.cookedPerRaw}
                        onChangeText={setCookedPerRaw}
                        placeholder="e.g. 2.8"
                        placeholderTextColor={colors.textTertiary}
                        keyboardType="decimal-pad"
                        inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                        accessibilityLabel="Cooked grams per raw gram"
                        selectTextOnFocus
                      />
                      <HelpText style={styles.hint}>
                        For example, white rice is about 2.8. Lets you enter an amount as
                        raw or cooked. Leave it blank to log in the state the numbers are for.
                      </HelpText>
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.fieldLabel}>Or weigh a batch</Text>
                      <View style={styles.numberRow}>
                        <View style={styles.flex}>
                          <TextField
                            style={styles.textInput}
                            value={batchRaw}
                            onChangeText={t => setBatch(t, batchCooked)}
                            placeholder="e.g. 200"
                            placeholderTextColor={colors.textTertiary}
                            keyboardType="decimal-pad"
                            inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                            accessibilityLabel="Raw weight in grams"
                          />
                          <Text style={styles.hint}>Raw (g)</Text>
                        </View>
                        <View style={styles.flex}>
                          <TextField
                            style={styles.textInput}
                            value={batchCooked}
                            onChangeText={t => setBatch(batchRaw, t)}
                            placeholder="e.g. 560"
                            placeholderTextColor={colors.textTertiary}
                            keyboardType="decimal-pad"
                            inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                            accessibilityLabel="Cooked weight in grams"
                          />
                          <Text style={styles.hint}>Cooked (g)</Text>
                        </View>
                      </View>
                      <HelpText style={styles.hint}>
                        Weigh it before cooking and again after. The ratio is worked out for you.
                      </HelpText>
                    </View>
                  </View>
                )}
              </>
            )}

            <Text style={styles.groupLabel}>Nutrients</Text>
            <View style={[styles.card, styles.basisCard]}>
              <SegmentedControl
                label="The numbers on the label are"
                options={BASIS_OPTIONS}
                value={form.basis}
                onChange={basis => moveBasis(formRef.current, basis)}
                surface="card"
              />
              <HelpText style={styles.hint}>{basisCaption}</HelpText>
              {(byVolume || bad.includes('servingMl')) && (
                <View style={styles.basisRow}>
                  <Text style={styles.basisRowLabel}>Serving volume</Text>
                  <TextField
                    style={[styles.basisInput, bad.includes('servingMl') && styles.inputBad]}
                    value={servingMlShown}
                    onChangeText={setServingMl}
                    placeholder="e.g. 240"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                    accessibilityLabel="Serving volume in milliliters"
                    selectTextOnFocus
                  />
                  <Text style={styles.unit}>ml</Text>
                </View>
              )}
              {needsWeight && (
                <View style={styles.basisRow}>
                  <Text style={styles.basisRowLabel}>Serving weight</Text>
                  <TextField
                    style={[styles.basisInput, bad.includes('servingGrams') && styles.inputBad]}
                    value={weightText}
                    onChangeText={setWeightAmount}
                    placeholder={weightUnit === 'g' ? 'e.g. 30' : 'e.g. 1'}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                    accessibilityLabel={`Serving weight in ${weightUnit === 'g' ? 'grams' : 'ounces'}`}
                    selectTextOnFocus
                  />
                  <Text style={styles.unit}>{weightUnit}</Text>
                </View>
              )}
              {basisNote !== null && <Text style={styles.basisNote}>{basisNote}</Text>}
              {pendingBasis !== null && (
                <View style={styles.basisActions}>
                  <InlineAction
                    label={`The numbers are already ${NUTRITION_BASIS_LABEL[pendingBasis]}`}
                    variant="neutral"
                    onPress={() => {
                      haptics.tap();
                      setForm(relabelPanelBasis(formRef.current, pendingBasis));
                      forgetConversion();
                    }}
                  />
                  <InlineAction label="Convert" onPress={() => { haptics.tap(); moveBasis(formRef.current, pendingBasis); }} />
                </View>
              )}
            </View>
            <NutrientFieldsCard amounts={form.amounts} bad={bad} onChange={setAmount} />

            {bad.length > 0 && (
              <Text style={styles.error}>
                {bad.length === 1 ? 'One field' : `${bad.length} fields`} couldn’t be read as a
                number. Fix or clear {bad.length === 1 ? 'it' : 'them'} before
                saving.
              </Text>
            )}
          </ScrollView>
        </View>
        <NumberPadAccessory />
      </View>
      <NutritionBarcodeScanSheet
        visible={scanning}
        onClose={() => setScanning(false)}
        onFound={handleBarcodeFound}
      />
      <NutritionSearchSheet
        visible={foodSearching}
        itemName={foodName}
        onClose={() => setFoodSearching(false)}
        onPick={handleFoodPicked}
      />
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
    scopeNote: { color: colors.text, fontSize: font.sm, lineHeight: 18, marginBottom: spacing.sm },
    // Margin on both sides it needs: the group label below has no top margin of
    // its own, per the spacing note in CLAUDE.md. Wraps rather than a fixed
    // row now that a second action sits beside the first — same treatment
    // `GroceryItemSheet`'s own nutrition action row uses.
    photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
    photoRead: { gap: spacing.sm, marginBottom: spacing.sm },
    photoNote: { color: colors.textSecondary, fontSize: font.xs, lineHeight: 16 },
    photoError: {
      color: colors.redText,
      fontSize: font.xs,
      lineHeight: 16,
      marginBottom: spacing.sm,
    },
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
    field: { gap: spacing.xs },
    fieldLabel: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    numberRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    textInput: {
      color: colors.text,
      fontSize: font.md,
      backgroundColor: colors.bg,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderWidth: border.thin,
      borderColor: colors.separator,
    },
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
    unit: { color: colors.textSecondary, fontSize: font.sm, minWidth: 26 },
    // Fixed rather than flexible: two two-letter segments never need more than
    // this, and letting the track stretch would pull it away from the field
    // it belongs to.
    weightUnitToggle: { width: 104 },
    basisCard: { gap: spacing.sm },
    servingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.smd,
      minHeight: 44,
    },
    servingRowLabel: { flex: 1, color: colors.text, fontSize: font.md },
    servingRowValue: { color: colors.textSecondary, fontSize: font.sm },
    hint: { color: colors.textSecondary, fontSize: font.xs, lineHeight: 16 },
    basisNote: { color: colors.text, fontSize: font.xs, lineHeight: 16 },
    basisRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    basisRowLabel: { flex: 1, color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
    basisInput: {
      width: 104,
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
    basisActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
    derived: { color: colors.text, fontSize: font.xs, lineHeight: 16, fontWeight: fontWeight.semibold },
    error: { color: colors.redText, fontSize: font.sm, lineHeight: 18, marginTop: spacing.md },
  });
}
