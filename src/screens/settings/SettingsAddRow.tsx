import React, { useMemo } from 'react';
import { Animated } from 'react-native';
import { useColors } from '../../theme/ThemeContext';
import { makeSettingsStyles } from './settingsStyles';
import { useSettingsFocusFlash } from './SettingsFocus';

interface Props {
  /** The id in `SETTINGS_ENTRIES`, for an add button search can open onto. Same as `SettingsRow`'s. */
  entryId?: string;
  /** One `InlineAction`, or two with the second `neutral`. */
  children: React.ReactNode;
}

/**
 * The buttons that add to the list of `SettingsRow`s above them ("New group",
 * "Add a schedule"), where the next row would start.
 *
 * Pills rather than one more `SettingsRow`: with only a plus icon to tell it
 * apart, an add row read as another thing already on the list.
 */
export function SettingsAddRow({ entryId, children }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const { focused, setFocusRef, highlight } = useSettingsFocusFlash(entryId);
  return (
    <Animated.View ref={setFocusRef} style={[styles.addRow, focused && { backgroundColor: highlight }]}>
      {children}
    </Animated.View>
  );
}
