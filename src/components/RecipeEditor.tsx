// The editor for everything about a recipe but its ingredients: name, source,
// servings, cooked weight, leftovers, oven, times, meal type, vote, tags and
// notes. Saves on Done and can delete the recipe. One component of ~900 lines,
// so grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   makeStyles              styles, at the bottom
import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Keyboard,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import type { Recipe, RecipeMealType, RecipeSourceType, RecipeVote } from '../types';
import {
  RECIPE_MEAL_TYPES,
  RECIPE_MEAL_TYPE_LABELS,
  RECIPE_NAME_MAX_LENGTH,
  RECIPE_SOURCE_MAX_LENGTH,
  RECIPE_SOURCE_TYPES,
  RECIPE_SOURCE_TYPE_LABELS,
  RECIPE_PAGE_MAX_LENGTH,
  RECIPE_TAG_MAX_LENGTH,
  RECIPE_VOTE_LABELS,
  LEFTOVER_KEEP_DAYS_DEFAULT,
  LEFTOVER_KEEP_DAYS_MAX,
  LEFTOVER_KEEP_DAYS_MIN,
} from '../types';
import { useRecipeStore } from '../store/useRecipeStore';
import { recipesUsing } from '../utils/recipeComponents';
import { allRecipeTags, cleanRecipeTag, toggleRecipeTag } from '../utils/recipeTags';
import { tagColor } from '../utils/tagColor';
import { InlineAction } from './InlineAction';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { formatDuration } from '../utils/effort';
import { describeKeepDays } from '../utils/leftovers';
import { OVEN_TEMP_RANGE, cleanOvenTemp, formatOvenTemp, type OvenTempUnit } from '../utils/ovenTemp';
import { CollapsibleField } from './CollapsibleField';
import { CountStepper } from './CountStepper';
import { SegmentedControl } from './SegmentedControl';
import { distinctRecipeValues, filterRecipeSuggestions, formatServingsRange, totalMinutes } from '../utils/recipeUtils';
import { cookbookEditIntent, type CookbookEditIntent } from '../utils/recipeProvenance';
import { EditorRow } from './EditorRow';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { SheetHeaderButton } from './SheetHeaderButton';
import { FieldError } from './FieldError';
import { recipeRenameTaken } from '../utils/nameTaken';
import { SheetHeader } from './SheetHeader';
import { EditorSheet } from './EditorSheet';
import { TextField } from './TextField';
import { CookwareWeighIn } from './CookwareWeighIn';
import { useWeighIn } from '../hooks/useWeighIn';
import { useAfterSheetDismiss } from '../hooks/useAfterSheetDismiss';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  visible: boolean;
  recipe: Recipe | null;
  onClose: () => void;
  /** Fired after a confirmed delete, so the detail screen can pop itself. */
  onDeleted: () => void;
  /**
   * A recipe just made from "New recipe": the name field opens empty and
   * focused, and closing with no name and nothing added deletes it.
   */
  draft?: boolean;
}

// CountStepper steps by 1, so prep and cook time are each stepped in 5-minute
// units rather than one minute at a time — a recipe's duration doesn't need
// minute precision, and 1-minute steps would make a 45-minute braise a lot of
// holding. Capped at 6 hours, well past anything this app times. Shared by
// both rows below rather than one constant pair per row, since the
// constraint is the same fact about durations, not about cooking specifically.
const DURATION_STEP_MINUTES = 5;
const DURATION_MAX_MINUTES = 360;

// An EditorRow pads itself by spacing.md, draws an 18pt icon, then leaves
// another spacing.md gap before its label — so anything unfolded underneath one
// has to clear all three to sit under the label rather than under the card's
// own edge. A field whose input starts further left than the name of the field
// doesn't read as belonging to it.
const ROW_CONTENT_INDENT = spacing.md + 18 + spacing.md;

/**
 * Everything about a recipe that isn't its ingredient list: the name, what it
 * serves, where it came from, and the notes. Same progressive-disclosure shape
 * as TemplateEditor — the rarely-changed rows sit under the name.
 */
