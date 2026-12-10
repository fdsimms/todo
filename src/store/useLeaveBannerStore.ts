import { create } from 'zustand';

/**
 * Which leave-by banners the person has closed (`leaveBannerKey`: the task and
 * its leave-by time). Session-only on purpose: the banner is a nudge for the
 * next half hour, and a relaunch inside it showing again is harmless.
 */
interface LeaveBannerState {
  dismissed: string[];
  dismiss: (key: string) => void;
}

export const useLeaveBannerStore = create<LeaveBannerState>(set => ({
  dismissed: [],
  dismiss: key => set(s => (s.dismissed.includes(key) ? s : { dismissed: [...s.dismissed, key] })),
}));
