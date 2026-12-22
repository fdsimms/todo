import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Animated,
  PanResponder,
  StyleSheet,
  Keyboard,
  Platform,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { FactLines } from './FactLines';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ThumbIcon } from './ThumbIcon';
import { useShallow } from 'zustand/react/shallow';
import { SafeBlurView } from './SafeBlurView';
import { SheetScrim } from './SheetScrim';
import { EmptyState } from './EmptyState';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, animation, interaction, sheetBottomInset, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { useRecipeStore } from '../store/useRecipeStore';
import { rankRecipes, recipeRowFacts, cleanRecipeName, sharedRecipeNameKeys, sortRecipesForDisplay } from '../utils/recipeUtils';
import { recipeMap } from '../utils/recipeComponents';
import { RECIPE_NAME_MAX_LENGTH } from '../types';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { useFilterField } from '../hooks/useFilterField';
import { FieldClearButton } from './FieldClearButton';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayDock } from '../utils/frameWidth';
import { TextField } from './TextField';

export interface MealReplacement {
  recipeId: string | null;
  title: string;
}

interface Props {
  visible: boolean;
  /** How many entries this replaces — drives the sheet's title and hint. */
  count: number;
  /**
   * Overrides the title and hint the count would give. Set when the sheet is
   * opened on one meal from its own sheet rather than on a selection, where
   * "every selected meal" names something the user never did (#2911).
   */
  title?: string;
  hint?: string;
  onReplace: (replacement: MealReplacement) => void;
  onClose: () => void;
}

/** Enough to scan without virtualizing; the search field reaches the rest. */
const MAX_ROWS = 30;

/**
 * The bulk-selection "Replace item" sheet (#1110): swaps the recipe or
 * free-text title on every selected entry at once — the escape hatch for a
 * recipe that got renamed or retired while it was still on the plan, applied
 * across every occurrence in one pass instead of opening each planned meal
 * to fix it by hand.
 *
 * It is also the one planned meal's own swap, off MealEntrySheet's "Replace
 * meal" row (#2911): the same `bulkReplaceItem` with a list of one, so the
 * night keeps its slot, its per-meal flags and its servings. Removing it and
 * planning again, which was the only way before, lost all three.
 *
 * Deliberately not RecipePickerSheet cut down: that sheet answers "what's for
 * dinner", so it carries a slot row and a fridge section neither question
 * this one asks — a bulk replacement doesn't touch which slot an entry sits
 * in, and pointing several different nights at the same tracked leftover
 * container is a stranger idea than the issue this shipped for (#1110) asked
 * for. Recipe-or-typed-text only, same search-and-list shape.
 */
