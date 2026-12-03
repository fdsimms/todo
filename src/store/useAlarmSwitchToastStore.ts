import { create } from 'zustand';
import type { Alarm } from '../types';

/** An alarm a person just switched, for `AlarmSwitchToast`. */
export interface AlarmSwitch {
  /** The alarm as it was before the switch, which Undo puts back. */
  before: Alarm;
  /** The alarm as the switch wrote it; Undo only applies while it is still this. */
  after: Alarm;
  message: string;
  /** Distinguishes two switches in a row, so the toast restarts its timer. */
  key: number;
}

interface AlarmSwitchToastState {
  current: AlarmSwitch | null;
  announce: (before: Alarm, after: Alarm, message: string) => void;
  clear: () => void;
}

let counter = 0;

/** Only the switch on an alarm's row announces here, since it is the one tap that doesn't say when the alarm will ring. */
export const useAlarmSwitchToastStore = create<AlarmSwitchToastState>(set => ({
  current: null,
  announce: (before, after, message) => set({ current: { before, after, message, key: ++counter } }),
  clear: () => set({ current: null }),
}));
