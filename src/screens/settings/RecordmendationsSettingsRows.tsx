import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useSettingsStore } from '../../store/useSettingsStore';
import { TextField } from '../../components/TextField';
import { useColors } from '../../theme/ThemeContext';
import { RecordmendationsKeyRows } from './RecordmendationsKeyRows';
import { SettingsRow } from './SettingsRow';
import { makeSettingsStyles } from './settingsStyles';

/**
 * The Recordmendations generator's options, under its row on Automations: the
 * server's address and the status key made in Recordmendations' Settings.
 * `FrankiSettingsRows`' shape, for its reason.
 */
export function RecordmendationsSettingsRows(): React.ReactElement {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const server = useSettingsStore(st => st.recordmendationsServer);
  const setServer = useSettingsStore(st => st.setRecordmendationsServer);
  return (
    <>
      <SettingsRow
        entryId="recordmendationsServer"
        label="Server"
        hint="The address shown in Recordmendations, under Settings, dundundun."
        alwaysShowHint
      >
        <TextField
          style={[styles.apiKeyInput, { color: colors.text, borderBottomColor: colors.separator }]}
          value={server}
          onChangeText={setServer}
          placeholder="e.g. api.recordmendations.com"
          placeholderTextColor={colors.textTertiary}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          accessibilityLabel="Recordmendations server address"
        />
      </SettingsRow>

      <View style={styles.sep} />
      <RecordmendationsKeyRows entryId="recordmendationsKey" nested />
    </>
  );
}
