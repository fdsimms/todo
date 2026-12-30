import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import Reanimated, {
  Easing,
  ReduceMotion,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { animation, finishColors, fontWeight, pushupSky, textScale } from '../theme';
import { BRAND_HEAVY_FAMILY } from '../theme/fonts';
import { BeatMarkPart, MARK_FLOOR, MARK_WIDTH } from './BeatMarkPart';
import { generateId } from '../utils/id';
import { useReduceMotion } from '../utils/useReduceMotion';
import {
  colorAt,
  daylight,
  fuseLeft,
  landedParts,
  starField,
  starSize,
  sunY,
  type SceneLayout,
  type Star,
} from '../utils/pushupScene';

/**
 * The picture the pushup counter is: the sun sinks as the person goes down and
 * has to reach the water, every rep makes the sky lighter and sends a star into
 * the sun, and the last three land the app's own mark on the horizon. Where
 * things go and what each number means is `src/utils/pushupScene.ts`; this only
 * draws them.
 *
 * It fills the sheet behind the words and is told nothing about how the reps
 * are counted. `descent` moves the sun on the UI thread, so following the camera
 * (about 15 readings a second) renders nothing here.
 *
 * Reduce Motion keeps the sun following the person, since that is what says how
 * low to go, and drops the rest: the jump at each rep, the star's flight, the
 * ripples and the twinkle.
 */
interface Props {
  layout: SceneLayout;
  reps: number;
  target: number;
  /** How far down the sun is (`sunDescent`): 0 at the top, 1 at the water. */
  descent: SharedValue<number>;
  /** Off while the instructions are up: the sun waits under the horizon. */
  risen: boolean;
  /** Seconds until the alarm sounds again, or null with no alarm to wait for. */
  ringIn: number | null;
  /** The horizon turns red for the last of those seconds. */
  ringSoon: boolean;
  /** A message is up, so no star waits where it is written. */
  hasMessage: boolean;
  /** `PushupFinish` has the mark now. */
  finished: boolean;
}

export const PushupSky = React.memo(function PushupSky({
  layout, reps, target, descent, risen, ringIn, ringSoon, hasMessage, finished,
}: Props) {
  const reduceMotion = useReduceMotion();
  const day = daylight(reps, target);
  const up = useSharedValue(risen ? 1 : 0);
  // One slow turn a few seconds long, which the ripples and the twinkle read.
  const wave = useSharedValue(0);

  useEffect(() => {
    up.value = withTiming(risen ? 1 : 0, { duration: animation.duration.slow, easing: Easing.out(Easing.cubic) });
  }, [risen, up]);

  useEffect(() => {
    if (reduceMotion) {
      wave.value = 0;
      return;
    }
    wave.value = withRepeat(withTiming(1, { duration: 6000, easing: Easing.linear }), -1);
  }, [reduceMotion, wave]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[styles.sky, { height: layout.horizon }]}>
        <SkyByDay day={day} width={layout.width} height={layout.horizon} />
        <Stars layout={layout} reps={reps} target={target} wave={wave} descent={descent} reduceMotion={reduceMotion} hasMessage={hasMessage} />
        <Sun layout={layout} reps={reps} target={target} descent={descent} up={up} reduceMotion={reduceMotion} />
      </View>
      <Water layout={layout} day={day} descent={descent} up={up} wave={wave} />
      <Horizon layout={layout} ringIn={ringIn} ringSoon={ringSoon} />
      {!finished && <HorizonMark layout={layout} reps={reps} target={target} />}
    </View>
  );
});

/** The sky at one point of the night, as a gradient. */
const SkyGradient = React.memo(function SkyGradient({ day, width, height }: { day: number; width: number; height: number }) {
  // An id of its own: see `ScrollEdgeFade`.
  const id = useRef(`pushup-sky-${generateId()}`).current;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colorAt(pushupSky.stops, pushupSky.top, day)} />
          <Stop offset="1" stopColor={colorAt(pushupSky.stops, pushupSky.bottom, day)} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill={`url(#${id})`} />
    </Svg>
  );
});

/**
 * The sky, easing from one rep's color to the next. A gradient's stops can't
 * take an animated value, so the new sky fades in over the old one, each on a
 * layer of its own that is mounted at the opacity it starts from.
 */
function SkyByDay({ day, width, height }: { day: number; width: number; height: number }) {
  const [skies, setSkies] = useState({ from: day, to: day });
  if (skies.to !== day) setSkies({ from: skies.to, to: day });
  return (
    <>
      <SkyGradient day={skies.from} width={width} height={height} />
      {skies.from !== skies.to && (
        <FadeIn key={skies.to}>
          <SkyGradient day={skies.to} width={width} height={height} />
        </FadeIn>
      )}
    </>
  );
}

