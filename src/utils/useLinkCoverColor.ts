import { useEffect } from 'react';
import { setLinkCoverColor } from 'todo-link-cover';
import { useColors } from '../theme/ThemeContext';

/**
 * Tells the native link cover (`modules/todo-link-cover`) the current theme's
 * page color, so the cover that hides the old screen while a widget or Shortcut
 * link lands is the app's own background in Light, Dark and Black alike.
 */
export function useLinkCoverColor(): void {
  const { bg } = useColors();
  useEffect(() => {
    setLinkCoverColor(bg);
  }, [bg]);
}
