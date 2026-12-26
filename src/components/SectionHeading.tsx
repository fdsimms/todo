import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type AccessibilityActionEvent } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { useBrandFace } from '../theme/AppFont';
import { font, fontWeight, interaction, lineHeight, sectionCard, spacing, type Colors } from '../theme';
import type { SectionColor } from '../types';
import type { BeatIconName } from '../utils/beatIcon';
import { AnimatedNumber } from './AnimatedNumber';
import { BeatGlyph } from './BeatIcon';
import { RotatingChevron } from './RotatingChevron';
import { SpotlightScrim } from './SpotlightOverlay';

/** A section's color, or gray for one that has none of its own. */
export type SectionTone = SectionColor | 'gray';

interface Props {
  title: string;
  /** One of the app's icons in front of the title, in the title's color: a category's own. */
  icon?: BeatIconName | null;
  /**
   * Draws it as the colored strip across the top of a section card, with its rows
   * under it in `SectionCardRow`. Gray for a section with no color of its own.
   * `colors.sections[tone].ink` is the color for anything passed as `right`.
   */
  tone?: SectionTone;
  /** With `tone`: no rows are showing under it, so the strip is the whole card. */
  alone?: boolean;
  /** What is under it: a number, or "3 of 7". Said after the title, and shown at the far end of its line. */
  count?: string | number;
  /** A word or two right after the title, on its line: a day's date beside its name. */
  aside?: string;
  /** Cuts a long title short rather than wrapping it, for a list that has to know how tall it is. */
  oneLine?: boolean;
  /** One line under the title while the section is folded away, standing in for its rows. */
  summary?: string;
  /** Folded away. Leave it out for a section that doesn't fold. */
  collapsed?: boolean;
  onPress?: () => void;
  /** A second action, on a held press. `longPressLabel` names it for VoiceOver, which has no such gesture. */
  onLongPress?: () => void;
  longPressLabel?: string;
  accessibilityLabel?: string;
  /** Controls at the far end, after the count. Outside the pressable part, so VoiceOver reaches them. */
  right?: React.ReactNode;
}

/** Above and below a strip's title. Short, because on a day of small sections the strips are as much of the screen as the tasks. */
const STRIP_PADDING = 5;
/** A press reaches the strip's edges, not only the words. */
const STRIP_SLOP = { top: STRIP_PADDING, bottom: STRIP_PADDING };

/** How tall a one-line strip is with the gap above it, at a text size (`useTextScale`). */
export function sectionStripHeight(textScale: number): number {
  return sectionCard.gap + STRIP_PADDING * 2 + Math.ceil(sectionCard.headLine * textScale);
}

/**
 * The heading of a section in a list, in the display face. With a `tone` it is the
 * colored top of a section card, which is how Today's four lists draw a category,
 * Pinned or a day. Without one it sits on the page, set larger, because with no card
 * around the rows under it this is the only thing that says where one section stops
 * and the next starts.
 *
 * A folded section shows a chevron; an open one doesn't, since its rows
 * already say so and a mark on every heading is noise.
 */
export const SectionHeading = React.memo(function SectionHeading({
  title, icon, tone, alone, count, aside, oneLine, summary, collapsed, onPress, onLongPress, longPressLabel, accessibilityLabel, right,
}: Props) {
  const colors = useColors();
  const face = useBrandFace('heavy');
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const strip = tone && colors.sections[tone];
  const ink = strip && { color: strip.ink };
  const label = accessibilityLabel
    ?? `${collapsed === undefined ? '' : collapsed ? 'Expand ' : 'Collapse '}${title}${aside ? `, ${aside}` : ''}${count !== undefined ? `, ${count}` : ''}`;

  const name = icon ? <><BeatGlyph name={icon} solid />{` ${title}`}</> : title;

  const body = (
    <>
      <View style={styles.line}>
        {aside ? (
          <View style={[styles.named, oneLine && styles.namedOneLine]}>
            <Text style={[styles.title, strip && styles.titleStrip, ink, styles.titleBeside, face]} numberOfLines={oneLine ? 1 : 2}>{name}</Text>
            <Text style={[styles.aside, ink]} numberOfLines={1}>{aside}</Text>
          </View>
        ) : (
          <Text style={[styles.title, strip && styles.titleStrip, ink, face]} numberOfLines={oneLine ? 1 : 2}>{name}</Text>
        )}
        {count !== undefined && (
          <AnimatedNumber text={String(count)} value={typeof count === 'number' ? count : 0} style={[styles.count, ink]} />
        )}
        {collapsed && (
          <View style={styles.chevron}>
            <RotatingChevron open={false} closed="forward" size={18} color={strip ? strip.ink : colors.textSecondary} />
          </View>
        )}
      </View>
      {collapsed && summary ? <Text style={[styles.summary, ink]} numberOfLines={1}>{summary}</Text> : null}
    </>
  );

  return (
    <View style={[styles.wrap, strip && [styles.strip, alone && styles.stripAlone, { backgroundColor: strip.tint }]]}>
      {onPress ? (
        <TouchableOpacity
          style={styles.press}
          hitSlop={strip ? STRIP_SLOP : undefined}
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={interaction.delayLongPress}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityState={collapsed === undefined ? undefined : { expanded: !collapsed }}
          accessibilityLabel={label}
          accessibilityActions={onLongPress && longPressLabel ? [{ name: 'longpress', label: longPressLabel }] : undefined}
          onAccessibilityAction={(e: AccessibilityActionEvent) => { if (e.nativeEvent.actionName === 'longpress') onLongPress?.(); }}
        >
          {body}
        </TouchableOpacity>
      ) : (
        <View style={styles.press} accessible accessibilityRole="header" accessibilityLabel={label}>{body}</View>
      )}
      {right}
      <SpotlightScrim />
    </View>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  // Painted, since a list row dragged past it slides over it.
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.smd,
    paddingHorizontal: spacing.md,
    paddingTop: 22,
    paddingBottom: spacing.xs,
    backgroundColor: colors.bg,
  },
  strip: {
    marginHorizontal: sectionCard.inset,
    marginTop: sectionCard.gap,
    paddingTop: STRIP_PADDING,
    paddingBottom: STRIP_PADDING,
    borderTopLeftRadius: sectionCard.radius,
    borderTopRightRadius: sectionCard.radius,
    overflow: 'hidden',
  },
  stripAlone: { borderBottomLeftRadius: sectionCard.radius, borderBottomRightRadius: sectionCard.radius },
  press: { flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.smd },
  title: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: font.heading,
    lineHeight: lineHeight.heading,
    fontWeight: fontWeight.bold,
    letterSpacing: font.heading * -0.025,
  },
  // The strip already sets it apart, so it is no larger than the tasks under it.
  titleStrip: { fontSize: font.lg, lineHeight: sectionCard.headLine, letterSpacing: -0.2 },
  // As wide as its words, so what is beside it sits against them.
  titleBeside: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  // The aside goes under the title when a narrow phone or large text leaves no room beside it.
  named: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.smd },
  namedOneLine: { flexWrap: 'nowrap' },
  aside: { color: colors.textSecondary, fontSize: font.md },
  count: {
    color: colors.textSecondary,
    fontSize: font.md,
    fontVariant: ['tabular-nums'],
  },
  chevron: { alignSelf: 'center' },
  summary: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    paddingTop: spacing.xxs,
  },
});