function FadeIn({ children }: { children: React.ReactNode }) {
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = withTiming(1, { duration: animation.duration.slow });
  }, [shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.value }));
  return <Reanimated.View style={[StyleSheet.absoluteFill, style]}>{children}</Reanimated.View>;
}

export const STAR_PATH = 'M0-9L2.2-2.2L9 0L2.2 2.2L0 9L-2.2 2.2L-9 0L-2.2-2.2Z';

/** A star per pushup left. The one a rep takes flies into the sun. */
const Stars = React.memo(function Stars({ layout, reps, target, wave, descent, reduceMotion, hasMessage }: {
  layout: SceneLayout;
  reps: number;
  target: number;
  wave: SharedValue<number>;
  descent: SharedValue<number>;
  reduceMotion: boolean;
  hasMessage: boolean;
}) {
  const stars = useMemo(() => starField(target, layout, hasMessage), [target, layout, hasMessage]);
  const size = starSize(target);
  const left = Math.max(0, target - reps);
  // Two halves that twinkle in turn, rather than a view for each star.
  const even = useAnimatedStyle(() => ({ opacity: 0.86 + 0.14 * Math.cos(wave.value * 2 * Math.PI) }));
  const odd = useAnimatedStyle(() => ({ opacity: 0.86 - 0.14 * Math.cos(wave.value * 2 * Math.PI) }));
  const taken = reps > 0 ? stars[left] : undefined;
  return (
    <>
      <StarLayer stars={stars} left={left} half={0} size={size} layout={layout} style={even} />
      <StarLayer stars={stars} left={left} half={1} size={size} layout={layout} style={odd} />
      {taken && !reduceMotion && (
        <FlyingStar key={reps} from={taken} size={size} layout={layout} descent={descent} />
      )}
    </>
  );
});

function StarLayer({ stars, left, half, size, layout, style }: {
  stars: Star[];
  left: number;
  half: 0 | 1;
  size: number;
  layout: SceneLayout;
  style: object;
}) {
  return (
    <Reanimated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg width={layout.width} height={layout.horizon}>
        {stars.map((star, i) => (i < left && i % 2 === half ? (
          <Path
            key={i}
            d={STAR_PATH}
            fill={pushupSky.star}
            transform={`translate(${star.x} ${star.y}) scale(${size / 18})`}
          />
        ) : null))}
      </Svg>
    </Reanimated.View>
  );
}

function FlyingStar({ from, size, layout, descent }: {
  from: Star;
  size: number;
  layout: SceneLayout;
  descent: SharedValue<number>;
}) {
  const flown = useSharedValue(0);
  const { sunX, restY, horizon, radius } = layout;
  useEffect(() => {
    flown.value = withTiming(1, { duration: animation.duration.slow, easing: Easing.inOut(Easing.quad) });
  }, [flown]);
  const box = size * 1.6;
  const style = useAnimatedStyle(() => {
    const t = flown.value;
    const y = sunY(descent.value, restY, horizon, radius);
    return {
      opacity: t < 1 ? 1 : 0,
      transform: [
        { translateX: from.x + (sunX - from.x) * t - box / 2 },
        { translateY: from.y + (y - from.y) * t - box / 2 },
      ],
    };
  });
  return (
    <Reanimated.View style={[styles.origin, style]}>
      <Svg width={box} height={box} viewBox="-9 -9 18 18">
        <Path d={STAR_PATH} fill={pushupSky.star} />
      </Svg>
    </Reanimated.View>
  );
}

/** How wide the glow around the sun is, against the sun. */
const GLOW = [1.8, 1.38];

