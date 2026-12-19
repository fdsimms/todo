import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { animateLayout } from '../utils/layoutAnimation';

/**
 * Last time at another gym, under an exercise's chips (docs/arch/workouts.md,
 * "Gyms"). PREVIOUS shows this gym's last session, so when a newer one at
 * another gym did something different this says so: collapsed it is one row
 * that never names the gym (it would read as where you are now) with the first
 * set, and tapped it opens a row per gym with every set, each filling the
 * sets that are not checked off yet. It is inset by the card's own side padding
 * (`spacing.md`, as the chips and set rows are). `WorkoutModeScreen` works out what to
 * show (`lastTimeSplit`) and owns the write.
 */

export interface LastTimeRow {
  /** Null when that workout had no gym chosen or its gym was deleted. */
  gymName: string | null;
  at: string;
  /** Each set as the Previous column writes it ("130 × 10"), in order. */
  lines: string[];
}

export function LastTimeElsewhere({ here, elsewhere, onFill }: {
  here: Pick<LastTimeRow, 'at' | 'lines'> & { gymName: string | null };
  elsewhere: LastTimeRow;
  /** Writes that row's sets into the unchecked ones, by position. */
  onFill: (which: 'here' | 'elsewhere') => void;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const toggle = () => { animateLayout(); setOpen(o => !o); };
  const day = (at: string) => format(new Date(at), 'MMM d');

  if (!open) {
    const first = elsewhere.lines[0];
    return (
      <TouchableOpacity
        style={styles.row}
        onPress={toggle}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityState={{ expanded: false }}
        accessibilityLabel={`Last time at another gym, ${day(elsewhere.at)}${first ? `, ${first}` : ''}`}
        accessibilityHint="Shows what you did at each gym"
      >
        <View style={styles.text}>
          <Text style={styles.title}>Last time at another gym</Text>
          <Text style={styles.sub}>{day(elsewhere.at)}</Text>
        </View>
        {first ? <View style={styles.pill}><Text style={styles.pillText}>{first}</Text></View> : null}
        <Ionicons name="chevron-down" size={iconSize.sm} color={colors.textSecondary} />
      </TouchableOpacity>
    );
  }

  const block = (which: 'here' | 'elsewhere', tag: string, row: Pick<LastTimeRow, 'at' | 'lines'> & { gymName: string | null }) => (
    <TouchableOpacity
      key={which}
      style={[styles.detail, which === 'here' && styles.detailHere]}
      onPress={() => onFill(which)}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={`${tag}, ${row.gymName ?? 'no gym chosen'}, ${day(row.at)}, ${row.lines.join(', ')}`}
      accessibilityHint="Fills the sets that are not checked off"
    >
      <View style={styles.detailText}>
        <Text style={[styles.tag, which === 'here' && styles.tagHere]}>{tag}</Text>
        <Text style={styles.title} numberOfLines={1}>{row.gymName ?? 'No gym chosen'}</Text>
        <Text style={styles.sub}>{day(row.at)}</Text>
      </View>
      <View style={styles.pills}>
        {row.lines.map((l, i) => <View key={i} style={styles.pill}><Text style={styles.pillText}>{l}</Text></View>)}
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.openBlock}>
      <TouchableOpacity
        style={styles.openHead}
        onPress={toggle}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityState={{ expanded: true }}
        accessibilityLabel="Last time"
        accessibilityHint="Hides it"
      >
        <View style={styles.text}>
          <Text style={styles.headTitle}>Last time</Text>
          <Text style={styles.sub}>Tap a row to fill the sets that aren’t checked off.</Text>
        </View>
        <Ionicons name="chevron-up" size={iconSize.sm} color={colors.textSecondary} />
      </TouchableOpacity>
      {block('here', 'This gym', here)}
      {block('elsewhere', 'Other gym', elsewhere)}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd, backgroundColor: colors.bgTertiary,
    borderRadius: radius.md, paddingHorizontal: spacing.smd, paddingVertical: spacing.sm, marginTop: spacing.smd, marginHorizontal: spacing.md, minHeight: 44,
  },
  text: { flex: 1, minWidth: 0, gap: spacing.xxs },
  title: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  sub: { color: colors.textSecondary, fontSize: font.sm },
  pill: { backgroundColor: colors.bgSecondary, borderRadius: radius.full, paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs },
  pillText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  openBlock: { marginTop: spacing.smd, marginHorizontal: spacing.md, gap: spacing.sm },
  openHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, minHeight: 44 },
  headTitle: { color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold, letterSpacing: 0.8, textTransform: 'uppercase' },
  detail: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.smd, backgroundColor: colors.bgTertiary,
    borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator,
    paddingHorizontal: spacing.smd, paddingVertical: spacing.smd,
  },
  detailHere: { borderWidth: 1.5, borderColor: colors.accent },
  detailText: { width: 112, gap: spacing.xxs },
  tag: { color: colors.textSecondary, fontSize: font.xxs, fontWeight: fontWeight.bold, letterSpacing: 0.6, textTransform: 'uppercase' },
  tagHere: { color: colors.accentText },
  pills: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm, paddingTop: spacing.xxs },
});