export function RecipeEditor({ visible, recipe, onClose, onDeleted, draft = false }: Props) {
  // A delete makes the host's "recipe is gone" guard replace its whole tree, so
  // it runs only once this sheet has dismissed.
  const { hold: holdUntilDismissed, onDismiss } = useAfterSheetDismiss();
  // ==== theme and store actions ====
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  const renameRecipe = useRecipeStore(s => s.renameRecipe);
  const setNotes = useRecipeStore(s => s.setNotes);
  const setSourceUrl = useRecipeStore(s => s.setSourceUrl);
  const setAuthor = useRecipeStore(s => s.setAuthor);
  const setSource = useRecipeStore(s => s.setSource);
  const setSourceType = useRecipeStore(s => s.setSourceType);
  const setSourcePage = useRecipeStore(s => s.setSourcePage);
  const linkNewCookbook = useRecipeStore(s => s.linkNewCookbook);
  const renameCookbook = useRecipeStore(s => s.renameCookbook);
  const cookbooks = useRecipeStore(useShallow(s => s.cookbooks));
  const setServings = useRecipeStore(s => s.setServings);
  const setRecipeYield = useRecipeStore(s => s.setRecipeYield);
  const setCookedWeight = useRecipeStore(s => s.setCookedWeight);
  const setLeftoverKeepDays = useRecipeStore(s => s.setLeftoverKeepDays);
  const setOvenTemp = useRecipeStore(s => s.setOvenTemp);
  const setEstimatedMinutes = useRecipeStore(s => s.setEstimatedMinutes);
  const setPrepMinutes = useRecipeStore(s => s.setPrepMinutes);
  const setMealType = useRecipeStore(s => s.setMealType);
  const setVote = useRecipeStore(s => s.setVote);
  const setTags = useRecipeStore(s => s.setTags);
  const deleteRecipe = useRecipeStore(s => s.deleteRecipe);

  // ==== drafts (name, notes, source, servings, meal type, vote, tags) ====
  const [name, setName] = useState('');
  const [notes, setNotesDraft] = useState('');
  const [url, setUrl] = useState('');
  const [author, setAuthorDraft] = useState('');
  const [source, setSourceDraft] = useState('');
  const [sourceType, setSourceTypeDraft] = useState<RecipeSourceType | null>(null);
  const [sourcePage, setSourcePageDraft] = useState('');
  const [servings, setServingsDraft] = useState<number | null>(null);
  const [servingsMax, setServingsMaxDraft] = useState<number | null>(null);
  const [recipeYield, setRecipeYieldDraft] = useState('');
  const [cookedWeight, setCookedWeightDraft] = useState('');
  const [mealType, setMealTypeDraft] = useState<RecipeMealType | null>(null);
  const [vote, setVoteDraft] = useState<RecipeVote | null>(null);
  const [voteOpen, setVoteOpen] = useState(false);
  const [tags, setTagsDraft] = useState<string[]>([]);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTag, setNewTag] = useState('');
  // ==== drafts (leftovers, cooked weight, oven, times) ====
  const [leftoverKeepDays, setLeftoverKeepDaysDraft] = useState<number | null>(null);
  const [servingsOpen, setServingsOpen] = useState(false);
  const [yieldOpen, setYieldOpen] = useState(false);
  const [cookedWeightOpen, setCookedWeightOpen] = useState(false);
  const weighIn = useWeighIn();
  const [leftoverKeepOpen, setLeftoverKeepOpen] = useState(false);
  const [ovenTemp, setOvenTempDraft] = useState('');
  const [ovenUnit, setOvenUnitDraft] = useState<OvenTempUnit>('F');
  const [ovenOpen, setOvenOpen] = useState(false);
  // 1-based place of the step the oven comes on at; null is before cooking starts.
  const [ovenStep, setOvenStepDraft] = useState<number | null>(null);
  const [estimatedMinutes, setEstimatedMinutesDraft] = useState<number | null>(null);
  const [prepMinutes, setPrepMinutesDraft] = useState<number | null>(null);
  const [durationOpen, setDurationOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const [mealTypeOpen, setMealTypeOpen] = useState(false);
  const [authorOpen, setAuthorOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);

  // ==== source and author suggestions ====
  // Distinct sources/authors already in use elsewhere, so a repeat ("NYT
  // Cooking" or "Alison Roman" on a fifth recipe) is one tap instead of
  // retyping it — same idea as LogbookScreen's availableCategories/
  // availableTags, computed from the data that's actually there rather than
  // a fixed list. Shared helper (distinctRecipeValues/filterRecipeSuggestions
  // in recipeUtils) since Source and Author want the identical derivation.
  // On a cookbook the suggestions come off the shelf rather than off other
  // recipes' free text — that's the whole point of the shelf. Tapping one links
  // the book, so it fills the author in as well; anywhere else they're still
  // the vocabulary the box has built up on its own.
  const existingSources = useMemo(
    () => (sourceType === 'cookbook'
      ? cookbooks.map(c => c.title)
      : distinctRecipeValues(recipes, recipe?.id, r => r.source)),
    [sourceType, cookbooks, recipes, recipe?.id]
  );
  const sourceSuggestions = useMemo(
    () => filterRecipeSuggestions(existingSources, source),
    [existingSources, source]
  );
  const existingAuthors = useMemo(
    () => distinctRecipeValues(recipes, recipe?.id, r => r.author),
    [recipes, recipe?.id]
  );
  const authorSuggestions = useMemo(
    () => filterRecipeSuggestions(existingAuthors, author),
    [existingAuthors, author]
  );
  const [linkOpen, setLinkOpen] = useState(false);

  // ==== tag suggestions ====
  // The box's whole vocabulary, minus what this recipe already carries — the
  // same "computed from the data that's actually there" idea as the source
  // suggestions above, and the reason recipe tags need no registry (see
  // Recipe.tags): the recipes are the list.
  const tagSuggestions = useMemo(
    () => allRecipeTags(recipes).filter(t => !tags.includes(t)),
    [recipes, tags]
  );

  const addTagFromInput = () => {
    const tag = cleanRecipeTag(newTag);
    // Typing a name the recipe already carries does nothing — the one place
    // this differs from a chip tap, which toggles it back off.
    if (tag && !tags.includes(tag)) setTagsDraft(prev => [...prev, tag]);
    setNewTag('');
    setAddingTag(false);
  };

  // ==== oven, cooked weight and confirming a field ====
  /**
   * Confirming an inline text field closes the row that opened it, so the
   * value lands back on the row as its summary. Leaving the field open just
   * puts the text back in a box that looks exactly like it did before the
   * return key was pressed, which reads as nothing having happened.
   */
  // With a pot picked the draft is what the scale read, so turn it into the
  // food's weight before it is shown or saved. A reading lighter than the pot
  // stays in the field with the reason showing under the pots.
  const ovenTempValue = ovenTemp.trim() ? Number(ovenTemp.trim()) : null;
  const ovenTempRefused = ovenTempValue !== null && cleanOvenTemp(ovenTempValue, ovenUnit) === null;

  const settleCookedWeight = () => {
    if (weighIn.picked.length === 0) return;
    const net = cookedWeight.trim() ? weighIn.convert(cookedWeight) : null;
    if (!net || !net.ok) return;
    setCookedWeightDraft(String(net.grams));
    weighIn.clear();
  };

  const confirmField = (setOpen: (open: boolean) => void) => {
    Keyboard.dismiss();
    animateLayout();
    setOpen(false);
  };

  // ==== the Source row summary ====
  // What the collapsed Source row reads as. Confirming closes the row, which
  // takes the type pills and the page box with it, so the row itself has to
  // carry what they were set to — otherwise entering "Cookbook, p. 142" looks
  // like only the name stuck. A type with no name is a complete answer on its
  // own ("Home recipe"), so it stands in as the value rather than sitting in a
  // caption that only renders alongside one.
  const sourceTypeLabel = sourceType ? RECIPE_SOURCE_TYPE_LABELS[sourceType] : '';
  const sourceValue = source.trim() || sourceTypeLabel;
  const sourceDetail = [
    source.trim() ? sourceTypeLabel : '',
    sourceType === 'cookbook' && sourcePage.trim() ? `p. ${sourcePage.trim()}` : '',
  ].filter(Boolean).join(' ');

  // ==== filling the drafts from the recipe ====
  // Keyed on the recipe's id and the open, not on `recipe`: every store reload
  // (a sync from another device, every few seconds while one is applying)
  // rebuilds the object, and reseeding on that wiped what was being typed,
  // and emptied a new recipe's name so that Done deleted it. Same keying
  // CookbookEditor's load uses, for the same reason.
  useEffect(() => {
    if (!recipe || !visible) return;
    setName(draft ? '' : recipe.name);
    setNotesDraft(recipe.notes);
    setUrl(recipe.sourceUrl ?? '');
    setAuthorDraft(recipe.author ?? '');
    setSourceDraft(recipe.source ?? recipe.sourceName ?? '');
    setSourceTypeDraft(recipe.sourceType);
    setSourcePageDraft(recipe.sourcePage ?? '');
    setServingsDraft(recipe.servings);
    setServingsMaxDraft(recipe.servingsMax);
    setRecipeYieldDraft(recipe.recipeYield ?? '');
    setCookedWeightDraft(recipe.cookedWeightG === null ? '' : String(recipe.cookedWeightG));
    setLeftoverKeepDaysDraft(recipe.leftoverKeepDays);
    setMealTypeDraft(recipe.mealType);
    setVoteDraft(recipe.vote);
    setVoteOpen(false);
    setTagsDraft(recipe.tags);
    setTagsOpen(false);
    setAddingTag(false);
    setNewTag('');
    setServingsOpen(false);
    setYieldOpen(false);
    setCookedWeightOpen(false);
    weighIn.clear();
    setLeftoverKeepOpen(false);
    setOvenTempDraft(recipe.ovenTemp === null ? '' : String(recipe.ovenTemp));
    setOvenUnitDraft(recipe.ovenTempUnit);
    setOvenOpen(false);
    const ovenStepAt = recipe.ovenTempStepId ? recipe.steps.findIndex(s => s.id === recipe.ovenTempStepId) : -1;
    setOvenStepDraft(ovenStepAt >= 1 ? ovenStepAt + 1 : null);
    setEstimatedMinutesDraft(recipe.estimatedMinutes);
    setPrepMinutesDraft(recipe.prepMinutes);
    setDurationOpen(false);
    setPrepOpen(false);
    setMealTypeOpen(false);
    setAuthorOpen(false);
    setSourceOpen(false);
    setLinkOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe?.id, visible]);

  // ==== save and close ====
  // Said under the name as it is typed, from the rule `renameRecipe` refuses on
  // (a name another recipe in this recipe's own cookbook has), so the sheet and
  // the store can't disagree. The recipe's stored cookbook, not one picked
  // below: the rename is written before the cookbook is.
  const nameTaken = !!recipe && recipeRenameTaken(recipes, recipe, name);

  const saveAndClose = () => {
    if (!recipe) { onClose(); return; }
    // A draft closed with no name and nothing on it was never a recipe. One
    // that already has ingredients or steps keeps its placeholder name.
    if (draft && !name.trim() && recipe.ingredients.length === 0 && recipe.steps.length === 0) {
      onClose();
      holdUntilDismissed(() => { deleteRecipe(recipe.id); onDeleted(); });
      return;
    }
    // Nothing is written while the name is refused. The sheet stays open on the
    // message under the field.
    if (nameTaken) { haptics.error(); return; }
    const book = cookbooks.find(c => c.id === recipe.cookbookId);
    const intent = sourceType === 'cookbook' && source.trim()
      ? cookbookEditIntent(book, source, author, recipes.filter(r => r.cookbookId === book?.id).length)
      : 'refile';
    if (intent === 'ask') {
      const others = recipes.filter(r => r.cookbookId === book!.id && r.id !== recipe.id).length;
      Alert.alert(
        'Rename this cookbook?',
        `${others === 1 ? '1 other recipe is' : `${others} other recipes are`} from “${book!.title}”. `
        + 'Renaming updates the book for all of them.',
        [
          { text: BUTTON_LABEL.cancel, style: 'cancel' },
          { text: 'Just this recipe', onPress: () => commit('refile') },
          { text: 'Rename everywhere', onPress: () => commit('rename') },
        ],
      );
      return;
    }
    commit(intent);
  };

  // ==== committing drafts ====
  const commit = (cookbookIntent: CookbookEditIntent) => {
    if (!recipe) return;
    // renameRecipe refuses an empty name or a collision, and says so by
    // returning false, which stops the save rather than silently discarding the
    // edit (what a plain `if (trimmed)` would do). A collision is already on
    // screen under the field (`nameTaken`, off the same live list), so this
    // only catches a name taken since. Here rather than ahead of the cookbook
    // question, so a Cancel there writes nothing at all instead of keeping the
    // rename and dropping the rest.
    if (name.trim() && name.trim() !== recipe.name && !renameRecipe(recipe.id, name)) {
      haptics.error();
      return;
    }
    setNotes(recipe.id, notes);
    setSourceUrl(recipe.id, url);
    // A cookbook with a title goes on the shelf and is linked. Everything else
    // is free text, and so is a cookbook nobody has named yet.
    if (sourceType === 'cookbook' && source.trim()) {
      // A rename that collides falls back to linking the book already using
      // that title — the user typed the name of a book on the shelf, and
      // joining it is the only reading of that; the other recipes keep theirs.
      const renamed = cookbookIntent === 'rename' && recipe.cookbookId
        && renameCookbook(recipe.cookbookId, source, author);
      if (!renamed) linkNewCookbook(recipe.id, source, author);
    } else {
      setAuthor(recipe.id, author);
      setSource(recipe.id, source);
      setSourceType(recipe.id, sourceType);
    }
    // After the type either way — it clears the page for anything but a book.
    setSourcePage(recipe.id, sourcePage);
    setServings(recipe.id, servings, servingsMax);
    setRecipeYield(recipe.id, recipeYield);
    // Cleared by an empty field, which is how a weight is taken back off a
    // recipe; the store clamps whatever survives parsing.
    const weighed = weighIn.picked.length > 0 && cookedWeight.trim() ? weighIn.convert(cookedWeight) : null;
    setCookedWeight(
      recipe.id,
      weighIn.picked.length > 0
        // A refused reading keeps what the recipe already had.
        ? (weighed?.ok ? weighed.grams : recipe.cookedWeightG)
        : cookedWeight.trim() ? Number(cookedWeight.trim().replace(',', '.')) : null,
    );
    setLeftoverKeepDays(recipe.id, leftoverKeepDays);
    // A figure no oven does keeps what the recipe already had; the row says so
    // while it's being typed, so a refused number is never a silent one.
    if (!ovenTempRefused) {
      setOvenTemp(recipe.id, ovenTempValue, ovenUnit, ovenStep ? (recipe.steps[ovenStep - 1]?.id ?? null) : null);
    }
    setEstimatedMinutes(recipe.id, estimatedMinutes);
    setPrepMinutes(recipe.id, prepMinutes);
    setMealType(recipe.id, mealType);
    setVote(recipe.id, vote);
    // A tag half-typed when Done was tapped still counts — the field commits on
    // blur, but tapping Done can beat the blur.
    setTags(recipe.id, addingTag ? [...tags, cleanRecipeTag(newTag)] : tags);
    onClose();
  };

  // ==== delete ====
  // Spells out what breaks, the way TemplateEditor's does for a nested
  // template: the links aren't rewritten (see useRecipeStore.deleteRecipe), so
  // the recipes using this one are about to show a row they have to deal with.
  const handleDelete = () => {
    if (!recipe) return;
    haptics.warning();
    const usedBy = recipesUsing(recipes, recipe.id);
    const base = `Delete “${recipe.name}”? Anything already on your grocery list stays there.`;
    const message = usedBy.length === 0
      ? base
      : usedBy.length === 1
        ? `${base} It’s used as a component of “${usedBy[0].name}”, which will show it as missing until you remove it there.`
        : `${base} It’s used as a component of ${usedBy.length} other recipes (${usedBy.map(r => r.name).join(', ')}), which will show it as missing until you remove it there.`;
    confirmDelete({
      title: 'Delete recipe',
      message,
      onConfirm: () => {
        onClose();
        holdUntilDismissed(() => {
          animateLayout();
          deleteRecipe(recipe.id);
          onDeleted();
        });
      },
    });
  };

  if (!recipe) return null;

  return (
    <EditorSheet
      visible={visible}
      onRequestClose={saveAndClose}
      onDismiss={onDismiss}
      rootStyle={styles.root}
      headerStyle={styles.header}
      scrollStyle={styles.scroll}
      scrollContentStyle={styles.scrollContent}
      header={
        <SheetHeader
          bare
          title="Recipe details"
          left={<SheetHeaderButton label={BUTTON_LABEL.done} onPress={saveAndClose} minWidth={40} disabled={nameTaken} />}
          right={
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={handleDelete}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Delete recipe ${recipe.name}`}
            >
              <Ionicons name="trash-outline" size={20} color={colors.red} />
            </HoverTouchable>
          }
        />
      }
    >
      <NumberPadAccessory />
      <TextField
        style={styles.titleInput}
        value={name}
        onChangeText={setName}
        placeholder="Recipe name"
        autoFocus={draft}
        placeholderTextColor={colors.textTertiary}
        multiline
        maxLength={RECIPE_NAME_MAX_LENGTH}
        accessibilityLabel="Recipe name"
      />
      {nameTaken && <FieldError>Another recipe already has that name.</FieldError>}
      <Text style={styles.contentHint}>
        Ingredients, steps, and components are edited on the recipe page.
      </Text>

      <View style={styles.sectionCard}>
        <EditorRow
          icon="people-outline"
          label="Serves"
          // Hidden while expanded — the stepper right below already shows the
          // current value, and showing it in both places read as the same
          // number appearing twice (same for every row below whose control
          // unfolds in place rather than opening a picker).
          value={servingsOpen ? undefined : (formatServingsRange(servings, servingsMax) ?? undefined)}
          hint="How many the quantities below are written for. Set an upper number for a range, like “serves 4-6”."
          expanded={servingsOpen}
          onPress={() => { animateLayout(); setServingsOpen(v => !v); }}
          onClear={servings !== null
            ? () => { setServingsDraft(null); setServingsMaxDraft(null); setServingsOpen(false); }
            : undefined}
        />
        {servingsOpen && (
          <>
            <View style={styles.stepperRow}>
              <CountStepper
                value={servings}
                onChange={next => {
                  setServingsDraft(next);
                  // A max that no longer beats the new low end isn't a range —
                  // same rule useRecipeStore.setServings enforces on save.
                  if (next !== null && servingsMax !== null && servingsMax <= next) {
                    setServingsMaxDraft(null);
                  }
                }}
                min={1}
                max={99}
                // The floor clears it, so the row's × isn't the only way back to
                // "no serving size".
                allowNull
                emptyLabel="—"
                label="Servings"
                describeValue={n => (n === null ? 'not set' : `serves ${n}`)}
              />
            </View>
            {servings !== null && (
              <View style={styles.stepperRow}>
                <Text style={styles.stepperLabel}>up to</Text>
                <CountStepper
                  value={servingsMax}
                  onChange={setServingsMaxDraft}
                  min={servings + 1}
                  max={99}
                  allowNull
                  emptyLabel="—"
                  label="Up to"
                  describeValue={n => (n === null ? 'not a range' : `up to ${n}`)}
                />
              </View>
            )}
          </>
        )}
        <EditorRow
          icon="restaurant-outline"
          label="Yield"
          value={yieldOpen ? undefined : (recipeYield.trim() || undefined)}
          hint="What it makes when servings aren’t the right unit, e.g. “3 cups”, “2 dozen cookies”, “1 loaf”."
          expanded={yieldOpen}
          onPress={() => { animateLayout(); setYieldOpen(v => !v); }}
          onClear={recipeYield.trim() ? () => { setRecipeYieldDraft(''); setYieldOpen(false); } : undefined}
        />
        {yieldOpen && (
          <TextField
            style={styles.urlInput}
            value={recipeYield}
            onChangeText={setRecipeYieldDraft}
            onSubmitEditing={() => confirmField(setYieldOpen)}
            placeholder="e.g. 3 cups, or 2 dozen cookies"
            placeholderTextColor={colors.textTertiary}
            maxLength={RECIPE_SOURCE_MAX_LENGTH}
            returnKeyType="done"
            accessibilityLabel="Recipe yield"
          />
        )}
        <EditorRow
          icon="scale-outline"
          label="Cooked weight"
          value={cookedWeightOpen
            ? undefined
            : (cookedWeight.trim() ? `${cookedWeight.trim()} g` : undefined)}
          hint="What the whole finished dish weighs, as written. You can then log a plate by weight instead of servings."
          expanded={cookedWeightOpen}
          onPress={() => { if (cookedWeightOpen) settleCookedWeight(); animateLayout(); setCookedWeightOpen(v => !v); }}
          onClear={cookedWeight.trim()
            ? () => { setCookedWeightDraft(''); setCookedWeightOpen(false); }
            : undefined}
        />
        {cookedWeightOpen && (
          <TextField
            style={styles.urlInput}
            value={cookedWeight}
            onChangeText={setCookedWeightDraft}
            onSubmitEditing={() => { settleCookedWeight(); confirmField(setCookedWeightOpen); }}
            keyboardType="decimal-pad"
            inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
            placeholder="e.g. 1450 (grams)"
            placeholderTextColor={colors.textTertiary}
            maxLength={6}
            returnKeyType="done"
            accessibilityLabel={weighIn.picked.length > 0 ? 'Weight on the scale in grams' : 'Cooked weight in grams'}
            selectTextOnFocus
          />
        )}
        {/* Under the number it modifies, lined up with it: the picker is the
            optional half, so it comes second. */}
        {cookedWeightOpen && (
          <View style={styles.weighInWrap}>
            <CookwareWeighIn weighIn={weighIn} scaleText={cookedWeight} surface="page" />
          </View>
        )}
        <EditorRow
          icon="flame-outline"
          label="Oven temperature"
          value={ovenOpen
            ? undefined
            : (ovenTemp.trim() && !ovenTempRefused ? formatOvenTemp(Number(ovenTemp.trim()), ovenUnit) : undefined)}
          hint="Shown as a Preheat oven line on the Mise en place screen in cook mode."
          expanded={ovenOpen}
          onPress={() => { animateLayout(); setOvenOpen(v => !v); }}
          onClear={ovenTemp.trim() ? () => { setOvenTempDraft(''); setOvenOpen(false); } : undefined}
        />
        {ovenOpen && (
          <>
            <TextField
              style={styles.urlInput}
              value={ovenTemp}
              onChangeText={text => setOvenTempDraft(text.replace(/[^0-9]/g, ''))}
              onSubmitEditing={() => confirmField(setOvenOpen)}
              keyboardType="number-pad"
              inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
              placeholder="e.g. 350"
              placeholderTextColor={colors.textTertiary}
              maxLength={3}
              returnKeyType="done"
              accessibilityLabel={`Oven temperature in degrees ${ovenUnit === 'F' ? 'Fahrenheit' : 'Celsius'}`}
              selectTextOnFocus
            />
            <View style={styles.ovenUnitRow}>
              <SegmentedControl<OvenTempUnit>
                options={[
                  { value: 'F', label: '°F' },
                  { value: 'C', label: '°C' },
                ]}
                value={ovenUnit}
                onChange={setOvenUnitDraft}
                label="Oven temperature unit"
                surface="page"
              />
            </View>
            {recipe.steps.length > 1 && (
              <View style={styles.stepperRow}>
                <Text style={styles.stepperLabel}>Turned on at</Text>
                <CountStepper
                  value={ovenStep}
                  onChange={setOvenStepDraft}
                  min={2}
                  max={recipe.steps.length}
                  // Stepping below step 2 clears it, back to preheating before
                  // cooking starts, which is what most recipes mean.
                  allowNull
                  emptyLabel="Start"
                  format={n => `Step ${n}`}
                  label="Oven turned on at step"
                  describeValue={n => (n === null ? 'before cooking starts' : `step ${n}`)}
                />
              </View>
            )}
            {ovenTempRefused && (
              <Text style={styles.ovenRefused}>
                {`Oven temperatures run from ${OVEN_TEMP_RANGE[ovenUnit].min} to ${OVEN_TEMP_RANGE[ovenUnit].max}°${ovenUnit}. This one won’t be saved.`}
              </Text>
            )}
          </>
        )}
        <EditorRow
          icon="snow-outline"
          label="Leftovers keep"
          value={leftoverKeepOpen
            ? undefined
            : (leftoverKeepDays === null ? undefined : describeKeepDays(leftoverKeepDays))}
          hint={`How long this keeps once it’s made. Its leftovers use this many days instead of the usual ${LEFTOVER_KEEP_DAYS_DEFAULT}.`}
          expanded={leftoverKeepOpen}
          onPress={() => { animateLayout(); setLeftoverKeepOpen(v => !v); }}
          onClear={leftoverKeepDays !== null
            ? () => { setLeftoverKeepDaysDraft(null); setLeftoverKeepOpen(false); }
            : undefined}
        />
        {leftoverKeepOpen && (
          <View style={styles.stepperRow}>
            <CountStepper
              value={leftoverKeepDays}
              onChange={setLeftoverKeepDaysDraft}
              min={LEFTOVER_KEEP_DAYS_MIN}
              max={LEFTOVER_KEEP_DAYS_MAX}
              // Stepping *below* the floor clears it back to the standard
              // window. Unlike Serves, the floor itself can't double as "no
              // opinion" — "Same day" is a real thing to say about a dish (see
              // LEFTOVER_KEEP_DAYS_MIN), so it takes one more press to get past.
              allowNull
              emptyLabel="—"
              // The same shape LeftoverSheet's keep-for stepper uses, so the two
              // controls that set this number read alike.
              format={n => (n === 0 ? 'Same day' : `${n}d`)}
              label="Leftovers keep"
              describeValue={n => (n === null ? 'not set' : describeKeepDays(n))}
            />
          </View>
        )}
        <CollapsibleField
          label="Meal type"
          summary={mealType ? RECIPE_MEAL_TYPE_LABELS[mealType] : undefined}
          expanded={mealTypeOpen}
          onToggle={() => setMealTypeOpen(v => !v)}
        >
          <View style={styles.pillRow}>
            {RECIPE_MEAL_TYPES.map(type => (
              <HoverTouchable
                key={type}
                style={[styles.pill, mealType === type && styles.pillActiveNeutral]}
                activeOpacity={interaction.activeOpacity}
                onPress={() => {
                  haptics.tap();
                  setMealTypeDraft(mealType === type ? null : type);
                  setMealTypeOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={RECIPE_MEAL_TYPE_LABELS[type]}
                accessibilityState={{ selected: mealType === type }}
              >
                <Text style={[styles.pillText, mealType === type && styles.pillTextActive]}>
                  {RECIPE_MEAL_TYPE_LABELS[type]}
                </Text>
              </HoverTouchable>
            ))}
          </View>
        </CollapsibleField>
        <CollapsibleField
          label="Rating"
          summary={vote ? RECIPE_VOTE_LABELS[vote] : undefined}
          hint="Whether you’d cook this again. The app asks when you log it as eaten, if you haven’t rated it. Also used to sort the recipe box."
          expanded={voteOpen}
          onToggle={() => setVoteOpen(v => !v)}
        >
          <SegmentedControl<RecipeVote | null>
            options={[
              { value: 'loved', label: 'Loved it', icon: 'thumbs-up' },
              { value: 'liked', label: 'Liked it', icon: 'thumbs-up-outline' },
              { value: null, label: 'No opinion' },
              { value: 'never', label: 'Never again', icon: 'thumbs-down-outline' },
            ]}
            value={vote}
            onChange={next => { setVoteDraft(next); setVoteOpen(false); }}
            label="Rating"
            surface="page"
          />
        </CollapsibleField>
        <CollapsibleField
          label="Tags"
          summary={tags.length > 0 ? tags.join(', ') : undefined}
          hint="Your own labels, like “weeknight”, “vegetarian”, “thai”."
          expanded={tagsOpen}
          onToggle={() => setTagsOpen(v => !v)}
        >
          <View style={styles.tagRow}>
            {tags.map(tag => (
              <HoverTouchable
                key={tag}
                style={[styles.tagChip, { backgroundColor: tagColor(tag) + '33' }]}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setTagsDraft(prev => toggleRecipeTag(prev, tag)); }}
                accessibilityRole="button"
                accessibilityLabel={`Remove tag ${tag}`}
              >
                <View style={[styles.tagDot, { backgroundColor: tagColor(tag) }]} />
                <Text style={[styles.tagChipText, { color: tagColor(tag) }]}>{tag}</Text>
                <Ionicons name="close" size={12} color={tagColor(tag)} />
              </HoverTouchable>
            ))}
            {addingTag ? (
              <TextField
                autoFocus
                style={styles.tagInput}
                value={newTag}
                onChangeText={setNewTag}
                onSubmitEditing={addTagFromInput}
                onBlur={addTagFromInput}
                placeholder="e.g. weeknight"
                placeholderTextColor={colors.textTertiary}
                maxLength={RECIPE_TAG_MAX_LENGTH}
                returnKeyType="done"
                autoCapitalize="none"
                accessibilityLabel="New tag name"
              />
            ) : (
              // Neutral, not accent: it sits at the end of a row of chips that
              // tint themselves from tagPalette, whose first colour *is* the
              // accent — an accent pill there reads as one more tag.
              <InlineAction icon="add" label="Add tag" variant="neutral" onPress={() => setAddingTag(true)} />
            )}
          </View>
          {tagSuggestions.length > 0 && (
            <View style={styles.tagSuggestions}>
              {tagSuggestions.slice(0, 8).map(tag => (
                <TouchableOpacity
                  key={tag}
                  style={styles.tagSuggestion}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setTagsDraft(prev => toggleRecipeTag(prev, tag)); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Add tag ${tag}`}
                >
                  <Text style={styles.tagSuggestionText}>{tag}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </CollapsibleField>
        <EditorRow
          icon="alarm-outline"
          label="Prep time"
          value={prepOpen ? undefined : (prepMinutes !== null ? formatDuration(prepMinutes) : undefined)}
          hint="Chopping, marinating and other work before the cook clock starts. It has its own timer on the recipe page."
          expanded={prepOpen}
          onPress={() => { animateLayout(); setPrepOpen(v => !v); }}
          onClear={prepMinutes !== null ? () => { setPrepMinutesDraft(null); setPrepOpen(false); } : undefined}
        />
        {prepOpen && (
          <View style={styles.stepperRow}>
            <CountStepper
              value={prepMinutes !== null ? Math.round(prepMinutes / DURATION_STEP_MINUTES) : null}
              onChange={units => setPrepMinutesDraft(units === null ? null : units * DURATION_STEP_MINUTES)}
              min={1}
              max={DURATION_MAX_MINUTES / DURATION_STEP_MINUTES}
              allowNull
              emptyLabel="—"
              label="Prep time"
              format={units => formatDuration(units * DURATION_STEP_MINUTES)}
              describeValue={units => (units === null ? 'not set' : formatDuration(units * DURATION_STEP_MINUTES))}
            />
          </View>
        )}
        <EditorRow
          icon="time-outline"
          label="Cook time"
          value={durationOpen ? undefined : (estimatedMinutes !== null ? formatDuration(estimatedMinutes) : undefined)}
          hint="How long this takes once the cook clock starts. Also sets the cook timer’s countdown on the recipe page."
          expanded={durationOpen}
          onPress={() => { animateLayout(); setDurationOpen(v => !v); }}
          onClear={estimatedMinutes !== null ? () => { setEstimatedMinutesDraft(null); setDurationOpen(false); } : undefined}
        />
        {durationOpen && (
          <View style={styles.stepperRow}>
            <CountStepper
              value={estimatedMinutes !== null ? Math.round(estimatedMinutes / DURATION_STEP_MINUTES) : null}
              onChange={units => setEstimatedMinutesDraft(units === null ? null : units * DURATION_STEP_MINUTES)}
              min={1}
              max={DURATION_MAX_MINUTES / DURATION_STEP_MINUTES}
              allowNull
              emptyLabel="—"
              label="Cook time"
              format={units => formatDuration(units * DURATION_STEP_MINUTES)}
              describeValue={units => (units === null ? 'not set' : formatDuration(units * DURATION_STEP_MINUTES))}
            />
          </View>
        )}
        {(prepMinutes !== null || estimatedMinutes !== null) && (
          <Text style={styles.totalTimeHint}>
            Total {formatDuration(totalMinutes({ prepMinutes, estimatedMinutes })!)}
            {prepMinutes !== null && estimatedMinutes !== null
              ? ` (${formatDuration(prepMinutes)} prep + ${formatDuration(estimatedMinutes)} cook)`
              : ''}
          </Text>
        )}
        <EditorRow
          icon="person-outline"
          label="Author"
          value={authorOpen ? undefined : (author.trim() || undefined)}
          expanded={authorOpen}
          onPress={() => { animateLayout(); setAuthorOpen(v => !v); }}
          onClear={author.trim() ? () => { setAuthorDraft(''); setAuthorOpen(false); } : undefined}
        />
        {authorOpen && (
          <TextField
            style={styles.urlInput}
            value={author}
            onChangeText={setAuthorDraft}
            onSubmitEditing={() => confirmField(setAuthorOpen)}
            placeholder="e.g. Alison Roman"
            placeholderTextColor={colors.textTertiary}
            maxLength={RECIPE_SOURCE_MAX_LENGTH}
            returnKeyType="done"
            accessibilityLabel="Recipe author"
          />
        )}
        {authorOpen && authorSuggestions.length > 0 && (
          <View style={styles.suggestionChips}>
            {authorSuggestions.map(value => (
              <HoverTouchable
                key={value}
                style={styles.suggestionChip}
                activeOpacity={interaction.activeOpacity}
                onPress={() => { setAuthorDraft(value); confirmField(setAuthorOpen); }}
                accessibilityRole="button"
                accessibilityLabel={`Use author ${value}`}
              >
                <Text style={styles.suggestionChipText} numberOfLines={1}>{value}</Text>
              </HoverTouchable>
            ))}
          </View>
        )}
        <EditorRow
          icon="newspaper-outline"
          label="Source"
          value={sourceOpen ? undefined : (sourceValue || undefined)}
          caption={sourceDetail || undefined}
          expanded={sourceOpen}
          onPress={() => { animateLayout(); setSourceOpen(v => !v); }}
          // Clears all three, since all three are what the row now reads as —
          // dropping the name alone would leave it saying "Cookbook".
          onClear={sourceValue
            ? () => { setSourceDraft(''); setSourceTypeDraft(null); setSourcePageDraft(''); setSourceOpen(false); }
            : undefined}
        />
        {sourceOpen && (
          <View style={[styles.pillRow, styles.pillRowSpaced]}>
            {RECIPE_SOURCE_TYPES.map(type => (
              <HoverTouchable
                key={type}
                style={[styles.pill, sourceType === type && styles.pillActiveNeutral]}
                activeOpacity={interaction.activeOpacity}
                onPress={() => {
                  haptics.tap();
                  setSourceTypeDraft(sourceType === type ? null : type);
                }}
                accessibilityRole="button"
                accessibilityLabel={RECIPE_SOURCE_TYPE_LABELS[type]}
                accessibilityState={{ selected: sourceType === type }}
              >
                <Text style={[styles.pillText, sourceType === type && styles.pillTextActive]}>
                  {RECIPE_SOURCE_TYPE_LABELS[type]}
                </Text>
              </HoverTouchable>
            ))}
          </View>
        )}
        {sourceOpen && (
          <TextField
            style={styles.urlInput}
            value={source}
            onChangeText={setSourceDraft}
            onSubmitEditing={() => confirmField(setSourceOpen)}
            placeholder="e.g. NYT Cooking"
            placeholderTextColor={colors.textTertiary}
            maxLength={RECIPE_SOURCE_MAX_LENGTH}
            returnKeyType="done"
            accessibilityLabel="Recipe source"
          />
        )}
        {sourceOpen && sourceType === 'cookbook' && (
          <View style={styles.pageRow}>
            <Text style={styles.pageLabel}>Page</Text>
            <TextField
              style={styles.pageInput}
              value={sourcePage}
              onChangeText={setSourcePageDraft}
              onSubmitEditing={() => confirmField(setSourceOpen)}
              placeholder="e.g. 142"
              placeholderTextColor={colors.textTertiary}
              maxLength={RECIPE_PAGE_MAX_LENGTH}
              returnKeyType="done"
              accessibilityLabel="Cookbook page number"
            />
          </View>
        )}
        {sourceOpen && sourceSuggestions.length > 0 && (
          <View style={styles.suggestionChips}>
            {sourceSuggestions.map(value => (
              <HoverTouchable
                key={value}
                style={styles.suggestionChip}
                activeOpacity={interaction.activeOpacity}
                onPress={() => {
                  setSourceDraft(value);
                  // A book brings its author with it — picking "Sweet" and then
                  // being asked who wrote it is the retyping the shelf exists
                  // to stop.
                  const book = cookbooks.find(c => c.title === value);
                  if (sourceType === 'cookbook' && book) setAuthorDraft(book.author ?? '');
                  confirmField(setSourceOpen);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Use source ${value}`}
              >
                <Text style={styles.suggestionChipText} numberOfLines={1}>{value}</Text>
              </HoverTouchable>
            ))}
          </View>
        )}
        <EditorRow
          icon="link-outline"
          label="Link"
          value={linkOpen ? undefined : (url.trim() || undefined)}
          expanded={linkOpen}
          onPress={() => { animateLayout(); setLinkOpen(v => !v); }}
          onClear={url.trim() ? () => { setUrl(''); setLinkOpen(false); } : undefined}
        />
        {linkOpen && (
          <TextField
            style={styles.urlInput}
            value={url}
            onChangeText={setUrl}
            onSubmitEditing={() => confirmField(setLinkOpen)}
            placeholder="e.g. example.com/chili-recipe"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            keyboardType="url"
            returnKeyType="done"
            accessibilityLabel="Recipe link"
          />
        )}
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.groupLabel}>Notes</Text>
        <TextField
          style={styles.notesInput}
          value={notes}
          onChangeText={setNotesDraft}
          placeholder="e.g. method, timings, what you’d change next time"
          placeholderTextColor={colors.textTertiary}
          multiline
          textAlignVertical="top"
          accessibilityLabel="Recipe notes"
        />
      </View>
    </EditorSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.separator,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xl * 2,
  },
  titleInput: {
    color: colors.text,
    fontSize: font.xl,
    fontWeight: fontWeight.semibold,
    // A box height rather than lineHeight: RN puts lineHeight straight onto the
    // iOS paragraph style with no baseline offset, sitting the glyphs low.
    minHeight: 44,
  },
  // Same treatment as CollapsibleField's own `hint` — this sheet has no field
  // for ingredients/steps/components to attach the explanation to, so it runs
  // as its own line instead of inside a row.
  contentHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    lineHeight: 16,
  },
  sectionCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  groupLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingTop: spacing.sm,
  },
  ovenUnitRow: {
    paddingVertical: spacing.sm,
  },
  ovenRefused: {
    color: colors.redText,
    fontSize: font.sm,
    paddingLeft: ROW_CONTENT_INDENT,
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  stepperLabel: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  // Same tag treatment as TaskEditor's — a tag chip looks the same wherever
  // tags are edited in this app.
  tagRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    alignItems: 'center', paddingBottom: spacing.sm,
  },
  tagChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full,
  },
  tagDot: { width: 6, height: 6, borderRadius: 3 },
  tagChipText: { fontSize: font.sm, fontWeight: fontWeight.medium },
  tagInput: {
    color: colors.text, fontSize: font.sm,
    borderBottomWidth: 1, borderBottomColor: colors.accent,
    paddingVertical: 4, paddingHorizontal: 4, minWidth: 80,
  },
  tagSuggestions: {
    flexDirection: 'row', flexWrap: 'wrap',
    gap: spacing.xs, paddingBottom: spacing.sm,
  },
  tagSuggestion: {
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: radius.full, backgroundColor: colors.bgTertiary,
  },
  tagSuggestionText: { color: colors.textSecondary, fontSize: font.xs },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, paddingBottom: spacing.sm },
  // Only for Source, which sits directly under its EditorRow — Meal type's
  // use is inside a CollapsibleField, which already spaces its own children.
  pillRowSpaced: { paddingTop: spacing.sm, paddingLeft: ROW_CONTENT_INDENT },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
  },
  pillActiveNeutral: { backgroundColor: colors.accentFill },
  pillText: { color: colors.text, fontSize: font.sm, fontWeight: '500' },
  pillTextActive: { color: colors.onAccent, fontWeight: '600' },
  // Every one of these sits under an EditorRow, so they all take the indent.
  weighInWrap: { marginLeft: ROW_CONTENT_INDENT, marginRight: spacing.md, marginBottom: spacing.sm },
  urlInput: {
    color: colors.text,
    fontSize: font.md,
    paddingVertical: spacing.sm,
    paddingLeft: ROW_CONTENT_INDENT,
    paddingRight: spacing.md,
    minHeight: 40,
  },
  notesInput: {
    color: colors.text,
    fontSize: font.md,
    paddingVertical: spacing.sm,
    minHeight: 96,
  },
  // Shared by Source's and Author's suggestion rows — both are the identical
  // "pick a value already used elsewhere" chip.
  suggestionChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingBottom: spacing.sm,
    paddingLeft: ROW_CONTENT_INDENT,
    paddingRight: spacing.md,
  },
  suggestionChip: {
    backgroundColor: colors.bgSunken,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    maxWidth: 220,
  },
  suggestionChipText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  totalTimeHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    textAlign: 'right',
    paddingBottom: spacing.sm,
  },
  pageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.sm,
    paddingLeft: ROW_CONTENT_INDENT,
    paddingRight: spacing.md,
  },
  pageLabel: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  pageInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.separator,
    paddingVertical: 4,
  },
});
