import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, lineHeight, radius, spacing, type Colors } from '../theme';
import { PressableScale } from './PressableScale';
import { useTipLink } from './TipHost';
import type { Tip } from '../utils/tips';

/** Where a tip's title starts, which its row's hairline starts at too. */
export const TIP_ROW_TEXT_INSET = spacing.md + iconSize.sm + spacing.sm;

/**
 * One tip in the Tips screen's list, a row of its area's card.
 *
 * An unread one has a dot, not the gold fill it has as a banner (`TipHost`): with
 * every tip in the app listed, that was a gold card for each and nothing to steer by.
 * No ✕ either. A tip you came here to read isn't one you're being asked to
 * acknowledge, and the header marks them all read.
 */
export const TipRow = React.memo(function TipRow({ tip, seen }: { tip: Tip; seen: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const openLink = useTipLink(tip);
  return (
    <View style={styles.row}>
      <View accessible accessibilityLabel={`${tip.title}. ${tip.body}${seen ? '' : ' Not read yet.'}`}>
        <View style={styles.head}>
          <Ionicons
            name={tip.icon as React.ComponentProps<typeof Ionicons>['name']}
            size={iconSize.sm}
            color={seen ? colors.textSecondary : colors.accent}
          />
          <Text style={[styles.title, seen && styles.titleSeen]}>{tip.title}</Text>
          {!seen && <View style={styles.dot} />}
        </View>
        <Text style={styles.body}>{tip.body}</Text>
      </View>
      {tip.link != null && (
        <PressableScale style={styles.link} onPress={openLink} accessibilityLabel={tip.link.label}>
          <Text style={styles.linkText}>{tip.link.label}</Text>
        </PressableScale>
      )}
    </View>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: { paddingVertical: spacing.smd, paddingHorizontal: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  titleSeen: { color: colors.textSecondary },
  dot: { width: 8, height: 8, borderRadius: radius.full, backgroundColor: colors.doneMark },
  // Under the title, not the icon.
  body: {
    marginLeft: iconSize.sm + spacing.sm,
    marginTop: spacing.xs,
    color: colors.textSecondary,
    fontSize: font.sm,
    lineHeight: lineHeight.sm,
  },
  link: {
    alignSelf: 'flex-start',
    marginLeft: iconSize.sm + spacing.sm,
    marginTop: spacing.sm,
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: spacing.smd,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
  },
  linkText: { color: colors.accentText, fontSize: font.sm, fontWeight: fontWeight.semibold },
});
