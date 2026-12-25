import React from 'react';
import { ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, iconSize, radius, spacing } from '../theme';
import { RECIPE_MEAL_TYPE_LABELS, RECIPE_MEAL_TYPES } from '../types';
import { GhostIngredientRow } from './ExtractedIngredientRow';
import { ImportApplyRow } from './ImportApplyRow';
import { InlineEditableGhost } from './InlineEditableText';
import { RecipeSourceGhost } from './RecipeSourceFields';
import { GhostBlock, GhostText, Skeleton, WorkingLine } from './Skeleton';

/**
 * The review forms of the sheets that read something (a recipe, a receipt),
 * drawn while it is being read: every heading and label the form always has, and
 * gray where the reading's answer goes. Each takes its sheet's own `styles`.
 *
 * The words inside a `Ghost…` are there for their length only.
 */

type Box = StyleProp<ViewStyle>;
type Type = StyleProp<TextStyle>;

const noop = () => {};

const INGREDIENTS = [
  { name: 'Chicken thighs', aisle: 'Meat and seafood', quantity: '2 lb' },
  { name: 'Yellow onion', aisle: 'Produce', quantity: '1' },
  { name: 'Crushed tomatoes', aisle: 'Canned goods', quantity: '28 oz' },
  { name: 'Garlic', aisle: 'Produce', quantity: '4 cloves' },
  { name: 'Heavy cream', aisle: 'Dairy and eggs', quantity: '1/2 cup' },
  { name: 'Smoked paprika', aisle: 'Spices', quantity: '2 tsp' },
];

interface RecipeProps {
  rowStyles: {
    list: Box; detailFields: Box; detailValue: Type; detailSep: Type; detailNext: Type;
    nameCard?: Box; nameLabel?: Type; nameInput?: Type; pillRow?: Box; pill?: Box; pillText?: Type;
  };
  /** What is happening, in the place of the form's first line. */
  working: string;
  /** A new recipe has a name, a meal type and tags to fill in; adding to one that exists has none of them. */
  isNew: boolean;
  /** Photographed, so where it's from is a cookbook and a page rather than a site. */
  isBook: boolean;
  /** The link has its own line unless the recipe came from one. */
  showUrl: boolean;
}

/** A recipe being read from a link, a photo or pasted text. */
export function RecipeImportSkeleton({ rowStyles, working, isNew, isBook, showUrl }: RecipeProps) {
  const value = (text: string) => <InlineEditableGhost textStyle={rowStyles.detailValue}>{text}</InlineEditableGhost>;
  const row = (title: string, children: React.ReactNode) => (
    <ImportApplyRow checked={isNew} onToggle={noop} title={title} accessibilityLabel={title}>{children}</ImportApplyRow>
  );
  return (
    <ScrollView contentContainerStyle={rowStyles.list} scrollEnabled={false}>
      {isNew && (
        <Skeleton style={rowStyles.nameCard}>
          <Text style={rowStyles.nameLabel}>Name</Text>
          <GhostText style={rowStyles.nameInput}>Creamy tomato chicken</GhostText>
        </Skeleton>
      )}
      <WorkingLine text={working} />
      <Skeleton>
        {row('Details', (
          <>
            <View style={rowStyles.detailFields}>
              <Text style={rowStyles.detailSep}>Serves</Text>
              {value('4')}
              <Text style={[rowStyles.detailSep, rowStyles.detailNext]}>Takes</Text>
              {value('45')}
              <Text style={rowStyles.detailSep}>min</Text>
            </View>
            <View style={rowStyles.detailFields}>
              <Text style={rowStyles.detailSep}>Makes</Text>
              {value('2 loaves')}
            </View>
            <View style={rowStyles.detailFields}>
              <Text style={rowStyles.detailSep}>Leftovers keep</Text>
              {value('4')}
              <Text style={rowStyles.detailSep}>days</Text>
            </View>
            <View style={rowStyles.detailFields}>
              <Text style={rowStyles.detailSep}>Oven</Text>
              {value('350°F')}
            </View>
          </>
        ))}
        {row('Method', <GhostText style={styles.meta}>8 steps</GhostText>)}
        {row('Where it’s from', <RecipeSourceGhost isBook={isBook} showUrl={showUrl} />)}
        {isNew && row('Meal type', (
          <View style={rowStyles.pillRow}>
            {RECIPE_MEAL_TYPES.map(type => (
              <View key={type} style={[rowStyles.pill, styles.notYet]}>
                <Text style={rowStyles.pillText}>{RECIPE_MEAL_TYPE_LABELS[type]}</Text>
              </View>
            ))}
          </View>
        ))}
        {INGREDIENTS.map(item => <GhostIngredientRow key={item.name} {...item} />)}
      </Skeleton>
    </ScrollView>
  );
}

