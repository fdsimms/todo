import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Keyboard, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { groceryNameKey } from '../utils/groceryParse';
import { recipesUsingIngredient } from '../utils/recipeComponents';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { EmptyState } from './EmptyState';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetHeader } from './SheetHeader';
import type { GroceryItem } from '../types';
import { useFilterField } from '../hooks/useFilterField';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { FieldClearButton } from './FieldClearButton';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { BUTTON_LABEL } from '../copy/shared';
import { TextField } from './TextField';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';
import { FactRow } from './FactLines';

/** What a catalog list reads as before the sheet has ever been opened (see `useGroceryWhileOpen`). */
const NO_ROWS: never[] = [];

interface Props {
  visible: boolean;
  /** The item the merge was opened from — one side of the pair. */
  itemId: string | null;
  /**
   * Skip straight to the "which one to keep" step for this row, instead of
   * the search list — for a rename that collided with it, where the other
   * side of the pair is already known.
   */
  initialPickedId?: string | null;
  onClose: () => void;
  /**
   * Fired after a successful merge, with the id of the row that survived.
   * The caller — not this sheet — decides what that means for whatever it's
   * showing: GroceryItemSheet closes outright when its own item was the one
   * that lost, and just dismisses this picker otherwise.
   */
  onMerged: (survivorId: string) => void;
}

/**
 * "cilantro" and "coriander" are one item wearing two names — this is where
 * that gets fixed. Pick another catalog row, then pick which of the two
 * survives: the other one's purchases, store links, substitutes and recipe
 * references fold into it, and it's deleted. See useGroceryStore.mergeItems
 * for the field-by-field reconciliation this hands off to.
 *
 * Confirmed *and* shake-to-undoable — a merge folds enough state that both
 * earn their place, the same double coverage clearing the list or finishing
 * a trip get. The confirm is what "Forget this item" uses on its own for a
 * plainer delete; this one also gets the safety net.
 */
