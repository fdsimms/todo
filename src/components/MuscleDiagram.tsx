import React, { useMemo } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import { useColors } from '../theme/ThemeContext';
import type { MuscleGroup } from '../types';
import {
  BACK_BODY, BODY_GAP, BODY_HEIGHT, BODY_WIDTH, FRONT_BODY,
  HELPING_OPACITY, describeRoles, muscleRoles, type BodyShape,
} from '../utils/muscleDiagram';

/**
 * A front and a back view of the body with the muscles shaded
 * (`src/utils/muscleDiagram.ts` holds the shapes).
 *
 * Two ways to shade it, never both: an exercise's muscles (`primary` in the
 * accent, `secondary` in a lighter tint of it), or a week's work (`heat`, 0 to
 * 1 per muscle, the accent at that strength, for Stats). Everything else is the
 * neutral fill. `edge` is the surface the diagram sits on, so the hairlines
 * between regions read as gaps; pass `colors.bgSecondary` inside a card.
 *
 * Purely decorative of data already shown beside it as text, so it is one
 * accessibility element with a sentence rather than forty paths.
 */
const VIEW_WIDTH = BODY_WIDTH * 2 + BODY_GAP;

export function MuscleDiagram({ primary = [], secondary = [], heat, height, edge, label }: {
  primary?: readonly MuscleGroup[];
  secondary?: readonly MuscleGroup[];
  heat?: ReadonlyMap<MuscleGroup, number>;
  height: number;
  edge?: string;
  label?: string;
}) {
  const colors = useColors();
  const roles = useMemo(() => muscleRoles(primary, secondary), [primary, secondary]);
  const stroke = edge ?? colors.bg;

  const fillOf = (muscle?: MuscleGroup): { fill: string; opacity: number } => {
    const neutral = { fill: colors.bgQuaternary, opacity: 1 };
    if (!muscle) return neutral;
    if (heat) {
      const h = heat.get(muscle);
      return h ? { fill: colors.accent, opacity: h } : neutral;
    }
    const role = roles.get(muscle);
    if (role === 'primary') return { fill: colors.accent, opacity: 1 };
    if (role === 'secondary') return { fill: colors.accent, opacity: HELPING_OPACITY };
    return neutral;
  };

  const draw = (shapes: readonly BodyShape[], x: number, view: string) => shapes.map((s, i) => {
    const { fill, opacity } = fillOf(s.muscle);
    const path = <Path d={s.d} fill={fill} fillOpacity={opacity} stroke={stroke} strokeWidth={0.9} strokeLinejoin="round" />;
    return (
      <G key={`${view}${i}`}>
        <G transform={`translate(${x} 0)`}>{path}</G>
        {!s.whole && <G transform={`translate(${x + BODY_WIDTH} 0) scale(-1 1)`}>{path}</G>}
      </G>
    );
  });

  return (
    <Svg
      width={(height * VIEW_WIDTH) / BODY_HEIGHT}
      height={height}
      viewBox={`0 0 ${VIEW_WIDTH} ${BODY_HEIGHT}`}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? describeRoles(primary, secondary)}
    >
      {draw(FRONT_BODY, 0, 'f')}
      {draw(BACK_BODY, BODY_WIDTH + BODY_GAP, 'b')}
    </Svg>
  );
}
