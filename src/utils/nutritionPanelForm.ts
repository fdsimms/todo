import { changedList } from './editorChangeSummary';
import type { FoodNutrition, NovaGroup, NutrientKey } from '../types';
import type { LabelColumn, LabelReading } from './labelOcr';
import { NUTRIENT_KEYS } from '../types';
import { unitFactor } from './unitConvert';
import { readCooking } from './cookedState';
import { servingMillilitres } from './scanPortion';

/**
 * Turning a printed label into a stored panel, and back into a form to edit.
 *
 * **The fallback that makes the rest of the feature safe to ship.** Barcode
 * lookup and FoodData Central between them miss a real share of what people
 * eat: store brands in neither database, anything from a deli counter or a
 * bakery, food from another country, every packet whose barcode scans to
 * nothing. Without a typed path those foods are permanently un-loggable, and
 * a food logger with holes in it is one people stop using.
 *
 * **Everything here is strings, because a form is.** The sheet holds text and
 * this is the only place text becomes numbers, so the absent-is-not-zero rule
 * has one gate rather than ten. That rule is the whole reason this module is
 * separate and tested: a blank field and a typed `0` are different statements
 * about the food, and collapsing them is the single easiest way for the
 * feature to be quietly wrong.
 *
 * **A field this can't read refuses the save rather than being dropped.** The
 * alternative — silently ignoring "abt 12" — stores a panel the person
 * believes has twelve grams of fat in it and doesn't. Same posture as
 * `foodNutrition.ts`: refuse rather than approximate, because these figures
 * are bound for a health record.
 */

/** One text field's worth of the form: what the person typed, verbatim. */
export interface PanelForm {
  basis: FoodNutrition['basis'];
  /** The serving as printed — "2 cookies (30g)". Rendered back; a volume in it ("12 fl oz (355 mL)") is read once, on save, into `servingMl`. */
  servingText: string;
  /** What that serving weighs. Blank is ordinary; a product sold by volume has none. */
  servingGrams: string;
  /** What the whole package weighs. Blank is ordinary, and a pack sold by volume has none. */
  packageGrams: string;
  amounts: Record<NutrientKey, string>;
  /**
   * The NOVA processing group as '1' to '4', or '' for none. Blank is ordinary
   * and means unclassified, never group 1.
   */
  novaGroup: NovaGroupText;
  /** Which state the figures describe, when a ratio is set. Meaningless while `cookedPerRaw` is blank. */
  cookedState: 'raw' | 'cooked';
  /** Cooked grams per raw gram, as typed. Blank is ordinary and means the food has no ratio. */
  cookedPerRaw: string;
}

export type NovaGroupText = '' | '1' | '2' | '3' | '4';

/** The form's group as the stored number, or null for blank. */
export function novaGroupFromText(text: NovaGroupText): NovaGroup | null {
  return text === '' ? null : (Number(text) as NovaGroup);
}

/** The stored group as the form's text. */
export function novaGroupToText(group: NovaGroup | null | undefined): NovaGroupText {
  return group ? (String(group) as NovaGroupText) : '';
}

/** Which field a read failed on — the nutrient's own key, or the serving weight. */
export type PanelFieldKey = NutrientKey | 'servingGrams' | 'packageGrams' | 'cookedPerRaw';

/**
 * Every text field, blank. Used for a food with no record and as the reset.
 * The basis starts at `perServing`, the US label's one column, and a read photo
 * or barcode overrides it with what the source states.
 */
export function emptyPanelForm(): PanelForm {
  const amounts = {} as Record<NutrientKey, string>;
  for (const key of NUTRIENT_KEYS) amounts[key] = '';
  return { basis: 'perServing', servingText: '', servingGrams: '', packageGrams: '', amounts, novaGroup: '', cookedState: 'raw', cookedPerRaw: '' };
}

/**
 * The form for editing an existing panel, or a blank one for null.
 *
 * **An absent figure comes back as a blank field, never as "0".** Round-trips
 * through this and `buildPanelNutrition` therefore preserve the distinction the
 * record is shaped around: what the label didn't say stays unsaid.
 */
