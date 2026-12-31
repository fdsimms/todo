import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { spacing, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { CardSection } from './CardSection';
import { SearchActionRow } from './SearchActionRow';
import type { SearchActionsView } from '../hooks/useSearchActions';
import type { SearchActionReceipt } from '../utils/searchActionRun';
import type { SearchAction } from '../utils/searchActions';

/** This meal's usual foods, on a search with nothing typed (`useUsualFoodActions`). */
export function UsualFoodRows({ view, receipts, layout, onRun, onUndo, onFollowUp }: {
  view: SearchActionsView;
  receipts: ReadonlyMap<string, SearchActionReceipt>;
  layout: 'card' | 'list';
  onRun: (action: SearchAction) => void;
  onUndo: (action: SearchAction) => void;
  onFollowUp: (action: SearchAction) => void;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const first = view.actions[0];
  if (!first || first.kind !== 'food') return null;
  const title = `Usual ${first.slot}`;
  const rows = view.actions.map(action => (
      <SearchActionRow
        key={action.key}
        action={action}
        description={view.descriptions.get(action.key)!}
        describe={view.describe}
        receipt={receipts.get(action.key) ?? null}
        layout={layout}
        onRun={onRun}
        onUndo={onUndo}
        onFollowUp={onFollowUp}
      />
));
  // Each surface's own heading, the one its Recent list has.
  if (layout === 'list') return <CardSection title={title}>{rows}</CardSection>;
  return (
    <View style={styles.section}>
      <Text style={styles.label}>{title}</Text>
      {rows}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  section: { marginTop: spacing.xs },
  label: { ...fieldLabel(colors), paddingHorizontal: spacing.xs, paddingTop: spacing.xs, paddingBottom: spacing.xxs },
});
