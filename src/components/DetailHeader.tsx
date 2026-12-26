import React, { useContext, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BeatIcon } from './BeatIcon';
import { PressableScale } from './PressableScale';
import { EmbeddedPaneContext } from './EmbeddedRoute';
import { HeaderField } from './HeaderField';
import { useBrandFace } from '../theme/AppFont';
import { useColors } from '../theme/ThemeContext';
import { useFrameWidth } from '../hooks/useFrameWidth';
import { useHeaderInset } from '../hooks/useHeaderInset';
import { spacing, font, fontWeight, iconSize, interaction, lineHeight, textScale, type Colors } from '../theme';
import { TITLE_TRACKING, pageTitleSize } from '../utils/headerTitle';

interface Props {
  title: string;
  onBack: () => void;
  /**
   * `back` is the pushed-screen chevron; `close` is the downward one a sheet
   * uses, since it dismisses rather than pops.
   */
  backIcon?: 'back' | 'close';
  backAccessibilityLabel?: string;
  /** Drawn to the left of the title: a category's emoji, a tag's color. */
  leading?: React.ReactNode;
  /**
   * Right-side controls. They are the screen's own elements, so they take their
   * colors from `useHeaderColors()`, not `useColors()`: this is the header field.
   */
  actions?: React.ReactNode;
  /**
   * One line: the title small, between the chevron and the actions. For a page
   * whose title is a reminder rather than the subject (cook mode).
   */
  compact?: boolean;
  /** Drawn under the title, still on the field: a project's beats and its dates. */
  children?: React.ReactNode;
}

/** The width of the chevron's touch target, which hangs into the page margin so the glyph meets it. */
const BACK = interaction.minTouchTarget;

/**
 * The header of a pushed screen: Settings, a project, a category, a recipe. The
 * same color field `ScreenHeader` draws, with the way back and the actions on a
 * row of their own, so the title under them has the whole width. It is a name
 * somebody typed as often as not, so it wraps rather than being cut short.
 */
export function DetailHeader(props: Props) {
  return (
    <HeaderField top>
      <Bar {...props} />
    </HeaderField>
  );
}

function Bar({
  title, onBack, backIcon = 'back', backAccessibilityLabel, leading, actions, compact = false, children,
}: Props) {
  // The field's colors, not the page's (`HeaderColors`).
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const brandFace = useBrandFace('heavy');
  const { width: frameWidth } = useFrameWidth();
  const inset = useHeaderInset();

  // In a pane there is nowhere to go back to: the list is still beside it.
  const embedded = useContext(EmbeddedPaneContext);
  const backButton = embedded ? null : (
    <PressableScale
      style={styles.back}
      onPress={onBack}
      accessibilityRole="button"
      accessibilityLabel={backAccessibilityLabel ?? (backIcon === 'close' ? 'Close' : 'Back')}
    >
      <BeatIcon name={backIcon === 'close' ? 'down' : 'back'} size={iconSize.lg} color={colors.text} />
    </PressableScale>
  );

  if (compact) {
    return (
      <View style={[styles.compactRow, { paddingHorizontal: inset }]}>
        {backButton}
        <Text style={styles.compactTitle} numberOfLines={2} accessibilityRole="header">{title}</Text>
        {actions ?? <View style={styles.spacer} />}
      </View>
    );
  }

  const size = pageTitleSize(title, frameWidth - inset * 2 - (leading ? LEADING_ROOM : 0));
  return (
    <View style={[styles.header, { paddingHorizontal: inset }]}>
      <View style={styles.bar}>
        {backButton}
        <View style={styles.actions}>{actions}</View>
      </View>
      {title !== '' && (
        <View style={styles.titleRow}>
          {leading}
          <Text
            style={[styles.title, { fontSize: size, lineHeight: Math.round(size * 1.12), letterSpacing: size * TITLE_TRACKING }, brandFace]}
            maxFontSizeMultiplier={textScale.badge}
            accessibilityRole="header"
          >
            {title}
          </Text>
        </View>
      )}
      {children}
    </View>
  );
}

const LEADING_ROOM = 40;

const makeStyles = (colors: Colors) => StyleSheet.create({
  header: { paddingBottom: spacing.md },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: BACK },
  // Pulled out by the space around the glyph, so the glyph meets the margin.
  back: { width: BACK, height: BACK, marginLeft: -(BACK - iconSize.lg) / 2 - 3, alignItems: 'center', justifyContent: 'center' },
  actions: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  // The side bearing and the last letter's clipping, as on `ScreenHeader`'s title.
  title: { color: colors.accent, fontWeight: fontWeight.bold, flexShrink: 1, marginLeft: -1, paddingRight: spacing.xs },
  compactRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: BACK,
    paddingBottom: spacing.sm,
  },
  compactTitle: { flex: 1, color: colors.text, fontSize: font.lg, lineHeight: lineHeight.lg, fontWeight: fontWeight.semibold, textAlign: 'center' },
  // Matches the chevron, so a title with no actions beside it still centers.
  spacer: { width: iconSize.lg },
});