const RECEIPT_LINES = [
  { name: 'Whole milk', printed: 'ORG WHL MLK HG', price: '$4.29' },
  { name: 'Bananas', printed: 'BANANAS ORG', price: '$1.87' },
  { name: 'Sourdough bread', printed: 'SRDGH LOAF', price: '$5.49' },
  { name: 'Cheddar cheese', printed: 'SHRP CHDR 8OZ', price: '$3.99' },
  { name: 'Baby spinach', printed: 'BBY SPNCH 5OZ', price: '$3.49' },
  { name: 'Eggs', printed: 'LRG EGGS DZ', price: '$4.79' },
];

interface ReceiptProps {
  rowStyles: {
    label: Type; hint: Type; pills: Box; card: Box; row: Box; rowDivided: Box; check: Box; rowBody: Box;
    rowTitle: Type; rowLabel: Type; rowPrice: Type; dateSection: Box; dateRow: Box; dateValue: Type;
  };
  /** Filling the pantry rather than checking off a list, which has no date to ask. */
  pantry: boolean;
}

/** A receipt being read. */
export function ReceiptSkeleton({ rowStyles, pantry }: ReceiptProps) {
  const colors = useColors();
  return (
    <>
      <WorkingLine text="Reading the receipt…" color={colors.accent} style={styles.flush} />
      <Skeleton>
        <Text style={rowStyles.label}>Where did you shop?</Text>
        <GhostText style={rowStyles.hint}>The receipt says Corner Market.</GhostText>
        <View style={[styles.pills, rowStyles.pills]}>
          {PILL_WIDTHS.map(width => <GhostBlock key={width} style={[styles.pill, { width }]} />)}
        </View>
        {!pantry && (
          <>
            <Text style={rowStyles.label}>When did you shop?</Text>
            <Text style={rowStyles.hint}>Checked items get the trip date, and any use-by day counts from it.</Text>
            <View style={rowStyles.dateSection}>
              <View style={rowStyles.dateRow}>
                <Ionicons name="calendar-outline" size={iconSize.sm} color={colors.textSecondary} />
                <GhostText style={rowStyles.dateValue}>Sat, Oct 3</GhostText>
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
              </View>
            </View>
          </>
        )}
        <Text style={rowStyles.label}>{pantry ? 'What you bought' : 'On your list'}</Text>
        <View style={rowStyles.card}>
          {RECEIPT_LINES.map(({ name, printed, price }, i) => (
            <View key={name} style={i > 0 && rowStyles.rowDivided}>
              <View style={rowStyles.row}>
                <View style={rowStyles.check} />
                <View style={rowStyles.rowBody}>
                  <GhostText style={rowStyles.rowTitle}>{name}</GhostText>
                  <GhostText style={rowStyles.rowLabel}>{printed}</GhostText>
                </View>
                <GhostText style={rowStyles.rowPrice}>{price}</GhostText>
              </View>
            </View>
          ))}
        </View>
      </Skeleton>
    </>
  );
}

const IMPORTED_TASKS = [
  'Send the signed form back', 'Book the dentist', 'Pick up the package before noon',
  'Call about the invoice', 'Order more filters', 'Reply to the landlord about the window',
];

interface TaskProps {
  rowStyles: { card: Box; sep: Box; row: Box; checkbox: Box; rowBody: Box; titleInput: Type; chips: Box; chip: Box; chipText: Type };
}

/** Tasks being read from a photo or pasted text, under the sheet's own summary. */
export function TaskImportRows({ rowStyles }: TaskProps) {
  return (
    <Skeleton style={rowStyles.card}>
      {IMPORTED_TASKS.map((title, i) => (
        <React.Fragment key={title}>
          {i > 0 && <View style={rowStyles.sep} />}
          <View style={rowStyles.row}>
            <View style={rowStyles.checkbox} />
            <View style={rowStyles.rowBody}>
              <GhostText style={rowStyles.titleInput}>{title}</GhostText>
              <View style={rowStyles.chips}>
                <View style={rowStyles.chip}><GhostText style={rowStyles.chipText}>No date</GhostText></View>
              </View>
            </View>
          </View>
        </React.Fragment>
      ))}
    </Skeleton>
  );
}

const PILL_WIDTHS = [84, 118, 96];

const styles = StyleSheet.create({
  // `ImportApplyRow`'s own meta line.
  meta: { fontSize: font.xs },
  // Choices with nothing to be made about yet.
  notYet: { opacity: 0.4 },
  // The receipt sheet pads its body itself.
  flush: { paddingHorizontal: 0 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pill: { height: 36, borderRadius: radius.full },
});
