import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { InlineAction } from './InlineAction';
import type { WorkoutSet } from '../types';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, lineHeight, radius, spacing, type Colors } from '../theme';
import { rowMeta } from '../theme/textStyles';
import type { WeightUnit } from '../utils/weightLog';
import { proposalActionLabel, proposalHeadline, type Proposal } from '../utils/workoutProgression';

interface Props {
  proposal: Proposal;
  sets: readonly WorkoutSet[];
  unit: WeightUnit;
  scale: number;
  offer: boolean;
  onUse: () => void;
}

/**
 * The proposal for the open exercise: "Today 3 × 6–8 at 82.5 kg" in bold, the
 * reason under it, and a "Use 82.5 kg" button beside them while it is on offer.
 * A proposal with nothing to propose yet (a percentage set with no training max)
 * shows only what is missing.
 */
export function WorkoutSuggestion({ proposal, unit, scale, sets, offer, onUse }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const headline = proposalHeadline(proposal, unit, scale)?.replace(/\.$/, '') ?? null;
  const goal = proposal.goal;
  return (
    <View style={styles.row}>
      <View style={styles.text} accessible accessibilityLabel={[headline, proposal.reason].filter(Boolean).join('. ')}>
        {headline && <Text style={styles.headline}>{headline}</Text>}
        {goal ? (
          // The weight is staying, and why is last time's sets against the reps
          // that would raise it: one chip each, so a set not done shows as a gap.
          <>
            <Text style={styles.reason}>Same weight.</Text>
            <View style={styles.goalRow}>
              <Text style={styles.goalKey}>Last time</Text>
              <View style={styles.goalChips}>
                {goal.lastSets.map((s, i) => (
                  <View
                    key={i}
                    style={[styles.goalChip, s.state === 'missing' && styles.goalChipMissing, s.state === 'short' && styles.goalChipShort]}
                  >
                    <Text style={[styles.goalChipText, s.state === 'missing' && styles.goalChipTextMissing]}>{s.reps ?? '–'}</Text>
                    {s.state === 'hit' && <Ionicons name="checkmark" size={iconSize.xs} color={colors.text} />}
                  </View>
                ))}
              </View>
            </View>
            <View style={styles.goalRow}>
              <Text style={styles.goalKey}>To go up</Text>
              <Text style={styles.goalText}>{goal.toGoUp}</Text>
            </View>
          </>
        ) : <Text style={styles.reason}>{proposal.reason}</Text>}
      </View>
      {offer && headline && (
        <InlineAction
          label={proposalActionLabel(proposal, unit, scale, sets)}
          onPress={onUse}
          accessibilityLabel={`${proposalActionLabel(proposal, unit, scale, sets)} on the sets not done yet`}
        />
      )}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, marginTop: spacing.smd },
  text: { flex: 1, minWidth: 0 },
  headline: { color: colors.text, fontSize: font.md, lineHeight: lineHeight.md, fontWeight: fontWeight.bold },
  reason: { ...rowMeta(colors) },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xsm },
  goalKey: { ...rowMeta(colors), minWidth: 64 },
  goalText: { flex: 1, color: colors.text, fontSize: font.smd, lineHeight: lineHeight.smd },
  goalChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm, flex: 1 },
  goalChip: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, minWidth: 28, justifyContent: 'center',
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, backgroundColor: colors.bgSecondary,
  },
  goalChipShort: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.doneEdge },
  goalChipMissing: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textSecondary },
  goalChipText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  goalChipTextMissing: { color: colors.textSecondary, fontWeight: fontWeight.regular },
});
