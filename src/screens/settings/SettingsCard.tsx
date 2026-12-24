import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { useCardColors } from '../../theme/ThemeContext';
import { CardSection } from '../../components/CardSection';
import type { SectionTone } from '../../components/SectionHeading';
import { useSettingsStore } from '../../store/useSettingsStore';
import { SETTINGS_ROW_TEXT, makeSettingsStyles } from './settingsStyles';

interface Props {
  label: string;
  tone: SectionTone;
  /** The paragraph about the section, under its last row. */
  footer?: string;
  /** Each child is one `SettingsRow`, with a hairline over every one but the first. A `null` or `false` takes no place. */
  children: React.ReactNode;
}

/**
 * A section of `SettingsRow`s as a section card, for a screen of its own whose
 * sections are cards (Screen Time). A page of Settings uses `SettingsSection`,
 * where the rows sit on the page.
 *
 * The footer is inside the card rather than under it: between two cards, a
 * paragraph on the page belongs to neither.
 */
export function SettingsCard({ label, tone, footer, children }: Props) {
  const colors = useCardColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const hideHelpText = useSettingsStore(s => s.hideHelpText);
  const rows = React.Children.toArray(children);
  return (
    <CardSection title={label} tone={tone} lineInset={SETTINGS_ROW_TEXT}>
      {rows.map((row, i) => (
        <View key={React.isValidElement(row) ? row.key : i}>
          {row}
          {i === rows.length - 1 && !!footer && !hideHelpText && <Text style={styles.cardFooter}>{footer}</Text>}
        </View>
      ))}
    </CardSection>
  );
}