const Sun = React.memo(function Sun({ layout, reps, target, descent, up, reduceMotion }: {
  layout: SceneLayout;
  reps: number;
  target: number;
  descent: SharedValue<number>;
  up: SharedValue<number>;
  reduceMotion: boolean;
}) {
  const { sunX, restY, horizon, radius } = layout;
  // 1 at the moment a rep counts, falling back to 0; and the ring that spreads from it.
  const kick = useSharedValue(0);
  const spread = useSharedValue(1);
  const last = useRef(reps);

  useEffect(() => {
    const counted = reps > last.current;
    last.current = reps;
    if (!counted || reduceMotion) return;
    kick.value = withSequence(
      withTiming(1, { duration: 60 }),
      withTiming(0, { duration: 600, easing: Easing.out(Easing.cubic) }),
    );
    spread.value = withSequence(
      withTiming(0, { duration: 0 }),
      withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }),
    );
  }, [reps, reduceMotion, kick, spread]);

  const place = useAnimatedStyle(() => {
    const y = sunY(descent.value, restY, horizon, radius) - radius * 0.26 * kick.value;
    const under = horizon + radius * GLOW[0];
    return { transform: [{ translateX: sunX }, { translateY: under + (y - under) * up.value }] };
  });
  // Flattens a little as it meets the water.
  const disc = useAnimatedStyle(() => {
    const press = Math.max(0, descent.value - 0.8) * 0.14;
    return { transform: [{ scaleX: 1 + press }, { scaleY: 1 - press }] };
  });
  // The words are gone before the horizon cuts through them.
  const words = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, (0.92 - descent.value) * 5)),
  }));
  const number = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.25 * kick.value }] }));
  const ring = useAnimatedStyle(() => ({
    opacity: 1 - spread.value,
    transform: [{ scale: 1 + 3.2 * spread.value }],
  }));

  const circle = (r: number) => ({
    left: -r, top: -r, width: r * 2, height: r * 2, borderRadius: r,
  });
  const size = radius * (target > 99 ? 0.84 : 1.12);

  return (
    <Reanimated.View style={[styles.origin, place]}>
      <Reanimated.View style={[styles.circle, circle(radius), styles.ring, ring]} />
      <View style={[styles.circle, circle(radius * GLOW[0]), styles.glowFar]} />
      <View style={[styles.circle, circle(radius * GLOW[1]), styles.glowNear]} />
      <Reanimated.View style={[styles.circle, circle(radius), styles.disc, disc]}>
        <Reanimated.View
          style={[styles.words, words]}
          accessible
          accessibilityLabel={`${reps} of ${target} pushups`}
        >
          <Reanimated.View style={number}>
            <Text
              style={[styles.number, { fontSize: size, lineHeight: size, letterSpacing: size * -0.03 }]}
              maxFontSizeMultiplier={textScale.fixed}
            >
              {reps}
            </Text>
          </Reanimated.View>
          <Text
            style={[styles.of, { fontSize: Math.max(13, radius * 0.18) }]}
            maxFontSizeMultiplier={textScale.fixed}
          >
            of {target}
          </Text>
        </Reanimated.View>
      </Reanimated.View>
    </Reanimated.View>
  );
});

const RIPPLES = [0, 1, 2, 3, 4];

/** The water, and the sun on it: longer ripples the closer the sun is. */
const Water = React.memo(function Water({ layout, day, descent, up, wave }: {
  layout: SceneLayout;
  day: number;
  descent: SharedValue<number>;
  up: SharedValue<number>;
  wave: SharedValue<number>;
}) {
  const lit = useSharedValue(day);
  useEffect(() => {
    lit.value = withTiming(day, { duration: animation.duration.slow });
  }, [day, lit]);
  const sea = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(lit.value, [...pushupSky.stops], [...pushupSky.sea]),
  }));
  return (
    <Reanimated.View style={[styles.sea, { top: layout.horizon }, sea]}>
      {RIPPLES.map(i => <Ripple key={i} index={i} layout={layout} descent={descent} up={up} wave={wave} />)}
    </Reanimated.View>
  );
});

function Ripple({ index, layout, descent, up, wave }: {
  index: number;
  layout: SceneLayout;
  descent: SharedValue<number>;
  up: SharedValue<number>;
  wave: SharedValue<number>;
}) {
  const scale = layout.radius / 100;
  const width = 178 * scale * (1 - index * 0.15);
  const height = Math.max(3, (7 - index * 0.8) * scale);
  const style = useAnimatedStyle(() => {
    const near = Math.min(1, 0.27 + 0.73 * Math.max(0, descent.value));
    const turn = wave.value * 2 * Math.PI;
    return {
      opacity: up.value * (0.25 + 0.65 * near) * (1 - index * 0.16),
      transform: [
        { translateX: 5 * scale * Math.sin(turn * 2 + index) },
        { scaleX: 0.33 + 0.67 * near + 0.06 * Math.sin(turn * 3 + index * 2) },
      ],
    };
  });
  return (
    <Reanimated.View
      style={[styles.ripple, {
        left: layout.sunX - width / 2, top: (10 + index * 13) * scale, width, height, borderRadius: height / 2,
      }, style]}
    />
  );
}