export function panelFormFrom(nutrition: FoodNutrition | null): PanelForm {
  const form = emptyPanelForm();
  if (!nutrition) return form;
  form.basis = nutrition.basis;
  form.servingText = nutrition.servingText ?? '';
  form.servingGrams = nutrition.servingGrams === null ? '' : String(nutrition.servingGrams);
  form.packageGrams = nutrition.packageGrams ? String(nutrition.packageGrams) : '';
  form.novaGroup = novaGroupToText(nutrition.novaGroup);
  if (nutrition.cooking) {
    form.cookedState = nutrition.cooking.panelState;
    form.cookedPerRaw = String(nutrition.cooking.cookedPerRaw);
  }
  for (const key of NUTRIENT_KEYS) {
    const amount = nutrition.amounts[key];
    if (amount !== undefined) form.amounts[key] = String(amount);
  }
  return form;
}

/** A form after the basis selector moved, and what to tell the person about the figures. */
export interface BasisSwitch {
  form: PanelForm;
  /** Said under the selector. Null when nothing was typed yet, so there was nothing to say. */
  note: string | null;
  /** Whether the figures were rewritten for the new basis. */
  converted: boolean;
}

/** Four decimals keeps 83.3333 and still brings 99.99996 back to 100, so a round trip doesn't drift. */
function convertedFigure(value: number, factor: number): string {
  return String(Number((value * factor).toFixed(4)));
}

/**
 * The form after the basis selector moved to `to`.
 *
 * **Typed figures are converted when the serving's size says how, and left alone
 * with a reason when it doesn't.** The selector reads as a unit switch, so a
 * switch that left 83.3333 standing under a new heading read as a bug. Per
 * serving to or from per 100 g needs the serving's weight; per serving to or
 * from per 100 ml needs its volume (`servingMillilitres`). **Grams and
 * milliliters are never converted into each other**, since that needs a density
 * this app does not have (`FoodNutrition.basis`). Every refusal still changes
 * the basis, because the person picked it, and says why the figures stayed.
 *
 * Blank figures stay blank (an unknown is not a zero), and one unreadable figure
 * refuses the whole conversion rather than converting some and not others.
 */
export function switchPanelBasis(form: PanelForm, to: FoodNutrition['basis']): BasisSwitch {
  if (to === form.basis) return { form, note: null, converted: false };
  const moved: PanelForm = { ...form, basis: to };
  const typed = NUTRIENT_KEYS.filter(key => form.amounts[key].trim() !== '');
  if (typed.length === 0) return { form: moved, note: null, converted: false };
  const kept = (why: string): BasisSwitch => ({ form: moved, note: `Figures not changed. ${why}`, converted: false });

  const pair = new Set([form.basis, to]);
  if (pair.has('per100g') && pair.has('per100ml')) return kept('Grams and milliliters can’t be converted into each other.');
  const byVolume = pair.has('per100ml');

  let size: number | null;
  if (byVolume) {
    size = servingMillilitres(form.servingText);
    if (size === null || size <= 0) return kept('Include the volume in the serving size (e.g. 1 cup (240 ml)) to convert them.');
  } else {
    const grams = readPanelNumber(form.servingGrams);
    if (typeof grams !== 'number' || grams <= 0) return kept('Enter the serving weight to convert them.');
    size = grams;
  }

  const values = typed.map(key => readPanelNumber(form.amounts[key]));
  if (values.some(value => typeof value !== 'number')) return kept('One of the figures isn’t a number.');

  const factor = to === 'perServing' ? size / 100 : 100 / size;
  const amounts = { ...form.amounts };
  typed.forEach((key, i) => { amounts[key] = convertedFigure(values[i] as number, factor); });
  return {
    form: { ...moved, amounts },
    note: `Converted using the ${Number(size.toFixed(2))} ${byVolume ? 'ml' : 'g'} serving.`,
    converted: true,
  };
}

/**
 * A form a scan or search just filled, shown per serving when that can be done
 * exactly, since that is the column a US label prints.
 *
 * **Only when the figures really convert.** `switchPanelBasis` also moves the
 * basis when it can't convert, because there the person picked it; here nobody
 * did, so a source with no serving weight is left per 100 g rather than
 * relabeled. Nothing stored changes: the saved record is whichever basis the
 * form ends on, with figures that match it.
 */