export function MergeItemSheet({ visible, itemId, initialPickedId, onClose, onMerged }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const items = useGroceryWhileOpen(visible, s => s.items, NO_ROWS);
  const mergeItems = useGroceryStore(s => s.mergeItems);
  const recipes = useRecipeStore(useShallow(s => s.recipes));

  const liveItem = items.find(i => i.id === itemId) ?? null;
  // Held through the dismissal (useSheetSubject): the caller clears the id in
  // the same onClose that drops `visible`, and a sheet torn out of the tree
  // can't hold its own close back (see noUnmountedSheet.test.ts).
  const item = useSheetSubject(liveItem);

  const { query, clear: clearQuery, props: filterField } = useFilterField();
  // The results sit under a search field, so without this the keyboard covers
  // the last of them with no room to scroll them clear (see the hook's
  // `fieldAbove` note, and the same list in FoodLogEntrySheet).
  const listScroll = useKeyboardInsetScroll<FlatList>({ ownsSheet: true, fieldAbove: true });
  const [pickedId, setPickedId] = useState<string | null>(null);

  // The sheet stays mounted with `visible` toggling, so a fresh open has to
  // reseed state rather than relying on a mount-time default.
  useEffect(() => {
    if (visible) {
      clearQuery();
      setPickedId(initialPickedId ?? null);
    }
  }, [visible, initialPickedId]);

  const picked = items.find(i => i.id === pickedId) ?? null;

  const typed = query.trim();
  const typedKey = groceryNameKey(typed) || typed.toLowerCase();

  const results = useMemo(() => {
    if (!item) return [];
    const pool = items.filter(i => i.id !== item.id);
    const matches = typed
      ? pool.filter(i => i.nameKey.includes(typedKey) || i.name.toLowerCase().includes(typed.toLowerCase()))
      : pool;
    return matches.slice().sort((a, b) => a.name.localeCompare(b.name));
  }, [items, item, typed, typedKey]);

  const reset = () => {
    clearQuery();
    setPickedId(null);
  };

  const handleClose = () => {
    Keyboard.dismiss();
    reset();
    onClose();
  };

  // What's at stake for this row, named rather than left implicit — the same
  // "names the parents first" discipline TemplateEditor's delete confirm
  // uses before a merge that can't be undone.
  const describeRow = (row: GroceryItem): string[] => {
    const parts: string[] = [];
    if (row.purchaseCount > 0) {
      parts.push(`${row.purchaseCount} ${row.purchaseCount === 1 ? 'purchase' : 'purchases'}`);
    }
    const usedIn = recipesUsingIngredient(row.nameKey, recipes).length;
    if (usedIn > 0) parts.push(`${usedIn} ${usedIn === 1 ? 'recipe' : 'recipes'}`);
    return parts.length > 0 ? parts : ['No purchases yet'];
  };

  const confirmKeep = (survivor: GroceryItem, loser: GroceryItem) => {
    confirmDelete({
      title: `Merge ${loser.name} into ${survivor.name}?`,
      message: `${loser.name}’s purchases, store links and recipes combine into ${survivor.name}, ` +
        `and ${loser.name} is deleted.`,
      confirmLabel: 'Merge',
      onConfirm: () => {
        mergeItems(loser.id, survivor.id);
        haptics.warning();
        Keyboard.dismiss();
        reset();
        onMerged(survivor.id);
      },
    });
  };

  if (!item) return null;

  const renderRow = ({ item: row }: { item: GroceryItem }) => (
    <TouchableOpacity
      style={styles.row}
      activeOpacity={interaction.activeOpacity}
      onPress={() => { haptics.tap(); setPickedId(row.id); }}
      accessibilityRole="button"
      accessibilityLabel={`Merge ${item.name} with ${row.name}`}
    >
      <Text style={styles.rowName} numberOfLines={1}>{row.name}</Text>
      <Text style={styles.rowMeta} numberOfLines={1}>{row.aisle}</Text>
    </TouchableOpacity>
  );

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleClose}>
      <View style={styles.root}>
        <SheetHeader
          title={`Merge ${item.name}`}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleClose} minWidth={64} />}
          right={<View style={styles.headerSpacer} />}
        />

        {picked ? (
          <View style={styles.body}>
            <Text style={styles.caption}>
              Pick which one to keep. The other’s history is combined into it, and the other
              is deleted.
            </Text>

            {[item, picked].map(row => (
              <TouchableOpacity
                key={row.id}
                style={styles.keepRow}
                activeOpacity={interaction.activeOpacity}
                onPress={() => confirmKeep(row, row.id === item.id ? picked : item)}
                accessibilityRole="button"
                accessibilityLabel={`Keep ${row.name}`}
              >
                <View style={styles.keepBody}>
                  <Text style={styles.keepName} numberOfLines={1}>{row.name}</Text>
                  <FactRow style={styles.keepMeta} facts={describeRow(row)} />
                </View>
                <Text style={styles.keepAction}>Keep</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <>
            <Text style={styles.caption}>
              Pick the other catalog item that’s really {item.name.toLowerCase()}. Its purchases,
              store links and recipes will combine with this one.
            </Text>

            <View style={styles.searchWrap}>
              <Ionicons name="search" size={iconSize.sm} color={colors.textTertiary} />
              <TextField
                style={styles.search}
                {...filterField}
                placeholder="Find an item…"
                placeholderTextColor={colors.textTertiary}
                autoCorrect={false}
                spellCheck={false}
                autoCapitalize="none"
                accessibilityLabel="Find the item to merge with"
              />
              <FieldClearButton query={query} onClear={clearQuery} />
            </View>

            <FlatList
              {...listScroll.props}
              ref={listScroll.ref}
              data={results}
              keyExtractor={row => row.id}
              renderItem={renderRow}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={results.length === 0 ? styles.emptyContainer : styles.list}
              ListEmptyComponent={
                <EmptyState
                  icon="git-merge-outline"
                  title={typed ? 'Nothing matches' : 'Nothing to merge with yet'}
                  subtitle={
                    typed
                      ? 'Nothing in your catalog goes by that name.'
                      : 'A merge combines two items already in your catalog.'
                  }
                />
              }
            />
          </>
        )}
      </View>
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    headerSpacer: { minWidth: 64 },
    caption: {
      color: colors.textSecondary,
      fontSize: font.sm,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
    },
    // No lineHeight on a TextInput — RN maps it onto the iOS paragraph style
    // with no compensating baseline offset, so the glyphs sit low in the field
    // while the caret stays centered.
    search: { flex: 1, fontSize: font.md, color: colors.text, paddingVertical: spacing.sm + 2 },
    list: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.lg },
    emptyContainer: { flexGrow: 1, paddingHorizontal: spacing.md },
    row: {
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      marginBottom: spacing.sm,
    },
    rowName: { color: colors.text, fontSize: font.md },
    rowMeta: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.xxs },
    body: { padding: spacing.md },
    keepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.bgSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      marginTop: spacing.md,
    },
    keepBody: { flex: 1, marginRight: spacing.md },
    keepName: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
    keepMeta: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.xxs },
    keepAction: { color: colors.accent, fontSize: font.md, fontWeight: fontWeight.semibold },
  });
}
