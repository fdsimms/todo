import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { Fast } from '../types';
import { Beats } from './Beats';
import { InkButton } from './InkButton';
import { InlineAction } from './InlineAction';
import { SectionCardRow } from './SectionCard';
import { SectionHeading } from './SectionHeading';
import { useCardColors } from '../theme/ThemeContext';
import { useBrandFace } from '../theme/AppFont';
import { spacing, font, fontWeight, textScale, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { useFreshNow } from '../hooks/useFreshNow';
import { formatTimeOfDay } from '../utils/dateUtils';
import {
  activeFast,
  describeFastLength,
  describeFastMoment,
  fastElapsedMs,
  fastGoalAt,
  fastHoursDone,
  formatFastElapsed,
  lastEndedFast,
} from '../utils/fasting';

interface Props {
  fasts: readonly Fast[];
  onStart: () => void;
  onEdit: (fast: Fast) => void;
  onEnd: () => void;
  /** Opens the past fasts sheet; shown once any fast has ended. */
  onHistory: () => void;
}

/**
 * The fast on the Food log: a running one's time against its goal, or the one
 * that ended today with a way to start the next. The screen shows it only while
 * either is true (`showsFastingCard`), so somebody who never fasts never sees it.
 *
 * The dots fill an hour at a time in the one gold there is, and the goal reached
 * changes only the check at their end and the line under it: see the header of
 * `src/utils/fasting.ts` for why nothing here grades a fast.
 */
export function FastingCard({ fasts, onStart, onEdit, onEnd, onHistory }: Props) {
  const colors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const face = useBrandFace('heavy');
  const running = activeFast(fasts);
  const last = running ? null : lastEndedFast(fasts);
  const anyEnded = fasts.some(f => f.endedAt !== null);

  // Ticks while a fast runs. Every 30 seconds is enough for a clock that reads
  // in minutes, and nothing ticks once it has ended.
  const now = useFreshNow(30_000, !!running);

  const time = (d: Date) => formatTimeOfDay(d);

  if (running) {
    const elapsed = fastElapsedMs(running, now);
    const goalAt = fastGoalAt(running);
    const reached = goalAt.getTime() <= now.getTime();
    const hoursDone = fastHoursDone(running, now);
    return (
      <View>
        <SectionHeading title="Fasting" tone="purple" />
        <SectionCardRow first={false} last line={false}>
          <View style={styles.block}>
            <View
              style={styles.clockRow}
              accessible
              accessibilityLabel={`Fasting for ${describeFastLength(elapsed)}, of a ${running.goalHours} hour goal`}
            >
              <Text style={[styles.clock, face]} maxFontSizeMultiplier={textScale.badge} numberOfLines={1} adjustsFontSizeToFit>
                {formatFastElapsed(elapsed)}
              </Text>
              <Text style={styles.of}>{`of ${running.goalHours} ${running.goalHours === 1 ? 'hour' : 'hours'}`}</Text>
            </View>
            <Beats
              total={running.goalHours}
              done={hoursDone}
              size={14}
              label={`${hoursDone} of ${running.goalHours} hours`}
            />
            <View style={styles.endRow}>
              <View style={styles.lines}>
                <Text style={styles.line}>
                  {reached
                    ? `Reached ${running.goalHours} hours at ${describeFastMoment(goalAt, now, time)}`
                    : `Goal: ${describeFastMoment(goalAt, now, time)}`}
                </Text>
                <Text style={styles.line}>{`Started ${describeFastMoment(new Date(running.startedAt), now, time)}`}</Text>
              </View>
              <InkButton label="End fast" onPress={onEnd} />
            </View>
            <View style={styles.actions}>
              <InlineAction label="Edit" variant="neutral" onPress={() => onEdit(running)} />
              {anyEnded && <InlineAction label="Past fasts" variant="neutral" onPress={onHistory} />}
            </View>
          </View>
        </SectionCardRow>
      </View>
    );
  }

  if (!last) return null;
  return (
    <View>
      <SectionHeading title="Fasting" tone="purple" />
      <SectionCardRow first={false} last line={false}>
        <View style={styles.block}>
          <View style={styles.endRow}>
            <View style={styles.lines}>
              <Text style={styles.last}>{`Last fast: ${describeFastLength(fastElapsedMs(last, now))}`}</Text>
              <Text style={styles.line}>{`Ended ${describeFastMoment(new Date(last.endedAt!), now, time)}`}</Text>
            </View>
            <InkButton label="Start a fast" onPress={onStart} />
          </View>
          <View style={styles.actions}>
            <InlineAction label="Edit" variant="neutral" onPress={() => onEdit(last)} />
            <InlineAction label="Past fasts" variant="neutral" onPress={onHistory} />
          </View>
        </View>
      </SectionCardRow>
    </View>
  );
}

const CLOCK_SIZE = 68;

const makeStyles = (colors: Colors) => StyleSheet.create({
  block: { paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.sm, gap: spacing.smd },
  clockRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  clock: {
    color: colors.text,
    fontSize: CLOCK_SIZE,
    fontWeight: fontWeight.bold,
    letterSpacing: CLOCK_SIZE * -0.05,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  of: { color: colors.textSecondary, fontSize: font.md, fontWeight: fontWeight.medium },
  endRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd },
  lines: { flex: 1, minWidth: 0 },
  last: { ...rowTitle(colors) },
  line: { ...rowMeta(colors) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
