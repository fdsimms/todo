import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSheetOpening } from '../hooks/useSheetOpening';
import {
  Keyboard,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { useShallow } from 'zustand/react/shallow';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, lineHeight, border, iconSize, interaction, type Colors } from '../theme';
import {
  MIN_MEAL_IDEAS, mealIdeaRecipeDraft, recentlyCookedTitles, type MealIdea,
} from '../utils/mealIdeas';
import { suggestMealIdeas, draftMealRecipe, describeAIError } from '../services/aiSuggestions';
import { useRecipeStore } from '../store/useRecipeStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { InlineAction } from './InlineAction';
import { Skeleton } from './Skeleton';
import { GhostIdeaRows } from './SkeletonRows';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { haptics } from '../utils/haptics';
import { recipeInBook, recipeNameKey } from '../utils/recipeUtils';
import { confirmDiscard } from '../utils/confirmDiscard';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { FieldLabel } from './FieldLabel';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The new recipe's id — the caller navigates. */
  onCreated: (recipeId: string) => void;
}

/**
 * The Recipes FAB's fourth way in, alongside the three imports: no source to
 * read from, just a description of what's wanted. Two steps, deliberately —
 * a bare "Invent" tap with no way to steer it would either invent something
 * nobody asked for or take another round trip to fix. Same shape as the idea
 * half of `SuggestMealsSheet` (a hint, a generate tap, a dashed-border idea
 * row), reused rather than reinvented: `suggestMealIdeas`/`draftMealRecipe`
 * are the same calls, gated behind the same `mealIdeas` AI feature toggle.
 *
 * **One tap on an idea both drafts and creates it — there is no separate
 * review step.** This sheet only ever makes one recipe per open (like "New
 * recipe" and the three imports), so there's nothing to batch and nothing
 * for a second "Save" button to mean. That matches `SuggestMealsSheet`'s own
 * idea rows, which commit the same way: a blind save that becomes a fully
 * editable recipe in the box afterward, not a preview to approve first.
 * Every recipe this creates is stamped `source: 'AI generated'` — see
 * `mealIdeaRecipeDraft`.
 */
