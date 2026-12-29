import React, { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { useProjectStore } from '../../store/useProjectStore';
import { useWandermentStore } from '../../store/useWandermentStore';
import type { WandermentTripCard } from '../../services/wanderment';
import { TextField } from '../../components/TextField';
import { useColors } from '../../theme/ThemeContext';
import { dayKeyToDate } from '../../utils/dateUtils';
import { isDemoModeActive } from '../../utils/demoState';
import { haptics } from '../../utils/haptics';
import { wandermentServer } from '../../utils/wandermentSync';
import { format } from 'date-fns/format';
import { BUTTON_LABEL } from '../../copy/shared';
import { openExternalUrl } from '../../utils/openExternalUrl';
import { SettingsChoiceTray } from './SettingsChoiceTray';
import { SettingsRow } from './SettingsRow';
import { SettingsSection } from './SettingsSection';
import { makeSettingsStyles } from './settingsStyles';

/** Connecting Wanderment, and which project goes with which trip. */

const dayLabel = (key: string) => format(dayKeyToDate(key), 'MMM d');
const datesOf = (trip: WandermentTripCard) =>
  trip.startsOn && trip.endsOn ? `${dayLabel(trip.startsOn)} to ${dayLabel(trip.endsOn)}` : 'No dates yet';

export function WandermentSettings() {
  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);
  const s = useWandermentStore(useShallow(st => ({
    connected: st.connected, server: st.server, trips: st.trips, pairs: st.pairs, problem: st.problem, syncing: st.syncing,
    setServer: st.setServer, connect: st.connect, disconnect: st.disconnect, setProject: st.setProject,
  })));
  const projects = useProjectStore(st => st.projects);
  const [open, setOpen] = useState<string | null>(null);

  const connect = async () => {
    const server = wandermentServer(s.server);
    if (!server) {
      Alert.alert('Check the address', 'Type the address of your Wanderment, e.g. trips.example.com.');
      return;
    }
    if (isDemoModeActive()) {
      Alert.alert('Can’t connect in demo mode', 'Leave demo mode, then connect.');
      return;
    }
    s.setServer(server);
    let page: string;
    try {
      page = await s.connect();
    } catch {
      Alert.alert('Couldn’t connect to Wanderment', 'Check the address and your connection, then try again.');
      return;
    }
    await openExternalUrl(page);
  };

  const choices = projects.filter(p => !p.archived && !p.completed);

  return (
    <SettingsSection
      label="Wanderment"
      footer={s.problem === 'signedOut' && s.connected
        ? 'Wanderment signed you out. Disconnect, then connect again.'
        : s.problem === 'unavailable'
          ? 'Couldn’t reach Wanderment. The app will try again in a few minutes.'
          : s.connected
            ? 'Tasks in a trip’s project show in Wanderment. Only you can see them there.'
            : 'Bring what you have to do on a trip into dundundun, and show your tasks for it in Wanderment. It opens in your browser and asks you to allow it.'}
    >
      {!s.connected && (
        <>
          <SettingsRow entryId="wandermentServer" label="Server">
            <TextField
              style={[styles.apiKeyInput, { color: colors.text, borderBottomColor: colors.separator }]}
              value={s.server}
              onChangeText={s.setServer}
              placeholder="e.g. trips.example.com"
              placeholderTextColor={colors.textTertiary}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              accessibilityLabel="Wanderment server address"
            />
          </SettingsRow>
          <View style={styles.sep} />
          <SettingsRow
            entryId="wandermentConnect"
            icon="airplane-outline"
            label="Connect to Wanderment"
            chevron
            onPress={() => { haptics.tap(); void connect(); }}
          />
        </>
      )}
      {s.connected && s.trips.map(trip => {
        const project = s.pairs[trip.id]?.project ?? null;
        const value = project === null ? 'Choose' : project === 'off' ? 'Off' : projects.find(p => p.id === project)?.title ?? 'Off';
        return (
          <React.Fragment key={trip.id}>
            <SettingsRow
              label={trip.title}
              hint={datesOf(trip)}
              alwaysShowHint
              value={value}
              stackValue
              expanded={open === trip.id}
              onPress={() => { haptics.tap(); setOpen(open === trip.id ? null : trip.id); }}
            />
            {open === trip.id && (
              <SettingsChoiceTray
                caption="Project for this trip"
                options={[{ id: 'new', title: 'New project' }, ...choices.map(p => ({ id: p.id, title: p.title })), { id: 'off', title: 'Off' }]}
                selectedId={project}
                onSelect={o => { haptics.tap(); setOpen(null); void s.setProject(trip.id, o.id); }}
              />
            )}
            <View style={styles.sep} />
          </React.Fragment>
        );
      })}
      {s.connected && (
        <SettingsRow
          entryId="wandermentDisconnect"
          label="Disconnect"
          busy={s.syncing}
          onPress={() => {
            haptics.tap();
            Alert.alert('Disconnect Wanderment?', 'Your tasks and projects stay here. Wanderment stops getting changes.', [
              { text: BUTTON_LABEL.cancel, style: 'cancel' },
              { text: 'Disconnect', style: 'destructive', onPress: () => { void s.disconnect(); } },
            ]);
          }}
        />
      )}
    </SettingsSection>
  );
}
