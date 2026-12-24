import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, interaction, textScale, textOnFill, headerColors, type Colors } from '../theme';
import { AnimatedNumber } from './AnimatedNumber';
import { usePillRowReveal } from '../hooks/usePillRowReveal';
import { useScrollEdgeFade } from '../hooks/useScrollEdgeFade';
import { ScrollEdgeFade } from './ScrollEdgeFade';
import { HoverTouchable } from './HoverTouchable';
import { HeaderField } from './HeaderField';
import { TabLabel, TabShape, TAB_FLARE, TAB_RADIUS, useTabHighlight } from './SlidingTab';

export interface HeaderTab<K extends string = string> {
  key: K;
  label: string;
  /** How many are waiting there. Drawn as a plain number after the label; 0 draws nothing. */
  count?: number;
  /** What the count counts, for a screen reader: "9 to file". */
  countLabel?: string;
  /** For a count that is a warning: draws it on this fill rather than as a plain number. */
  countFill?: string;
  /** Draws a dot after the label, for something going on there, and says this after the label to a screen reader: "one is running". */
  dotLabel?: string;
}

interface Props<K extends string> {
  tabs: readonly HeaderTab<K>[];
  active: K;
  onSelect: (key: K) => void;
}

/**
 * The folder tabs at the bottom of a header: the views of one screen (Today's
 * lenses) or the screens of one hub (`HubPills`). The chosen one is cut out of
 * the color field in the page's own color, so the list under it reads as its
 * contents.
 *
 * Goes straight after the `ScreenHeader` with nothing between, since it is the
 * bottom of the same field. Five tabs or more are set a little tighter, which is
 * what lets a hub's whole set show on a phone; past that the row scrolls, keeps
 * the chosen tab in view and fades at whichever end has more.
 */
export function HeaderTabs<K extends string>({ tabs, active, onSelect }: Props<K>) {
  const page = useColors();
  const styles = useMemo(() => makeStyles(page), [page]);
  const on = headerColors(page);
  const highlight = useTabHighlight(active);
  const reveal = usePillRowReveal(active);
  const fade = useScrollEdgeFade({ axis: 'horizontal' });
  const tight = tabs.length > 4;
  return (
    <HeaderField>
      <ScrollView
        {...reveal.scrollProps}
        {...fade.scrollProps}
        // Both hooks want the viewport and the content size, so each is called.
        onLayout={e => { reveal.scrollProps.onLayout(e); fade.scrollProps.onLayout(e); }}
        onContentSizeChange={(w, h) => { reveal.scrollProps.onContentSizeChange(w); fade.scrollProps.onContentSizeChange(w, h); }}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.row}
        accessibilityRole="tablist"
      >
        <TabShape highlight={highlight} color={page.bg} />
        {tabs.map(tab => {
          const isActive = tab.key === active;
          const count = tab.count ?? 0;
          const said = count > 0 && tab.countLabel ? tab.countLabel : tab.dotLabel;
          return (
            <HoverTouchable
              key={tab.key}
              onLayout={e => {
                highlight.onTabLayout(tab.key)(e);
                reveal.onPillLayout(tab.key)(e);
              }}
              style={[styles.tab, tight && styles.tabTight, isActive && !highlight.ready && styles.tabUnplaced]}
              onPress={() => onSelect(tab.key)}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={said ? `${tab.label}, ${said}` : tab.label}
            >
              <TabLabel
                highlight={highlight}
                tabKey={tab.key}
                active={isActive}
                style={[styles.label, tight && styles.labelTight]}
                activeStyle={styles.labelActive}
              >
                {tab.label}
              </TabLabel>
              {count > 0 && (
                <View style={tab.countFill ? [styles.warning, { backgroundColor: tab.countFill }] : undefined}>
                  <AnimatedNumber
                    text={String(count)}
                    value={count}
                    style={tab.countFill
                      ? [styles.warningText, { color: textOnFill(tab.countFill, page) }]
                      : [styles.count, tight && styles.labelTight, isActive && styles.countActive]}
                    maxFontSizeMultiplier={textScale.badge}
                  />
                </View>
              )}
              {!!tab.dotLabel && <View style={[styles.dot, { backgroundColor: isActive ? page.accent : on.accent }]} />}
            </HoverTouchable>
          );
        })}
      </ScrollView>
      <ScrollEdgeFade edge="left" opacity={fade.leadingOpacity} color={page.header} />
      <ScrollEdgeFade edge="right" opacity={fade.trailingOpacity} color={page.header} />
    </HeaderField>
  );
}

const makeStyles = (page: Colors) => {
  const on = headerColors(page);
  return StyleSheet.create({
    // A ScrollView grows to fill its parent unless it's told not to.
    scroll: { flexGrow: 0, flexShrink: 0 },
    // Starts where the first tab's flare meets the screen's edge.
    row: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: TAB_FLARE },
    tab: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.xsm,
      paddingHorizontal: TAB_RADIUS, paddingTop: 11, paddingBottom: spacing.smd,
      minHeight: interaction.minTouchTarget,
    },
    tabTight: { paddingHorizontal: 9, gap: spacing.xs },
    tabUnplaced: { backgroundColor: page.bg, borderTopLeftRadius: TAB_RADIUS, borderTopRightRadius: TAB_RADIUS },
    label: { color: on.text, fontSize: font.md, lineHeight: 20, fontWeight: fontWeight.semibold, letterSpacing: -0.15 },
    labelTight: { fontSize: font.smd },
    labelActive: { color: page.text, fontWeight: fontWeight.bold },
    count: { color: on.textSecondary, fontSize: font.md, lineHeight: 20, fontWeight: fontWeight.medium, fontVariant: ['tabular-nums'] },
    countActive: { color: page.textSecondary },
    warning: {
      minWidth: 18, minHeight: 18, borderRadius: radius.full, paddingHorizontal: spacing.xs,
      alignItems: 'center', justifyContent: 'center',
    },
    dot: { width: 8, height: 8, borderRadius: radius.full },
    warningText: { fontSize: font.xs, fontWeight: fontWeight.bold },
  });
};
