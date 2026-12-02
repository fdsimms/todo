import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RewardUnlock } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { formatHHMM } from '../utils/dateUtils';
import { displayTitleFor } from '../utils/visibilityUtils';
import {
  unlockWorkBreakdown,
  workShareDone,
  type LeftOutRow,
  type UnlockWorld,
  type WorkRow,
} from '../utils/rewardUnlocks';
import { BUTTON_LABEL } from '../copy/shared';
import { InlineAction } from './InlineAction';
import { PickerSheet, PICKER_SHEET_LIST_MAX_HEIGHT } from './CategoryPicker';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Kept after `visible` goes false so the list doesn't empty while the sheet slides away. */
  unlock: RewardUnlock | null;
  /** The same world `statusOfUnlock` reads, so the list can't disagree with the percentage. */
  world: UnlockWorld;
}

/** A purged task's coins and coins with no task have no title to show. */
function rowTitle(row: WorkRow): string {
  if (row.task) return displayTitleFor(row.task);
  return row.key === 'other' ? 'Other coins today' : 'A task that was removed';
}

function leftOutText(row: LeftOutRow, unlock: RewardUnlock): string {
  switch (row.reason) {
    case 'target': return 'Target task, so it doesn’t count';
    case 'list': return 'On this unlock’s leave-out list';
    case 'cutoff': return `Starts at or after ${unlock.ignoreAfter ? formatHHMM(unlock.ignoreAfter) : 'the cutoff'}`;
    case 'trivial': return 'Rated trivial, so it earns no coins';
  }
}

/**
 * Which tasks count toward an unlock's share of today's work: what is still to
 * do, what has counted, and what is left out and why (`unlockWorkBreakdown`).
 * Read only; it explains the percentage on the unlock's card and changes nothing.
 */
export function UnlockWorkSheet({ visible, onClose, unlock, world }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const breakdown = useMemo(() => (unlock ? unlockWorkBreakdown(unlock, world) : null), [unlock, world]);
  const share = breakdown ? Math.round(workShareDone(breakdown.doneCoins, breakdown.todoCoins) * 100) : 0;

  const workRows = (rows: WorkRow[], emptyText: string, done: boolean) => rows.length === 0
    ? <Text style={styles.empty}>{emptyText}</Text>
    : rows.map(row => (
      <View key={row.key} style={styles.row} accessible accessibilityLabel={`${rowTitle(row)}${row.required ? ', needed to unlock' : ''}${row.coins > 0 ? `, ${row.coins} coins` : ''}`}>
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, done && styles.rowDone]} numberOfLines={2}>{rowTitle(row)}</Text>
          {row.required ? <Text style={styles.rowMeta}>Needed to unlock</Text> : null}
        </View>
        {row.coins > 0 ? <Text style={styles.coins}>{`+${row.coins}`}</Text> : null}
      </View>
    ));

  return (
    <PickerSheet visible={visible} onClose={onClose} title={unlock ? `${unlock.title}: what counts today` : 'What counts today'}>
      {choose => (
        <ScrollView style={{ maxHeight: PICKER_SHEET_LIST_MAX_HEIGHT }}>
          {unlock && breakdown ? (
            <>
              <Text style={styles.summary}>{`${unlock.sharePct}% needed · ${share}% done`}</Text>

              <Text style={styles.sectionLabel}>{`Still to do · ${breakdown.todoCoins} coins`}</Text>
              {workRows(breakdown.todo, 'Nothing left that counts.', false)}

              <Text style={styles.sectionLabel}>{`Done today · ${breakdown.doneCoins} coins`}</Text>
              {workRows(breakdown.done, 'Nothing has counted yet today.', true)}

              {breakdown.leftOut.length > 0 && (
                <>
                  <Text style={styles.sectionLabel}>Left out</Text>
                  {breakdown.leftOut.map(row => (
                    <View key={row.key} style={styles.row} accessible accessibilityLabel={`${displayTitleFor(row.task)}, left out. ${leftOutText(row, unlock)}`}>
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle} numberOfLines={2}>{displayTitleFor(row.task)}</Text>
                        <Text style={styles.rowMeta}>{leftOutText(row, unlock)}</Text>
                      </View>
                    </View>
                  ))}
                </>
              )}
            </>
          ) : null}
          <View style={styles.done}>
            <InlineAction label={BUTTON_LABEL.done} variant="neutral" onPress={() => { haptics.tap(); choose(() => {}); }} />
          </View>
        </ScrollView>
      )}
    </PickerSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  summary: { color: colors.textSecondary, fontSize: font.sm },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingVertical: spacing.smd,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  rowText: { flex: 1 },
  rowTitle: { color: colors.text, fontSize: font.md },
  rowDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  rowMeta: { color: colors.textSecondary, fontSize: font.xs, marginTop: spacing.xxs },
  coins: { color: colors.accentText, fontSize: font.md, fontWeight: fontWeight.semibold },
  empty: { color: colors.textSecondary, fontSize: font.sm, paddingVertical: spacing.sm },
  done: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing.md, marginBottom: spacing.sm },
});
