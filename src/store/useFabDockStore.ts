import { create } from 'zustand';

/**
 * Which tab routes have an add button drawn into the tab bar's end slot. The
 * button belongs to its screen and is drawn there, under the bar, so the bar
 * leaves the slot open over it (`AppTabBar`) and has to paint it itself on a
 * screen with none. By route rather than by focus: a page pushed over the tabs
 * blurs the screen, and the button must not vanish as that page slides in.
 */
interface FabDockState {
  routes: Record<string, number>;
  enter: (route: string) => void;
  leave: (route: string) => void;
}

export const useFabDockStore = create<FabDockState>(set => ({
  routes: {},
  enter: route => set(s => ({ routes: { ...s.routes, [route]: (s.routes[route] ?? 0) + 1 } })),
  leave: route => set(s => ({ routes: { ...s.routes, [route]: Math.max(0, (s.routes[route] ?? 0) - 1) } })),
}));
