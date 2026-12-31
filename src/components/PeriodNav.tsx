import React, { useMemo } from 'react';
import { View, Text, StyleSheet, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { PressableScale } from './PressableScale';

interface Props {
  /** The period currently on screen — "August 2026", "Aug 23 – 29". */
  label: string;
  onPrev: () => void;
  onNext: () => void;
  /** Spoken labels for the two icon-only buttons ("Previous week"/"Next week"). */
  prevAccessibilityLabel: string;
  nextAccessibilityLabel: string;
  /**
   * A small caption under the label — "This week" — for the one case the
   * label alone can't say: that the period on screen is the current one.
   * Pass it only while that's true; omitting it (the default) leaves this
   * row exactly as it was for every period that isn't.
   */
  sublabel?: string;
  /**
   * A "…" button after the arrows, for what you do to the period rather than
   * which one you're on. Omit it and nothing is drawn. The press event is
   * handed over so a menu can open from the button.
   */
  onMore?: (e: GestureResponderEvent) => void;
  moreAccessibilityLabel?: string;
  /**
   * Drawn as a screen's title rather than a row under it: the arrows hug the
   * label, which takes a title's weight, and there is no row padding. For
   * `ScreenHeader`'s `titleSlot` (the Calendar, which gives the hour grid the
   * room a separate row took). `sublabel` and `onMore` don't apply.
   */
  inline?: boolean;
  /**
   * With `inline`, labels to keep room for: the longest ones this view can show.
   * The arrows hug the label, so without this they step sideways as its width
   * changes, and the next tap lands beside the one it was aimed at.
   */
  widest?: readonly string[];
}

/**
 * The `‹ label ›` stepper that moves a screen one period at a time: the
 * calendar's month (`inline`, in its header), the meal plan's week.
 *
 * It is never two more buttons in the header's action row. `ScreenHeader`'s
 * actions are 34pt icon buttons in a horizontal run, so a pair of chevrons
 * there reads as two more of whatever the rest of that run is (copy, share,
 * jump to today) instead of as one control with a direction, and the period
 * they move has to be named separately in the overline. Here the two arrows
 * flank the thing they change, which is also what makes the label the row's
 * subject rather than a caption above the title.
 *
 * Neither button fires a haptic — both call sites do it in their own handler,
 * alongside the state they clear when the period changes.
 */
export function PeriodNav({
  label,
  onPrev,
  onNext,
  prevAccessibilityLabel,
  nextAccessibilityLabel,
  sublabel,
  onMore,
  moreAccessibilityLabel,
  inline = false,
  widest,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  if (inline) {
    return (
      <View style={styles.navInline}>
        <PressableScale hitSlop={8} style={styles.btnInline} onPress={onPrev} accessibilityLabel={prevAccessibilityLabel}>
          <Ionicons name="chevron-back" size={iconSize.md} color={colors.accent} />
        </PressableScale>
        <View style={styles.labelInlineBox}>
          {/* Laid out for their width alone. */}
          {widest?.map(text => (
            <Text
              key={text}
              style={[styles.labelInline, styles.widest]}
              numberOfLines={1}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {text}
            </Text>
          ))}
          <Text style={styles.labelInline} numberOfLines={1} accessibilityRole="header">{label}</Text>
        </View>
        <PressableScale hitSlop={8} style={styles.btnInline} onPress={onNext} accessibilityLabel={nextAccessibilityLabel}>
          <Ionicons name="chevron-forward" size={iconSize.md} color={colors.accent} />
        </PressableScale>
      </View>
    );
  }

  return (
    <View style={styles.nav}>
      <PressableScale style={styles.btn} onPress={onPrev} accessibilityLabel={prevAccessibilityLabel}>
        <Ionicons name="chevron-back" size={iconSize.md} color={colors.accent} />
      </PressableScale>
      <View style={styles.labelBlock}>
        <Text style={styles.label}>{label}</Text>
        {sublabel && <Text style={styles.sublabel}>{sublabel}</Text>}
      </View>
      <PressableScale style={styles.btn} onPress={onNext} accessibilityLabel={nextAccessibilityLabel}>
        <Ionicons name="chevron-forward" size={iconSize.md} color={colors.accent} />
      </PressableScale>
      {onMore && (
        <PressableScale style={styles.btn} onPress={onMore} accessibilityLabel={moreAccessibilityLabel}>
          <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.textSecondary} />
        </PressableScale>
      )}
    </View>
  );
}

const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    // Full width with the arrows at its ends, on the page's own edges: the
    // buttons are wider than their glyphs, so the padding takes that back.
    nav: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 56,
      paddingHorizontal: spacing.xs,
    },
    btn: {
      width: interaction.minTouchTarget,
      height: interaction.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    label: { ...rowTitle(colors), fontWeight: fontWeight.semibold, textAlign: 'center' },
    sublabel: { ...rowMeta(colors), textAlign: 'center' },
    labelBlock: { flex: 1, minWidth: 0 },
    navInline: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
    },
    // Narrower than the row's buttons so the arrows sit against the
    // label; the hit slop keeps them as easy to hit.
    btnInline: {
      width: 26,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    labelInlineBox: {
      flexShrink: 1,
      alignItems: 'center',
    },
    widest: {
      height: 0,
      opacity: 0,
    },
    // A step under a screen title's size: the view menu shares the row.
    labelInline: {
      color: colors.text,
      fontSize: font.lg,
      fontWeight: fontWeight.bold,
    },
  });
