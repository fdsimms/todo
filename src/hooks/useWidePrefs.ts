import { useMemo } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import type { WidePrefs } from '../utils/frameWidth';

/**
 * The person's wide-window layout (`WidePrefs`): the sidebar folded or not,
 * and the widths its edge and the panes' edges were dragged to. Every width
 * helper in `frameWidth.ts`, `twoPane.ts` and `columnCap.ts` takes this
 * object, so read it here rather than picking the fields one by one. The
 * object keeps its identity until one of the four changes.
 */
export function useWidePrefs(): WidePrefs {
  const sidebarCollapsed = useSettingsStore(s => s.sidebarCollapsed);
  const sidebarWidth = useSettingsStore(s => s.sidebarWidth);
  const listPaneWidth = useSettingsStore(s => s.listPaneWidth);
  const boardPaneWidth = useSettingsStore(s => s.boardPaneWidth);
  return useMemo(
    () => ({ sidebarCollapsed, sidebarWidth, listPaneWidth, boardPaneWidth }),
    [sidebarCollapsed, sidebarWidth, listPaneWidth, boardPaneWidth],
  );
}
