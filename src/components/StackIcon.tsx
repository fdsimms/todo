import React from 'react';
import Svg, { Path, Rect } from 'react-native-svg';

interface Props {
  size: number;
  color: string;
}

/**
 * The mark of a stack: one checkbox with another behind it, in the slot a
 * task's own checkbox takes. Drawn rather than taken from Ionicons, whose
 * `layers` and `copy` say nothing about tasks, and so the front square keeps
 * the checkbox's corner. On the 24-unit grid the Ionicons use.
 */
export function StackIcon({ size, color }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={2.9} y={6.9} width={14.2} height={14.2} rx={4.4} fill="none" stroke={color} strokeWidth={1.9} />
      <Path
        d="M7.6 3H15.6A5.4 5.4 0 0 1 21 8.4V16.4"
        fill="none"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </Svg>
  );
}
