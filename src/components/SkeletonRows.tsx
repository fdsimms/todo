import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { iconSize, spacing } from '../theme';
import { GhostText } from './Skeleton';

/**
 * Gray rows for the lists several sheets share. Each takes the sheet's own
 * `styles` for its rows, so they are the size its real ones will be. They go
 * inside a `Skeleton`, which gives them their pulse.
 *
 * The words are there for their length only: nobody sees or hears them.
 */

type Box = StyleProp<ViewStyle>;
type Type = StyleProp<TextStyle>;

const TASKS: { title: string; notes?: string }[] = [
  { title: 'Wipe down the counters', notes: 'Move the small things off first' },
  { title: 'Vacuum the stairs' },
  { title: 'Change the sheets and towels', notes: 'The clean ones are in the hall closet' },
  { title: 'Clear out the fridge' },
  { title: 'Water the plants', notes: 'Only the ones that feel dry' },
  { title: 'Take out the bins' },
  { title: 'Sort the drawer by the front door', notes: 'Keep the batteries and the spare keys' },
];

interface ChecklistProps {
  rowStyles: { row: Box; rowInfo?: Box; rowTitle: Type; rowNotes?: Type; rowIndex?: Type };
  rows?: number;
}

/** Tasks or steps to pick from: an empty circle, then the title. A sheet with `rowIndex` numbers them. */
export function GhostChecklist({ rowStyles, rows = TASKS.length }: ChecklistProps) {
  const colors = useColors();
  return (
    <>
      {TASKS.slice(0, rows).map(({ title, notes }, i) => (
        <View key={title} style={rowStyles.row}>
          <Ionicons name="ellipse-outline" size={24} color={colors.bgQuaternary} />
          {rowStyles.rowIndex ? <Text style={rowStyles.rowIndex}>{i + 1}</Text> : null}
          {rowStyles.rowInfo ? (
            <View style={rowStyles.rowInfo}>
              <GhostText style={rowStyles.rowTitle}>{title}</GhostText>
              {!!notes && <GhostText style={rowStyles.rowNotes}>{notes}</GhostText>}
            </View>
          ) : <GhostText style={rowStyles.rowTitle}>{title}</GhostText>}
        </View>
      ))}
    </>
  );
}

const FOODS = [
  { name: 'Onions, raw', category: 'Vegetables' },
  { name: 'Onions, spring or scallions', category: 'Vegetables' },
  { name: 'Onions, yellow, sauteed, with salt added', category: 'Vegetables' },
  { name: 'Onions, sweet, raw', category: 'Vegetables' },
  { name: 'Onion rings, breaded, frozen, unprepared', category: 'Vegetables' },
  { name: 'Onion soup, dry mix', category: 'Soups and sauces' },
  { name: 'Onions, red, raw, with skin on', category: 'Vegetables' },
  { name: 'Onions, dehydrated flakes, plain', category: 'Vegetables' },
];

interface FoodRowsProps {
  rowStyles: { row: Box; rowText: Box; rowTitle: Type; rowMeta: Type };
  rows?: number;
  /** For a list whose rows are joined into one card: what goes around, and over, the row at `index` of `count`. */
  joined?: (index: number, count: number) => { style: Box; divider: React.ReactNode };
}

/** Results from the food database: a name, then its category and how many nutrients it lists. */
export function GhostFoodRows({ rowStyles, rows = FOODS.length, joined }: FoodRowsProps) {
  const colors = useColors();
  return (
    <>
      {FOODS.slice(0, rows).map(({ name, category }, i, all) => {
        const join = joined?.(i, all.length);
        return (
          <View key={name} style={[rowStyles.row, join?.style]}>
            {join?.divider}
            <View style={rowStyles.rowText}>
              <GhostText style={rowStyles.rowTitle}>{name}</GhostText>
              <View style={styles.facts}>
                <GhostText style={rowStyles.rowMeta}>{category}</GhostText>
                <GhostText style={rowStyles.rowMeta}>24 nutrients</GhostText>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
          </View>
        );
      })}
    </>
  );
}

const IDEAS = [
  { title: 'Lemon chicken with orzo', blurb: ['One pan, with spinach stirred in at the end', 'and feta over the top.'] },
  { title: 'Smoky bean tacos', blurb: ['Black beans, lime and a quick cabbage slaw,', 'ready in 20 minutes.'] },
  { title: 'Miso noodle soup', blurb: ['A light broth with soft eggs, mushrooms', 'and whatever greens are left.'] },
];

interface IdeaRowsProps {
  rowStyles: {
    row: Box; ideaRow: Box; body: Box; ideaTitleRow: Box; name: Type; meta: Type; ideaActions: Box;
    signalRow?: Box; ideaTag?: Box; ideaTagText?: Type;
  };
  /** The tag under each idea, on the sheet that has one. */
  tag?: string;
}

/** Dishes Claude is thinking up: the dashed row, its sparkle and its two buttons, with the dish still to come. */
export function GhostIdeaRows({ rowStyles, tag }: IdeaRowsProps) {
  const colors = useColors();
  return (
    <>
      {IDEAS.map(({ title, blurb }) => (
        <View key={title} style={[rowStyles.row, rowStyles.ideaRow]}>
          <View style={rowStyles.body}>
            <View style={rowStyles.ideaTitleRow}>
              <Ionicons name="sparkles" size={iconSize.xs} color={colors.purple} />
              <GhostText style={rowStyles.name}>{title}</GhostText>
            </View>
            <View>
              {blurb.map(line => <GhostText key={line} style={rowStyles.meta}>{line}</GhostText>)}
            </View>
            {!!tag && (
              <View style={rowStyles.signalRow}>
                <View style={rowStyles.ideaTag}><Text style={rowStyles.ideaTagText}>{tag}</Text></View>
              </View>
            )}
          </View>
          <View style={[rowStyles.ideaActions, styles.notYet]}>
            <Ionicons name="close-circle-outline" size={iconSize.md} color={colors.textTertiary} />
            <Ionicons name="add-circle-outline" size={iconSize.md} color={colors.purple} />
          </View>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  // `FactRow`'s own row, for two facts that are still on their way.
  facts: { flexDirection: 'row', columnGap: spacing.smd },
  // Buttons that have nothing to act on yet.
  notYet: { opacity: 0.4 },
});
