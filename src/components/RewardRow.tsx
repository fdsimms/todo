import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, radius, spacing, type Colors } from '../theme';
import { useSettingsStore } from '../store/useSettingsStore';
import type { Reward } from '../types';
import { formatPrice } from '../utils/groceryPrice';
import { formatCoins, priceWithTax } from '../utils/rewards';
import { CoinIcon } from './CoinIcon';
import { InlineAction } from './InlineAction';

/**
 * The picture on a reward: its emoji, or a gift icon on a tinted tile when it
 * has none. The emoji is sized as an icon, which is what a literal size is for.
 */
export function RewardGlyph({ reward, size }: { reward: Pick<Reward, 'glyph'>; size: number }) {
  const colors = useColors();
  if (reward.glyph) {
    return <Text style={{ fontSize: size, lineHeight: Math.round(size * 1.25) }} accessible={false}>{reward.glyph}</Text>;
  }
  return (
    <View style={[glyphStyles.fallback, { width: size + spacing.sm, height: size + spacing.sm, backgroundColor: colors.accentSubtle }]}>
      <Ionicons name="gift-outline" size={Math.round(size * 0.6)} color={colors.accent} />
    </View>
  );
}

const glyphStyles = StyleSheet.create({
  fallback: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});

/** The glyph's size on an offer row and on the food prompt. */
export const OFFER_GLYPH_SIZE = 26;

/**
 * One reward offered for claiming away from the Rewards screen: on Today's
 * Treat yourself card and in the coin pill's list. The glyph, the name (which
 * wraps rather than giving way to the button), its dollar price and its coins
 * each on their own line, and a Claim pill. A resting one shows when it's
 * back in place of the pill, dimmed.
 */
export function RewardOfferRow({ reward, title, onClaim, restingLine }: {
  reward: Reward;
  title: string;
  onClaim: () => void;
  /** "Available again tomorrow" for a reward waiting out its limit; it has no Claim then. */
  restingLine?: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const taxPercent = useSettingsStore(s => s.rewardSalesTaxPercent);
  const currencySymbol = useSettingsStore(s => s.currencySymbol);
  const price = reward.priceMinor !== null ? formatPrice(priceWithTax(reward.priceMinor, reward.taxable, taxPercent), currencySymbol) : null;
  return (
    <View style={[styles.row, restingLine ? styles.resting : null]}>
      <View style={styles.glyphTile}>
        <RewardGlyph reward={reward} size={OFFER_GLYPH_SIZE} />
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>{title}</Text>
        {restingLine ? (
          <Text style={styles.line}>{restingLine}</Text>
        ) : (
          <>
            {price && <Text style={styles.line}>{price}</Text>}
            <View style={styles.costRow}>
              <CoinIcon size={iconSize.sm} color={colors.done} filled />
              <Text style={styles.line}>{formatCoins(reward.cost)}</Text>
            </View>
          </>
        )}
      </View>
      {!restingLine && (
        <InlineAction
          label="Claim"
          icon="gift-outline"
          onPress={onClaim}
          accessibilityLabel={`Claim ${title} for ${formatCoins(reward.cost)}`}
        />
      )}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.smd, paddingVertical: spacing.xsm },
  resting: { opacity: 0.5 },
  glyphTile: {
    width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.bgTertiary,
    alignItems: 'center', justifyContent: 'center',
  },
  body: { flex: 1, gap: spacing.xxs },
  title: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  costRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  line: { color: colors.textSecondary, fontSize: font.md },
});
