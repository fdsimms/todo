import React from 'react';
import { ActivityIndicator, View } from 'react-native';

/** The edge of iOS's small spinner, which only comes in this size and a large one. */
const SMALL_SPINNER = 20;

/**
 * A spinner that takes exactly the space of the icon it stands in for, so a
 * button or a tile doesn't change size while it waits.
 */
export function BusyIcon({ size, color }: { size: number; color: string }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="small" color={color} style={{ transform: [{ scale: size / SMALL_SPINNER }] }} />
    </View>
  );
}
