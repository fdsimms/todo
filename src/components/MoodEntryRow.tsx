import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { format } from 'date-fns/format';
import type { MoodLog } from '../types';
import { useColors } from '../theme/ThemeContext';
import Ionicons from '@expo/vector-icons/Ionicons';
import { spacing, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { useTextScale } from '../hooks/useTextScale';
import { MoodFace } from './MoodFace';
import { moodChangeLabel, moodLabel, ratingOf, severityLabel, symptomWithSeverity } from '../utils/moodLog';
import { symptomOnLog } from '../utils/moodHistory';
import { useClockTimeToken } from '../hooks/useClockTimeToken';

/** "Better than your last entry"; "Same" reads as "Same as". */
function changeText(change: NonNullable<MoodLog['change']>): string {
  return change === 'same' ? 'Same as your last entry' : `${moodChangeLabel(change)} than your last entry`;
}

/** The column the face stands in, which every row's text starts after. */
const FACE_WIDTH = 28;

/** Where a row's text starts, for the hairline between two of them in a section card (`SectionCardRow`). */
export function useMoodRowTextInset(): number {
  return Math.round(FACE_WIDTH * useTextScale()) + spacing.smd;
}

/** Enough for a few sentences; the sheet still holds the whole note. */
const NOTE_LINES = 6;

/**
 * One mood entry as a list row, wherever entries are listed.
 *
 * Extracted rather than copied a third time: the Mood screen's recent list, the
 * full history and the symptom page all draw the same row, and three
 * hand-rolled copies of one row is the drift `SheetHeaderButton` and
 * `InlineAction` exist to undo. The row owns its own accessibility sentence for
 * the same reason — a row whose five `Text` nodes are announced separately is
 * five announcements, and getting that right once is the point of the
 * component.
 */
export function MoodEntryRow({ log, onPress, highlightSymptomKey, showDate = true, first }: {
  log: MoodLog;
  onPress?: () => void;
  /**
   * A symptom to report the severity of on this row, for the page that is
   * about one symptom. Its own line rather than a bolder entry in the symptom
   * list, so "Moderate" reads as this entry's answer about the thing you are
   * looking at rather than as one name among several.
   */
  highlightSymptomKey?: string;
  /**
   * Off inside a day-grouped list, where the date is already the section
   * header above the row and repeating it on every row is noise.
   */
  showDate?: boolean;
  /** Skips the hairline over the row. Set on the first of a run, and on every row in a section card, which draws its own. */
  first?: boolean;
}) {
  const timeToken = useClockTimeToken();
  const colors = useColors();
  const textScaleFactor = useTextScale();
  const styles = useMemo(() => makeStyles(colors, textScaleFactor), [colors, textScaleFactor]);

  const highlighted = highlightSymptomKey ? symptomOnLog(log, highlightSymptomKey) : null;
  const highlightedRating = highlighted ? ratingOf(highlighted) : null;
  const when = format(
    new Date(log.loggedAt),
    showDate ? `EEE, MMM d, ${timeToken}` : timeToken,
  );
  const spoken = [
    showDate ? format(new Date(log.loggedAt), 'EEEE, MMMM d') : null,
    format(new Date(log.loggedAt), timeToken),
    log.mood === null ? 'no mood recorded' : moodLabel(log.mood),
    log.change ? changeText(log.change) : null,
    highlighted ? `${highlighted.name}, ${severityLabel(highlighted.severity)}${highlightedRating === null ? '' : `, ${highlightedRating} out of 10`}` : null,
    log.symptoms.length > 0 ? log.symptoms.map(s => s.name).join(', ') : null,
    log.contextTags.length > 0 ? log.contextTags.join(', ') : null,
    log.note || null,
  ].filter(Boolean).join('. ');

  return (
    <TouchableOpacity
      style={[styles.row, !first && styles.rule]}
      activeOpacity={interaction.activeOpacity}
      onPress={onPress}
      disabled={!onPress}
      accessibilityLabel={spoken}
    >
      {log.mood === null ? (
        // An entry with no rating gets a neutral glyph, never a face: any face
        // would claim a mood nobody recorded.
        <View style={styles.noMood} accessible={false}>
          <Ionicons name="document-text-outline" size={iconSize.lg} color={colors.textTertiary} />
        </View>
      ) : (
        <View style={styles.face} accessible={false}>
          <MoodFace level={log.mood} size={iconSize.lg} />
        </View>
      )}
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={1}>
          {log.mood === null ? 'Logged' : moodLabel(log.mood)}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>{when}</Text>
        {log.change && (
          <Text style={styles.meta} numberOfLines={1}>{changeText(log.change)}</Text>
        )}
        {!!log.note && <Text style={styles.note} numberOfLines={NOTE_LINES}>{log.note}</Text>}
        {highlighted && (
          <Text style={styles.highlight} numberOfLines={1}>
            {highlighted.name}: {severityLabel(highlighted.severity).toLowerCase()}{highlightedRating === null ? '' : `, ${highlightedRating} of 10`}
          </Text>
        )}
        {log.symptoms.length > 0 && (
          <Text style={styles.meta} numberOfLines={2}>
            {log.symptoms.map(symptomWithSeverity).join(', ')}
          </Text>
        )}
        {log.contextTags.length > 0 && (
          <Text style={styles.meta} numberOfLines={2}>{log.contextTags.join(', ')}</Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: Colors, textScaleFactor = 1) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: spacing.smd,
    gap: spacing.smd,
  },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  face: { width: Math.round(FACE_WIDTH * textScaleFactor), alignItems: 'center', justifyContent: 'center' },
  // Same column as the face, so a rated and an unrated entry line up.
  noMood: { width: Math.round(FACE_WIDTH * textScaleFactor), alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  title: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
  highlight: { ...rowMeta(colors), color: colors.accentText, fontWeight: fontWeight.medium },
  // What was written is the entry, so it reads in the primary text colour at body
  // size, not as a dim footnote under the faces.
  note: { fontSize: font.md, color: colors.text, marginVertical: spacing.xs },
});