export function MealReplaceItemSheet({ visible, count, title, hint, onReplace, onClose }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // Recipes another recipe shares a name with lead their subtitle with the book.
  const sharedNames = useMemo(() => sharedRecipeNameKeys(recipes), [recipes]);
  const libraryById = useMemo(() => recipeMap(recipes), [recipes]);
  const { query, clear: clearQuery, props: filterField, inputRef: searchInputRef } = useFilterField();
  const typed = cleanRecipeName(query);

  const matches = useMemo(() => {
    const ranked = query.trim()
      ? rankRecipes(query, recipes)
      : sortRecipesForDisplay(recipes);
    return ranked.slice(0, MAX_ROWS);
  }, [query, recipes]);

  // Same rule RecipePickerSheet uses: the typed line only earns its own row
  // when it isn't just the name of a recipe already offered above it.
  const showFreeText =
    !!typed && !matches.some(r => r.name.toLowerCase() === typed.toLowerCase());

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;
  const keyboardOffset = useRef(new Animated.Value(0)).current;

  // Without this, the card stays pinned to the physical bottom of the
  // screen while the keyboard is up, and a short result list (as few as
  // the one free-text row, once the query matches nothing) is entirely
  // covered by it — the sheet you're typing into disappears out from under
  // you. Same fix RecipePickerSheet already carries for the same shape.
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, e => {
      const height = e.endCoordinates?.height ?? 0;
      Animated.spring(keyboardOffset, {
        toValue: -height, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      Animated.spring(keyboardOffset, { toValue: 0, ...animation.spring.smooth, useNativeDriver: true }).start();
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    clearQuery();
    keyboardOffset.setValue(0);
    sheet.show();
    // Same fix as QuickSearchModal's own field: the sheet stays mounted
    // across opens, so nothing else focuses this one.
    searchInputRef.current?.focus();
  }, [visible]);

  const dismiss = (after?: () => void) => {
    Keyboard.dismiss();
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
      after?.();
    });
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) dismiss();
        else sheet.restore();
      },
    })
  ).current;

  const pick = (recipeId: string | null, title: string) => {
    haptics.success();
    dismiss(() => onReplace({ recipeId, title }));
  };

  const countLabel = `${count} meal${count === 1 ? '' : 's'}`;

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} />

      <Animated.View onLayout={sheet.onCardLayout} style={[styles.sheetOuter, { transform: [{ translateY: Animated.add(translateY, keyboardOffset) }] }]}>
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          <Text style={styles.sheetTitle} numberOfLines={2}>{title ?? `Replace ${countLabel}`}</Text>
          <Text style={styles.sheetHint}>
            {hint ?? 'Pick a recipe or type a name to replace the item on every selected meal.'}
          </Text>

          <View style={styles.searchWrap}>
            <Ionicons name="search" size={15} color={colors.textTertiary} />
            <TextField
              style={styles.searchInput}
              {...filterField}
              placeholder="Search recipes, or type a name"
              placeholderTextColor={colors.textTertiary}
              autoCorrect={false}
              maxLength={RECIPE_NAME_MAX_LENGTH}
              returnKeyType="done"
              onSubmitEditing={() => { if (typed) pick(null, typed); }}
              accessibilityLabel="Search recipes, or type a name"
            />
            <FieldClearButton query={query} onClear={clearQuery} />
          </View>

          <ScrollView style={styles.list} bounces={false} keyboardShouldPersistTaps="handled">
            {showFreeText && (
              <TouchableOpacity
                style={styles.row}
                onPress={() => pick(null, typed)}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Replace with ${typed}`}
              >
                <View style={[styles.rowIcon, { backgroundColor: colors.bgTertiary }]}>
                  <Ionicons name="create-outline" size={16} color={colors.textSecondary} />
                </View>
                <View style={styles.rowInfo}>
                  <Text style={styles.rowName} numberOfLines={1}>{typed}</Text>
                  <Text style={styles.rowHint}>Name only, no recipe</Text>
                </View>
                <Ionicons name="checkmark" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}

            {matches.length === 0 && !showFreeText ? (
              <View style={styles.emptyWrap}>
                <EmptyState
                  icon="restaurant-outline"
                  title={query.trim() ? 'No matches' : 'No recipes yet'}
                  subtitle={query.trim()
                    ? 'Nothing in your recipe box is called that.'
                    : 'Type what to replace it with. You don’t need a recipe.'}
                />
              </View>
            ) : (
              matches.map((recipe, idx) => (
                <React.Fragment key={recipe.id}>
                  {(idx > 0 || showFreeText) && <View style={styles.inlineSep} />}
                  <TouchableOpacity
                    style={styles.row}
                    onPress={() => pick(recipe.id, recipe.name)}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`Replace with ${recipe.name}. ${recipeRowFacts(recipe, null, { sharedName: sharedNames.has(recipe.nameKey), recipesById: libraryById }).join(', ')}`}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: colors.accentSubtle }]}>
                      <Ionicons name="restaurant-outline" size={16} color={colors.accent} />
                    </View>
                    <View style={styles.rowInfo}>
                      <Text style={styles.rowName} numberOfLines={1}>{recipe.name}</Text>
                      <FactLines style={styles.rowHint} facts={recipeRowFacts(recipe, null, { sharedName: sharedNames.has(recipe.nameKey), recipesById: libraryById })} />
                    </View>
                    {recipe.vote === 'loved' && <ThumbIcon size={13} color={colors.orangeText} />}
                  </TouchableOpacity>
                </React.Fragment>
              ))
            )}
          </ScrollView>
        </View>

        <TouchableOpacity style={styles.cancelCard} onPress={() => dismiss()} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
          <Text style={styles.cancelLabel}>{BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  // EmptyState brings its own centring, icon circle and type — this only has
  // to keep it off the sheet's edges and give it a tall enough box to centre
  // in. The ScrollView above is shrink-wrapped (`maxHeight` only, no
  // `flex: 1`), so it sizes to its content rather than stretching to fill
  // the sheet — a fixed `minHeight` here is what gives EmptyState's own
  // `flex: 1` something to grow into instead of collapsing to the top.
  emptyWrap: {
    minHeight: 240,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bgQuaternary,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.sm,
    flexShrink: 1,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  sheetHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xxs,
    paddingBottom: spacing.sm,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    paddingVertical: 8,
  },
  list: {
    maxHeight: 320,
    flexShrink: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowInfo: { flex: 1, gap: spacing.xxs },
  rowName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
  rowHint: { color: colors.textTertiary, fontSize: font.xs },
  inlineSep: {
    height: border.hairline,
    backgroundColor: colors.separator,
    marginLeft: spacing.md + 32 + spacing.md,
  },
  cancelCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingVertical: 18,
    alignItems: 'center',
  },
  cancelLabel: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
});
