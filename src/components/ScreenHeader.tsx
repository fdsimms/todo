import React, { useContext, useEffect, useMemo, useState } from 'react';
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native';
import { View, Text, ActivityIndicator, TouchableOpacity, StyleSheet, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { useFrameWidth } from '../hooks/useFrameWidth';
import { useBrandFace } from '../theme/AppFont';
import { spacing, font, fontWeight, lineHeight, iconSize, interaction, radius, textScale, type Colors } from '../theme';
import { TITLE_TRACKING, titleSize } from '../utils/headerTitle';
import { HeaderField } from './HeaderField';
import { PressableScale } from './PressableScale';
import { PointerView } from './PointerView';
import { TargetIcon, TARGET_ICON } from './TargetIcon';
import { PinIcon, PIN_ICON } from './PinIcon';
import { AnimatedNumber } from './AnimatedNumber';
import { BackChip } from './BackChip';

export interface ScreenHeaderAction {
  icon: keyof typeof Ionicons.glyphMap | typeof TARGET_ICON | typeof PIN_ICON;
  /**
   * Gets the press event, whose `pageX`/`pageY` is what an overflow menu opens
   * from (see `CardSheet`'s `anchor`).
   */
  onPress: (e: GestureResponderEvent) => void;
  /** A second action on a long press, for a button whose tap is a switch (Today's Work mode). */
  onLongPress?: () => void;
  /** Filled background for an engaged state. */
  active?: boolean;
  tint?: 'accent' | 'orange';
  badge?: number;
  /** Badge fill color; defaults to the header's own ink. Use for a badge that is reporting something. */
  badgeColor?: string;
  /** Plain neutral dot instead of a numbered red badge — for a low-key "there's something here" signal. */
  badgeDot?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /**
   * Spoken label for screen readers. These buttons are icon-only, so without
   * this a screen reader just announces "button". Falls back to a readable
   * form of the icon name when omitted.
   */
  accessibilityLabel?: string;
}

// "settings-outline" -> "settings", "time-outline" -> "time". A last-resort
// label when a call site doesn't provide an explicit one.
function labelFromIcon(icon: string): string {
  return icon.replace(/-(outline|sharp)$/, '').replace(/-/g, ' ');
}

interface Props {
  title: string;
  /** The first fact under the title: the date, a price. On the left. */
  overline?: string;
  /** The second one: a count, the time planned. On the right when there is an `overline`, else in its place. */
  subtitle?: string;
  actions?: ScreenHeaderAction[];
  /** Content before the icon buttons, on the title's line: Today's coin balance. */
  beforeActions?: React.ReactNode;
  /**
   * Makes the title itself a control, with a disclosure chevron after it, for
   * a screen whose title *is* the thing being picked (the Groceries tab, whose
   * title is the shopping list you're looking at).
   *
   * `TouchableOpacity` rather than `PressableScale`: a large title springing on
   * every tap reads as the whole screen moving, which is why full-width rows
   * keep the plain touchable too.
   */
  onTitlePress?: () => void;
  /** Spoken label for the title button. Falls back to the title itself. */
  titleAccessibilityLabel?: string;
  /** Makes the subtitle a button: Today's planned time opens the day's figures. */
  onSubtitlePress?: () => void;
  /** Spoken label for the subtitle button. Falls back to the subtitle itself. */
  subtitleAccessibilityLabel?: string;
  /**
   * The subtitle is a short count that changes while the screen is open
   * (Groceries' "4 left"), so its changed characters roll through
   * `AnimatedNumber` rather than swapping in one frame. Only for a line that
   * fits on one row: while it rolls, each character is its own `Text` in a row
   * that can't wrap.
   */
  subtitleRolls?: boolean;
  /** Small content beside the overline: Today's weather, or a second fact (`HeaderFact`). */
  overlineExtra?: React.ReactNode;
  /** A line above the title, for a way back that the screen keeps itself (Today's back chip). */
  topLeft?: React.ReactNode;
  /**
   * A single row: the title, or `titleSlot` in its place, with the actions
   * centered on it and no line of facts under it. For a screen that wants the
   * room (the Calendar's hour grid).
   */
  compact?: boolean;
  /**
   * With `compact`: drawn where the title would be, in its place. For a header
   * whose title is a control (the Calendar's period, with its arrows). `title`
   * is still required, as the name it says nothing about on screen.
   */
  titleSlot?: React.ReactNode;
  /**
   * The actions share the facts' line instead of the title's, so the title gets
   * the full width. For a title the user names (a shopping list), where a row of
   * buttons beside it left "Thanksgiving" reading "Thanksg…".
   */
  actionsBelow?: boolean;
  /** Drawn under the facts, still on the field: the day's beats. */
  children?: React.ReactNode;
}

/** The width of one icon button, which is also its touch target. */
const ACTION = interaction.minTouchTarget;
/** What a title gives up to the chevron after it (`onTitlePress`). */
const CHEVRON_ROOM = iconSize.lg + spacing.xs;

/** The gold line under the title, as shares of its size: it sits across the letters' feet. */
const MARK_BOTTOM = 0.17;
const MARK_HEIGHT = 0.3;
const MARK_RADIUS = 5;

/** One more fact for `overlineExtra`, set as the others are. A count in it rolls to its new value. */
export function HeaderFact({ text }: { text: string }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return <AnimatedNumber text={text} style={styles.fact} />;
}

/**
 * The header at the top of every screen: a full-width color field that runs up
 * behind the status bar, with the title as large as its line allows
 * (`titleSize`), the actions beside it, and one line of facts under it. A row of
 * tabs (`HeaderTabs`, `HubPills`) goes straight after it and continues the field.
 *
 * The facts' line keeps its height with nothing on it, and the title's line is
 * one height whatever size the title came out at, so moving between the screens
 * of a hub never moves the tabs.
 */
export function ScreenHeader(props: Props) {
  return (
    <HeaderField top>
      <Header {...props} />
    </HeaderField>
  );
}

function Header({ title, subtitle, overline, actions, beforeActions, onTitlePress, titleAccessibilityLabel, onSubtitlePress, subtitleAccessibilityLabel, subtitleRolls = false, overlineExtra, topLeft, compact = false, actionsBelow = false, titleSlot, children }: Props) {
  // The field's colors, not the page's (`HeaderColors`).
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const brandFace = useBrandFace('heavy');
  // The room the title has, measured, since it depends on what is beside it. The
  // first render guesses from the number of buttons, which is right on a phone.
  const { width: frameWidth } = useFrameWidth();
  const [measured, setMeasured] = useState<number | null>(null);

  // A screen opened from another tab's link carries `backTo` (the tab to hand
  // back to; `navigateToTabWithBack`). It belongs to that one visit, so it is
  // cleared when the screen loses focus, which is also what tapping the chip
  // does by changing tabs.
  const navigation = useContext(NavigationContext);
  const routeParams = useContext(NavigationRouteContext)?.params as { backTo?: unknown } | undefined;
  const backTo = typeof routeParams?.backTo === 'string' ? routeParams.backTo : undefined;
  useEffect(() => {
    if (!backTo || !navigation) return;
    return navigation.addListener('blur', () => navigation.setParams({ backTo: undefined } as never));
  }, [backTo, navigation]);
  const backChip = topLeft ?? (backTo ? <BackChip tab={backTo} /> : null);

  const hasActions = (actions !== undefined && actions.length > 0) || beforeActions != null;
  const actionButtons = !hasActions ? null : (
      <View style={styles.actions}>
        {beforeActions}
        {actions?.map((action, i) => {
          const tintColor = action.tint === 'orange' ? colors.orangeFill : colors.accentFill;
          const iconColor = action.disabled
            ? colors.controlBorder
            : !action.active ? colors.text
            : action.tint === 'orange' ? colors.onFill : colors.onAccent;
          const label = action.accessibilityLabel ?? labelFromIcon(action.icon);
          return (
            // A tooltip on a Mac, where an icon with no words is otherwise a
            // guess: the same words VoiceOver reads. A plain View elsewhere.
            <PointerView key={`${action.icon}-${i}`} toolTip={label}>
            <PressableScale
              style={styles.iconBtn}
              onPress={action.onPress}
              onLongPress={action.onLongPress}
              delayLongPress={interaction.delayLongPress}
              disabled={action.disabled}
              haptic
              accessibilityRole="button"
              accessibilityState={{ selected: action.active, disabled: action.disabled, busy: action.loading }}
              accessibilityLabel={label}
            >
              {action.active && <View style={[styles.iconPlate, { backgroundColor: tintColor }]} />}
              {action.loading ? (
                <ActivityIndicator size="small" color={iconColor} />
              ) : (
                action.icon === TARGET_ICON
                  ? <TargetIcon size={iconSize.lg - 1} color={iconColor} />
                  : action.icon === PIN_ICON
                    ? <PinIcon filled={!!action.active} size={iconSize.lg - 1} color={iconColor} />
                    : <Ionicons name={action.icon} size={iconSize.lg - 1} color={iconColor} />
              )}
              {action.badgeDot ? (
                (action.badge ?? 0) > 0 && <View style={styles.badgeDot} />
              ) : (
                action.badge != null && action.badge > 0 && (
                  <View style={[styles.badge, action.badgeColor && { backgroundColor: action.badgeColor }]}>
                    <AnimatedNumber
                      text={String(action.badge)}
                      value={action.badge}
                      style={[styles.badgeText, action.badgeColor && { color: colors.onFill }]}
                      maxFontSizeMultiplier={textScale.badge}
                    />
                  </View>
                )
              )}
            </PressableScale>
            </PointerView>
          );
        })}
      </View>
  );

  if (compact) {
    return (
      <View style={styles.compactRow}>
        <View style={styles.titleSlot}>
          {titleSlot ?? <Text style={[styles.title, styles.titleBearing, styles.titleCompact, brandFace]} numberOfLines={1} accessibilityRole="header">{title}</Text>}
        </View>
        {actionButtons}
      </View>
    );
  }

  const beside = actionsBelow ? 0 : (actions?.length ?? 0) * ACTION + (beforeActions != null ? 60 : 0);
  const room = (measured ?? frameWidth - spacing.md * 2 - beside) - (onTitlePress ? CHEVRON_ROOM : 0) - spacing.xs;
  const size = titleSize(title, room);
  const titleText = (
    <View style={[styles.titleBearing, styles.titleWrap]}>
      {!!colors.headerMark && (
        <View
          pointerEvents="none"
          style={[styles.titleMark, { backgroundColor: colors.headerMark, bottom: size * MARK_BOTTOM, height: size * MARK_HEIGHT }]}
        />
      )}
      <Text
        style={[styles.title, { fontSize: size, lineHeight: Math.round(size * 1.18), letterSpacing: size * TITLE_TRACKING }, brandFace]}
        numberOfLines={1}
        // Already sized to its line, and past any accessibility size to begin with.
        maxFontSizeMultiplier={textScale.fixed}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        accessibilityRole={onTitlePress ? undefined : 'header'}
      >
        {title}
      </Text>
    </View>
  );

  const subtitleText = subtitle == null ? null
    : subtitleRolls ? <AnimatedNumber text={subtitle} style={styles.fact} containerStyle={styles.factShrinks} />
    : <Text style={[styles.fact, styles.factShrinks]}>{subtitle}</Text>;

  const facts = (
    <View style={[styles.facts, actionsBelow && styles.factsStacked]}>
      {overline != null && (
        <View style={styles.factLeft}>
          <Text style={[styles.fact, styles.factShrinks]}>{overline}</Text>
          {overlineExtra}
        </View>
      )}
      {subtitleText !== null && onSubtitlePress ? (
        <TouchableOpacity
          onPress={onSubtitlePress}
          activeOpacity={interaction.activeOpacity}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={subtitleAccessibilityLabel ?? subtitle}
        >
          {subtitleText}
        </TouchableOpacity>
      ) : subtitleText}
    </View>
  );

  return (
    <View style={styles.header}>
      {backChip}
      <View style={styles.titleRow}>
        <View style={styles.titleBox} onLayout={e => setMeasured(e.nativeEvent.layout.width)}>
          {onTitlePress ? (
            <TouchableOpacity
              style={styles.titleButton}
              onPress={onTitlePress}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={titleAccessibilityLabel ?? title}
            >
              {titleText}
              <Ionicons name="chevron-down" size={iconSize.lg} color={colors.text} style={styles.titleChevron} />
            </TouchableOpacity>
          ) : titleText}
        </View>
        {!actionsBelow && actionButtons}
      </View>
      {actionsBelow ? <View style={styles.factsWithActions}>{facts}{actionButtons}</View> : facts}
      {children}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  header: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  compactRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: ACTION,
    paddingHorizontal: spacing.md, paddingBottom: spacing.xs,
  },
  titleSlot: { flex: 1, minWidth: 0, marginRight: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 58 },
  titleBox: { flex: 1, minWidth: 0 },
  titleButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: {
    color: colors.accent, fontWeight: fontWeight.bold, flexShrink: 1,
    // Room for the last letter, which iOS clips by the tracking it takes off after it.
    paddingRight: spacing.xs,
  },
  // A capital's own side bearing at this size, so its stem lines up with the text
  // under it. On the wrap, not the text: there it narrows the wrap by as much, and
  // the title no longer fits in it.
  titleBearing: { marginLeft: -2 },
  // As wide as the title, which is how long the line under it is.
  titleWrap: { alignSelf: 'flex-start', flexShrink: 1 },
  titleMark: { position: 'absolute', left: -3, right: -1, borderRadius: MARK_RADIUS },
  titleCompact: { fontSize: font.xxl, lineHeight: lineHeight.xxl, letterSpacing: font.xxl * -0.03 },
  titleChevron: { marginTop: spacing.xsm },
  // Two facts, one at each end. Too long for one line (a large text size), the
  // second drops under the first whole.
  facts: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center',
    columnGap: spacing.md, minHeight: 20, marginTop: spacing.xxs,
  },
  factsStacked: { flex: 1, flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'flex-start', justifyContent: 'center', marginTop: 0 },
  factsWithActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  factLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.smd, flexShrink: 1 },
  fact: { color: colors.text, fontSize: font.smd, fontWeight: fontWeight.semibold, lineHeight: lineHeight.smd },
  factShrinks: { flexShrink: 1 },
  // The glyph sits in the middle of its target, so the last button's is pulled
  // out until the glyph, not the target, meets the margin.
  actions: { flexDirection: 'row', alignItems: 'center', marginRight: -(ACTION - iconSize.lg) / 2 },
  iconBtn: { width: ACTION, height: ACTION, alignItems: 'center', justifyContent: 'center' },
  iconPlate: {
    position: 'absolute', top: spacing.xs, left: spacing.xs, right: spacing.xs, bottom: spacing.xs,
    borderRadius: radius.md, borderCurve: 'continuous',
  },
  // minWidth rather than a fixed width, so it grows with an arbitrary count.
  badge: {
    position: 'absolute', top: 3, right: 1,
    minWidth: 16, minHeight: 16, borderRadius: radius.full, paddingHorizontal: 3,
    backgroundColor: colors.accentFill, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: colors.bg,
  },
  badgeText: { color: colors.onAccent, fontSize: font.xxs, fontWeight: fontWeight.bold },
  badgeDot: {
    position: 'absolute', top: spacing.sm, right: spacing.sm,
    width: 8, height: 8, borderRadius: 4,
    backgroundColor: colors.accentFill,
  },
});