/** How far below the horizon the ripples reach, for the words that start under them. */
export function ripplesHeight(layout: SceneLayout): number {
  return (10 + RIPPLES.length * 13) * (layout.radius / 100);
}

/** The horizon, which burns in toward the middle as the next ring gets closer. */
const Horizon = React.memo(function Horizon({ layout, ringIn, ringSoon }: {
  layout: SceneLayout;
  ringIn: number | null;
  ringSoon: boolean;
}) {
  const lit = useSharedValue(ringIn === null ? 0 : fuseLeft(ringIn));
  const last = useRef(ringIn);
  useEffect(() => {
    const before = last.current;
    last.current = ringIn;
    if (ringIn === null) {
      lit.value = withTiming(0, { duration: animation.duration.normal });
      return;
    }
    // Burns through the second it is in, so it moves rather than steps. How
    // long is left is information, so it moves under Reduce Motion too.
    const burn = { duration: 1000, easing: Easing.linear, reduceMotion: ReduceMotion.Never };
    const next = withTiming(fuseLeft(ringIn - 1), burn);
    // A rep pushed the ring back: it lights up again first.
    lit.value = before !== null && ringIn > before
      ? withSequence(withTiming(fuseLeft(ringIn), { duration: animation.duration.normal, reduceMotion: ReduceMotion.Never }), next)
      : next;
  }, [ringIn, lit]);
  const fuse = useAnimatedStyle(() => ({ opacity: lit.value > 0 ? 1 : 0, transform: [{ scaleX: lit.value }] }));
  return (
    <>
      <View style={[styles.line, { top: layout.horizon - 1.5 }]} />
      <Reanimated.View
        style={[styles.fuse, {
          top: layout.horizon - 2.5, backgroundColor: ringSoon ? pushupSky.fuseLate : pushupSky.fuse,
        }, fuse]}
      />
    </>
  );
});

/** The square the mark is drawn in, for a mark `width` across standing on `floor`. */
export function markFrame(centerX: number, floor: number, width: number) {
  const size = width / MARK_WIDTH;
  return { size, left: centerX - size / 2, top: floor - size * MARK_FLOOR };
}

/** How wide the mark is on the horizon. */
export function horizonMarkWidth(layout: SceneLayout): number {
  return layout.radius * 2.5;
}

/** The last three reps, landing on the horizon as the app's mark: dot, dot, check. */
const HorizonMark = React.memo(function HorizonMark({ layout, reps, target }: {
  layout: SceneLayout;
  reps: number;
  target: number;
}) {
  const landed = landedParts(reps, target);
  const { size, left, top } = markFrame(layout.sunX, layout.horizon, horizonMarkWidth(layout));
  return (
    <View style={[styles.mark, { left, top, width: size, height: size }]}>
      <LandingPart part={0} size={size} landed={landed[0]} />
      <LandingPart part={1} size={size} landed={landed[1]} />
      <LandingPart part={2} size={size} landed={landed[2]} />
    </View>
  );
});

function LandingPart({ part, size, landed }: { part: 0 | 1 | 2; size: number; landed: boolean }) {
  const shown = useSharedValue(landed ? 1 : 0);
  useEffect(() => {
    shown.value = landed ? withSpring(1, animation.spring.bouncy) : 0;
  }, [landed, shown]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, shown.value * 2),
    transform: [{ scale: shown.value }],
  }));
  return <BeatMarkPart part={part} size={size} color={finishColors.onBrand} style={style} />;
}

const styles = StyleSheet.create({
  sky: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  sea: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // A point other things are placed around.
  origin: { position: 'absolute', top: 0, left: 0 },
  circle: { position: 'absolute' },
  ring: { borderWidth: 10, borderColor: finishColors.brand },
  glowFar: { backgroundColor: finishColors.brand, opacity: 0.1 },
  glowNear: { backgroundColor: finishColors.brand, opacity: 0.18 },
  disc: { backgroundColor: finishColors.brand, alignItems: 'center', justifyContent: 'center' },
  words: { alignItems: 'center' },
  number: { color: finishColors.onBrand, fontFamily: BRAND_HEAVY_FAMILY, fontVariant: ['tabular-nums'] },
  of: { color: finishColors.textSecondary, fontWeight: fontWeight.semibold },
  ripple: { position: 'absolute', backgroundColor: finishColors.brand },
  line: { position: 'absolute', left: 0, right: 0, height: 3, backgroundColor: pushupSky.horizon },
  fuse: { position: 'absolute', left: 0, right: 0, height: 5, borderRadius: 2.5 },
  mark: { position: 'absolute' },
});
