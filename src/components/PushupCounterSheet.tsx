import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { AlarmMessage } from '../types';
import { StatusBar } from 'expo-status-bar';
import { Easing, ReduceMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import { Camera } from 'expo-camera';
import { DeviceMotion } from 'expo-sensors';
import {
  addDepthListener,
  addProximityListener,
  isDepthSupported,
  isProximitySupported,
} from 'todo-proximity-bridge';
import { SceneColors } from '../theme/ThemeContext';
import { animation, finishColors, font, fontWeight, lineHeight, pushupSky, seaColors, skyColors, spacing, textScale } from '../theme';
import { sectionHead } from '../theme/textStyles';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { HelpText } from './HelpText';
import { InlineAction } from './InlineAction';
import { HoldToConfirmButton } from './HoldToConfirmButton';
import { PushupBurst } from './PushupBurst';
import { PushupFinish } from './PushupFinish';
import { PushupMessage } from './PushupMessage';
import { PushupSetupFigure } from './PushupSetupFigure';
import { PushupSky, ripplesHeight } from './PushupSky';
import { BUTTON_LABEL } from '../copy/shared';
import { useResetOnOpen } from '../hooks/useResetOnOpen';
import { useTextScale } from '../hooks/useTextScale';
import { useSettingsStore } from '../store/useSettingsStore';
import { haptics } from '../utils/haptics';
import { MISSION_DONE_HOLD_MS, MISSION_FINAL_REP_BEAT_MS, MISSION_GIVE_UP_HOLD_MS, describeMission, secondsUntilRing } from '../utils/missions';
import { playPushupNote } from '../utils/pushupNotes';
import { daylight, inPosition, repBeat, restingHeight, sceneLayout, sunDescent, type RestingHeight } from '../utils/pushupScene';
import { useReduceMotion } from '../utils/useReduceMotion';
import {
  DEPTH_SILENCE_MS,
  depthSensorStatus,
  feedDepth,
  feedMotion,
  feedProximity,
  initialDepthState,
  initialPushupState,
  pushupSensorStatus,
  tapRep,
  type DepthCounterState,
  type PushupCounterState,
  type PushupSensorStatus,
} from '../utils/pushupCounter';

export interface PushupCounterProps {
  visible: boolean;
  /** What the pushups are for: the task's or the alarm's title. */
  title: string;
  count: number;
  /** The alarm's message for this ring, written in the sky until the set is done. */
  message?: AlarmMessage | null;
  /** Starts a fresh count when it changes while the sheet is up (the answer queue moving on). */
  subjectKey: string;
  /** What the done state says while the sheet slides away ("Get up is checked off."). */
  doneNote: string;
  /**
   * The count was reached and the finished count has been shown for
   * `MISSION_DONE_HOLD_MS` (or Done was tapped, or the app left the front). The
   * caller closes the sheet and finishes what the mission was for
   * (`completeTask` with `missionDone`, or the alarm's `completeMission`).
   * Called once per opening.
   */
  onCounted: () => void;
  /**
   * A rep was counted: the person is at it. An alarm's host uses it to push
   * the next ring back while reps keep coming (`MISSION_IDLE_SECONDS`).
   */
  onProgress?: () => void;
  /**
   * When the alarm next sounds (epoch ms), from the host that pushes it back.
   * Shown as a countdown, and as how much of the horizon is still lit; null or
   * omitted (a practice run, a task with no ringing alarm) shows nothing.
   */
  nextRingAt?: number | null;
  /** Cancel: closes the sheet with nothing done. */
  onClose: () => void;
  /**
   * Shown only while an alarm is ringing for this mission: the way out that
   * isn't the mission, behind a hold of `MISSION_GIVE_UP_HOLD_MS`.
   */
  onGiveUp?: () => void;
}

/** How the reps are counted: see pushupCounter.ts for each. */
type CountMode = 'depth' | 'proximity' | 'tap';

/** What this device can count with, worked out once per opening. */
interface CountModes {
  /** The best of them, which the count starts in. */
  start: CountMode;
  /** What depth falls back to: the proximity sensor, or taps where there's none. */
  fallback: 'proximity' | 'tap';
  /** There is a Face ID camera, but no camera permission to read it with. */
  depthBlocked: boolean;
}

/**
 * Asks for the camera the first time it's needed, here rather than up front,
 * so the prompt arrives with the screen that explains it. A refusal isn't asked
 * again (iOS wouldn't show it): the count goes to the proximity sensor, and
 * the card says how to turn the camera back on.
 */
async function cameraAllowed(): Promise<boolean> {
  try {
    const existing = await Camera.getCameraPermissionsAsync();
    if (existing.granted) return true;
    if (!existing.canAskAgain) return false;
    return (await Camera.requestCameraPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

async function countModes(): Promise<CountModes> {
  const [depth, proximity] = await Promise.all([isDepthSupported(), isProximitySupported()]);
  const fallback = proximity ? 'proximity' : 'tap';
  if (!depth) return { start: fallback, fallback, depthBlocked: false };
  const allowed = await cameraAllowed();
  return { start: allowed ? 'depth' : fallback, fallback, depthBlocked: !allowed };
}

/** How often the phone's motion is sampled while depth counts. */
const MOTION_INTERVAL_MS = 50;

/**
 * How long the sun takes to reach each new depth reading. A little over the gap
 * between two of them (about 67 ms), so it glides instead of stepping.
 */
const FOLLOW_MS = 100;

/** How long the phone has to have been in place, or out of it, before the instructions leave or return. */
const IN_POSITION_MS = 500;

/** The countdown and the horizon turn red for this many seconds before the alarm sounds again. */
const RING_SOON_SECONDS = 10;

/** What the header, the words under the horizon and Give up take, before the text size is applied. */
const HEADER_HEIGHT = 64;
const WORDS_HEIGHT = 206;
const GIVE_UP_HEIGHT = 112;

/**
 * Counts a pushup mission (`AlarmMission`, on a task or an alarm) and hands
 * the completion back once they're done. The rules for what counts as a rep are in
 * `src/utils/pushupCounter.ts`; this is the screen around them.
 *
 * The screen is a picture, not a form (`PushupSky`): the person is on the floor
 * working hard, so it is one number, one thing to do and a sun that goes down
 * when they do. The sun is in the water exactly while the counter says they are
 * down. It is the same in every theme, so what is written on it takes its colors
 * from `skyColors` and `seaColors` through `SceneColors`, never from the theme's
 * own.
 *
 * It counts with the best thing the device has (`countModes`): the Face ID
 * camera's depth, with the phone under the person's face so they can watch
 * the count; the proximity sensor, with the phone under their chest; or taps.
 * Depth hands over to the fallback, keeping the count, if its readings stop
 * (`DEPTH_SILENCE_MS`), and on a tap of the switch shown before the first rep.
 *
 * Full screen rather than a page sheet: the phone is face up on the floor for
 * the whole of it, and a swipe that brushed the screen on the way down would
 * otherwise dismiss the sheet and lose the count.
 *
 * On a device with neither sensor (most iPads, a Mac) the sky is a button and
 * each tap counts, held to the same pace floor as the sensor. It's the
 * honest fallback for a task synced from a phone: without it, the task could
 * never be checked off there at all.
 */
export function PushupCounterSheet({
  visible, title, message = null, count, subjectKey, doneNote, onCounted, onProgress, nextRingAt, onClose, onGiveUp,
}: PushupCounterProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Text here stops growing at `badge`, so the sun keeps enough room to be read.
  const growth = Math.min(useTextScale(), textScale.badge);
  const target = Math.max(1, count);

  // The proximity sensor's count, and the taps'.
  const [counter, setCounter] = useState<PushupCounterState>(initialPushupState);
  const [depth, setDepth] = useState<DepthCounterState>(initialDepthState);
  // null while what the device can count with is being worked out.
  const [modes, setModes] = useState<CountModes | null>(null);
  const [mode, setMode] = useState<CountMode | null>(null);
  // The camera went quiet and the count moved off it, rather than the person
  // switching: the card says so, and offers the camera again.
  const [cameraLost, setCameraLost] = useState(false);
  const reps = mode === 'depth' ? depth.count : counter.count;
  const counted = reps >= target;
  // The last rep has been on screen for a beat, and the sun has filled it.
  // `counted` stops the sensors and starts the hand-back; this is only what
  // is drawn.
  const [finished, setFinished] = useState(false);
  // The phone is where it should be with somebody over it, for long enough that
  // it isn't one stray reading.
  const [placed, setPlaced] = useState(false);
  const reduceMotion = useReduceMotion();
  // How far down the sun is (`sunDescent`), moved on the UI thread.
  const descent = useSharedValue(0);
  // The height the sun is at the top for, as the person's own top moves.
  const rest = useRef<RestingHeight | null>(null);
  // `onCounted` has been called for this opening.
  const reportedRef = useRef(false);
  // The count the last rep effect saw.
  const lastCount = useRef(0);
  const onCountedRef = useRef(onCounted);
  onCountedRef.current = onCounted;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const depthCountRef = useRef(0);
  depthCountRef.current = depth.count;

  // A fresh count every time it opens, so a cancelled attempt isn't resumed,
  // and when the answer queue moves it on to the next task while it's up. Done
  // in the render that opens it, or the last set's morning is on screen first.
  useResetOnOpen(visible, () => {
    setCounter(initialPushupState());
    setDepth(initialDepthState());
    setModes(null);
    setMode(null);
    setCameraLost(false);
    setFinished(false);
    setPlaced(false);
  }, subjectKey);
  useEffect(() => {
    if (!visible) return;
    rest.current = null;
    descent.value = 0;
    reportedRef.current = false;
    lastCount.current = 0;
    let live = true;
    countModes().then(found => {
      if (!live) return;
      setModes(found);
      setMode(found.start);
    });
    return () => {
      live = false;
    };
  }, [visible, subjectKey, descent]);

  // From depth to the fallback, carrying the reps counted so far.
  const fallBack = useCallback((lost: boolean) => {
    if (!modes) return;
    setCounter({ ...initialPushupState(), count: depthCountRef.current });
    setCameraLost(lost);
    setMode(modes.fallback);
  }, [modes]);

  // And back, after the camera went quiet: whatever stopped it (Face ID
  // unlocking the phone, another app) has usually let go by now.
  const retryCamera = useCallback(() => {
    setDepth({ ...initialDepthState(), count: counter.count });
    setCameraLost(false);
    setMode('depth');
  }, [counter.count]);

  // Listening starts the camera, so only while there is something to count. A
  // camera that never starts, or stops partway, sends nothing at all, which
  // no reading can report, so the silence is what's watched. Only silence
  // while the app is in front counts: opened from an alarm, the counter is up
  // while Face ID is still unlocking the phone, which holds the camera, and
  // timing that out handed every alarm's count to the proximity sensor.
  useEffect(() => {
    if (!visible || mode !== 'depth' || counted) return;
    let lastHeard = Date.now();
    const remove = addDepthListener(reading => {
      lastHeard = Date.now();
      setDepth(prev => feedDepth(prev, reading));
    });
    const watch = setInterval(() => {
      if (AppState.currentState !== 'active') {
        lastHeard = Date.now();
        return;
      }
      if (Date.now() - lastHeard >= DEPTH_SILENCE_MS) fallBack(true);
    }, 500);
    return () => {
      clearInterval(watch);
      remove();
    };
  }, [visible, mode, counted, fallBack]);

  // The phone's own motion, so moving it back and forth in front of a still
  // face doesn't count. No sensor, no samples, and nothing is flagged.
  useEffect(() => {
    if (!visible || mode !== 'depth' || counted) return;
    let subscription: { remove: () => void } | null = null;
    try {
      DeviceMotion.setUpdateInterval(MOTION_INTERVAL_MS);
      subscription = DeviceMotion.addListener(motion => {
        const turn = motion.rotationRate;
        const accel = motion.acceleration;
        const g = motion.accelerationIncludingGravity;
        const pull = g ? Math.hypot(g.x, g.y, g.z) : 0;
        setDepth(prev => feedMotion(prev, {
          rotation: turn ? Math.hypot(turn.alpha, turn.beta, turn.gamma) : 0,
          acceleration: accel ? Math.hypot(accel.x, accel.y, accel.z) : 0,
          flatness: g && pull > 0 ? Math.abs(g.z) / pull : undefined,
          at: Date.now(),
        }));
      });
    } catch {
      subscription = null;
    }
    return () => subscription?.remove();
  }, [visible, mode, counted]);

  // Listening turns the sensor on, and with it iOS's habit of switching the
  // screen off while it's covered, so only while there is something to count.
  useEffect(() => {
    if (!visible || mode !== 'proximity' || counted) return;
    return addProximityListener(change => {
      setCounter(prev => feedProximity(prev, change.near, change.at));
    });
  }, [visible, mode, counted]);

  // The sun follows the camera. Following is what says how low to go, so it
  // moves under Reduce Motion too.
  useEffect(() => {
    if (mode !== 'depth' || counted) return;
    rest.current = restingHeight(rest.current, depth, Date.now());
    descent.value = withTiming(sunDescent(depth, rest.current), {
      duration: FOLLOW_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never,
    });
  }, [mode, counted, depth, descent]);

  // The proximity sensor only knows down and up, so the sun has two places.
  const covered = counter.nearSince !== null;
  useEffect(() => {
    if (mode !== 'proximity' || counted) return;
    descent.value = withTiming(covered ? 1 : 0, { duration: animation.duration.normal });
  }, [mode, counted, covered, descent]);

  // The last rep is counted partway up, and the sensors stop there, so the sun
  // finishes the climb by itself.
  useEffect(() => {
    if (counted) descent.value = withTiming(0, { duration: animation.duration.slow });
  }, [counted, descent]);

  // Hands the completion back, once per opening.
  const reportCounted = useCallback(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    onCountedRef.current();
  }, []);

  // A rep is felt as well as seen: with the proximity sensor the screen is
  // dark for the part of the rep where it happens. The last three are the
  // app's beat, so they are heavier. Nothing is felt at the bottom, where it
  // would help most: a haptic there shakes the phone in the middle of the rep,
  // and the counter would throw the rep out as the phone moving.
  useEffect(() => {
    if (reps === lastCount.current) return;
    lastCount.current = reps;
    if (reps === 0) return;
    onProgressRef.current?.();
    const beat = repBeat(reps, target);
    if (beat === 'climb') haptics.impactLight();
    else if (beat === 'dot') haptics.impactMedium();
    else haptics.impactHeavy();
    if (useSettingsStore.getState().pushupSoundEnabled) void playPushupNote(reps, target);
    // A tap says a pushup was done, so the sun does it: down and back up.
    if (mode === 'tap' && beat !== 'check') {
      descent.value = withSequence(
        withTiming(1, { duration: animation.duration.normal }),
        withTiming(0, { duration: animation.duration.slow }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reps]);

  // The last rep shows for a beat, then the sun fills the screen. Reduce Motion
  // goes straight there.
  useEffect(() => {
    if (!visible || !counted || finished) return;
    const timer = setTimeout(() => {
      setFinished(true);
      haptics.success();
    }, reduceMotion ? 0 : MISSION_FINAL_REP_BEAT_MS);
    return () => clearTimeout(timer);
  }, [visible, counted, finished, reduceMotion]);

  // The finished count stays up for a moment before the caller closes the
  // sheet: it used to hand back in the same commit, and the success state
  // was gone before it could be read. Done skips the wait, and so does
  // leaving the app, which would suspend the timer with the mission still owed.
  useEffect(() => {
    if (!visible || !counted) return;
    const timer = setTimeout(reportCounted, MISSION_FINAL_REP_BEAT_MS + MISSION_DONE_HOLD_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') reportCounted();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [visible, counted, reportCounted]);

  const inPlace = mode === 'depth' && inPosition(depth);
  useEffect(() => {
    if (inPlace === placed) return;
    const timer = setTimeout(() => setPlaced(inPlace), IN_POSITION_MS);
    return () => clearTimeout(timer);
  }, [inPlace, placed]);

  const ringCountdown = useRingCountdown(visible && !counted && onGiveUp ? nextRingAt ?? null : null);
  const ringSoon = ringCountdown !== null && ringCountdown <= RING_SOON_SECONDS;
  const status = mode === 'depth' ? depthSensorStatus(depth) : pushupSensorStatus(counter);

  // The instructions are up until the person is doing what they say, which for
  // the camera a rep shows, or a try that only failed because the phone moved.
  // They come back when the proximity sensor takes over partway through, since
  // the phone has to go somewhere else. Taps need no setting up.
  const started = mode === 'proximity'
    ? counter.seen > 0
    : mode === 'tap' || reps > 0 || placed || depth.lastMiss === 'moved';

  const day = daylight(reps, target);
  const sky = useMemo(() => skyColors(day), [day >= pushupSky.inkFrom]);
  const headerHeight = insets.top + HEADER_HEIGHT * growth;
  // Larger words also wrap onto more lines, so they need more than their share.
  const seaHeight = WORDS_HEIGHT * growth ** 1.5 + insets.bottom + (onGiveUp ? GIVE_UP_HEIGHT * growth : 0);
  const layout = useMemo(
    () => sceneLayout(width, height, headerHeight, seaHeight),
    [width, height, headerHeight, seaHeight],
  );
  const words = mode === null || counted
    ? null
    : started ? cueFor(mode, status, reps, cameraLost) : setupFor(mode, modes?.depthBlocked === true, cameraLost);

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={counted ? reportCounted : onClose}>
      {visible && <ScreenAwake />}
      {visible && <StatusBar style={finished || day >= pushupSky.inkFrom ? 'dark' : 'light'} />}
      <View style={styles.root}>
        <PushupSky
          key={subjectKey}
          layout={layout}
          reps={reps}
          target={target}
          descent={descent}
          risen={started}
          ringIn={ringCountdown}
          ringSoon={ringSoon}
          hasMessage={message !== null}
          finished={finished}
        />
        {message && !counted && (
          <SceneColors colors={sky}>
            <PushupMessage message={message} layout={layout} risen={started} />
          </SceneColors>
        )}
        {mode !== null && mode !== 'tap' && !counted && (
          <PushupSetupFigure layout={layout} under={mode === 'proximity' ? 'chest' : 'face'} shown={!started} />
        )}
        {mode === 'tap' && !counted && (
          <Pressable
            style={[styles.tapArea, { height: layout.horizon }]}
            onPress={() => setCounter(prev => tapRep(prev, Date.now()))}
            accessibilityRole="button"
            accessibilityLabel={`Count a pushup, ${reps} of ${target}`}
          />
        )}

        {!counted && (
          <SceneColors colors={seaColors}>
            <View
              style={[styles.sea, {
                top: layout.horizon,
                paddingTop: started ? ripplesHeight(layout) + spacing.sm : spacing.lg,
                paddingBottom: insets.bottom + spacing.md,
              }]}
              pointerEvents="box-none"
            >
              <View style={styles.words}>
                {words && (
                  <View style={styles.said} accessible accessibilityLabel={[words.line, words.detail].filter(Boolean).join('. ')}>
                    <Text
                      style={[styles.line, words.cue && styles.cue, words.missed && styles.missed]}
                      maxFontSizeMultiplier={textScale.badge}
                      // A cue is one line however long it is; an instruction wraps.
                      {...(words.cue && { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 })}
                    >
                      {words.line}
                    </Text>
                    {words.detail !== null && (words.explains
                      ? <HelpText style={styles.detail} maxFontSizeMultiplier={textScale.badge}>{words.detail}</HelpText>
                      : <Text style={styles.detail} maxFontSizeMultiplier={textScale.badge}>{words.detail}</Text>)}
                  </View>
                )}
                {mode === 'depth' && !started && modes && (
                  <InlineAction
                    label={modes.fallback === 'proximity' ? 'Use the proximity sensor' : 'Count by tapping'}
                    icon="swap-horizontal-outline"
                    variant="neutral"
                    surface="page"
                    onPress={() => fallBack(false)}
                    style={styles.switchMode}
                  />
                )}
                {mode !== 'depth' && cameraLost && (
                  <InlineAction
                    label="Try the camera again"
                    icon="refresh-outline"
                    variant="neutral"
                    surface="page"
                    onPress={retryCamera}
                    style={styles.switchMode}
                  />
                )}
                {ringCountdown !== null && (
                  <Text
                    style={[styles.countdown, ringSoon && styles.countdownSoon]}
                    maxFontSizeMultiplier={textScale.badge}
                    accessibilityLabel={`The alarm sounds again in ${ringCountdown} seconds`}
                  >
                    Alarm sounds again in {Math.floor(ringCountdown / 60)}:{String(ringCountdown % 60).padStart(2, '0')}
                  </Text>
                )}
              </View>
              {onGiveUp && <GiveUpButton onGiveUp={onGiveUp} />}
            </View>
          </SceneColors>
        )}

        {finished && (
          <PushupFinish
            layout={layout}
            title={describeMission({ kind: 'pushups', count: target })}
            note={doneNote}
            descent={descent}
          />
        )}

        {reps > 0 && <PushupBurst key={reps} layout={layout} reps={reps} />}

        <SceneColors colors={finished ? finishColors : sky}>
          <View style={{ paddingTop: insets.top }}>
            <SheetHeader
              title={finished ? '' : title}
              numberOfLines={2}
              left={counted
                ? <View style={styles.headerSpacer} />
                : <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={onClose} minWidth={64} />}
              right={counted
                ? <SheetHeaderButton label={BUTTON_LABEL.done} onPress={reportCounted} minWidth={64} />
                : <View style={styles.headerSpacer} />}
            />
          </View>
        </SceneColors>
      </View>
    </SheetModal>
  );
}

/** Whole seconds until the alarm sounds again, ticking each second; null with nothing to count to. */
function useRingCountdown(nextRingAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (nextRingAt === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [nextRingAt]);
  return nextRingAt === null ? null : secondsUntilRing(nextRingAt, now);
}

/** What is written under the horizon. */
interface Words {
  line: string;
  detail: string | null;
  /** One thing to do right now, drawn as large as the line allows. */
  cue?: boolean;
  /** The detail explains the screen rather than saying what happened, so Hide help text hides it. */
  explains?: boolean;
  missed?: boolean;
}

const CAMERA_STOPPED = 'The Face ID camera stopped sending readings';

/** Before the first rep: where the phone goes. */
function setupFor(mode: CountMode, depthBlocked: boolean, cameraLost: boolean): Words {
  if (mode === 'depth') {
    return {
      line: 'Lay the phone flat on the floor, under your face',
      detail: 'The front camera measures how far away you are. Nothing is recorded.',
      explains: true,
    };
  }
  const line = 'Lay the phone flat on the floor, under your chest';
  if (cameraLost) return { line, detail: `${CAMERA_STOPPED}, so the proximity sensor is counting instead.` };
  if (depthBlocked) return { line, detail: 'Camera access is off. Turn it on in Settings to count with the Face ID camera instead.' };
  return { line, detail: 'The sensor is by the top edge. The screen goes dark while you’re down.', explains: true };
}

/**
 * During the set: one thing to do, big enough to read from the floor. What the
 * sensor made of the last try is added only when it didn't count, or when it
 * can't see anybody.
 */
function cueFor(mode: CountMode, status: PushupSensorStatus, reps: number, cameraLost: boolean): Words {
  if (mode === 'tap') {
    return {
      line: 'Tap the sun after each pushup',
      detail: cameraLost ? `${CAMERA_STOPPED}.` : reps === 0 ? 'This device has no proximity sensor.' : null,
    };
  }
  return {
    line: status.line,
    // The proximity sensor's line is a tally, too long to be that large.
    cue: mode === 'depth',
    detail: status.tone === 'counting' ? null : status.detail,
    missed: status.tone === 'miss',
  };
}

/**
 * The way out of a ringing mission that isn't the mission: a hold of
 * `MISSION_GIVE_UP_HOLD_MS` and nothing on a shorter press.
 */
function GiveUpButton({ onGiveUp }: { onGiveUp: () => void }) {
  const seconds = Math.round(MISSION_GIVE_UP_HOLD_MS / 1000);
  return (
    <View style={styles.giveUp}>
      <HoldToConfirmButton
        label="Give up"
        holdMs={MISSION_GIVE_UP_HOLD_MS}
        onConfirm={onGiveUp}
        accessibilityLabel={`Give up, hold for ${seconds} seconds`}
      />
      <Text style={styles.giveUpNote} maxFontSizeMultiplier={textScale.badge}>
        Hold for {seconds} seconds. The alarm stops, and Activity records that you gave up.
      </Text>
    </View>
  );
}

/**
 * Holds the screen awake while the counter is up: the phone lies untouched
 * for the whole set, and an auto-lock partway through would suspend the app
 * and stop the count. Its own component so the lock is tied to the Modal's
 * content (see CookModeScreen's ScreenAwake).
 */
function ScreenAwake() {
  useKeepAwake();
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: pushupSky.sea[0] },
  headerSpacer: { minWidth: 64 },
  tapArea: { position: 'absolute', top: 0, left: 0, right: 0 },
  sea: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  words: { alignItems: 'center', gap: spacing.smd },
  // The full width, so a cue knows how much room it has to shrink into.
  said: { alignSelf: 'stretch' },
  line: { ...sectionHead(seaColors), textAlign: 'center' },
  // A hero line: one of the literal font sizes the scale isn't for.
  cue: { fontSize: 40, lineHeight: 48, letterSpacing: -1 },
  missed: { color: seaColors.orangeText },
  detail: {
    color: seaColors.textSecondary,
    fontSize: font.lg,
    lineHeight: lineHeight.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  switchMode: { alignSelf: 'center' },
  countdown: {
    color: seaColors.textSecondary,
    fontSize: font.lg,
    lineHeight: lineHeight.lg,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  countdownSoon: { color: seaColors.orangeText, fontWeight: fontWeight.bold },
  giveUp: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  giveUpNote: {
    color: seaColors.textSecondary,
    fontSize: font.sm,
    lineHeight: lineHeight.sm,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
});
