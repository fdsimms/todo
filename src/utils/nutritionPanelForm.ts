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
  /**
   * What the serving holds in millilitres, when the person typed it or the
   * record states it apart from the serving text. Null means nobody has said, so
   * the text's volume (or, to convert, the weight) stands in; '' is cleared.
   */
  servingMl: string | null;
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
export type PanelFieldKey = NutrientKey | 'servingGrams' | 'servingMl' | 'packageGrams' | 'cookedPerRaw';

/**
 * Every text field, blank. Used for a food with no record and as the reset.
 * The basis starts at `perServing`, the US label's one column, and a read photo
 * or barcode overrides it with what the source states.
 */
export function emptyPanelForm(): PanelForm {
  const amounts = {} as Record<NutrientKey, string>;
  for (const key of NUTRIENT_KEYS) amounts[key] = '';
  return { basis: 'perServing', servingText: '', servingGrams: '', packageGrams: '', servingMl: null, amounts, novaGroup: '', cookedState: 'raw', cookedPerRaw: '' };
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
  if (nutrition.servingMl && servingMillilitres(form.servingText) === null) form.servingMl = String(nutrition.servingMl);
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
  /**
   * Set when the figures can't be converted for want of the serving's size. The
   * form is then returned as it was, basis included.
   */
  needs?: 'size';
}

/**
 * The serving's volume: typed or recorded, else read from the serving text.
 * Null when nobody has said.
 */
export function statedServingMl(form: PanelForm): number | null {
  if (form.servingMl !== null) {
    const typed = readPanelNumber(form.servingMl);
    if (typeof typed === 'number' && typed > 0) return typed;
    if (form.servingMl.trim() !== '') return null;
  }
  const read = servingMillilitres(form.servingText);
  return read !== null && read > 0 ? read : null;
}

function statedServingGrams(form: PanelForm): number | null {
  const grams = readPanelNumber(form.servingGrams);
  return typeof grams === 'number' && grams > 0 ? grams : null;
}

/**
 * What a figure is multiplied by to move from one basis to another, or null when
 * the serving's size needed for it isn't known.
 *
 * **1 g counts as 1 ml when only one of the two is stated** (the owner's choice,
 * 30 December 2026, over leaving the figures unconverted). `assumed` says that
 * happened, so the screen can call it a guess. With both stated, they are used.
 */
export function basisFactor(
  form: PanelForm,
  from: FoodNutrition['basis'],
  to: FoodNutrition['basis'],
): { factor: number; assumed: boolean; grams: number | null; ml: number | null } | null {
  const grams = statedServingGrams(form);
  const ml = statedServingMl(form);
  if (from === to) return { factor: 1, assumed: false, grams, ml };
  const pair = new Set([from, to]);
  if (pair.has('per100g') && pair.has('per100ml')) {
    // The serving's own density when both are known.
    const gramsPerMl = grams !== null && ml !== null ? grams / ml : 1;
    return {
      factor: from === 'per100g' ? gramsPerMl : 1 / gramsPerMl,
      assumed: grams === null || ml === null,
      grams,
      ml,
    };
  }
  const stated = pair.has('per100ml') ? ml : grams;
  const size = stated ?? (pair.has('per100ml') ? grams : ml);
  if (size === null) return null;
  return { factor: to === 'perServing' ? size / 100 : 100 / size, assumed: stated === null, grams, ml };
}

