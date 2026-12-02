import type { AudioPlayer } from 'expo-audio';
import { headphonesConnected } from 'todo-audio-route';

/**
 * Plays the two rising notes (`assets/sounds/rest.wav`, made by
 * `scripts/generate-beat-sound.js`) when a workout's rest runs out. The caller
 * decides whether the setting allows it; this only plays.
 *
 * The ring/silent switch decides, except for headphones: with them connected
 * it plays through the switch (someone lifting with AirPods in and the phone
 * on silent still wants to hear the rest end), and on the speaker it stays
 * quiet when the switch is on silent. The mode is set before every play,
 * because the route can change between sets, and put back afterwards to the
 * one `beatSound.ts` plays under so that cue doesn't start sounding through
 * the switch.
 *
 * Mixes with whatever else is playing rather than pausing it: it is a cue,
 * not something anyone asked to listen to.
 *
 * `expo-audio` is required lazily and inside a try, for the reason
 * `beatSound.ts` gives: losing the sound is the right failure, since the
 * haptic plays either way.
 */
let player: AudioPlayer | null = null;

export async function playRestChime(): Promise<void> {
  try {
    const Audio = require('expo-audio') as typeof import('expo-audio');
    const headphones = headphonesConnected();
    await Audio.setAudioModeAsync({ playsInSilentMode: headphones, interruptionMode: 'mixWithOthers' });
    if (!player) player = Audio.createAudioPlayer(require('../../assets/sounds/rest.wav'));
    const current = player;
    await current.seekTo(0);
    current.play();
    if (headphones) {
      // Back to following the switch once it has finished, so the next
      // cue that plays under the shared mode isn't let through it.
      const restore = (): void => {
        void Audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => undefined);
      };
      const subscription = current.addListener('playbackStatusUpdate', status => {
        if (!status.didJustFinish) return;
        subscription.remove();
        restore();
      });
    }
  } catch {
    // No sound on this build; the haptic still carries the moment.
  }
}
