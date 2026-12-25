import React, { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { InlineAction } from '../../components/InlineAction';
import { TextField } from '../../components/TextField';
import { useColors } from '../../theme/ThemeContext';
import { spacing } from '../../theme';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useWorkoutSheetStore } from '../../store/useWorkoutSheetStore';
import type { WorkoutSheetProblem } from '../../services/workoutSheet';
import { isDemoModeActive } from '../../utils/demoState';
import { haptics } from '../../utils/haptics';
import { workoutSheetUrlProblem } from '../../utils/workoutSheetQueue';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { makeSettingsStyles } from './settingsStyles';

/**
 * Sending finished workouts to a trainer's Google Sheet: the switch, the
 * address of the Apps Script web app, its token, and what the last send said.
 * What it sends and why it is built this way is `src/services/workoutSheet.ts`.
 * The address and token rows show only once the switch is on, so a person who
 * never uses this sees one row.
 */

function problemText(problem: WorkoutSheetProblem, detail: string | null): string {
  switch (problem) {
    case 'unauthorized':
      return 'The script didn’t accept this token. Paste the same token that’s in the script.';
    case 'rejected':
      return detail
        ? `The script couldn’t add this workout: ${detail}`
        : 'The script couldn’t add this workout. Open the sheet’s Apps Script and check its executions for the reason.';
    case 'unavailable':
      return 'Couldn’t reach the script. Check the address, and that it’s deployed for “Anyone”. Workouts that didn’t send will be tried again.';
  }
}

function waitingText(waiting: number): string {
  return `${waiting} ${waiting === 1 ? 'workout is' : 'workouts are'} waiting to be sent. They’ll go out the next time there’s a connection.`;
}

export function WorkoutSheetSettings(): React.ReactElement {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const s = useSettingsStore(useShallow(st => ({
    enabled: st.workoutSheetEnabled,
    url: st.workoutSheetUrl,
    setEnabled: st.setWorkoutSheetEnabled,
    setUrl: st.setWorkoutSheetUrl,
  })));
  const sheet = useWorkoutSheetStore(useShallow(st => ({
    hasToken: st.hasToken,
    waiting: st.waiting,
    problem: st.problem,
    problemDetail: st.problemDetail,
    setToken: st.setToken,
  })));
  // The address is kept as typed until the field is left, so a half-typed one is never judged.
  const [urlDraft, setUrlDraft] = useState(s.url);
  const [urlTouched, setUrlTouched] = useState(false);
  // Never seeded from the stored value: the token is write-only here.
  const [tokenDraft, setTokenDraft] = useState('');

  const urlProblem = urlTouched ? workoutSheetUrlProblem(urlDraft) : null;

  const saveToken = (token: string) => {
    void sheet.setToken(token).then(saved => {
      if (saved) return;
      Alert.alert(
        'Couldn’t save the token',
        isDemoModeActive() ? 'Tokens aren’t saved in demo mode.' : 'The keychain didn’t take it. Paste it again.',
      );
    });
  };

  return (
    <SettingsSection label="Trainer’s sheet">
      <SettingsRow
        entryId="workoutSheetEnabled"
        icon="share-outline"
        iconColor={s.enabled ? colors.accent : undefined}
        label="Send workouts to a Google Sheet"
        hint="When you finish a workout, adds each exercise with its weights, reps and notes as a row in a sheet you choose. Nothing is sent while this is off. Set it up with the script in docs/workout-sheet."
        toggle={s.enabled}
        onPress={() => s.setEnabled(!s.enabled)}
      />
      {s.enabled && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="workoutSheetUrl"
            label="Web app address"
            hint={urlProblem ?? 'From Apps Script, Deploy, Manage deployments. It starts with https://script.google.com/ and ends in /exec.'}
            alwaysShowHint
          >
            <TextField
              style={[styles.apiKeyInput, { color: colors.text, borderBottomColor: colors.separator }]}
              value={urlDraft}
              onChangeText={setUrlDraft}
              onBlur={() => {
                setUrlTouched(true);
                // Saved only when it is an address Google issues, so a mistyped one never holds the token's destination.
                if (urlDraft.trim() === '' || workoutSheetUrlProblem(urlDraft) === null) s.setUrl(urlDraft);
              }}
              placeholder="https://script.google.com/macros/s/…/exec"
              placeholderTextColor={colors.textTertiary}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              accessibilityLabel="Sheet script address"
            />
          </SettingsRow>
          <View style={styles.sep} />
          <SettingsRow
            entryId="workoutSheetToken"
            icon="key-outline"
            iconColor={sheet.hasToken ? colors.accent : undefined}
            label="Token"
            hint={sheet.hasToken
              ? 'Saved. Type a new one to replace it.'
              : 'The same token you put in the script. It’s sent with each workout so only you can add rows.'}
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
              placeholder={sheet.hasToken ? '••••••••' : 'Paste the token'}
              placeholderTextColor={colors.textTertiary}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              accessibilityLabel="Sheet script token"
            />
            {sheet.hasToken && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.smd }}>
                <InlineAction
                  label="Remove token"
                  variant="neutral"
                  onPress={() => { haptics.tap(); saveToken(''); }}
                />
              </View>
            )}
          </SettingsRow>
          {sheet.problem !== null && (
            <>
              <View style={styles.sep} />
              <SettingsRow
                icon="alert-circle-outline"
                iconColor={colors.red}
                label={problemText(sheet.problem, sheet.problemDetail)}
                labelColor={colors.redText}
              />
            </>
          )}
          {sheet.waiting > 0 && sheet.problem === null && (
            <>
              <View style={styles.sep} />
              <SettingsRow icon="time-outline" label={waitingText(sheet.waiting)} />
            </>
          )}
        </>
      )}
    </SettingsSection>
  );
}