/** How many decimals a number was written with. */
function decimalsOf(value: number): number {
  const text = String(value);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/**
 * A converted figure as text. Scaling up (per 100 to a bigger serving) takes the
 * shortest figure that still converts back to what it came from, so 55.5556 per
 * 100 ml of a 414 ml serving reads 230 and not 230.0002. Scaling down keeps four
 * decimals: they are what brings it back.
 */
function convertedFigure(value: number, factor: number): string {
  const exact = value * factor;
  if (factor > 1) {
    const precision = Math.min(4, Math.max(2, decimalsOf(value)));
    for (let d = 0; d < 4; d++) {
      const rounded = Number(exact.toFixed(d));
      if ((rounded / factor).toFixed(precision) === value.toFixed(precision)) return String(rounded);
    }
  }
  return String(Number(exact.toFixed(4)));
}

function sizeText(value: number): string {
  return String(Number(value.toFixed(2)));
}

/**
 * The form after the basis selector moved to `to`.
 *
 * **Typed figures are converted, never relabeled.** The selector reads as a unit
 * switch. When the serving's size isn't known the form stays as it was and
 * `needs` says so: moving the basis anyway once left per 100 ml figures standing
 * under "per serving". Saying the figures already are in another basis is
 * `relabelPanelBasis`, a separate button.
 *
 * Blank figures stay blank (an unknown is not a zero), and one unreadable figure
 * refuses the whole conversion rather than converting some and not others.
 */
export function switchPanelBasis(form: PanelForm, to: FoodNutrition['basis']): BasisSwitch {
  if (to === form.basis) return { form, note: null, converted: false };
  const typed = NUTRIENT_KEYS.filter(key => form.amounts[key].trim() !== '');
  if (typed.length === 0) return { form: { ...form, basis: to }, note: null, converted: false };

  const byVolume = to === 'per100ml' || form.basis === 'per100ml';
  const found = basisFactor(form, form.basis, to);
  if (!found) {
    return {
      form,
      note: `Enter the serving ${byVolume ? 'volume' : 'weight'} to convert these.`,
      converted: false,
      needs: 'size',
    };
  }

  const values = typed.map(key => readPanelNumber(form.amounts[key]));
  if (values.some(value => typeof value !== 'number')) {
    return { form, note: 'One of the figures isn’t a number. Fix it to convert them.', converted: false };
  }

  const amounts = { ...form.amounts };
  typed.forEach((key, i) => { amounts[key] = convertedFigure(values[i] as number, found.factor); });

  const { grams, ml, assumed } = found;
  const perHundred = form.basis !== 'perServing' && to !== 'perServing';
  let note: string;
  if (perHundred) {
    note = assumed
      ? 'Converted treating 1 g as 1 ml. That’s a guess.'
      : `Converted using the ${sizeText(grams as number)} g, ${sizeText(ml as number)} ml serving.`;
  } else if (!assumed) {
    note = `Converted using the ${sizeText((byVolume ? ml : grams) as number)} ${byVolume ? 'ml' : 'g'} serving.`;
  } else if (byVolume) {
    note = `Converted using a ${sizeText(grams as number)} ml serving. That’s a guess from the ${sizeText(grams as number)} g weight, so change it if the label says otherwise.`;
  } else {
    note = `Converted using a ${sizeText(ml as number)} g serving, a guess from the ${sizeText(ml as number)} ml volume.`;
  }
  return { form: { ...form, basis: to, amounts }, note, converted: true };
}

/** The person saying the figures already are in `to`: the basis moves and nothing else. */
export function relabelPanelBasis(form: PanelForm, to: FoodNutrition['basis']): PanelForm {
  return { ...form, basis: to };
}

/**
 * A form a scan or search just filled, shown per serving when that can be done
 * exactly, since that is the column a US label prints.
 *
 * **Only when the figures convert with no guess.** Nobody picked this tab, so a
 * source with no serving size is left in its own basis, and 1 g is not taken for
 * 1 ml here.
 */
export function preferPerServing(form: PanelForm): BasisSwitch {
  if (form.basis === 'perServing') return { form, note: null, converted: false };
  const found = basisFactor(form, form.basis, 'perServing');
  const switched = switchPanelBasis(form, 'perServing');
  return found && !found.assumed && switched.converted ? switched : { form, note: null, converted: false };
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
  if (form.servingMl !== null) {
    const ml = readPanelNumber(form.servingMl);
    if (ml === 'invalid' || ml === 0) bad.push('servingMl');
  }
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
    ['serving volume', (form.servingMl?.trim() ?? null) !== (baseline.servingMl?.trim() ?? null)],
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
  const typedMl = form.servingMl === null ? null : readPanelNumber(form.servingMl);
  const ml = (typeof typedMl === 'number' && typedMl > 0 ? typedMl : null)
    ?? servingMillilitres(servingText)
    // A cleared field clears a volume the serving text never stated.
    ?? (form.servingMl !== '' && previous?.servingMl && previous.servingText?.trim() === servingText ? previous.servingMl : null);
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
    // A read serving line states its own volume or none.
    servingMl: reading.servingText === null || reading.servingText === undefined ? form.servingMl : null,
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
    servingMl: nutrition.servingMl && servingMillilitres(nutrition.servingText ?? '') === null
      ? String(nutrition.servingMl)
      : nutrition.servingText ? null : form.servingMl,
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
