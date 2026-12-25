import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import {
  spacing, radius, font, fontWeight, border, iconSize, interaction, checkboxRadius,
  type Colors,
} from '../theme';
import { sheetHead } from '../theme/textStyles';
import { GROCERY_NAME_MAX_LENGTH, RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH, RECIPE_SECTION_MAX_LENGTH } from '../types';
import type { GroceryItem } from '../types';
import type { RecipeGroceryItem } from '../services/aiSuggestions';
import { InlineEditableGhost, InlineEditableText } from './InlineEditableText';
import { GhostText } from './Skeleton';
import { PillGroup } from './PillGroup';
import { CatalogLinkPicker } from './CatalogLinkPicker';
import { InlineAction } from './InlineAction';
import { type PendingEdits } from '../hooks/usePendingEdits';
import { groceryNameKey } from '../utils/groceryParse';
import { catalogItemForKey } from '../utils/groceryPlural';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { HoverTouchable } from './HoverTouchable';

const CHECKBOX_SIZE = 22;

interface Props {
  row: RecipeGroceryItem;
  /** The sheet's pending-edit registry — see `usePendingEdits`. */
  edits: PendingEdits;
  /** This row's index, namespacing its two fields in that registry. */
  index: number;
  checked: boolean;
  onToggle: () => void;
  onEditName: (name: string) => void;
  onEditQuantity: (quantity: string) => void;
  onEditSection: (section: string | null) => void;
  /**
   * Mints (or refreshes) a pantry-only catalog row for this ingredient's name
   * — "I already have this in stock" for a line the catalog search can't
   * place. See the link panel's own comment below. Doesn't touch whether the
   * row is checked: the checkbox decides what's part of the recipe, which
   * this has no opinion on.
   */
  onMarkAlreadyHave: () => void;
  /** Every section label already in play — this recipe's own plus this import's — offered as picks before falling back to typing a new one. */
  existingSections: string[];
  /** The grocery catalog, searched by the link picker below — see its own doc comment. */
  catalogItems: readonly GroceryItem[];
  sectionHeader?: string | null;
  /**
   * Why this row arrived unticked, when something other than the user unticked
   * it: "the recipe it names is being added as a component" (see
   * `coveredIngredients`), or "a line above, or one the recipe already has, is
   * this same line" (see `blockedReviewRows`). A row that unticks itself with
   * no explanation reads as a bug, and the explanation only fits under the
   * name. Shown in full rather than cut to two lines like the aisle, since the
   * second one names the row it repeats and says what to do.
   */
  note?: string | null;
}

/**
 * One row of a recipe-import review list (#1608) — shared by `RecipeCreateSheet`
 * and `RecipeExtractSheet`, which otherwise render this identically.
 *
 * The checkbox and the rest of the row are two separate tap zones, exactly the
 * split `GroceryRow` already makes between toggling checked and renaming: a
 * single ambiguous tap can't mean both "leave this off the recipe" and "let me
 * fix what it says". Tapping the name turns it into a `TextInput`; tapping the
 * quantity pill does the same for just that field. Committing an edited *name*
 * to blank reverts rather than saving it — an ingredient needs one — but a
 * blank *quantity* is a real value (`RecipeGroceryItem.quantity`'s own doc:
 * "empty when the recipe didn't say"), so that one commits as typed.
 *
 * Both fields are `InlineEditableText` now (#1618), which is this row's own
 * tap-to-edit lifted out so the rest of the review list could have it too. The
 * imperative `resolvePendingEdit` handle went with it: a mid-edit field
 * registers itself with the sheet's `PendingEdits` registry instead, so the
 * sheets no longer keep a `Map` of row refs each — one registry answers for
 * every editable field on the sheet, of which there are now four kinds.
 *
 * This is a plain rewrite of the line, not a substitute (#1565): "swap chicken
 * for tofu" here is unconditional and applies before the recipe is even saved,
 * where a substitute is "use this if that one's unavailable", recorded once on
 * the catalog item and read back through `probablyHaveReason`. Nothing here
 * writes to `grocery_item_subs`.
 *
 * The link panel's "Already have it" (`onMarkAlreadyHave`) is the same escape
 * hatch `RecipeToListSheet`'s pantry icon offers, reached from here because
 * `CatalogLinkPicker`'s search coming up empty is exactly the moment a line
 * needs it most — a thing the app has never seen is a thing it can't have
 * ranked as a probable match yet. It goes through `addToPantry`, so it mints
 * a catalog row rather than only ticking the box off. It leaves the checkbox
 * alone: whether the ingredient is stocked right now says nothing about
 * whether the recipe needs it, and this row's checkbox is only ever about
 * the latter.
 */
