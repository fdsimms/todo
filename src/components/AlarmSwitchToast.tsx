import React, { useEffect, useRef } from 'react';
import { BannerBar } from './BannerBar';
import { useBesideFab } from './Fab';
import { InlineAction } from './InlineAction';
import { useAlarmStore } from '../store/useAlarmStore';
import { useAlarmSwitchToastStore } from '../store/useAlarmSwitchToastStore';
import { haptics } from '../utils/haptics';
import { useLingering } from '../hooks/useLingering';

// Long enough to read when the alarm rings and reach for Undo.
const VISIBLE_MS = 5000;

/**
 * "Alarm rings in 7 hr 26 min" (or "Alarm off") with an Undo, after an alarm's
 * switch is tapped. Mounted once at the navigator root so it survives leaving
 * the Alarms screen.
 */
export function AlarmSwitchToast() {
  // Beside the add button rather than above it, so the button stays in view while it's up.
  const { bottom, edges } = useBesideFab();
  const live = useAlarmSwitchToastStore(s => s.current);
  const clear = useAlarmSwitchToastStore(s => s.clear);
  const { value: shown, leaving, onLeft } = useLingering(live);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!live) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(clear, VISIBLE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [live, clear]);

  if (!shown) return null;

  const undo = () => {
    haptics.tap();
    clear();
    useAlarmStore.getState().restoreAfterSwitch(shown.before, shown.after);
  };

  return (
    <BannerBar
      bottom={bottom}
      edges={edges}
      label={shown.message}
      liveRegion
      onDismiss={clear}
      leaving={leaving}
      onLeft={onLeft}
      actions={<InlineAction label="Undo" onPress={undo} accessibilityLabel="Undo switching the alarm" />}
    />
  );
}
