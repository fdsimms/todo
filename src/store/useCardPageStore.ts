import { create } from 'zustand';

interface CardPageState {
  /** The routes showing a card page right now that aren't always one. */
  routes: ReadonlySet<string>;
  report: (route: string, isCardPage: boolean) => void;
}

/**
 * The screens that are a page of cards in only one of their views, while that view is
 * on show. One that always is belongs in `CARD_PAGE_ROUTES` instead. Reported through
 * `useCardPage`, and read by `AppFrame` for the color of the window's sides.
 */
export const useCardPageStore = create<CardPageState>()(set => ({
  routes: new Set<string>(),
  report: (route, isCardPage) => set(state => {
    if (state.routes.has(route) === isCardPage) return state;
    const routes = new Set(state.routes);
    if (isCardPage) routes.add(route);
    else routes.delete(route);
    return { routes };
  }),
}));
