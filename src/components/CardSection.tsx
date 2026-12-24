import React from 'react';
import { View } from 'react-native';
import { SectionCardRow } from './SectionCard';
import { SectionHeading, type SectionTone } from './SectionHeading';
import { spacing } from '../theme';
import { rowEdges } from '../utils/sectionCards';

interface Props {
  /** The heading on the strip. Leave it out for a card with nothing to say above its rows. */
  title?: string;
  tone?: SectionTone;
  /** A word or two right after the heading, on its line: a day's date beside its name. */
  aside?: string;
  /** What is under the heading, shown at the far end of its line. */
  count?: string | number;
  /** Controls at the far end of the heading, in `colors.sections[tone].ink`. */
  right?: React.ReactNode;
  /** Where the hairline between two rows starts: at their text. */
  lineInset?: number;
  /** Each child is one row of the card, with a hairline over every one but the first. A `null` or `false` takes no place. */
  children?: React.ReactNode;
}

/**
 * One whole section card, for a screen that is a scroll of sections rather than one
 * flat list (a list builds the same card a row at a time, see `SectionCardRow`).
 *
 * A child's own styles have to come from `useCardColors()`, not the screen's
 * `useColors()`, or it is painted in the page's colors in the dark themes.
 */
export function CardSection({ title, tone = 'gray', aside, count, right, lineInset = spacing.md, children }: Props) {
  const rows = React.Children.toArray(children);
  return (
    <View>
      {!!title && <SectionHeading title={title} tone={tone} alone={rows.length === 0} aside={aside} count={count} right={right} />}
      {rows.map((row, i) => (
        // `toArray` gives every element a key, which follows a row when the one above it goes.
        <SectionCardRow
          key={React.isValidElement(row) ? row.key : i}
          {...rowEdges(i, rows.length, !!title)}
          lineInset={lineInset}
        >
          {row}
        </SectionCardRow>
      ))}
    </View>
  );
}
