import type { AudioPlayer } from 'expo-audio';
import { climbNote, repBeat } from './pushupScene';

/**
 * Plays a note for a counted pushup: five that climb as the set goes on, then
 * the All clear beat's own three for the last three reps (dun, dun, DUN). The
 * files are made by `scripts/generate-beat-sound.js`. The caller decides whether
 * the setting allows it; this only plays.
 *
 * Follows the ring/silent switch, mixes with whatever else is playing, and
 * gives up quietly on a build with no `expo-audio`, all for the reasons
 * `beatSound.ts` gives. Each note is short enough to be over within
 * `MOTION_QUIET_MS` of the rep, except the last, which nothing follows: the
 * phone's own speaker is another thing that shakes it.
 */

const CLIMB = [
  require('../../assets/sounds/pushup-1.wav'),
  require('../../assets/sounds/pushup-2.wav'),
  require('../../assets/sounds/pushup-3.wav'),
  require('../../assets/sounds/pushup-4.wav'),
  require('../../assets/sounds/pushup-5.wav'),
];
const DOT = require('../../assets/sounds/pushup-dot.wav');
const CHECK = require('../../assets/sounds/pushup-check.wav');

const players = new Map<number, AudioPlayer>();

/** The sound a rep plays, as a bundled asset. */
function noteFor(rep: number, target: number): number {
  switch (repBeat(rep, target)) {
    case 'climb': return CLIMB[climbNote(rep, target)];
    case 'dot': return DOT;
    case 'check': return CHECK;
  }
}

export async function playPushupNote(rep: number, target: number): Promise<void> {
  try {
    const Audio = require('expo-audio') as typeof import('expo-audio');
    // Set on every play, not once: the rest chime plays under a mode of its own.
    await Audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    const source = noteFor(rep, target);
    let player = players.get(source);
    if (!player) players.set(source, player = Audio.createAudioPlayer(source));
    await player.seekTo(0);
    player.play();
  } catch {
    // No sound on this build; the haptic still marks the rep.
  }
}
