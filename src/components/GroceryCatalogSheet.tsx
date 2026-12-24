import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  Keyboard,
  View,
  Text,
  TouchableOpacity,
  FlatList,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import { useColors } from '../theme/ThemeContext';
import {
  spacing,
  radius,
  font,
  fontWeight,
  border,
  iconSize,
  interaction,
  checkboxRadius,
  type Colors,
} from '../theme';
import { trolleyStateFor, itemsOnList, listedAnywhere } from '../utils/groceryLists';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { describeOtherNames } from '../utils/itemAliases';
import { rankedCatalogItems, catalogPruneCandidates, rankGrocerySuggestions } from '../utils/grocerySuggest';
import { describeForgetLoss, linkCounts } from '../utils/groceryFacts';
import { suppliesStockedFrom } from '../utils/supply';
import { useTaskStore } from '../store/useTaskStore';
import { itemIdsForShop, itemCountsByShop, linksForItem, primaryShopFor } from '../utils/groceryShops';
import { formatPrice, describePriceContext, lastPriceFor } from '../utils/groceryPrice';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { EmptyState } from './EmptyState';
import { InlineAction } from './InlineAction';
import { PillGroup } from './PillGroup';
import { GroceryItemSheet } from './GroceryItemSheet';
import { navigateToFoodSearchSettings } from './NutritionSearchSheet';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { confirmDiscard } from '../utils/confirmDiscard';
import type { GroceryItem } from '../types';
import { useFilterField } from '../hooks/useFilterField';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { FieldClearButton } from './FieldClearButton';
import { BUTTON_LABEL } from '../copy/shared';
import { TextField } from './TextField';
import { HoverTouchable } from './HoverTouchable';
import { useResetOnOpen } from '../hooks/useResetOnOpen';
import { FactRow } from './FactLines';
import { factLines } from '../utils/factLines';

const CHECKBOX_SIZE = 22;

interface Props {
  visible: boolean;
  onClose: () => void;
}


/** What a list reads as before the sheet has ever been opened. */
const NONE: never[] = [];

/**
 * The grocery catalog: every known item that isn't on the list right now, not
 * only what's been bought — search and the store filter also reach items
 * added by hand and never purchased (a substitute typed once, say). The
 * default, unfiltered view ranks by purchase history, best-first, which is
 * what the sheet is *for*: a weekly shop is mostly the same forty things, and
 * picking them off a ranked list beats typing them. Selection is a local Set
 * rather than useTaskSelection — that hook is Task-typed, and generifying it
 * for one caller costs more than the twenty lines here.
 */
