import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View, Alert } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import { ScreenHeader, type ScreenHeaderAction } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { SearchField } from '../components/SearchField';
import { EmptyState } from '../components/EmptyState';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading, type SectionTone } from '../components/SectionHeading';
import { TIP_ROW_TEXT_INSET, TipRow } from '../components/TipRow';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useSettingsStore } from '../store/useSettingsStore';
import { PageColors, useColors } from '../theme/ThemeContext';
import { sectionCard, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { MIDDLE_ROW, cardEdgesByKey } from '../utils/sectionCards';
import { TIPS, TIP_AREAS, filterTips, suggestedTips, tipsFor, type Tip } from '../utils/tips';
import { useTipSignals } from '../hooks/useTipSignals';
import { useFilterField } from '../hooks/useFilterField';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { BUTTON_LABEL } from '../copy/shared';

/**
 * Everything the app can do, in one list.
 *
 * The other half of the tip system, and the half that makes dismissing one
 * safe: `TipHost` shows a tip once, and a ✕ on a banner would otherwise be the
 * last time that sentence existed anywhere. Here every tip is on file whether
 * it ever surfaced, whether it was dismissed, and whether its `when` has ever
 * been true — which also makes this the app's answer to "what can this thing
 * even do", a question nothing in here could previously answer.
 *
 * Unread tips are marked with a dot and sort to nothing in particular: the order is the
 * one in `TIPS`, grouped by area, because a list that reorders itself as you
 * read it is one you can't come back to. Same call `filterEditorRows` makes
 * about not ranking a form.
 */

type Row =
  | { type: 'header'; key: string; title: string; tone: SectionTone; unread: number }
  | { type: 'tip'; key: string; tip: Tip; seen: boolean };

export function TipsScreen() {
  const pullSearch = usePullToSearch();
  const colors = useColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Tips', 'Tip settings');
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const keyboardScroll = useKeyboardInsetScroll<FlatList>({ refreshing: pullSearch.pulling });
  const scrollTop = useListScrollToTop(keyboardScroll);

  const seenTips = useSettingsStore(useShallow(s => s.seenTips));
  const markAllTipsSeen = useSettingsStore(s => s.markAllTipsSeen);
  const simpleMode = useSettingsStore(s => s.simpleMode);
  const resetTips = useSettingsStore(s => s.resetTips);

  const searchFilter = useFilterField();
  const query = searchFilter.query;

  const seenSet = useMemo(() => new Set(seenTips), [seenTips]);
  // Every count on this page is over the same set the list draws, so "12 of 40
  // not read yet" can't name tips the page doesn't show.
  const visible = useMemo(() => tipsFor(simpleMode), [simpleMode]);
  const matches = useMemo(() => filterTips(query, visible), [query, visible]);
  const unreadCount = useMemo(
    () => visible.filter(tip => !seenSet.has(tip.id)).length,
    [visible, seenSet]
  );

  // Unread tips whose trigger holds and that have no banner of their own, at
  // the top while nothing is typed. They stay in their area below as well,
  // so the sections still list everything.
  const signals = useTipSignals();
  const suggested = useMemo(
    () => (query.trim() ? [] : suggestedTips(signals, seenTips, visible)),
    [query, signals, seenTips, visible],
  );

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (suggested.length > 0) {
      out.push({ type: 'header', key: 'header-suggested', title: 'Suggested for you', tone: 'gold', unread: 0 });
      for (const tip of suggested) out.push({ type: 'tip', key: `suggested-${tip.id}`, tip, seen: false });
    }
    for (const area of TIP_AREAS) {
      const tips = matches.filter(tip => tip.area === area.id);
      // A section with no match under the current query drops out entirely,
      // header included, so searching narrows the page rather than leaving a
      // column of empty headings behind.
      if (tips.length === 0) continue;
      out.push({
        type: 'header',
        key: `header-${area.id}`,
        title: area.title,
        tone: area.color ?? 'gray',
        unread: tips.filter(tip => !seenSet.has(tip.id)).length,
      });
      for (const tip of tips) {
        out.push({ type: 'tip', key: tip.id, tip, seen: seenSet.has(tip.id) });
      }
    }
    return out;
  }, [matches, seenSet, suggested]);

  const edges = useMemo(
    () => cardEdgesByKey(rows, row => row.key, row => (row.type === 'header' ? 'heading' : 'row')),
    [rows],
  );

  // Marks what's on screen, not what exists. A tip hidden by simplified mode
  // hasn't been read, so it stays unread and comes back with its feature.
  const handleMarkAllRead = useCallback(() => {
    haptics.tap();
    markAllTipsSeen(visible.map(tip => tip.id));
  }, [markAllTipsSeen, visible]);

  const handleReset = useCallback(() => {
    haptics.tap();
    Alert.alert(
      'Show all tips again',
      'Every tip becomes unread and shows again on its screen, one a day.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Show again', onPress: () => resetTips() },
      ]
    );
  }, [resetTips]);

  const actions = useMemo<ScreenHeaderAction[]>(() => {
    const list: ScreenHeaderAction[] = [];
    if (unreadCount > 0) {
      list.push({
        icon: 'checkmark-done-outline',
        onPress: handleMarkAllRead,
        accessibilityLabel: 'Mark every tip as read',
      });
    }
    if (unreadCount < TIPS.length) {
      list.push({
        icon: 'refresh-outline',
        onPress: handleReset,
        accessibilityLabel: 'Show all tips again',
      });
    }
    return list;
  }, [unreadCount, handleMarkAllRead, handleReset]);

  const renderRow = useCallback(({ item }: { item: Row }) => {
    if (item.type === 'header') {
      return (
        <SectionHeading title={item.title} tone={item.tone} count={item.unread > 0 ? `${item.unread} new` : undefined} />
      );
    }
    return (
      <SectionCardRow {...(edges.get(item.key) ?? MIDDLE_ROW)} lineInset={TIP_ROW_TEXT_INSET}>
        <TipRow tip={item.tip} seen={item.seen} />
      </SectionCardRow>
    );
  }, [edges]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Tips"
        subtitle={
          unreadCount > 0
            ? `${unreadCount} of ${TIPS.length} not read yet`
            : `All ${TIPS.length} read`
        }
        actions={withScreenSettings(actions, screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />

      <PageColors>
      <SearchField
        field={searchFilter}
        placeholder="Search tips"
        style={styles.search}
        accessibilityLabel="Search tips"
      />

      {rows.length === 0 ? (
        <EmptyState
          icon="bulb-outline"
          title="Nothing matches"
          subtitle={`No tip mentions “${query}”. Try one word instead of two.`}
          bottomOffset={tabBarHeight}
        />
      ) : (
        <FlatList
          ref={scrollTop.ref}
          refreshControl={pullSearch.refreshControl}
          data={rows}
          keyExtractor={row => row.key}
          renderItem={renderRow}
          contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + spacing.xl, scrollTop.clearance) }}
          showsVerticalScrollIndicator={false}
          {...keyboardScroll.props}
          {...scrollTop.listProps}
        />
      )}
      </PageColors>
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  search: { marginHorizontal: sectionCard.inset, marginTop: spacing.sm },
});