export function InventRecipeSheet({ visible, onClose, onCreated }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  const addRecipe = useRecipeStore(s => s.addRecipe);
  const addStructuredIngredients = useRecipeStore(s => s.addStructuredIngredients);
  const setNotes = useRecipeStore(s => s.setNotes);
  const setSource = useRecipeStore(s => s.setSource);
  const addStep = useRecipeStore(s => s.addStep);
  const addPrepTask = useRecipeStore(s => s.addPrepTask);
  const updatePrepTask = useRecipeStore(s => s.updatePrepTask);
  const aisleOrder = useGroceryStore(useShallow(s => s.aisleOrder));

  const [hints, setHints] = useState('');
  // Ideas live only as long as the sheet does — a proposal, not data.
  const [ideas, setIdeas] = useState<MealIdea[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  /** Which idea is being drafted right now, for its row's spinner. */
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [createErrors, setCreateErrors] = useState<Map<string, string>>(new Map());
  const hintsInputRef = useRef<TextInput>(null);
  // Which opening of the sheet a request belongs to, for an idea or a draft
  // that comes back after a Cancel: a cancelled draft used to still create its
  // recipe and open it. See `createFromIdea`.
  const openings = useSheetOpening(visible);

  useEffect(() => {
    if (visible) return;
    setHints('');
    setIdeas([]);
    setGenerating(false);
    setGenerateError(null);
    setCreatingKey(null);
    setCreateErrors(new Map());
  }, [visible]);

  // The sheet stays mounted across opens, so a bare `autoFocus` on the hints
  // field would only ever fire once.
  useEffect(() => {
    if (visible) hintsInputRef.current?.focus();
  }, [visible]);

  const generate = useCallback(async () => {
    const opening = openings.begin();
    setGenerating(true);
    setGenerateError(null);
    try {
      const recent = recentlyCookedTitles(recipes, new Date());
      const result = await suggestMealIdeas([], recent, MIN_MEAL_IDEAS, hints, []);
      // Closed while the ideas were being written (Cancel, or a swipe down):
      // the reset on close already cleared the list, and a batch landing after
      // it was the next opening's first screen. Same guard createFromIdea
      // keeps for a draft.
      if (!openings.isCurrent(opening)) return;
      // suggestMealIdeas only dedupes against the titles it was handed
      // (recently cooked); a dish already in the box under any other name
      // isn't "new" just because it wasn't cooked lately. Keyed the way the
      // box itself is (`recipeNameKey`), so "Chicken taco" is held back when
      // "Chicken Tacos" is saved rather than offered and then refused.
      const owned = new Set(recipes.map(r => r.nameKey));
      setIdeas(result.filter(i => !owned.has(recipeNameKey(i.title))));
    } catch (e) {
      if (!openings.isCurrent(opening)) return;
      setIdeas([]);
      setGenerateError(describeAIError(e));
    } finally {
      // The reset on close already lowered it, and the next opening may have
      // a request of its own under way.
      if (openings.isCurrent(opening)) setGenerating(false);
    }
  }, [recipes, hints]);

  const dismissIdea = (idea: MealIdea) => {
    haptics.tap();
    setIdeas(prev => prev.filter(i => i.id !== idea.id));
    setCreateErrors(prev => {
      if (!prev.has(idea.id)) return prev;
      const next = new Map(prev);
      next.delete(idea.id);
      return next;
    });
  };

  /**
   * Drafts an idea's shopping list and method, then saves it as a real
   * recipe and hands the sheet's caller the id to navigate to — same
   * addRecipe/addStructuredIngredients/setNotes/setSource/addStep/
   * addPrepTask sequence `SuggestMealsSheet.saveIdeaAsRecipe` uses for an
   * accepted idea there. A failure leaves the row in place with an inline
   * error, retried by tapping it again.
   */
  const createFromIdea = useCallback(async (idea: MealIdea) => {
    const opening = openings.begin();
    haptics.tap();
    setCreatingKey(idea.id);
    setCreateErrors(prev => {
      if (!prev.has(idea.id)) return prev;
      const next = new Map(prev);
      next.delete(idea.id);
      return next;
    });
    // Already in the box (saved since the ideas came back, say): open it
    // rather than paying for a draft the box will refuse. A drafted recipe is
    // filed under no book, so that's the only place a clash can be.
    const owned = recipeInBook(recipes, idea.title, null);
    if (owned) {
      haptics.success();
      setCreatingKey(null);
      Keyboard.dismiss();
      onClose();
      onCreated(owned.id);
      return;
    }
    try {
      const drafted = await draftMealRecipe(idea.title, [...aisleOrder], null);
      // Closed while the draft was being written (Cancel, or a swipe down):
      // nothing is saved and nothing is opened. Without this the recipe was
      // created and navigated into anyway, after the person had said no.
      if (!openings.isCurrent(opening)) return;
      const draft = mealIdeaRecipeDraft(idea, drafted.ingredients, drafted);
      if (!draft.name) throw new Error('IDEA_NAME_EMPTY');
      // addRecipe refuses a name already filed under no book; land on the
      // existing recipe rather than telling the user no, and open it as it
      // is. The draft is for a new recipe: appending its ingredients, steps
      // and notes onto the one she already has would rewrite it.
      const recipe = addRecipe(draft.name);
      if (!recipe) {
        const existing = recipeInBook(recipes, draft.name, null);
        if (!existing) throw new Error('IDEA_SAVE_FAILED');
        haptics.success();
        setCreatingKey(null);
        Keyboard.dismiss();
        onClose();
        onCreated(existing.id);
        return;
      }
      if (draft.ingredients.length > 0) addStructuredIngredients(recipe.id, draft.ingredients);
      if (draft.notes) setNotes(recipe.id, draft.notes);
      setSource(recipe.id, draft.source);
      draft.steps.forEach(step => addStep(recipe.id, step));
      draft.prepTasks.forEach(task => {
        const added = addPrepTask(recipe.id, task.title);
        if (added && task.offsetDays !== added.offsetDays) {
          updatePrepTask(recipe.id, added.id, { offsetDays: task.offsetDays });
        }
      });
      haptics.success();
      setCreatingKey(null);
      Keyboard.dismiss();
      onClose();
      onCreated(recipe.id);
    } catch (e) {
      if (!openings.isCurrent(opening)) return;
      setCreatingKey(null);
      const message = e instanceof Error && e.message === 'IDEA_NAME_EMPTY'
        ? 'That idea has no usable name. Tap More ideas to try again.'
        : e instanceof Error && e.message === 'IDEA_SAVE_FAILED'
          ? 'Couldn’t save that to your recipe box.'
          : describeAIError(e);
      setCreateErrors(prev => new Map(prev).set(idea.id, message));
    }
  }, [
    aisleOrder, addRecipe, recipes, addStructuredIngredients,
    setNotes, setSource, addStep, addPrepTask, updatePrepTask, onClose, onCreated,
  ]);

  // A typed hint and a generated batch are both real work a swipe-down would
  // otherwise drop with no dialog.
  const handleCancel = () => {
    const dirty = hints.trim() !== '' || ideas.length > 0;
    if (!dirty) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); });
  };

  const renderIdeaRow = (idea: MealIdea) => {
    const isCreating = creatingKey === idea.id;
    const error = createErrors.get(idea.id) ?? null;
    const disabled = creatingKey !== null;
    return (
      <TouchableOpacity
        key={idea.id}
        style={[styles.row, styles.ideaRow]}
        activeOpacity={interaction.activeOpacity}
        onPress={() => createFromIdea(idea)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`Add ${idea.title} to your recipe box. ${idea.blurb}`}
      >
        <View style={styles.body}>
          <View style={styles.ideaTitleRow}>
            <Ionicons name="sparkles" size={iconSize.xs} color={colors.purple} />
            <Text style={styles.name} numberOfLines={1}>{idea.title}</Text>
          </View>
          <Text style={styles.meta} numberOfLines={2}>
            {idea.blurb || 'A new recipe idea.'}
          </Text>
          {!!error && <Text style={styles.ideaError}>{error}</Text>}
        </View>
        {isCreating ? (
          <ActivityIndicator color={colors.purple} />
        ) : (
          <View style={styles.ideaActions}>
            <HoverTouchable
              onPress={() => dismissIdea(idea)}
              activeOpacity={interaction.activeOpacity}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`Dismiss ${idea.title}`}
              hitSlop={8}
            >
              <Ionicons name="close-circle-outline" size={iconSize.md} color={colors.textTertiary} />
            </HoverTouchable>
            <Ionicons
              name="add-circle-outline"
              size={iconSize.md}
              color={disabled ? colors.textTertiary : colors.purple}
            />
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title="Suggest recipes"
          icon="sparkles"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={72} />}
          right={<View style={styles.headerSpacer} />}
        />

        <ScrollView
          ref={keyboardScroll.ref}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          {ideas.length === 0 && !generateError && (
            <Text style={styles.intro}>
              Describe what you want and Claude suggests dishes. Tap one to add it
              to your recipe box with ingredients and a method.
            </Text>
          )}

          {!generating && (
            <>
              <FieldLabel>Preferences</FieldLabel>
              <TextField
                ref={hintsInputRef}
                style={styles.hintInput}
                value={hints}
                onChangeText={setHints}
                placeholder="e.g. quick, vegetarian, use up spinach"
                placeholderTextColor={colors.textTertiary}
                returnKeyType="done"
                onSubmitEditing={() => { if (!generating) generate(); }}
                accessibilityLabel="What kind of recipe to suggest"
              />
            </>
          )}

          {generating ? (
            <>
              <View style={styles.generating}>
                <ActivityIndicator color={colors.purple} />
                <Text style={styles.generatingText}>Thinking up recipes…</Text>
              </View>
              {ideas.length === 0 && (
                <Skeleton style={styles.ghosts}>
                  <GhostIdeaRows rowStyles={styles} />
                </Skeleton>
              )}
            </>
          ) : generateError ? (
            <View style={styles.generateError}>
              <Text style={styles.generateErrorText}>{generateError}</Text>
              <InlineAction
                style={styles.generateRetry}
                label="Try again"
                icon="refresh"
                variant="neutral"
                surface="page"
                onPress={() => { haptics.tap(); generate(); }}
                accessibilityLabel="Suggest recipe ideas again"
              />
            </View>
          ) : (
            <View style={styles.ideaCta}>
              <InlineAction
                label={ideas.length > 0 ? 'More ideas' : 'Suggest recipes'}
                icon={ideas.length > 0 ? 'refresh' : 'sparkles-outline'}
                tint={colors.purpleText}
                onPress={() => { haptics.tap(); generate(); }}
                accessibilityLabel={ideas.length > 0
                  ? 'Suggest more recipe ideas'
                  : 'Suggest recipe ideas with Claude'}
              />
            </View>
          )}

          {ideas.map(renderIdeaRow)}
        </ScrollView>
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: border.hairline,
    borderBottomColor: colors.separator,
  },
  // Balances the Cancel button's own minWidth so the title stays centered.
  headerSpacer: { width: 72 },
  list: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
  intro: { color: colors.textTertiary, fontSize: font.sm, lineHeight: lineHeight.sm, paddingBottom: spacing.xs },
  // No lineHeight on a TextInput — see CLAUDE.md; minHeight is what keeps the
  // box from resizing.
  hintInput: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 40,
    color: colors.text,
    fontSize: font.md,
  },
  ideaCta: { alignItems: 'flex-start' },
  generating: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  generatingText: { fontSize: font.sm, color: colors.textSecondary },
  // The list's own gap, which the gray rows are one level too deep to get.
  ghosts: { gap: spacing.sm },
  generateError: { gap: spacing.sm, alignItems: 'flex-start' },
  generateRetry: { alignSelf: 'flex-end', marginTop: spacing.xs },
  generateErrorText: { fontSize: font.sm, color: colors.redText, lineHeight: lineHeight.sm },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.bgSecondary,
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
  },
  // Same dashed-purple "provisional" treatment SuggestMealsSheet's idea rows
  // use, so an invented dish reads the same way on either surface.
  ideaRow: {
    borderWidth: border.sm,
    borderStyle: 'dashed',
    borderColor: `${colors.purple}66`,
  },
  body: { flex: 1, gap: spacing.xxs },
  ideaTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  name: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
  meta: { fontSize: font.xs, color: colors.textTertiary, lineHeight: lineHeight.xs },
  ideaActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ideaError: { fontSize: font.xs, color: colors.redText, marginTop: spacing.xs },
});
