import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { InlineAction } from './InlineAction';
import type { WorkoutSet } from '../types';
import { useColors } from '../theme/ThemeContext';
import { border, font, fontWeight, iconSize, lineHeight, radius, spacing, type Colors } from '../theme';
import { rowMeta } from '../theme/textStyles';
import type { WeightUnit } from '../utils/weightLog';
import { proposalActionLabel, proposalHeadline, proposalTarget, type Proposal } from '../utils/workoutProgression';

interface Props {
  proposal: Proposal;
  sets: readonly WorkoutSet[];
  unit: WeightUnit;
  /** The set table's own weight heading ("lb each"), so the tile and the column read alike. */
  weightLabel: string;
  scale: number;
  offer: boolean;
  onUse: () => void;
}

/**
 * The proposal for the open exercise: today's sets, reps and weight as tiles,
 * then a card of labeled rows saying why, and a "Use 82.5 kg" button under them
 * while it is on offer. A proposal with nothing to propose yet (a percentage set
 * with no training max) is the card alone, saying what is missing.
 * Tiles are the owner's choice (December 31, 2026), over one card with a row
 * for every line.
 */
export function WorkoutSuggestion({ proposal, unit, weightLabel, scale, sets, offer, onUse }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const headline = proposalHeadline(proposal, unit, scale)?.replace(/\.$/, '') ?? null;
  const target = proposalTarget(proposal, unit, scale);
  const goal = proposal.goal;
  return (
    <View style={styles.block}>
      <View style={styles.summary} accessible accessibilityLabel={[headline, proposal.reason].filter(Boolean).join('. ')}>
        {target && (
          <>
            <View style={styles.headRow}>
              <Text style={styles.headline}>Today</Text>
              {goal && <Text style={styles.headNote}>Same weight</Text>}
            </View>
            <View style={styles.tiles}>
              <Tile styles={styles} label={target.sets === 1 ? 'Set' : 'Sets'} value={String(target.sets)} />
              {target.reps !== null && <Tile styles={styles} label="Reps" value={target.reps} />}
              <Tile styles={styles} label={weightLabel} value={target.weight} wide />
            </View>
          </>
        )}
        <View style={styles.card}>
          {goal ? (
            // Last time's sets against the reps that would raise the weight:
            // one chip each, so a set not done shows as a gap.
            <>
              <View style={styles.cardRow}>
                <Text style={styles.key}>Last time</Text>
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
              <View style={[styles.cardRow, styles.cardRowRule]}>
                <Text style={styles.key}>To go up</Text>
                <Text style={styles.value}>{goal.toGoUp}</Text>
              </View>
            </>
          ) : (
            <View style={styles.cardRow}>
              <Text style={styles.key}>Why</Text>
              <Text style={styles.value}>{proposal.reason}</Text>
            </View>
          )}
        </View>
      </View>
      {offer && headline && (
        <View style={styles.action}>
          <InlineAction
            label={proposalActionLabel(proposal, unit, scale, sets)}
            onPress={onUse}
            accessibilityLabel={`${proposalActionLabel(proposal, unit, scale, sets)} on the sets not done yet`}
          />
        </View>
      )}
    </View>
  );
}

function Tile({ styles, label, value, wide }: { styles: ReturnType<typeof makeStyles>; label: string; value: string; wide?: boolean }) {
  return (
    <View style={[styles.tile, wide && styles.tileWide]}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue}>{value}</Text>
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  block: { marginTop: spacing.smd, gap: spacing.smd },
  summary: { gap: spacing.sm },
  headRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  headline: { color: colors.text, fontSize: font.md, lineHeight: lineHeight.md, fontWeight: fontWeight.bold },
  headNote: { ...rowMeta(colors) },
  tiles: { flexDirection: 'row', gap: spacing.sm },
  tile: { flex: 1, backgroundColor: colors.bgSecondary, borderRadius: radius.md, paddingHorizontal: spacing.smd, paddingVertical: spacing.sm },
  // The weight gets more room: sets at different loads list every one.
  tileWide: { flex: 1.4 },
  tileLabel: { color: colors.textSecondary, fontSize: font.xs, lineHeight: lineHeight.xs },
  tileValue: { color: colors.text, fontSize: font.xl, lineHeight: lineHeight.xl, fontWeight: fontWeight.bold },
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, paddingHorizontal: spacing.smd },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingVertical: spacing.sm },
  cardRowRule: { borderTopWidth: border.hairline, borderTopColor: colors.separator },
  key: { ...rowMeta(colors), minWidth: 72 },
  value: { flex: 1, color: colors.text, fontSize: font.smd, lineHeight: lineHeight.smd },
  goalChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm, flex: 1 },
  goalChip: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, minWidth: 28, justifyContent: 'center',
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, backgroundColor: colors.bgTertiary,
  },
  goalChipShort: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.doneEdge },
  goalChipMissing: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textSecondary },
  goalChipText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.semibold },
  goalChipTextMissing: { color: colors.textSecondary, fontWeight: fontWeight.regular },
  action: { alignSelf: 'flex-end' },
});
