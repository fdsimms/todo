import { useCallback, useRef, useState } from 'react';

/**
 * Whether something the user started is still running, for the control they
 * tapped to say so (`InlineAction` and `SheetHeaderButton` take it as `busy`).
 *
 * `run` does one thing at a time: a second tap while the first is still going
 * is ignored, checked on a ref because the tap can land before the render that
 * would have disabled the button. An error the work throws still clears it,
 * and still reaches the caller.
 */
export function useBusy(): { busy: boolean; run: (work: () => Promise<void>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
