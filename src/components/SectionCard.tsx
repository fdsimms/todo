import React from 'react';
import { StyleSheet, View } from 'react-native';
import { border, listRow, radius, sectionCard } from '../theme';
import { CardColors, useColors } from '../theme/ThemeContext';
import type { CardEdges } from '../utils/sectionCards';
import { CompletionCollapse } from './CompletionCollapse';
import { SpotlightScrim, useSpotlightLinger } from './SpotlightOverlay';

interface Props extends CardEdges {
  /** The copy that follows the finger during a drag: the row by itself, over the cards. */
  lifted?: boolean;
  /** Off while something inside is being dragged out of the row, which clipping would cut off. */
  clip?: boolean;
  /**
   * Where the hairline starts: at the titles, so the checkboxes read as one column.
   * Pass it for a row whose title isn't beside a checkbox.
   */
  lineInset?: number;
  /** The task at the bottom of it is the one opened up, so the card's foot isn't dimmed under it. */
  spotlit?: boolean;
  /** The section's own task ids, so the card's foot folds away with its last rows (`CompletionCollapse`). */
  foldsWith?: string[];
  children: React.ReactNode;
}

const NO_IDS: string[] = [];

/**
 * One row's piece of a section card, under its `SectionHeading`: the card's color,
 * its sides, the hairline above, and the bottom corners for the last row. The list
 * stays flat, so no view holds a whole section; `cardEdges` says which piece a row
 * is, and rows with nothing between them join up into the card.
 *
 * Everything under it reads the card's palette (`CardColors`), so a row painted in
 * `colors.bg` is painted in the card's color.
 */
export function SectionCardRow({ first, last, line, lifted, clip = true, lineInset = listRow.text, spotlit = false, foldsWith = NO_IDS, children }: Props) {
  const colors = useColors();
  const card = { backgroundColor: colors.card };
  return (
    <CardColors>
      <View
        style={[
          styles.row,
          card,
          first && styles.opens,
          lifted ? styles.lifted : first && styles.top,
          last && !lifted && styles.bottom,
          (clip || lifted) && styles.clip,
        ]}
      >
        {line && !lifted && (
          <View style={[card, { paddingLeft: lineInset }]}>
            <View style={[styles.hairline, { backgroundColor: colors.separator }]} />
            <SpotlightScrim />
          </View>
        )}
        {children}
        {last && !lifted && (
          <CompletionCollapse taskIds={foldsWith}>
            <CardFoot spotlit={spotlit} />
          </CompletionCollapse>
        )}
      </View>
    </CardColors>
  );
}

/** The strip under the last row, so its text clears the corners as it clears the sides. */
function CardFoot({ spotlit }: { spotlit: boolean }) {
  const colors = useColors();
  const lit = useSpotlightLinger(spotlit);
  return <View style={[styles.foot, { backgroundColor: colors.card }]}>{!lit && <SpotlightScrim />}</View>;
}

const styles = StyleSheet.create({
  row: { marginHorizontal: sectionCard.inset },
  clip: { overflow: 'hidden' },
  opens: { marginTop: sectionCard.gap },
  top: { borderTopLeftRadius: sectionCard.radius, borderTopRightRadius: sectionCard.radius },
  bottom: { borderBottomLeftRadius: sectionCard.radius, borderBottomRightRadius: sectionCard.radius },
  lifted: { borderRadius: radius.md },
  hairline: { height: border.hairline },
  foot: { height: sectionCard.foot },
});
