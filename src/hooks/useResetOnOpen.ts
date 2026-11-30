import { useState } from 'react';

/**
 * Runs `reset` on a sheet's opening edge, during the render that opens it.
 *
 * ## Why not an effect
 *
 * The obvious shape, `useEffect(() => { if (visible) { setA(...); setB(...) } },
 * [visible])`, renders the whole sheet once with whatever the last visit left
 * behind, commits it, and then renders it all again with the reset values. Both
 * renders land in the same JS batch, so whatever the open is waiting on (the
 * Modal's presentation, an entrance animation sent to the UI thread once JS is
 * free) waits for both. Taken during render instead, React throws the first
 * pass away before it reaches the children, and the sheet opens in one render.
 * The reschedule picker on a task row (`WhenPicker`) is where this showed.
 *
 * `reset` may only set this component's own state. Anything else (a ref, an
 * `Animated.Value`, an imperative call on a native view such as
 * `useFilterField`'s `clear`) is a side effect and stays in an effect, after
 * the commit.
 *
 * `key` resets an open sheet again when it changes, for a sheet whose subject
 * can be swapped while it stays up (`WorkoutImportSheet`, handed another file).
 * Compared with `Object.is`, so pass a primitive or a stable reference.
 *
 * Starts closed, so a sheet mounted already open (`useSheetMount` mounts one in
 * the render that opens it) resets on its first render too.
 *
 * ```tsx
 * useResetOnOpen(visible, () => {
 *   setDraft(initial);
 *   setError(null);
 * });
 * ```
 */
export function useResetOnOpen(open: boolean, reset: () => void, key?: unknown): void {
  const [seen, setSeen] = useState<{ open: boolean; key: unknown }>({ open: false, key: undefined });
  if (seen.open !== open || (open && !Object.is(seen.key, key))) {
    setSeen({ open, key });
    if (open) reset();
  }
}
