import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SheetModal } from './SheetModal';
import { SafeBlurView } from './SafeBlurView';
import { SheetScrim } from './SheetScrim';
import { SheetHeaderButton } from './SheetHeaderButton';
import { ScrollEdgeFade } from './ScrollEdgeFade';
import { EmptyNote } from './EmptyNote';
import { CoinIcon } from './CoinIcon';
import { InlineAction } from './InlineAction';
import { RewardOfferRow } from './RewardRow';
import { useColors, useTheme } from '../theme/ThemeContext';
import { animation, border, font, fontWeight, iconSize, radius, sheetBottomInset, spacing, type Colors } from '../theme';
import { useRewardStore } from '../store/useRewardStore';
import { useTaskStore } from '../store/useTaskStore';
import { useRewardFunds } from '../hooks/useRewardFunds';
import { useScrollEdgeFade } from '../hooks/useScrollEdgeFade';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { BUTTON_LABEL } from '../copy/shared';
import type { Reward } from '../types';
import { claimRewardFromApp } from '../utils/claimRewardFromApp';
import { getCurrentDayStart } from '../utils/dateUtils';
import { overlayDock } from '../utils/frameWidth';
import { quickClaimRewards } from '../utils/rewardSurfacing';
import { describeClaimWait, formatCoins, rewardDisplay, rewardIsOpen } from '../utils/rewards';
import { taskById } from '../utils/taskRows';

/** Kept clear above the sheet so its title never slides under the status bar. */
const TOP_INSET = 72;

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Opens the Rewards screen, once the sheet has gone. */
  onOpenRewards: () => void;
}

/**
 * What Today's coin pill opens: every reward the coins pay for now, each with
 * Claim, then the ones waiting out their claim limit, dimmed with when they're
 * back. The Rewards screen is one tap further ("Open Rewards"), so the pill
 * still reaches everything it used to. Which rewards land in which half is
 * `quickClaimRewards` (src/utils/rewardSurfacing.ts); Claim is
 * `claimRewardFromApp`, the same claim the Rewards screen makes, run once the
 * sheet has gone so its savings question and undo land on Today.
 */
export function QuickClaimSheet({ visible, onClose, onOpenRewards }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const fade = useScrollEdgeFade();
  const { height: windowHeight } = useWindowDimensions();
  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;

  const rewards = useRewardStore(s => s.rewards);
  const entries = useRewardStore(s => s.entries);
  const balance = useRewardStore(s => s.balance());
  const tasks = useTaskStore(s => s.tasks);
  const { fundsFor } = useRewardFunds();

  const sourceOf = useCallback((r: Reward) => (r.taskId ? taskById(tasks, r.taskId) ?? null : null), [tasks]);
  const { ready, resting } = useMemo(
    () => quickClaimRewards(rewards, entries, getCurrentDayStart(), fundsFor, r => rewardIsOpen(r, entries, sourceOf(r))),
    [rewards, entries, fundsFor, sourceOf],
  );
  const titleOf = (r: Reward) => rewardDisplay(r, sourceOf(r)).title;

  useEffect(() => {
    if (!visible) return;
    sheet.show();
  }, [visible]);

  const dismiss = (after?: () => void) => {
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
      after?.();
    });
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) dismiss();
        else Animated.spring(translateY, { toValue: 0, ...animation.spring.smooth, useNativeDriver: true }).start();
      },
    })
  ).current;

  const rows = [
    ...ready.map(reward => ({ reward, restingLine: undefined as string | undefined })),
    ...resting.map(({ reward, waitDays }) => ({ reward, restingLine: describeClaimWait(waitDays) })),
  ];

  return (
    <SheetModal name="QuickClaimSheet" visible={visible} animationType="none" transparent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} />

      <Animated.View
        onLayout={sheet.onCardLayout}
        style={[styles.sheetOuter, { maxHeight: windowHeight - TOP_INSET }, { transform: [{ translateY }] }]}
      >
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <View style={styles.balanceRow}>
                <CoinIcon size={iconSize.md} color={colors.done} filled />
                <Text style={styles.heading} accessibilityRole="header">{formatCoins(balance)}</Text>
              </View>
              {ready.length > 0 && <Text style={styles.summary}>What you can have now</Text>}
            </View>
            <SheetHeaderButton label={BUTTON_LABEL.done} onPress={() => dismiss()} accessibilityLabel={BUTTON_LABEL.done} />
          </View>

          {rows.length === 0 ? (
            <View style={styles.emptyWrap}>
              <EmptyNote icon="gift-outline">
                {rewards.length === 0 ? 'No rewards yet. Add one on the Rewards screen.' : 'No reward you can claim right now.'}
              </EmptyNote>
            </View>
          ) : (
            <View style={styles.listWrap}>
              <ScrollView style={styles.list} contentContainerStyle={styles.listContent} bounces={false} showsVerticalScrollIndicator={false} {...fade.scrollProps}>
                {rows.map(({ reward, restingLine }, i) => (
                  <React.Fragment key={reward.id}>
                    {i > 0 && <View style={styles.sep} />}
                    <RewardOfferRow
                      reward={reward}
                      title={titleOf(reward)}
                      restingLine={restingLine}
                      onClaim={() => { const title = titleOf(reward); dismiss(() => claimRewardFromApp(reward, title)); }}
                    />
                  </React.Fragment>
                ))}
              </ScrollView>
              <ScrollEdgeFade edge="bottom" opacity={fade.bottomOpacity} color={colors.bgSecondary} style={styles.scrollFade} />
            </View>
          )}

          <View style={styles.footer}>
            <InlineAction label="Open Rewards" icon="gift-outline" variant="neutral" surface="card" onPress={() => dismiss(onOpenRewards)} />
          </View>
        </View>
      </Animated.View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: { alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.sm },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.bgQuaternary },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    flexShrink: 1,
    paddingBottom: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  headerText: { flexShrink: 1, gap: spacing.xs },
  balanceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
  heading: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  summary: { color: colors.textSecondary, fontSize: font.sm },
  listWrap: { flexShrink: 1 },
  list: { flexShrink: 1 },
  listContent: { paddingHorizontal: spacing.md },
  scrollFade: { bottom: 0 },
  sep: { height: border.hairline, backgroundColor: colors.separator, marginLeft: 44 + spacing.smd },
  emptyWrap: { paddingHorizontal: spacing.md },
  footer: { flexDirection: 'row', paddingHorizontal: spacing.md, paddingTop: spacing.smd, justifyContent: 'flex-end' },
});
