import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Beats } from './Beats';
import { useColors } from '../theme/ThemeContext';
import { border, checkboxRadius, iconSize, interaction, spacing, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';

/** Room for a handful of dots at the size a row draws them; more than that draw smaller. */
const BEATS_WIDTH = 92;

interface Props {
  /** The exercise, or a superset's exercises joined with a plus. */
  name: string;
  /** The one line under it: last time's best set, or what was done. */
  detail: string | null;
  /** Something to settle before it can be done (the gym doesn't have it), in place of the detail. */
  warning: string | null;
  superset: boolean;
  setsDone: number;
  setsTotal: number;
  /** Marked done by hand, which is the checked box. */
  done: boolean;
  /** The first on the page, with nothing above it to be parted from. */
  first: boolean;
  onPress: () => void;
}

/**
 * An exercise workout mode doesn't have open: its name, a line about it, and a
 * dot for each set. A tap opens it in place of the one that was. One marked done
 * has the checked box instead of the dots, and the tap reopens it.
 */
export function WorkoutExerciseRow({ name, detail, warning, superset, setsDone, setsTotal, done, first, onPress }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <TouchableOpacity
      style={[styles.row, first && styles.rowFirst]}
      onPress={onPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={[name, superset ? 'superset' : null, done ? 'marked done' : `${setsDone} of ${setsTotal} sets done`, warning ?? detail].filter(Boolean).join(', ')}
      accessibilityHint={done ? 'Reopens it' : 'Opens it, and folds the one that is open'}
    >
      {done && (
        <View style={styles.box}>
          <Ionicons name="checkmark" size={iconSize.sm} color={colors.onDone} />
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.name}>{name}</Text>
        {superset && <Text style={styles.detail}>Superset</Text>}
        {warning !== null
          ? <Text style={[styles.detail, styles.warning]} numberOfLines={1}>{warning}</Text>
          : detail !== null && <Text style={styles.detail} numberOfLines={1}>{detail}</Text>}
      </View>
      {!done && (
        <Beats total={setsTotal} done={setsDone} size={9} label={`${setsDone} of ${setsTotal} sets done`} style={styles.beats} />
      )}
      <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingVertical: 14, minHeight: 60,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, backgroundColor: colors.bg,
  },
  rowFirst: { borderTopWidth: 0 },
  box: {
    width: 26, height: 26, borderRadius: checkboxRadius(26), borderWidth: border.sm, borderColor: colors.doneEdge, backgroundColor: colors.done,
    alignItems: 'center', justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  name: { ...rowTitle(colors) },
  detail: { ...rowMeta(colors) },
  warning: { color: colors.orangeText },
  beats: { width: BEATS_WIDTH, justifyContent: 'flex-end' },
});