export function GroceryCatalogSheet({ visible, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const navigation = useNavigation<any>();

  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // Read only while the sheet is up: see `useGroceryWhileOpen`.
  const items = useGroceryWhileOpen(visible, s => s.items, NONE);
  const listEntries = useGroceryWhileOpen(visible, s => s.listEntries, NONE);
  const activeListId = useGroceryStore(s => s.activeListId);
  const inTrolley = useMemo(
    () => trolleyStateFor(listEntries, activeListId),
    [listEntries, activeListId]
  );
  const shops = useGroceryWhileOpen(visible, s => s.shops, NONE);
  const itemShops = useGroceryWhileOpen(visible, s => s.itemShops, NONE);
  // For the prune offer's hasUserFacts test — an unrecoverable delete must be
  // able to see a brand or a substitute, not just a purchase count.
  const itemProducts = useGroceryWhileOpen(visible, s => s.itemProducts, NONE);
  const itemSubs = useGroceryWhileOpen(visible, s => s.itemSubs, NONE);
  const storeAliases = useGroceryWhileOpen(visible, s => s.storeAliases, NONE);
  const addExistingMany = useGroceryStore(s => s.addExistingMany);
  const addByName = useGroceryStore(s => s.addByName);
  const deleteItems = useGroceryStore(s => s.deleteItems);
  const currencySymbol = useSettingsStore(s => s.currencySymbol);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { query, clear: clearQuery, seed: seedQuery, props: filterField } = useFilterField();
  // The results sit under a search field, so without this the keyboard covers
  // the last of them with no room to scroll them clear (see the hook's
  // `fieldAbove` note, and the same list in FoodLogEntrySheet).
  const listScroll = useKeyboardInsetScroll<FlatList>({ ownsSheet: true, fieldAbove: true });
  const [shopFilter, setShopFilter] = useState<string | null>(null);
  // Nested rather than a sibling — a Modal presents from its React parent's
  // view controller, so a sibling would ask this sheet's own presenter for a
  // second presentation while this one is up.
  const [editingId, setEditingId] = useState<string | null>(null);

  // Nothing carries over between openings — a stale selection from last week
  // is a way to add things you didn't mean to.
  useResetOnOpen(visible, () => {
    setSelected(new Set());
    setShopFilter(null);
    setEditingId(null);
  });
  // An imperative write to the native field, so after the commit rather than
  // in useResetOnOpen's render.
  useEffect(() => {
    if (visible) clearQuery();
  }, [visible]);

  const now = useMemo(() => new Date(), [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Counted over the rows this sheet can show, which leaves out whatever is
  // already in the active trolley: counting those made "Costco 70" filter to 60.
  const shopCounts = useMemo(
    () => itemCountsByShop(items, itemShops, inTrolley),
    [items, itemShops, inTrolley]
  );
  // Only stores with something in them: a chip reading "Aldi (0)" is a filter
  // whose only outcome is an empty list. The active one stays, so adding its
  // last row can't take away the chip that turns the filter off.
  const filterShops = useMemo(
    () => shops.filter(s => (shopCounts.get(s.id) ?? 0) > 0 || s.id === shopFilter),
    [shops, shopCounts, shopFilter]
  );

  // Wrapping pills, not a horizontal scroll row — the same call
  // LogbookFilterSheet made for the same reason: a
  // scroll row hides options past what fits on screen behind a swipe nobody
  // is prompted to make. "All" is pinned so the no-filter option is never
  // buried behind PillGroup's "N more".
  const shopFilterOptions = useMemo(() => [
    {
      key: '__all__',
      label: 'All',
      selected: shopFilter === null,
      pinned: true,
      accessibilityLabel: 'All stores',
      onPress: () => {
        haptics.tap();
        setShopFilter(null);
      },
    },
    ...filterShops.map(shop => {
      const active = shop.id === shopFilter;
      const count = shopCounts.get(shop.id) ?? 0;
      return {
        key: shop.id,
        label: shop.name,
        suffix: ` ${count}`,
        selected: active,
        accessibilityLabel: `${shop.name}, ${count} ${count === 1 ? 'item' : 'items'}`,
        onPress: () => {
          haptics.tap();
          setShopFilter(active ? null : shop.id);
        },
      };
    }),
  ], [filterShops, shopFilter, shopCounts]);

  // Filter first, then rank. Ranking a filtered set is the same function on
  // fewer rows; filtering a ranked set would silently shrink the 50-row cap.
  const scoped = useMemo(() => {
    if (!shopFilter) return items;
    const ids = itemIdsForShop(shopFilter, itemShops, items);
    return items.filter(i => ids.has(i.id));
  }, [items, itemShops, shopFilter]);

  // No cap under a store filter: that set is already bounded, and its chip
  // said how many rows it holds. Capping it hid everything past 40 behind a
  // search nobody was told to make.
  const searched = useMemo(
    () => query.trim()
      ? rankGrocerySuggestions(query, scoped, now, shopFilter ? Infinity : 50, inTrolley)
      : null,
    [query, scoped, now, inTrolley, shopFilter],
  );
  const rows = useMemo(() => {
    if (searched) return searched.filter(s => !s.onList).map(s => s.item);
    // Scoped to the active list, not to "on any list": a staple already on the
    // list at home is exactly what Buy again should offer while you're
    // stocking a rental kitchen.
    return rankedCatalogItems(scoped, now, shopFilter ? Infinity : 40, inTrolley);
  }, [searched, scoped, now, inTrolley, shopFilter]);
  // Whether a search came up empty because everything it found is already on
  // the list, or because the catalog has nothing by that name. A typo used to
  // get the first answer too.
  const searchHidOnList = !!searched && searched.some(s => s.onList);
  // A search that found nothing by that name can offer to add the name itself.
  // Not under a store filter: that view is "what I buy at this store", and the
  // row this makes would not be linked to it.
  const offerTypedName = !!searched && !searchHidOnList && !shopFilter && rows.length === 0;

  // Deliberately over `items` and not `scoped`: the prune offer is about the
  // whole catalog, and scoping it to a store would offer to forget a subset
  // while the button still said how many were unused overall.
  const linked = useMemo(
    () => linkCounts({ products: itemProducts, subs: itemSubs, shops: itemShops, aliases: storeAliases }),
    [itemProducts, itemSubs, itemShops, storeAliases]
  );
  const pruneable = useMemo(
    // Against every trolley, not just the one at home: a prune is an
    // unrecoverable delete, and a row on the Airbnb list is shopping you are
    // about to do. See catalogPruneCandidates.
    () => catalogPruneCandidates(items, linked, now, 60, listedAnywhere(listEntries)),
    [items, linked, now, listEntries]
  );

  const toggle = useCallback((id: string) => {
    haptics.tap();
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleAdd = () => {
    if (selected.size === 0) return;
    addExistingMany([...selected]);
    haptics.success();
    Keyboard.dismiss();
    onClose();
  };

  /**
   * Adds what was typed straight to the list, quantity and all ("2 lb
   * margarine"), the way the add field on the list does, with its own undo.
   * The search is then re-seeded with the row's real name, so the empty state
   * flips to "All on the list" as the confirmation, and can't match nothing
   * again and offer the same add twice. Picks already ticked here stay ticked
   * for Add, which is still the one batch write.
   */
  const addTypedName = () => {
    const typed = query.trim();
    if (!typed) return;
    const item = addByName(typed);
    if (!item) { haptics.error(); return; }
    seedQuery(item.name);
  };

  // Picks made here aren't written anywhere until Add — a swipe-down with a
  // selection on screen would otherwise throw it away with no way back.
  const handleCancel = () => {
    if (selected.size === 0) { Keyboard.dismiss(); onClose(); return; }
    confirmDiscard(() => { Keyboard.dismiss(); onClose(); });
  };

  /**
   * The catalog's only per-item delete. The pruner beside it is a heuristic
   * sweep — never bought, months stale — and it can't reach the thing you
   * bought twice in March and never want to see suggested again. Same
   * selection the Add button uses, so a clean-up is the gesture you already
   * know with a different verb.
   */
  const confirmForget = () => {
    const names = items.filter(i => selected.has(i.id)).map(i => i.name);
    if (names.length === 0) return;
    // Read at the tap rather than subscribed to: nothing else on this sheet
    // needs the tasks or the aliases. See describeForgetLoss.
    const ids = [...selected];
    const grocery = useGroceryStore.getState();
    const tasks = useTaskStore.getState().tasks;
    const loss = describeForgetLoss(
      ids,
      { products: grocery.itemProducts, subs: grocery.itemSubs, aliases: grocery.storeAliases },
      items,
      ids.flatMap(id => suppliesStockedFrom(id, tasks)).map(t => t.title),
    );
    confirmDelete({
      title: `Forget ${names.length} ${names.length === 1 ? 'item' : 'items'}?`,
      message: `${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''}\n\nThis removes them from your catalog along with their purchase history. You can undo it right after.${loss ? `\n\n${loss}` : ''}`,
      confirmLabel: 'Forget',
      undoable: !loss,
      onConfirm: () => {
        deleteItems([...selected], { undoable: true });
        setSelected(new Set());
        haptics.warning();
      },
    });
  };

  const confirmPrune = () => {
    confirmDelete({
      title: `Forget ${pruneable.length} unused ${pruneable.length === 1 ? 'item' : 'items'}?`,
      message: `${pruneable.map(i => i.name).slice(0, 6).join(', ')}${pruneable.length > 6 ? '…' : ''}\n\nThese have never been bought and haven’t been added in months. You can undo it right after.`,
      confirmLabel: 'Forget',
      undoable: true,
      onConfirm: () => {
        deleteItems(pruneable.map(i => i.id), { undoable: true });
        haptics.warning();
      },
    });
  };

  const renderItem = ({ item }: { item: GroceryItem }) => {
    const isSelected = selected.has(item.id);
    // Suppressed while a store filter is on: every row would name the store
    // you just filtered to, which is a column of the same word.
    // Asked of the item's own links (`linksForItem`): both reads below look
    // only at those, and handed every link they were a pass over all of them
    // for each row drawn, on every tap and keystroke in the sheet.
    const ownLinks = linksForItem(itemShops, item.id);
    const usual = shopFilter ? null : primaryShopFor(item, ownLinks, shops);
    // Which price: the active store's own, if it has one, otherwise the
    // item's — same precedence the finish sheet already uses. Not shown at
    // all where nothing's ever been paid, rather than a "$0.00" that reads
    // as a real number.
    const priceMinor = lastPriceFor(item, shopFilter, ownLinks);
    const priceContext = priceMinor !== null ? describePriceContext(item, now) : null;
    const otherNames = describeOtherNames(item);
    return (
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.rowTapZone}
          activeOpacity={interaction.activeOpacity}
          onPress={() => toggle(item.id)}
          // Long-press still opens the same edit sheet as the ellipsis beside
          // it — same convention GroceryRow uses for its own rows, so a
          // catalog item is reachable for editing (brand, aisle, substitutes,
          // pantry) without leaving this sheet to do it from the list first.
          onLongPress={() => { haptics.impactMedium(); setEditingId(item.id); }}
          delayLongPress={interaction.delayLongPress}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={otherNames ? `${item.name}, ${otherNames}` : item.name}
          accessibilityHint="Long press to edit"
        >
          <View style={[styles.checkbox, isSelected && styles.checkboxOn]}>
            {isSelected && <Ionicons name="checkmark" size={iconSize.sm} color={colors.onAccent} />}
          </View>
          <View style={styles.body}>
            <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
            <FactRow
              style={styles.meta}
              facts={factLines([
                item.aisle,
                otherNames,
                item.purchaseCount > 0 && `Bought ${item.purchaseCount} ${item.purchaseCount === 1 ? 'time' : 'times'}`,
                usual && `Usually ${usual.name}`,
                priceContext,
              ])}
            />
          </View>
          {priceMinor !== null && (
            <View style={styles.pricePill}>
              <Text style={styles.priceText} numberOfLines={1}>
                {formatPrice(priceMinor, currencySymbol)}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Long-press still opens the same sheet, but nothing on screen says
            so — same quiet trailing target GroceryRow uses for its rows. */}
        <HoverTouchable
          onPress={() => { haptics.tap(); setEditingId(item.id); }}
          activeOpacity={interaction.activeOpacity}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item.name}`}
        >
          <Ionicons name="ellipsis-horizontal" size={iconSize.sm} color={colors.textTertiary} />
        </HoverTouchable>
      </View>
    );
  };

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCancel}>
      <View style={styles.root}>
        <SheetHeader
          title="Grocery catalog"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={72} />}
          right={
            <SheetHeaderButton
              label={selected.size > 0 ? `Add ${selected.size} to list` : 'Add to list'}
              onPress={handleAdd}
              disabled={selected.size === 0}
              minWidth={72}
            />
          }
        />

        <View style={styles.searchWrap}>
          <Ionicons name="search" size={iconSize.sm} color={colors.textTertiary} />
          <TextField
            style={styles.search}
            {...filterField}
            placeholder="Search your grocery catalog"
            placeholderTextColor={colors.textTertiary}
            autoCorrect={false}
            spellCheck={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel="Search your grocery catalog"
          />
          <FieldClearButton query={query} onClear={clearQuery} />
        </View>

        {/* The everyday "what do I get at Costco" read, and the reason it lives
            here rather than on the shopping list: this is the catalog browser,
            and it's open exactly when you're deciding what to buy where. */}
        {filterShops.length > 0 && (
          <View style={styles.filterWrap}>
            <PillGroup options={shopFilterOptions} noun="store" surface="page" />
          </View>
        )}

        {/* Directly under the search rather than in the footer: a catalog is
            forty rows deep, and a destructive action you have to scroll to the
            bottom to find isn't one anybody uses. */}
        {selected.size > 0 && (
          <View style={styles.selectionBar}>
            <Text style={styles.selectionCount}>{selected.size} selected</Text>
            <InlineAction
              label="Forget"
              icon="trash-outline"
              tint={colors.redText}
              onPress={confirmForget}
              accessibilityLabel={`Forget ${selected.size} selected ${selected.size === 1 ? 'item' : 'items'}`}
            />
          </View>
        )}

        <FlatList
          {...listScroll.props}
          ref={listScroll.ref}
          data={rows}
          keyExtractor={i => i.id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          // Full height when empty so the empty state's `flex: 1` has something
          // to centre in, and without the list's padding shifting that centre.
          contentContainerStyle={rows.length === 0 ? styles.emptyContainer : styles.list}
          ListFooterComponent={
            // An offer, never a sweep: there's no undo anywhere in groceries,
            // so an automatic delete would be unrecoverable in a way the task
            // side's retention purge isn't.
            // Hidden while selecting: one destructive action on screen at a
            // time, and the selection bar's is the one being aimed.
            !query.trim() && selected.size === 0 && pruneable.length > 0 ? (
              <View style={styles.pruneWrap}>
                <InlineAction
                  label={`Forget ${pruneable.length} unused`}
                  // color-wand, not sparkles: sparkles means "calls
                  // api.anthropic.com / needs a key" app-wide, and this is a
                  // local heuristic over purchase counts.
                  icon="color-wand-outline"
                  variant="neutral"
                  onPress={confirmPrune}
                  style={styles.pruneButton}
                />
              </View>
            ) : null
          }
          ListEmptyComponent={
            // Four different empties, told apart by whether there is a
            // catalog to be empty of, and for a search by whether what it
            // found is on the list. The list hides what's already on it, so
            // a catalog whose every item is on the list used to say it had
            // nothing in it yet, beside a list full of those items.
            <EmptyState
              icon="basket-outline"
              title={query.trim()
                ? searchHidOnList ? 'All on the list' : 'Nothing matches'
                : scoped.length > 0
                  ? 'All on the list'
                  : shopFilter ? 'Nothing from this store yet' : 'Nothing in your catalog yet'}
              subtitle={
                query.trim()
                  ? searchHidOnList
                    ? 'Everything matching is already on the list.'
                    : shopFilter
                      ? `Nothing you buy at this store matches “${query.trim()}”.`
                      : `Nothing in your catalog matches “${query.trim()}”.`
                  : scoped.length > 0
                    ? shopFilter
                      ? 'Everything you buy at this store is already on the list.'
                      : 'Everything in your catalog is already on the list.'
                    : shopFilter
                      ? 'Finish a trip at this store and what you bought shows up here.'
                      : 'Finish a shopping trip and what you bought shows up here.'
              }
              actionLabel={offerTypedName ? `Add “${query.trim()}” to the list` : undefined}
              onAction={offerTypedName ? addTypedName : undefined}
            />
          }
        />

        <GroceryItemSheet
          visible={!!editingId}
          itemId={editingId}
          onClose={() => setEditingId(null)}
          onOpenRecipe={recipeId => {
            setEditingId(null);
            onClose();
            navigation.navigate('RecipeDetail', { recipeId });
          }}
          onOpenSettings={entryId => {
            setEditingId(null);
            onClose();
            navigateToFoodSearchSettings(navigation, entryId);
          }}
          recipeExists={recipeId => recipes.some(r => r.id === recipeId)}
        />
      </View>
    </SheetModal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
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
    search: {
      flex: 1,
      fontSize: font.md,
      color: colors.text,
      minHeight: 40,
      padding: 0,
    },
    filterWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md },
    selectionBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    selectionCount: {
      fontSize: font.sm,
      fontWeight: fontWeight.medium,
      color: colors.textSecondary,
    },
    list: { paddingTop: spacing.sm, paddingBottom: spacing.xl },
    emptyContainer: { flexGrow: 1 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.bgSecondary,
      marginHorizontal: spacing.md,
      marginVertical: spacing.xxs,
      borderRadius: radius.md,
      paddingVertical: spacing.smd,
      paddingHorizontal: spacing.md,
    },
    rowTapZone: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    checkbox: {
      width: CHECKBOX_SIZE,
      height: CHECKBOX_SIZE,
      borderRadius: checkboxRadius(CHECKBOX_SIZE),
      borderWidth: border.md,
      borderColor: colors.controlBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: { backgroundColor: colors.accentFill, borderColor: colors.accent },
    body: { flex: 1 },
    name: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
    meta: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.xxs },
    // Same treatment GroceryRow gives its quantity pill.
    pricePill: {
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
    },
    priceText: {
      fontSize: font.sm,
      fontWeight: fontWeight.semibold,
      color: colors.textSecondary,
    },
    pruneWrap: { alignItems: 'center', marginTop: spacing.lg },
    // Sits directly on the sheet's root colors.bg, where the default neutral
    // tint (bgTertiary) is nearly indistinguishable from it.
    pruneButton: { backgroundColor: colors.bgSecondary },
  });
}
