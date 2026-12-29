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
import { useHeaderInset } from '../hooks/useHeaderInset';
import { TabLabel, TabLine, TabLineAtRest, useTabHighlight } from './SlidingTab';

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

/** Each side of a tab's label, and in a row of five or more. */
const TAB_PADDING = 14;
const TAB_PADDING_TIGHT = 9;

/**
 * The tabs at the bottom of a header: the views of one screen (Today's lenses) or
 * the screens of one hub (`HubPills`). The chosen one is bold with a gold line
 * under it, and the first one's label starts where the title does.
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
  const padding = tight ? TAB_PADDING_TIGHT : TAB_PADDING;
  const inset = useHeaderInset();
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
        contentContainerStyle={[styles.row, { paddingHorizontal: inset - padding }]}
        accessibilityRole="tablist"
      >
        <TabLine highlight={highlight} color={page.headerMark} inset={padding} />
        {tabs.map(tab => {
          const isActive = tab.key === active;
          const count = tab.count ?? 0;
          const said = count > 0 && tab.countLabel ? tab.countLabel : tab.dotLabel;
          return (
            <HoverTouchable
              key={tab.key}
              ref={isActive ? reveal.activePillRef : undefined}
              onLayout={e => {
                highlight.onTabLayout(tab.key)(e);
                reveal.onPillLayout(tab.key)(e);
              }}
              style={[styles.tab, tight && styles.tabTight]}
              onPress={() => onSelect(tab.key)}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={said ? `${tab.label}, ${said}` : tab.label}
            >
              {isActive && !highlight.ready && <TabLineAtRest color={page.headerMark} inset={padding} />}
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
                      : [styles.count, tight && styles.labelTight]}
                    maxFontSizeMultiplier={textScale.badge}
                  />
                </View>
              )}
              {!!tab.dotLabel && <View style={[styles.dot, { backgroundColor: on.accent }]} />}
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
    row: { flexDirection: 'row', alignItems: 'flex-end' },
    tab: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.xsm,
      paddingHorizontal: TAB_PADDING, paddingTop: 11, paddingBottom: spacing.smd,
      minHeight: interaction.minTouchTarget,
    },
    tabTight: { paddingHorizontal: TAB_PADDING_TIGHT, gap: spacing.xs },
    label: { color: on.text, fontSize: font.md, lineHeight: 20, fontWeight: fontWeight.semibold, letterSpacing: -0.15 },
    labelTight: { fontSize: font.smd },
    labelActive: { fontWeight: fontWeight.bold },
    count: { color: on.textSecondary, fontSize: font.md, lineHeight: 20, fontWeight: fontWeight.medium, fontVariant: ['tabular-nums'] },
    warning: {
      minWidth: 18, minHeight: 18, borderRadius: radius.full, paddingHorizontal: spacing.xs,
      alignItems: 'center', justifyContent: 'center',
    },
    dot: { width: 8, height: 8, borderRadius: radius.full },
    warningText: { fontSize: font.xs, fontWeight: fontWeight.bold },
  });
};
