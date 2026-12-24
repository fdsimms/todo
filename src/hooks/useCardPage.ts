import { useEffect } from 'react';
import { useRoute } from '@react-navigation/native';
import { useCardPageStore } from '../store/useCardPageStore';

/**
 * Says whether this screen is on `colors.page` in the view it's showing, so the sides
 * of a wide window match it. Only for a screen that is a card page in some of its
 * views; `CARD_PAGE_ROUTES` lists the ones that always are.
 */
export function useCardPage(isCardPage: boolean): void {
  const route = useRoute().name;
  useEffect(() => {
    useCardPageStore.getState().report(route, isCardPage);
    return () => useCardPageStore.getState().report(route, false);
  }, [route, isCardPage]);
}
