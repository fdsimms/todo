import React, { useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, radius, spacing, type Colors } from '../theme';
import { FieldError } from './FieldError';
import { HelpText } from './HelpText';
import { TextField } from './TextField';

/**
 * The reward form's "Ask when I log food" field: the words that, in the name
 * of a food logged in the app, ask whether to claim this reward
 * (`Reward.foodWords`, matched by `rewardForFood`). Comma-separated, saved
 * with the rest of the form. `problem` is `foodWordsProblem`'s refusal, shown
 * under the field while the form's Save is off.
 */
export function FoodWordsField({ value, onChangeText, problem }: {
  value: string;
  onChangeText: (text: string) => void;
  problem: string | null;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <>
      <Text style={styles.label}>Ask when I log food</Text>
      <HelpText style={styles.hint}>
        When you log a food with one of these words in its name, the app asks whether to claim this reward.
      </HelpText>
      <TextField
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder="e.g. brownie, cookie, ice cream"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        multiline
        accessibilityLabel="Foods that ask about this reward"
      />
      <FieldError>{problem}</FieldError>
    </>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  label: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.md,
  },
  hint: { color: colors.textSecondary, fontSize: font.xs, marginTop: spacing.xxs, marginBottom: spacing.xs },
  input: {
    color: colors.text,
    fontSize: font.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.smd,
    borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
  },
});
