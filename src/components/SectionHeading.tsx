import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type AccessibilityActionEvent } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { useBrandFace } from '../theme/AppFont';
import { font, fontWeight, interaction, lineHeight, spacing, type Colors } from '../theme';
import { AnimatedNumber } from './AnimatedNumber';
import { RotatingChevron } from './RotatingChevron';
import { SpotlightScrim } from './SpotlightOverlay';

interface Props {
  title: string;
  /** What is under it: a number, or "3 of 7". Said after the title, and shown at the far end of its line. */
  count?: string | number;
  /** A word or two right after the title, on its line: a day's date beside its name. */
  aside?: string;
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

/**
 * The heading of a section in a list that sits on the page: a category on
 * Today, Pinned, a day on Later. Set large and in the display face, because
 * with no card around the rows under it this is the only thing that says where
 * one section stops and the next starts.
 *
 * A folded section shows a chevron; an open one doesn't, since its rows
 * already say so and a mark on every heading is noise.
 */
export const SectionHeading = React.memo(function SectionHeading({
  title, count, aside, summary, collapsed, onPress, onLongPress, longPressLabel, accessibilityLabel, right,
}: Props) {
  const colors = useColors();
  const face = useBrandFace('heavy');
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const label = accessibilityLabel
    ?? `${collapsed === undefined ? '' : collapsed ? 'Expand ' : 'Collapse '}${title}${aside ? `, ${aside}` : ''}${count !== undefined ? `, ${count}` : ''}`;

  const body = (
    <>
      <View style={styles.line}>
        <Text style={[styles.title, !!aside && styles.titleBeside, face]} numberOfLines={2}>{title}</Text>
        {!!aside && <Text style={styles.aside}>{aside}</Text>}
        {count !== undefined && (
          <AnimatedNumber text={String(count)} value={typeof count === 'number' ? count : 0} style={styles.count} />
        )}
        {collapsed && (
          <View style={styles.chevron}>
            <RotatingChevron open={false} closed="forward" size={18} color={colors.textSecondary} />
          </View>
        )}
      </View>
      {collapsed && summary ? <Text style={styles.summary} numberOfLines={1}>{summary}</Text> : null}
    </>
  );

  return (
    <View style={styles.wrap}>
      {onPress ? (
        <TouchableOpacity
          style={styles.press}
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
  // As wide as its words, so what is beside it sits against them.
  titleBeside: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  aside: { flexGrow: 1, color: colors.textSecondary, fontSize: font.md },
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