export function preferPerServing(form: PanelForm): BasisSwitch {
  if (form.basis === 'perServing') return { form, note: null, converted: false };
  const switched = switchPanelBasis(form, 'perServing');
  return switched.converted ? switched : { form, note: null, converted: false };
}

/**
 * A typed figure, or what went wrong with it.
 *
 * Blank is `null` and means unknown. A decimal comma is accepted, since a
 * label printed in one is a label somebody will type in one, and no locale
 * writes a thousands separator on a nutrition panel. Anything else that isn't
 * a finite non-negative number is `'invalid'` — including a bare minus sign
 * and "12g", because guessing which half of "12g" was meant is exactly the
 * approximation this feature refuses to make.
 */
export function readPanelNumber(text: string): number | null | 'invalid' {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return null;
  if (!/^\d*\.?\d+$/.test(trimmed)) return 'invalid';
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : 'invalid';
}

/**
 * The fields that can't be read, in label order, so a sheet can mark them.
 *
 * A serving weight of zero counts as unreadable rather than as a stated zero,
 * matching `readServingGrams`: a serving that weighs nothing scales nothing.
 * A nutrient zero is a real statement and passes.
 */
export function invalidPanelFields(form: PanelForm): PanelFieldKey[] {
  const bad: PanelFieldKey[] = [];
  const grams = readPanelNumber(form.servingGrams);
  if (grams === 'invalid' || grams === 0) bad.push('servingGrams');
  const pack = readPanelNumber(form.packageGrams);
  if (pack === 'invalid' || pack === 0) bad.push('packageGrams');
  for (const key of NUTRIENT_KEYS) {
    if (readPanelNumber(form.amounts[key]) === 'invalid') bad.push(key);
  }
  // A ratio outside what a food can do is a slipped decimal, not a statement.
  const ratio = readPanelNumber(form.cookedPerRaw);
  if (ratio === 'invalid' || (typeof ratio === 'number' && !readCooking({ panelState: 'raw', cookedPerRaw: ratio }))) {
    bad.push('cookedPerRaw');
  }
  return bad;
}

/** The two units a serving weight can be typed in. `PanelForm.servingGrams` and
 * `FoodNutrition.servingGrams` only ever hold grams; this is a display/entry
 * convenience over that one field, never a second field. */
export type ServingWeightUnit = 'g' | 'oz';

const GRAMS_PER_OUNCE = unitFactor('oz', 'g') ?? 28.349523125;

/**
 * A serving weight typed in `unit`, converted to the grams `PanelForm.servingGrams`
 * always holds — so a label printed in ounces ("Serving Size 1 oz (28g)", or one
 * with no metric figure at all) doesn't need that multiplication done by hand
 * before it can be typed in.
 *
 * Blank and unreadable text pass straight through unchanged. An unparseable
 * figure is exactly as unparseable whichever unit was on screen when it was
 * typed, so `invalidPanelFields` catches it either way without this having to
 * know which unit produced it.
 */
export function servingWeightToGrams(text: string, unit: ServingWeightUnit): string {
  if (unit === 'g') return text;
  const value = readPanelNumber(text);
  if (typeof value !== 'number') return text;
  return String(Math.round(value * GRAMS_PER_OUNCE * 100) / 100);
}

/** The grams in `PanelForm.servingGrams`, shown in `unit` — the inverse of `servingWeightToGrams`. */
export function gramsToServingWeight(grams: string, unit: ServingWeightUnit): string {
  if (unit === 'g') return grams;
  const value = readPanelNumber(grams);
  if (typeof value !== 'number') return grams;
  return String(Math.round((value / GRAMS_PER_OUNCE) * 100) / 100);
}

/** What the form no longer says compared with what it opened saying, in words for the discard alert. */
export function panelFormChanges(form: PanelForm, baseline: PanelForm): string {
  return changedList([
    ['basis', form.basis !== baseline.basis],
    ['serving size', form.servingText.trim() !== baseline.servingText.trim()],
    ['serving weight', form.servingGrams.trim() !== baseline.servingGrams.trim()],
    ['package weight', form.packageGrams.trim() !== baseline.packageGrams.trim()],
    ['NOVA group', form.novaGroup !== baseline.novaGroup],
    ['cooked weight', form.cookedPerRaw.trim() !== baseline.cookedPerRaw.trim()
      || (form.cookedPerRaw.trim() !== '' && form.cookedState !== baseline.cookedState)],
    ['nutrients', NUTRIENT_KEYS.some(k => form.amounts[k].trim() !== baseline.amounts[k].trim())],
  ]);
}

