import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import type { SubwayLeg, SubwayRoute } from '../utils/subwayRoute';

const BADGE_SIZE = 24;

/** What a screen reader says for the whole route, one sentence per leg. */
export function trainRouteLabel(route: SubwayRoute): string {
  return route.legs
    .map(leg => (
      leg.kind === 'walk'
        ? `Walk ${leg.minutes} min.`
        : `Take the ${leg.line} from ${leg.from} to ${leg.to}, ${leg.minutes} min.`
    ))
    .join(' ');
}

function LineBadge({ line, color, textColor }: { line: string; color: string; textColor: string }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={[styles.badge, { backgroundColor: `#${color || '808183'}` }]} accessible={false}>
      <Text style={[styles.badgeText, { color: `#${textColor || 'ffffff'}` }]}>{line}</Text>
    </View>
  );
}

/**
 * The subway route behind a "Leave for X" row's transit time (`planSubwayRoute`): the walk, each train with
 * where to get on and off, and the walk at the end, one fact per line. It is the usual schedule, not live
 * trains, and the last line says so instead of leaving a reader to assume "F from Coney Island" is today's train.
 */
export function TrainRouteCard({ route }: { route: SubwayRoute }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const walkRow = (leg: Extract<SubwayLeg, { kind: 'walk' }>, key: number) => (
    <View key={key} style={styles.row}>
      <View style={styles.lead}>
        <Ionicons name="walk-outline" size={iconSize.sm} color={colors.textSecondary} />
      </View>
      <Text style={styles.detail}>Walk {leg.minutes} min</Text>
    </View>
  );
  return (
    <View style={styles.card} accessible accessibilityLabel={trainRouteLabel(route)}>
      {route.legs.map((leg, index) => (
        leg.kind === 'walk' ? walkRow(leg, index) : (
          <View key={index} style={styles.row}>
            <View style={styles.lead}>
              <LineBadge line={leg.line} color={leg.color} textColor={leg.textColor} />
            </View>
            <View style={styles.rideText}>
              <Text style={styles.title} numberOfLines={2}>{leg.line} from {leg.from}</Text>
              <Text style={styles.detail} numberOfLines={2}>To {leg.to}</Text>
              <Text style={styles.detail}>{leg.minutes} min on the train</Text>
            </View>
          </View>
        )
      ))}
      <Text style={styles.caption}>From the usual schedule. Delays aren’t included.</Text>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    card: {
      gap: spacing.sm,
      padding: spacing.smd,
      marginBottom: spacing.smd,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.separator,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      columnGap: spacing.smd,
    },
    lead: {
      width: BADGE_SIZE,
      alignItems: 'center',
    },
    rideText: {
      flex: 1,
      gap: 1,
    },
    title: {
      color: colors.text,
      fontSize: font.md,
      fontWeight: fontWeight.semibold,
    },
    detail: {
      color: colors.textSecondary,
      fontSize: font.sm,
    },
    caption: {
      color: colors.textTertiary,
      fontSize: font.xs,
    },
    badge: {
      width: BADGE_SIZE,
      height: BADGE_SIZE,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      fontSize: font.sm,
      fontWeight: fontWeight.bold,
    },
  });
}
