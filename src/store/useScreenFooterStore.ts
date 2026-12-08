import { create } from 'zustand';

/**
 * The height of a footer a screen lays out above the bottom edge (the recipe page's Cook, Plan and
 * Add to list buttons). The app-wide floating bars sit in the navigator at a fixed offset above the
 * tab bar, which lands on top of such a footer, so they lift by this much. Zero when none is shown.
 */
interface ScreenFooterState {
  height: number;
  report: (height: number) => void;
}

export const useScreenFooterStore = create<ScreenFooterState>(set => ({
  height: 0,
  report: height => set(s => (s.height === height ? s : { height })),
}));