/** Whether the form still says what it opened saying, for the unsaved-changes guard. */
export function panelFormDirty(form: PanelForm, baseline: PanelForm): boolean {
  return panelFormChanges(form, baseline) !== '';
}

/**
 * The panel a filled-in form describes, or null when it states nothing.
 *
 * **Null means clear it, not "save failed".** A person who empties every field
 * has said this food's figures are unknown, which is a record to remove rather
 * than one to keep with nothing in it — the same call `parseFoodNutrition`
 * makes when a stored blob has no readable figure. Callers check
 * `invalidPanelFields` first; a form with a bad field must not reach here,
 * since a figure this can't read is skipped and would leave silently.
 *
 * **`source` becomes `'manual'` even when editing a fetched panel**, and that
 * is the point of the edit path rather than a side effect. Once a person has
 * corrected a database's figure it is their number: keeping `'fdc'` on it would
 * let a later re-fetch overwrite the correction on the grounds that the record
 * came from there, and would tell every downstream reader a manufacturer
 * declared something nobody declared. `sourceId` goes with it, since the row it
 * named no longer states these figures.
 *
 * **`portions` survive.** They are the source's own gram weights for stated
 * portions, they are what lets a recipe line written as a cup become a weight,
 * and nothing in this form edits or contradicts them. Dropping them on an edit
 * would quietly cost a recipe its coverage for the sake of a corrected calorie
 * count.
 */
export function buildPanelNutrition(
  form: PanelForm,
  previous: FoodNutrition | null,
  now: Date = new Date(),
): FoodNutrition | null {
  const amounts: Partial<Record<NutrientKey, number>> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = readPanelNumber(form.amounts[key]);
    if (typeof value === 'number') amounts[key] = value;
  }
  if (Object.keys(amounts).length === 0) return null;

  const grams = readPanelNumber(form.servingGrams);
  const servingText = form.servingText.trim();
  const pack = readPanelNumber(form.packageGrams);
  // The volume the serving line states, so a drink with no weight can still be
  // logged by the serving. A volume the person typed or a photo read into the
  // serving line is honored here; a stored one is kept only while the line it
  // came from is unchanged (a barcode source can state a volume its serving
  // text doesn't repeat), so editing the line never leaves a stale volume.
  const ml = servingMillilitres(servingText)
    ?? (previous?.servingMl && previous.servingText?.trim() === servingText ? previous.servingMl : null);
  const ratio = readPanelNumber(form.cookedPerRaw);
  const cooking = typeof ratio === 'number' && form.basis !== 'per100ml'
    ? readCooking({ panelState: form.cookedState, cookedPerRaw: ratio })
    : null;
  return {
    basis: form.basis,
    servingGrams: typeof grams === 'number' && grams > 0 ? grams : null,
    ...(ml !== null ? { servingMl: ml } : {}),
    servingText: servingText || null,
    amounts,
    source: 'manual',
    sourceId: null,
    portions: previous?.portions ?? [],
    recordedAt: now.toISOString(),
    // Kept as the form says, so clearing it clears it. Typing over a fetched
    // panel does not drop a group the source stated: `panelFormFrom` seeded it.
    ...(novaGroupFromText(form.novaGroup) ? { novaGroup: novaGroupFromText(form.novaGroup)! } : {}),
    // Only when typed, so clearing it clears it. Neither a photo nor a barcode
    // states one, so it is always the person's own.
    ...(typeof pack === 'number' && pack > 0 ? { packageGrams: pack } : {}),
    // Only when a ratio is typed, so clearing the field clears the whole record.
    ...(cooking ? { cooking } : {}),
  };
}

