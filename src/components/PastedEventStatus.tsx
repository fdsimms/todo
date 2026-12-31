import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FieldError } from './FieldError';
import { InlineAction } from './InlineAction';
import { WorkingLine } from './Skeleton';
import type { PastedReadStatus } from '../hooks/usePastedEventRead';
import { useColors } from '../theme/ThemeContext';
import { font, spacing, type Colors } from '../theme';

/** Under the event line: a pasted block being read by Claude, or what came of it. */
export function PastedEventStatus({ status, onRetry }: { status: PastedReadStatus | null; onRetry: () => void }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  if (!status) return null;
  if (status.phase === 'reading') {
    return <WorkingLine text="Reading the pasted text with Claude…" style={styles.working} />;
  }
  return (
    <View style={styles.block}>
      {status.phase === 'failed'
        ? <FieldError>{status.message}</FieldError>
        : <Text style={styles.note}>{status.message}</Text>}
      {status.retry && <InlineAction label="Try again" onPress={onRetry} surface="page" style={styles.retry} />}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  working: { paddingTop: spacing.sm },
  block: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  note: { color: colors.textSecondary, fontSize: font.sm },
  retry: { alignSelf: 'flex-end', marginTop: spacing.smd },
});
