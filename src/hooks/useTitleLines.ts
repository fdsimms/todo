import { useCallback, useReducer } from 'react';
import { useTextFace } from '../theme/AppFont';
import { noteTitleLines, titleLineKey, titleLinesOf } from '../utils/titleLines';

/**
 * The line counts a timeline draws its tails by (`titleLines.ts`), read and
 * filled in at the text size and font of the moment. `style` names the title
 * style, since the Day view's is a size larger than the narrower columns'.
 *
 * `note` re-renders only the component that called this, which is the one that
 * was missing the count.
 */
export function useTitleLines(style: string) {
  const face = `${style}:${useTextFace()}`;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const linesOf = useCallback(
    (title: string, width: number) => titleLinesOf(titleLineKey(face, width, title)),
    [face],
  );
  const note = useCallback((title: string, width: number, count: number) => {
    if (noteTitleLines(titleLineKey(face, width, title), count)) redraw();
  }, [face]);
  return { linesOf, note };
}
