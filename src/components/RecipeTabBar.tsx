import React from 'react';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { HeaderTabs, type HeaderTab } from './HeaderTabs';

export type RecipeTab = 'ingredients' | 'steps' | 'timers' | 'details';

interface Props {
  value: RecipeTab;
  onChange: (tab: RecipeTab) => void;
  /** A timer is running or paused: a dot on its tab, so it shows from the other tabs. */
  timerActive: boolean;
}

/**
 * The recipe page's tabs: the page is four short pages instead of one long
 * scroll, because the ingredients are what most visits are for and the timers,
 * facts and method used to sit above them. Goes straight after the `DetailHeader`,
 * as `HeaderTabs` does.
 */
export function RecipeTabBar({ value, onChange, timerActive }: Props) {
  const tabs: HeaderTab<RecipeTab>[] = [
    { key: 'ingredients', label: 'Ingredients' },
    { key: 'steps', label: 'Steps' },
    { key: 'timers', label: 'Timers', dotLabel: timerActive ? 'one is running' : undefined },
    { key: 'details', label: 'Details' },
  ];
  return (
    <HeaderTabs
      tabs={tabs}
      active={value}
      onSelect={key => {
        if (key === value) return;
        haptics.tap();
        animateLayout();
        onChange(key);
      }}
    />
  );
}