export function ExtractedIngredientRow({
  row, edits, index, checked, onToggle, onEditName, onEditQuantity, onEditSection,
  onMarkAlreadyHave, existingSections, catalogItems, sectionHeader, note,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Local, not lifted: which row's section picker is open is throwaway UI
  // state, not something the sheet needs to know about.
  const [sectionOpen, setSectionOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  // Whether this line, as currently named, already resolves to a real row —
  // nameKey is always derived from name (see CatalogLinkPicker's own doc
  // comment), so this is the same lookup the store does on save, run early so
  // the icon can say which way this line is headed.
  const linkedItem = useMemo(
    () => catalogItemForKey(groceryNameKey(row.name), catalogItems),
    [catalogItems, row.name]
  );

  return (
    <>
      {!!sectionHeader && <Text style={styles.sectionHeader}>{sectionHeader}</Text>}
      <View style={[styles.row, (linkOpen || sectionOpen) && styles.rowAttached]}>
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); onToggle(); }}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
          accessibilityLabel={`${row.name}, ${note || row.aisle}`}
        >
          <View style={[styles.checkbox, checked && styles.checkboxOn]}>
            {checked && <Ionicons name="checkmark" size={iconSize.sm} color={colors.onFill} />}
          </View>
        </HoverTouchable>

        <View style={styles.body}>
          <InlineEditableText
            edits={edits}
            editKey={`ingredient:${index}:name`}
            value={row.name}
            onCommit={onEditName}
            textStyle={styles.name}
            accessibilityLabel={row.name}
            maxLength={GROCERY_NAME_MAX_LENGTH}
            numberOfLines={1}
          />
          <Text style={note ? styles.note : styles.meta} numberOfLines={note ? undefined : 2}>
            {note || row.aisle}
          </Text>
        </View>

        {!!row.quantity && (
          <View style={styles.qtyPill}>
            <InlineEditableText
              edits={edits}
              editKey={`ingredient:${index}:quantity`}
              value={row.quantity}
              onCommit={onEditQuantity}
              allowEmpty
              textStyle={styles.qtyText}
              accessibilityLabel={`quantity, ${row.quantity}`}
              maxLength={RECIPE_INGREDIENT_QUANTITY_MAX_LENGTH}
              numberOfLines={1}
            />
          </View>
        )}

        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); animateLayout(); setLinkOpen(v => !v); }}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityState={{ expanded: linkOpen }}
          accessibilityLabel={
            linkedItem
              ? `Linked to ${linkedItem.name} in your grocery catalog`
              : 'Link to an existing item'
          }
        >
          <Ionicons
            name={linkedItem ? 'link' : 'link-outline'}
            size={iconSize.sm}
            color={linkedItem ? colors.purple : colors.textTertiary}
          />
        </HoverTouchable>

        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); animateLayout(); setSectionOpen(v => !v); }}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityState={{ expanded: sectionOpen }}
          accessibilityLabel={row.section ? `Section: ${row.section}` : 'Add a section'}
        >
          <Ionicons
            name={row.section ? 'pricetag' : 'pricetag-outline'}
            size={iconSize.sm}
            color={row.section ? colors.purple : colors.textTertiary}
          />
        </HoverTouchable>
      </View>

      {linkOpen && (
        <View style={[styles.expandedCard, styles.expandedCardAttachedAbove, sectionOpen && styles.expandedCardAttachedBelow]}>
          <CatalogLinkPicker
            items={catalogItems}
            initialQuery={row.name}
            excludeItemId={linkedItem?.id}
            onPick={item => {
              onEditName(item.name);
              animateLayout();
              setLinkOpen(false);
            }}
          />
          <InlineAction
            label="Already have it"
            icon="archive-outline"
            style={styles.alreadyHaveAction}
            onPress={() => {
              haptics.tap();
              onMarkAlreadyHave();
              animateLayout();
              setLinkOpen(false);
            }}
            accessibilityLabel={`Mark ${row.name} as in your pantry and skip adding it`}
          />
          <Text style={styles.expandedHint}>
            Renames this line to match
            the item you already have.
          </Text>
        </View>
      )}

      {sectionOpen && (
        <View style={[styles.expandedCard, styles.expandedCardAttachedAbove]}>
          <PillGroup
            noun="section"
            surface="card"
            filterPlaceholder="Find or name a section…"
            createMaxLength={RECIPE_SECTION_MAX_LENGTH}
            onCreate={label => {
              const cleaned = label.trim().slice(0, RECIPE_SECTION_MAX_LENGTH);
              if (!cleaned) return 'Give the section a name.';
              onEditSection(cleaned);
              animateLayout();
              setSectionOpen(false);
            }}
            options={[
              {
                key: '__none__',
                label: 'No section',
                pinned: true,
                selected: !row.section,
                onPress: () => {
                  haptics.tap(); animateLayout(); onEditSection(null); setSectionOpen(false);
                },
              },
              ...existingSections.map(label => ({
                key: label,
                label,
                selected: row.section === label,
                onPress: () => {
                  haptics.tap(); animateLayout(); onEditSection(label); setSectionOpen(false);
                },
              })),
            ]}
          />
          <Text style={styles.expandedHint}>
            Puts this ingredient under a heading, like “For the cake” or “For the frosting”.
          </Text>
        </View>
      )}
    </>
  );
}

