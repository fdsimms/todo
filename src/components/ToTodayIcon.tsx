import React from 'react';
import { StyleSheet, Text, View, type ColorValue } from 'react-native';
import { useLogicalDayKey } from '../hooks/useLogicalDayKey';
import { fontWeight } from '../theme';
import { BeatIcon } from './BeatIcon';

/**
 * The header's "go to today" button: a calendar box with today's date in it.
 * The date is the logical day's, so before the day reset it still reads
 * yesterday's, which is where the button goes.
 */
export function ToTodayIcon({ size, color }: { size: number; color: ColorValue }) {
  const day = Number(useLogicalDayKey().slice(-2));
  return (
    <View style={{ width: size, height: size }}>
      <BeatIcon name="toToday" size={size} color={color} />
      {/* Under the box's thick top, centered in what is left of it. */}
      <View style={[styles.box, { top: size * 0.23, bottom: size * 0.09 }]}>
        <Text
          // Sized to the drawing it sits in, which doesn't follow the text size.
          allowFontScaling={false}
          accessible={false}
          style={[styles.day, { color, fontSize: size * 0.46, lineHeight: size * 0.56 }]}
        >
          {day}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  day: { fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
});
