import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { FactLines } from './FactLines';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import type { Recipe } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { useRecipeStore } from '../store/useRecipeStore';
import { recipeRowFacts, rankRecipes, sharedRecipeNameKeys, sortRecipesForDisplay } from '../utils/recipeUtils';
import { recipeMap, wouldCreateRecipeCycle } from '../utils/recipeComponents';
import { EmptyState } from './EmptyState';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { useFilterField } from '../hooks/useFilterField';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { FieldClearButton } from './FieldClearButton';
import { BUTTON_LABEL } from '../copy/shared';
import { TextField } from './TextField';

interface Props {
  visible: boolean;
  /**
   * The recipe a component is being added to — excluded from the list, and
   * the pivot for loop checks. Null when that recipe doesn't exist yet (an
   * import mid-flight, offering to link a reference before its parent is
   * saved) — there's nothing yet for a candidate to already be a component of,
   * or to loop back to, so both checks drop out and every recipe is eligible.
   */
  recipe: Recipe | null;
  onClose: () => void;
  onSelect: (component: Recipe) => void;
}

/**
 * Picks a recipe to use as a part of another — NestedTemplatePicker's shape,
 * with a search field because a recipe box gets longer than a template list
 * does.
 *
 * Ineligible candidates are shown disabled with the reason rather than
 * filtered out: "Mashed potatoes" not being in the list at all reads as it
 * having been deleted, when in fact it's already a component (or would make a
 * loop). Same call NestedTemplatePicker makes.
 */
export function RecipeComponentPicker({ visible, recipe, onClose, onSelect }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // Recipes another recipe shares a name with lead their subtitle with the book.
  const sharedNames = useMemo(() => sharedRecipeNameKeys(recipes), [recipes]);
  const libraryById = useMemo(() => recipeMap(recipes), [recipes]);

  const { query, clear: clearQuery, props: filterField } = useFilterField();
  // The results sit under a search field, so without this the keyboard covers
  // the last of them with no room to scroll them clear (see the hook's
  // `fieldAbove` note, and the same list in FoodLogEntrySheet).
  const listScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true, fieldAbove: true });
  useEffect(() => { if (visible) clearQuery(); }, [visible]);

  const alreadyUsed = useMemo(
    () => new Set(recipe ? recipe.components.map(c => c.recipeId) : []),
    [recipe]
  );

  const candidates = useMemo(() => {
    const byId = recipe ? recipeMap(recipes) : null;
    const ranked = query.trim()
      ? rankRecipes(query, recipes)
      : sortRecipesForDisplay(recipes);
    return ranked
      .filter(r => !recipe || r.id !== recipe.id)
      .map(candidate => ({
        recipe: candidate,
        reason: alreadyUsed.has(candidate.id)
          ? 'Already a component'
          : (recipe && byId && wouldCreateRecipeCycle(byId, recipe.id, candidate.id))
            ? 'Would create a loop'
            : null,
      }));
  }, [recipes, recipe, query, alreadyUsed]);

  const handleSelect = (candidate: Recipe) => {
    haptics.success();
    Keyboard.dismiss();
    onSelect(candidate);
    onClose();
  };

  const handleCancel = () => {
    Keyboard.dismiss();
    onClose();
  };

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title="Add a component"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={60} />}
          // Balances Cancel so the title stays optically centered.
          right={<View style={styles.headerSpacer} />}
        />

        {recipes.length <= (recipe ? 1 : 0) ? (
          <EmptyState
            icon="restaurant-outline"
            title="No other recipes"
            subtitle="Save the shared part as its own recipe first, then add it here."
          />
        ) : (
          <>
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={iconSize.sm} color={colors.textTertiary} />
              <TextField
                style={styles.searchInput}
                {...filterField}
                placeholder="Search recipes"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                returnKeyType="search"
                accessibilityLabel="Search recipes"
              />
              <FieldClearButton query={query} onClear={clearQuery} />
            </View>

            {candidates.length === 0 ? (
              <EmptyState
                icon="search-outline"
                title="Nothing matched"
                subtitle={`No recipe here is called “${query.trim()}” or uses it`}
              />
            ) : (
              <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" {...listScroll.props} ref={listScroll.ref}>
                {candidates.map(({ recipe: candidate, reason }) => (
                  <TouchableOpacity
                    key={candidate.id}
                    style={[styles.row, !!reason && styles.rowDisabled]}
                    onPress={() => !reason && handleSelect(candidate)}
                    disabled={!!reason}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`${candidate.name}. ${reason ?? recipeRowFacts(candidate, null, { sharedName: sharedNames.has(candidate.nameKey), recipesById: libraryById }).join(', ')}`}
                    accessibilityState={{ disabled: !!reason }}
                  >
                    <View style={[styles.icon, { backgroundColor: colors.accentSubtle }]}>
                      <Ionicons
                        name="restaurant-outline"
                        size={16}
                        color={reason ? colors.textTertiary : colors.accent}
                      />
                    </View>
                    <View style={styles.info}>
                      <Text style={[styles.name, !!reason && styles.nameDisabled]} numberOfLines={1}>
                        {candidate.name}
                      </Text>
                      <FactLines style={styles.hint} facts={reason ? [reason] : recipeRowFacts(candidate, null, { sharedName: sharedNames.has(candidate.nameKey), recipesById: libraryById })} />
                    </View>
                    {!reason && <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </>
        )}
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerSpacer: { minWidth: 60 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: font.md },
  list: { paddingVertical: spacing.sm, paddingBottom: spacing.xl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    marginHorizontal: spacing.md,
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: spacing.md,
  },
  rowDisabled: { opacity: 0.5 },
  icon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, gap: spacing.xxs },
  name: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
  nameDisabled: { color: colors.textTertiary },
  hint: { color: colors.textTertiary, fontSize: font.xs },
});
