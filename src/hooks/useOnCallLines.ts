import { useMemo } from 'react';
import { useSettingsStore } from '../store/useSettingsStore';
import { useOnCallStore } from '../store/useOnCallStore';
import { onCallStripLines } from '../utils/onCall';

/**
 * The lines Today says about being on call, one per stretch: empty on a day
 * that isn't on call. Shared by the card that draws them (`OnCallStrip`) and
 * the glance strip's chip, so the chip can't claim a shift the card doesn't.
 *
 * `refreshKey` is read through the dependency list: it is the clock (Today's
 * minute tick), which no subscription can see, so a shift that starts or ends
 * while the screen is open is drawn as it happens.
 */
export function useOnCallLines(refreshKey?: unknown): string[] {
  const spans = useOnCallStore(s => s.spans);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  return useMemo(
    () => onCallStripLines(spans, new Date(), dayResetTime, use24Hour),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spans, dayResetTime, use24Hour, refreshKey],
  );
}
