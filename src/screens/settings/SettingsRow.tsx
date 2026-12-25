import React, { useMemo } from 'react';
import {
  View, Text, TouchableOpacity, ActivityIndicator, Animated, type AccessibilityRole,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { TargetIcon, TARGET_ICON } from '../../components/TargetIcon';
import { NamedIcon } from '../../components/CoinIcon';
import { useColors } from '../../theme/ThemeContext';
import { interaction, spacing } from '../../theme';
import { useSettingsStore } from '../../store/useSettingsStore';
import { haptics } from '../../utils/haptics';
import { makeSettingsStyles } from './settingsStyles';
import { useSettingsFocusFlash } from './SettingsFocus';
import { InlineAction } from '../../components/InlineAction';
import { Toggle } from '../../components/Toggle';
import { RotatingChevron } from '../../components/RotatingChevron';

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

interface Props {
  /** Omit for a row nested under its parent (see `SettingsNested`): it has no icon of its own. */
  icon?: string;
  /** Defaults to secondary; pass accent for a row that is on or set, never to say it can be tapped (`action` does). */
  iconColor?: string;
  label: string;
  labelColor?: string;
  /** A small red pill beside the label, for a row that is in effect right now (a group that is blocking). */
  badge?: string;
  /**
   * The line under the label. Give one only where the control doesn't already
   * say what it does — a toggle labelled "24-hour time" doesn't need a hint
   * reading "Times read as 5:30 PM".
   *
   * A toggle's hint never changes with the switch. A hint that flipped with
   * the state read as "what is happening now" in one position and "what this
   * is for" in the other, and nobody could tell which. It says what turning
   * the setting on does, and where the off behavior matters (a privacy
   * difference, what gets sent) adds a sentence starting "When off,". Live
   * status (a count, a chosen list) may be appended to it, since that is
   * about the data and not the switch. Don't give a hint only while the
   * switch is on either.
   */
  hint?: string;
  /**
   * Show `hint` even with "Hide help text" on. For a hint that explains what
   * the row *means* — the normal case — hiding it is exactly what that
   * setting promises. Reach for this only when the hint is instead the sole
   * reason a row with no visible control isn't broken (e.g. "Tag a recipe
   * first to pick from here" on an otherwise-empty row) — same reasoning as
   * `CollapsibleField`'s `lockedHint`, which is never gated on it either.
   */
  alwaysShowHint?: boolean;
  /** Right-aligned accent value. */
  value?: string;
  /**
   * Draw `value` under the hint instead of beside the label, while the hint
   * shows. For a value that can run long ("94 apps, 2 categories, 1699
   * websites"): beside the label it claims the row first and squeezes the
   * hint into a column a few words wide. With the hint hidden there is
   * nothing to squeeze, so the value goes back to the right edge.
   */
  stackValue?: boolean;
  /**
   * The verb on a small button at the row's end ("Sync", "Export"), for a row
   * whose tap does something rather than opening where a setting is changed.
   * Without it such a row looks just like the ones that only show a value.
   *
   * The whole row is still what gets tapped, and it is announced by its label,
   * so the button is only drawn. Something that adds to the list above it isn't
   * this: it is an `InlineAction` in a `SettingsAddRow`.
   */
  action?: string;
  /** The `action` deletes or replaces something, so its button is red. */
  destructive?: boolean;
  /** Renders the standard switch, and makes the row announce itself as one. */
  toggle?: boolean;
  chevron?: boolean;
  /**
   * Set for rows whose choices unfold in place rather than opening a screen:
   * shows an up/down chevron instead of the disclosure one, so the row says it
   * is a disclosure at all. Same semantic as `EditorRow`'s `expanded`.
   */
  expanded?: boolean;
  busy?: boolean;
  /** Anything else on the right — a clear button, a second control. */
  trailing?: React.ReactNode;
  /** Extra content below the label, inside the row: the API key field. */
  children?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  /** For a row that sits directly above its own pill row. */
  tight?: boolean;
  /**
   * The row's id in `SETTINGS_ENTRIES`, for the one row a search opened this
   * group to find — it scrolls itself into view and lights up briefly.
   *
   * Optional, and only worth giving to rows that have an index entry. A row
   * with none behaves exactly as before and costs nothing extra; a row whose id
   * doesn't match anything in the index simply never gets focused, so a typo
   * here is a search result that lands at the top of the group rather than a
   * crash.
   */
  entryId?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

/**
 * Every row in Settings.
 *
 * Deliberately not `EditorRow`, near-identical though it looks: that one shows
 * its hint only while the row has *no* value, which is right for an editor
 * ("what this does" until it's set, then the value speaks) and wrong here,
 * where "Morning" wants its explanation *and* its 6:00 AM. Changing that
 * semantic would reach into all five editors.
 */
export function SettingsRow({
  icon, iconColor, label, labelColor, badge, hint, alwaysShowHint, value, stackValue, action, destructive, toggle, chevron, expanded, busy,
  trailing, children, onPress, disabled, tight, entryId,
  accessibilityLabel, accessibilityHint,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const hideHelpText = useSettingsStore(s => s.hideHelpText);
  const showHint = !!hint && (alwaysShowHint || !hideHelpText);
  const valueBelow = !!stackValue && showHint && !!value;
  const showAction = !!action && !!onPress;

  const role: AccessibilityRole | undefined =
    toggle !== undefined ? 'switch' : onPress && !disabled ? 'button' : undefined;

  // Every switch ticks, from here, so a toggle row never has to remember to.
  // Most of them didn't: eight settings pages flipped switches in silence.
  // A row that refuses the flip still adds its own warning after this.
  const handlePress = toggle !== undefined && onPress
    ? () => { haptics.tap(); onPress(); }
    : onPress;

  // Only the focused row takes a ref or animates at all — see SettingsFocus.
  const { focused, setFocusRef, highlight } = useSettingsFocusFlash(entryId);

  const body = (
    <>
      {icon !== undefined && (
        <View style={children != null ? { marginTop: spacing.xxs } : undefined}>
          {icon === TARGET_ICON
            ? <TargetIcon size={18} color={iconColor ?? colors.textSecondary} />
            : <NamedIcon name={icon} size={18} color={iconColor ?? colors.textSecondary} />}
        </View>
      )}
      <View style={styles.rowContent}>
        {badge ? (
          <View style={styles.rowLabelLine}>
            <Text style={[styles.rowLabel, styles.rowLabelFlex, !!labelColor && { color: labelColor }]}>{label}</Text>
            <View style={styles.rowBadge}><Text style={styles.rowBadgeText}>{badge}</Text></View>
          </View>
        ) : (
          <Text style={[styles.rowLabel, !!labelColor && { color: labelColor }]}>{label}</Text>
        )}
        {showHint && <Text style={[styles.rowHint, !!children && styles.rowHintSpaced]}>{hint}</Text>}
        {valueBelow && <Text style={[styles.rowValue, styles.rowValueBelow]}>{value}</Text>}
        {children}
      </View>
      {!!value && !valueBelow && <Text style={styles.rowValue}>{value}</Text>}
      {trailing}
      {showAction && (
        // The row takes the tap: a second touchable inside it would still fire
        // while the row is disabled.
        <View pointerEvents="none">
          <InlineAction
            label={action}
            tint={destructive ? colors.redText : undefined}
            onPress={onPress}
            style={busy && styles.rowActionHidden}
          />
          {busy && (
            <View style={styles.rowActionBusy}>
              <ActivityIndicator size="small" color={colors.textSecondary} />
            </View>
          )}
        </View>
      )}
      {busy && !showAction && <ActivityIndicator size="small" color={colors.textSecondary} />}
      {toggle !== undefined && (
        <Toggle value={toggle} look="settings" />
      )}
      {chevron && <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />}
      {expanded !== undefined && (
        <RotatingChevron open={expanded} size={16} color={colors.textSecondary} />
      )}
    </>
  );

  // `tight` hands the bottom padding to the pill row below, which is right for
  // a bare label — but a hint needs separating from those pills, and the pill
  // row is a sibling, so it can't do it from there.
  const style = [
    styles.row,
    !!tight && styles.rowTight,
    !!tight && showHint && styles.rowTightHinted,
    !!children && styles.rowStacked,
    // A disabled row has to look it: "Sync now" stayed fully lit while syncing
    // and kept getting tapped. 0.4 matches InlineAction and SheetHeaderButton.
    !!disabled && { opacity: 0.4 },
    // Last, so it paints over the row's own transparent background rather than
    // under it. Static `transparent` for every row that isn't the focused one,
    // so this costs an unfocused row nothing but a style entry.
    focused && { backgroundColor: highlight },
  ];

  // A row with nothing to press is a status line, not a control — it must not
  // announce itself as a button.
  if (!onPress) return <Animated.View ref={setFocusRef} style={style}>{body}</Animated.View>;

  return (
    <AnimatedTouchable
      ref={setFocusRef}
      style={style}
      onPress={handlePress}
      disabled={disabled}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole={role}
      accessibilityState={{
        checked: toggle,
        expanded,
        disabled: disabled || undefined,
      }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
    >
      {body}
    </AnimatedTouchable>
  );
}
