import { Alert } from 'react-native';
import { runWhenReady } from '../navigation/navigationRef';
import { openScreenByName } from '../navigation/openScreen';
import { useAlarmStore } from '../store/useAlarmStore';
import { SOUND_IMPORT_FAILED, openedFileName } from './alarmSounds';
import { haptics } from './haptics';

/**
 * An audio file another app opened dundundun with (a song or a section of one
 * shared from Tinpan, a voice memo): it becomes one of the alarm sounds, on the
 * Alarms & Reminders screen, with an alert saying what happened. dundundun
 * declares audio as a document type it opens (app.json), which is what puts
 * it in another app's share sheet for an audio file; the link reaches here
 * through `openInAppUrl` (deepLinks.ts), held for a demo like every link.
 *
 * iOS copies the file into the app's Documents/Inbox before handing it over,
 * and the install converts it into Library/Sounds, so the copy is deleted
 * once it has been read, whatever the outcome.
 *
 * Run when the navigator is ready: on a cold launch the link arrives before
 * the alarm store has loaded.
 */
export function addOpenedAlarmSound(url: string): void {
  runWhenReady(() => {
    openScreenByName('Reminders');
    const store = useAlarmStore.getState();
    if (!store.initialized) store.initialize();
    void (async () => {
      const result = await useAlarmStore.getState().addOpenedSound(url, openedFileName(url));
      discardOpenedCopy(url);
      if (result.status === 'ok') {
        haptics.success();
        const name = result.sound.name;
        if (result.replaced) {
          Alert.alert('Alarm sound updated', `Alarms that ring with “${name}” now play the new version.`);
        } else {
          Alert.alert('Added to alarm sounds', `To ring with it, open an alarm, tap Ringtone and pick “${name}”.`);
        }
      } else if (result.status === 'failed') {
        Alert.alert(SOUND_IMPORT_FAILED.title, SOUND_IMPORT_FAILED.body);
      }
    })();
  });
}

function discardOpenedCopy(url: string): void {
  try {
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    new File(url).delete();
  } catch {
    // Best effort: a leftover in Documents/Inbox costs only its space.
  }
}
