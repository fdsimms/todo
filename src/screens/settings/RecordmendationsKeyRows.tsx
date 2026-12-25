import React, { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { useRecordmendationsStore } from '../../store/useRecordmendationsStore';
import type { RecordmendationsProblem } from '../../services/recordmendations';
import { InlineAction } from '../../components/InlineAction';
import { TextField } from '../../components/TextField';
import { useColors } from '../../theme/ThemeContext';
import { spacing } from '../../theme';
import { isDemoModeActive } from '../../utils/demoState';
import { haptics } from '../../utils/haptics';
import type { RecordmendationsSnapshot } from '../../utils/recordmendationsTasks';
import { SettingsRow } from './SettingsRow';
import { makeSettingsStyles } from './settingsStyles';

/**
 * The Recordmendations status key row and the problem row under it. One component
 * rendered in two places (Automations, under the Franki generator, and
 * Privacy & AI, beside the other keys), so both write the same keychain entry
 * through `useRecordmendationsStore.setToken`: `WaniKaniTokenRows`' arrangement.
 */

function tokenHint(hasToken: boolean, snapshot: RecordmendationsSnapshot | null, refreshing: boolean): string {
  if (!hasToken) return 'Make one in Recordmendations, under Settings, dundundun. It opens today’s album and picks and nothing else.';
  if (snapshot) return 'Saved. Connected.';
  if (refreshing) return 'Saved. Checking it with your server…';
  return 'Saved. Type a new one to replace it.';
}

function problemText(problem: RecordmendationsProblem, detail: string | null): string {
  switch (problem) {
    case 'unauthorized':
      return 'Recordmendations didn’t accept this key. Make a new one in its Settings and paste it here.';
    case 'notFound':
      return 'Recordmendations doesn’t have this yet. Check the server address.';
    case 'unavailable':
      return detail
        ? `${detail} The app will try again in a few minutes.`
        : 'Couldn’t reach Recordmendations. Check the address. The app will try again in a few minutes.';
  }
}

export function RecordmendationsKeyRows({ entryId, nested = false }: {
  entryId: string;
  /** Drawn inside `SettingsNested`, where a row has no icon of its own. */
  nested?: boolean;
}): React.ReactElement {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const account = useRecordmendationsStore(useShallow(st => ({
    hasToken: st.hasToken,
    snapshot: st.snapshot,
    problem: st.problem,
    problemDetail: st.problemDetail,
    refreshing: st.refreshing,
    setToken: st.setToken,
  })));
  // Never seeded from the stored value: the key is write-only here.
  const [tokenDraft, setTokenDraft] = useState('');

  const saveToken = (token: string) => {
    void account.setToken(token).then(saved => {
      if (saved) return;
      Alert.alert(
        'Couldn’t save the key',
        isDemoModeActive() ? 'Keys aren’t saved in demo mode.' : 'The keychain didn’t take it. Paste it again.',
      );
    });
  };

  return (
    <>
      <SettingsRow
        entryId={entryId}
        icon={nested ? undefined : 'key-outline'}
        iconColor={nested || !account.hasToken ? undefined : colors.accent}
        label="Status key"
        hint={tokenHint(account.hasToken, account.snapshot, account.refreshing)}
        busy={account.hasToken && account.refreshing}
        alwaysShowHint
      >
        <TextField
          style={[styles.apiKeyInput, { color: colors.text, borderBottomColor: colors.separator }]}
          value={tokenDraft}
          onChangeText={setTokenDraft}
          onBlur={() => {
            const token = tokenDraft.trim();
            if (!token) return;
            setTokenDraft('');
            saveToken(token);
          }}
          placeholder={account.hasToken ? '••••••••' : 'Paste the key'}
          placeholderTextColor={colors.textTertiary}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          accessibilityLabel="Recordmendations status key"
        />
        {account.hasToken ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.smd }}>
            {account.hasToken && (
              <InlineAction
                label="Remove key"
                variant="neutral"
                onPress={() => { haptics.tap(); saveToken(''); }}
              />
            )}
          </View>
        ) : null}
      </SettingsRow>
      {account.hasToken && account.problem !== null && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon={nested ? undefined : 'alert-circle-outline'}
            iconColor={nested ? undefined : colors.red}
            label={problemText(account.problem, account.problemDetail)}
            labelColor={colors.redText}
          />
        </>
      )}
    </>
  );
}
