import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import type { Task } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, lineHeight, interaction, type Colors } from '../theme';
import { sectionHead } from '../theme/textStyles';
import { decisionLabel, formatTaskDeliverable, reasoningOf } from '../utils/deliverables';
import { animateLayout } from '../utils/layoutAnimation';
import { displayTitleFor } from '../utils/visibilityUtils';

interface Props {
  /** Already collapsed to one row per member — see projectDecisions. */
  decisions: Task[];
  /** Opens the answer for correction. Omitted while the screen is selecting rows. */
  onPress?: (task: Task) => void;
  /**
   * The block's heading. "Decisions" on a project; a list passes "Answers",
   * since a question for the doctor that got answered isn't a decision.
   */
  label?: string;
}

/**
 * What a project has decided, above the work it still has to do.
 *
 * Reference material rather than a to-do list: these rows are answered
 * questions ("the tile is matte white", "the budget is 2,400"), which is why
 * the block sits at the top of the screen and why the answer is the loud half
 * of the row while the question that produced it is the quiet half.
 *
 * The answer is rendered through `formatTaskDeliverable`, so a decision reads
 * the same here as on its Logbook row. No "?" (#1735): these are already-answered
 * questions, and a question mark on one reads as the decision still being open.
 *
 * Short ones sit two to a line, the question small over its answer; one with a
 * long answer, or with a reason written down, takes the whole line.
 */
/**
 * How many decisions show before the rest fold behind "Show all". The block
 * sits above the tasks, and a project that has answered a dozen questions
 * otherwise pushed every open task below the fold. The newest come first, so
 * the ones folded away are the oldest.
 */
export const DECISIONS_SHOWN = 4;

/** The longest question or answer that still reads in half the page's width. */
const HALF_WIDTH_CHARS = 20;

export function ProjectDecisions({ decisions, onPress, label = 'Decisions' }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [showAll, setShowAll] = useState(false);

  if (decisions.length === 0) return null;

  const hidden = showAll ? 0 : Math.max(0, decisions.length - DECISIONS_SHOWN);
  const shown = hidden > 0 ? decisions.slice(0, DECISIONS_SHOWN) : decisions;

  return (
    <View style={styles.block}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.grid}>
        {shown.map(task => {
          const answer = formatTaskDeliverable(task);
          const title = decisionLabel(displayTitleFor(task));
          const { why, revisitIf } = reasoningOf(task);
          const half = !why && !revisitIf && title.length <= HALF_WIDTH_CHARS && (answer?.length ?? 0) <= HALF_WIDTH_CHARS;
          return (
            <TouchableOpacity
              key={task.id}
              style={[styles.fact, half && styles.factHalf]}
              onPress={() => onPress?.(task)}
              disabled={!onPress}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={[
                `${title}, answered ${answer}`,
                why ? `because ${why}` : null,
                revisitIf ? `revisit if ${revisitIf}` : null,
              ].filter(Boolean).join(', ')}
              accessibilityHint={onPress ? 'Changes the answer' : undefined}
            >
              <Text style={styles.title} numberOfLines={3}>{title}</Text>
              <Text style={styles.answer} numberOfLines={3}>{answer}</Text>
              {why && (
                <Text style={styles.reasoningText}>
                  <Text style={styles.reasoningLabel}>Why </Text>{why}
                </Text>
              )}
              {revisitIf && (
                <Text style={styles.reasoningText}>
                  <Text style={styles.reasoningLabel}>Revisit if </Text>{revisitIf}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
      {decisions.length > DECISIONS_SHOWN && (
        <TouchableOpacity
          style={styles.moreRow}
          onPress={() => { animateLayout(); setShowAll(v => !v); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
        >
          <Text style={styles.moreText}>
            {showAll ? 'Show fewer' : `Show all ${decisions.length}`}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  block: { paddingHorizontal: spacing.md, paddingTop: spacing.lg - spacing.xs, paddingBottom: spacing.sm },
  label: { ...sectionHead(colors), marginBottom: spacing.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md },
  fact: { width: '100%', paddingVertical: spacing.sm },
  factHalf: { width: '47%' },
  title: { color: colors.textSecondary, fontSize: font.smd, lineHeight: lineHeight.smd },
  answer: { color: colors.text, fontSize: font.lg, lineHeight: lineHeight.lg, fontWeight: fontWeight.bold },
  reasoningText: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, marginTop: spacing.xxs },
  reasoningLabel: { color: colors.text, fontWeight: fontWeight.medium },
  moreRow: { alignSelf: 'flex-start', paddingVertical: spacing.sm },
  moreText: { color: colors.textSecondary, fontSize: font.smd, fontWeight: fontWeight.medium },
});
