import { useFocusedRouteStore } from '../store/useFocusedRouteStore';
import { currentTabName } from '../navigation/navigationRef';

/**
 * The tab on show, for something drawn beside the navigator that lights its own current item (the
 * sidebar, its rail, the open drawer). Subscribes to the focused route, which `AppNavigator` writes
 * on every navigation state change, so the caller re-renders after each one and reads the tab from
 * the state it just landed on.
 *
 * Reading `currentTabName()` while rendering, keyed to a prop, is not enough: the prop (`activeTab`)
 * is set before the navigation it announces, and again, to the same value, after it. The first
 * render reads the old tab and the second never happens, so the highlight stayed one screen behind.
 *
 * `fallback` is the navigator's own `activeTab`, for before the container is ready. Pass `live` false
 * for a menu that is out of sight (the closed drawer), which then reads nothing and re-renders on
 * nothing.
 */
export function useCurrentTab(fallback: string, live = true): string {
  useFocusedRouteStore(s => (live ? s.route : null));
  return live ? currentTabName() ?? fallback : fallback;
}
