import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Task } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, lineHeight, listRow, type Colors } from '../theme';
import { describeDeadline, formatTaskDate } from '../utils/dateUtils';
import { unlockProjects } from '../hooks/useProjectAccess';
import { InlineAction } from './InlineAction';
import { SpotlightScrim } from './SpotlightOverlay';

/**
 * A task in a locked project, drawn in place of its real row. The title, notes,
 * tags, project and everything else are left out; the date and deadline stay,
 * since "something is due Friday" is the part that is useful without Face ID.
 *
 * It has no checkbox, swipe, drag or editor: completing or rescheduling a task
 * you can't read is how the wrong thing gets done. The one control is Unlock,
 * which opens every locked project for the session (`unlockProjects`).
 */
export function LockedTaskRow({ task, indented = false }: { task: Task; indented?: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const date = formatTaskDate(task);
  const deadline = task.deadline ? describeDeadline(task.deadline, task.deadlineTime) : null;
  const facts = [deadline, date].filter((f): f is string => !!f);

  return (
    <View>
    <View
      style={[styles.wrapper, indented && styles.wrapperIndented]}
      accessible
      accessibilityLabel={['Locked task', ...facts].join(', ')}
    >
      <View style={styles.iconSlot}>
        <Ionicons name="lock-closed" size={18} color={colors.textSecondary} />
      </View>
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={1}>Locked task</Text>
        {facts.length > 0 && (
          <View style={styles.facts}>
            {facts.map(fact => <Text key={fact} style={styles.when} numberOfLines={1}>{fact}</Text>)}
          </View>
        )}
      </View>
      <InlineAction
        label="Unlock"
        onPress={() => { unlockProjects(); }}
        accessibilityLabel="Unlock locked projects with Face ID"
        haptic
      />
    </View>
    {/* Over the indent too, so a stack's gutter dims with its rows. */}
    <SpotlightScrim />
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  // The same row as TaskItem's, so a locked one sits among the others rather
  // than reading as a different kind of list.
  wrapper: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: listRow.gap,
    paddingVertical: listRow.padY,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bg,
  },
  wrapperIndented: { marginLeft: listRow.text - spacing.md },
  // The width of a checkbox, so a locked title lines up with the real ones.
  iconSlot: { width: listRow.checkbox, height: listRow.line, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, paddingTop: (listRow.line - lineHeight.md) / 2 },
  title: {
    color: colors.textSecondary,
    fontSize: font.lg,
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.medium,
  },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.smd, marginTop: spacing.xxs },
  when: { color: colors.textSecondary, fontSize: font.smd, lineHeight: lineHeight.smd },
});
