import React from 'react';
import { Alert } from 'react-native';
import { BUTTON_LABEL } from '../../copy/shared';
import type { PrivateLogKind } from '../../db/syncTracking';
import { useServerLogsStore } from '../../store/useServerLogsStore';
import { useSyncStore } from '../../store/useSyncStore';
import { useColors } from '../../theme/ThemeContext';
import { animateLayout } from '../../utils/layoutAnimation';
import { confirmRemoval, nothingHeldMessage, removalFailedTitle, removeLogsLabel } from '../../utils/serverLogs';
import { SettingsRow } from './SettingsRow';

/**
 * Deletes what one of the two switches already sent to the sync server. Sits
 * under its switch, and shows only while that is off and the server says it
 * still holds something, so it is never a button with nothing to do.
 */
export function ServerLogsRemoveRow({ kind }: { kind: PrivateLogKind }) {
  const colors = useColors();
  const sending = useSyncStore(s => (kind === 'healthLogs' ? s.serverHealthLogs : s.serverJournal));
  const held = useServerLogsStore(s => s.held?.[kind] ?? false);
  const busy = useServerLogsStore(s => s.busy);
  const ask = useServerLogsStore(s => s.ask);
  const remove = useServerLogsStore(s => s.remove);

  if (sending || !held) return null;

  const removeNow = async (token: string) => {
    const outcome = await remove(kind, token);
    if (outcome.status === 'refused') Alert.alert(removalFailedTitle(kind), outcome.reason);
    else animateLayout();
  };

  const onPress = async () => {
    const answer = await ask(kind);
    if (answer.status === 'refused') {
      Alert.alert(removalFailedTitle(kind), answer.reason);
    } else if (answer.status === 'none') {
      animateLayout();
      Alert.alert('Nothing to remove', nothingHeldMessage(kind));
    } else {
      const { title, body } = confirmRemoval(kind, answer.onlyThere);
      Alert.alert(title, body, [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void removeNow(answer.token) },
      ]);
    }
  };

  return (
    <SettingsRow
      icon="trash-outline"
      iconColor={colors.red}
      label={removeLogsLabel(kind)}
      labelColor={colors.redText}
      hint="Deletes the entries already sent there. Nothing on this device changes."
      busy={busy === kind}
      disabled={busy !== null}
      onPress={() => void onPress()}
    />
  );
}