/** The row while its recipe is still being read. The words only set how long the gray bars are. */
export function GhostIngredientRow({ name, aisle, quantity }: { name: string; aisle: string; quantity: string }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.row}>
      <View style={styles.checkbox} />
      <View style={styles.body}>
        <InlineEditableGhost textStyle={styles.name}>{name}</InlineEditableGhost>
        <GhostText style={styles.meta}>{aisle}</GhostText>
      </View>
      <View style={styles.qtyPill}>
        <InlineEditableGhost textStyle={styles.qtyText}>{quantity}</InlineEditableGhost>
      </View>
      <Ionicons name="link-outline" size={iconSize.sm} color={colors.textTertiary} />
      <Ionicons name="pricetag-outline" size={iconSize.sm} color={colors.textTertiary} />
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    sectionHeader: {
    ...sheetHead(colors),
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: colors.bgSecondary,
      marginHorizontal: spacing.md,
      marginTop: spacing.xxs,
      marginBottom: spacing.xxs,
      borderRadius: radius.md,
      paddingVertical: spacing.smd,
      paddingHorizontal: spacing.md,
    },
    // Squares off the corners the link/section panel below sits against and
    // drops the gap between them, so the row and its open panel read as one
    // continuous card rather than two rounded pieces stacked with a seam.
    rowAttached: {
      marginBottom: 0,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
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
    checkboxOn: { backgroundColor: colors.purpleFill, borderColor: colors.purpleFill },
    expandedCard: {
      backgroundColor: colors.bgSecondary,
      marginHorizontal: spacing.md,
      marginTop: 0,
      marginBottom: spacing.xs,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      paddingBottom: spacing.sm,
    },
    // The element above it (the row, or another open panel) always has its
    // own bottom corners squared off to match — see rowAttached above.
    expandedCardAttachedAbove: {
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
    },
    // Only set when a second panel (section) is open right below this one.
    expandedCardAttachedBelow: {
      marginBottom: 0,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    },
    alreadyHaveAction: {
      alignSelf: 'flex-end',
      marginTop: spacing.smd,
      marginHorizontal: spacing.xs,
    },
    expandedHint: {
      fontSize: font.xs,
      color: colors.textTertiary,
      paddingHorizontal: spacing.xs,
      paddingTop: spacing.xs,
      paddingBottom: spacing.sm,
    },
    body: { flex: 1 },
    name: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
    meta: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.xxs },
    // Accent rather than tertiary: it explains a state the app put the row in,
    // where the aisle it replaces is just where the thing lives in the shop.
    note: { fontSize: font.xs, color: colors.accent, marginTop: spacing.xxs },
    // Width bound only. The pill this used to paint itself is now what every
    // editable value gets from `InlineEditableText`, and painting it here too
    // put a chip inside a chip.
    qtyPill: { maxWidth: 96 },
    // `text` rather than `textSecondary`: the quantity reads against the chip
    // behind it now, not against the card, and grey on `bgTertiary` measures
    // 4.15:1 where the same grey on the card measured 5.9:1.
    qtyText: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.text },
  });
}
