import React, { useMemo } from 'react';
import { useNavigation } from '@react-navigation/native';
import { useColors } from '../theme/ThemeContext';
import { haptics } from '../utils/haptics';
import { listRemainingCount } from '../utils/groceryLists';
import { useGroceryStore } from '../store/useGroceryStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskGroupStore } from '../store/useTaskGroupStore';
import { useTemplateStore } from '../store/useTemplateStore';
import { usePersonStore } from '../store/usePersonStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useMoodStore } from '../store/useMoodStore';
import { NAV_HUBS, visibleHubMembers, type NavHubId } from '../utils/navHubs';
import { attentionLeftovers, freshnessOf } from '../utils/leftovers';
// The colour ladder lives with the card that established it — same import
// RecipePickerSheet makes, and for the reason given there.
import { freshnessFill } from './LeftoversCard';
import { HeaderTabs, type HeaderTab } from './HeaderTabs';

interface Props {
  hub: NavHubId;
  /** The route this screen is, so its own tab reads as selected. */
  active: string;
}

/**
 * The folder tabs under a hub screen's header (`HeaderTabs` draws them), and the
 * only way between the screens sharing one side-menu row.
 *
 * This was `GroceriesHubPills`, hard-coded to the four kitchen routes. Three
 * more hubs now exist (see `navHubs.ts`), and three more copies of this file
 * is exactly the drift `SheetHeaderButton` and `InlineAction` were created to
 * undo — so the tab set moved into data and the component kept only the
 * layout. What a caller says is which hub it belongs to and which route it is.
 *
 * These are sibling routes in the same navigator (not a stack push), and the
 * app runs with `enableScreens(false)`, so a blurred tab stays mounted rather
 * than unmounting: `navigate` between them is effectively instant.
 *
 * **The active tab is never filtered out.** Simplified mode can hide a hub
 * member, but hiding the one you are standing on would take away the row that
 * says where you are — and the mode can be flipped from Settings while a
 * screen sits behind it.
 *
 * **The selection doesn't slide**, unlike Today's lenses.
 * Each member screen draws its own row, so a slide had to be handed from the
 * row being left to the one arriving, and could only start once the arriving
 * screen was on screen and laid out. It began a frame or more late and ran
 * while that screen did its heaviest work, which read as a stutter. The
 * screen itself changes at once, and the tab changes with it.
 */
export function HubPills({ hub, active }: Props) {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const simpleMode = useSettingsStore(s => s.simpleMode);
  // Scalars, so each selector is referentially stable and the row doesn't
  // re-render every time a stack or template is edited.
  const stacks = useTaskGroupStore(s => s.groups.length);
  const templates = useTemplateStore(s => s.templates.length);
  const people = usePersonStore(s => s.people.length);
  const mood = useMoodStore(s => s.logs.length);
  const foodLog = useFoodLogStore(s => s.totalCount);

  // The list you're actually looking at, not every trolley you have going — a
  // tab reading 22 while the Airbnb list holds four is counting shopping this
  // tab won't show you. Off the entries, because a row can be in two trolleys
  // with a different tick in each: see GroceryListEntry.
  //
  // Both kitchen counts are computed inside the selector and short-circuit to
  // 0 for the other hubs. Subscribing is cheap; what would cost is a *changing*
  // value, and a constant 0 never re-renders an Organize or History screen.
  const groceryCount = useGroceryStore(s =>
    hub === 'kitchen' ? listRemainingCount(s.listEntries, s.activeListId) : 0);
  // The leftovers nudge, and the whole reason it's here rather than only on the
  // meal plan itself: a container going off tomorrow is worth knowing about
  // while you're standing in the shop about to buy more food. Counted rather
  // than derived through attentionLeftovers so this selector returns a number —
  // an array would be a new reference on every store change.
  const leftoverCount = useLeftoverStore(s =>
    hub === 'kitchen' ? attentionLeftovers(s.leftovers).length : 0);
  // Red for something already past its day, orange while there's still an
  // evening to use it — the ladder LeftoversCard sets out and gives its
  // reasoning for. This badge used to be red whatever it was counting, so a
  // container with a day left read orange on the card and red on the tab
  // directly above it (#1381). The count is `needsAttention`, which spans both
  // states, so the badge takes the colour of the worst one in it.
  const worstFreshness = useLeftoverStore(s =>
    attentionLeftovers(s.leftovers).some(l => freshnessOf(l) === 'over') ? 'over' : 'due');

  const members = useMemo(() => {
    const definition = NAV_HUBS.find(h => h.id === hub);
    if (!definition) return [];
    const shown = visibleHubMembers(definition, simpleMode, { stacks, templates, people, mood, foodLog });
    if (shown.some(m => m.route === active)) return shown;
    // Standing on a hidden member: put it back, in its own place.
    return definition.members.filter(m => m.route === active || shown.includes(m));
  }, [hub, active, simpleMode, stacks, templates, people, mood, foodLog]);

  if (members.length < 2) return null;

  // Two counts on one row counting different things, so each says what it counts
  // rather than reading out as a bare number. What there is to buy is a plain
  // number; food about to go off is a warning, so it keeps its color.
  const tabs = members.map((m): HeaderTab => {
    if (m.route === 'Groceries') {
      return { key: m.route, label: m.label, count: groceryCount, countLabel: `${groceryCount} to buy` };
    }
    if (m.route === 'MealPlan') {
      return {
        key: m.route,
        label: m.label,
        count: leftoverCount,
        countLabel: `${leftoverCount} to use up`,
        countFill: freshnessFill(worstFreshness, colors),
      };
    }
    return { key: m.route, label: m.label };
  });

  return (
    <HeaderTabs
      tabs={tabs}
      active={active}
      onSelect={route => {
        if (route === active) return;
        haptics.tap();
        navigation.navigate(route);
      }}
    />
  );
}