/**
 * The form with one column of a photographed label laid over it.
 *
 * **It fills fields; it does not save anything.** `labelOcr.ts` reads a panel
 * off a photo and this is where that reading becomes text a person can see and
 * correct, sitting in the same boxes they would otherwise have typed into. The
 * Save that commits it is the one that was already there, which is the whole
 * safety argument for letting the read be best-effort at all: every figure is
 * on screen beside the packet it came from before any of it is a record.
 *
 * **A figure the read did not find leaves its field exactly as it was.** That
 * matters in both directions. A panel stating no fibre must not blank a fibre
 * figure the person typed from the packet a moment ago, and — the more
 * important half — it must not write a 0 there either, since a blank field is
 * "the label didn't say" and this feature's whole job is transcribing what the
 * label did say. Same rule the rest of this module keeps.
 *
 * **A figure the read did find replaces what was there.** Someone who has just
 * photographed the packet is asking for the packet's numbers, and a read that
 * silently declined to correct a field would be the surprising one. It is also
 * what lets the person switch columns and watch the fields follow. The previous
 * text is not lost in any sense that matters: it is one sheet, still open,
 * still guarded by its own discard prompt, and every changed field is visible.
 *
 * **`basis` is only taken when that column actually stated a heading.** It is
 * the field a photograph is least able to settle and the one the record is
 * meaningless without, so a column with no heading leaves the person's own
 * choice standing rather than resetting it to a default that looks chosen.
 *
 * An index past the end leaves the form untouched, which is the honest answer
 * for a column that is not there rather than an occasion to throw at a sheet
 * mid-render.
 */
export function applyLabelReading(
  form: PanelForm,
  reading: LabelReading,
  columnIndex: number = 0,
): PanelForm {
  const column = reading.columns[columnIndex];
  if (!column) return form;
  const amounts = { ...form.amounts };
  for (const key of NUTRIENT_KEYS) {
    const amount = column.amounts[key];
    if (amount !== undefined) amounts[key] = String(amount);
  }
  return {
    basis: column.basis ?? form.basis,
    servingText: reading.servingText ?? form.servingText,
    servingGrams: reading.servingGrams === null ? form.servingGrams : String(reading.servingGrams),
    // A photograph or barcode never states a package weight: what was typed stays.
    packageGrams: form.packageGrams,
    amounts,
    // A printed panel states no processing group.
    novaGroup: form.novaGroup,
    // Nor does it state a cooking ratio.
    cookedState: form.cookedState,
    cookedPerRaw: form.cookedPerRaw,
  };
}

/** How many of the form's figures one column would fill, for the sheet to report. */
export function labelColumnFieldCount(column: LabelColumn): number {
  return NUTRIENT_KEYS.filter(key => column.amounts[key] !== undefined).length;
}

/**
 * The form with a barcode-sourced panel laid over it.
 *
 * **The camera-scanned sibling of `applyLabelReading`, and the same two rules
 * hold**: a figure the source did not state leaves its field exactly as it
 * was, and a figure it did state replaces what was there. Only where the
 * numbers came from differs — a manufacturer's declared label, read out of a
 * barcode database rather than transcribed from a photograph — so the same
 * review-before-save discipline still applies: this fills fields and does not
 * itself write anything. The Save that commits it is the one already on the
 * sheet.
 *
 * **`basis` is always taken**, unlike a photographed column's — that one may
 * fail to read its own heading, where `FoodNutrition.basis` is a required
 * field with no "didn't say" state: a fetched record always states one.
 */
export function applyFoodNutrition(form: PanelForm, nutrition: FoodNutrition): PanelForm {
  const amounts = { ...form.amounts };
  for (const key of NUTRIENT_KEYS) {
    const amount = nutrition.amounts[key];
    if (amount !== undefined) amounts[key] = String(amount);
  }
  return {
    basis: nutrition.basis,
    servingText: nutrition.servingText ?? form.servingText,
    servingGrams: nutrition.servingGrams === null ? form.servingGrams : String(nutrition.servingGrams),
    packageGrams: form.packageGrams,
    amounts,
    // A scan that states a group sets it; one that doesn't leaves what was typed.
    novaGroup: nutrition.novaGroup ? novaGroupToText(nutrition.novaGroup) : form.novaGroup,
    // A fetched panel states no ratio, so what was typed stands.
    cookedState: form.cookedState,
    cookedPerRaw: form.cookedPerRaw,
  };
}

/** How many of the form's figures a fetched panel would fill, for the sheet to report. */
export function foodNutritionFieldCount(nutrition: FoodNutrition): number {
  return NUTRIENT_KEYS.filter(key => nutrition.amounts[key] !== undefined).length;
}
