import { useEffect } from 'react';
import { useBulkBarPresenceStore } from '../store/useBulkBarPresenceStore';

/**
 * Says that something is standing just above the tab bar while `shown`, so the
 * app-wide floating bars (CookingBar) step aside and the tab bar grays out the
 * add button it draws itself.
 */
export function useReportBulkBar(shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    const { enter, leave } = useBulkBarPresenceStore.getState();
    enter();
    return leave;
  }, [shown]);
}
