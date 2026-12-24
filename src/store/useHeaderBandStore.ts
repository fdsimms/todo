import { create } from 'zustand';

interface HeaderBandState {
  /** Each screen's header fields and how tall they are, by route then by field. */
  fields: Record<string, Record<string, number>>;
  /** A field measured itself, or went away (null). */
  report: (route: string, field: string, height: number | null) => void;
}

/**
 * How tall the color field at the top of each screen is.
 *
 * On a wide window a page is a centered column with room either side of it, and
 * the field has to run the width of the window or it reads as a box floating at
 * the top. The column can't draw past its own edge (the navigators clip to it),
 * so `AppFrame` draws the rest beside it, and this is how it knows how far down.
 */
export const useHeaderBandStore = create<HeaderBandState>()(set => ({
  fields: {},
  report: (route, field, height) => set(state => {
    const own = state.fields[route] ?? {};
    if ((own[field] ?? null) === height) return state;
    const next = { ...own };
    if (height === null) delete next[field];
    else next[field] = height;
    return { fields: { ...state.fields, [route]: next } };
  }),
}));

/** The whole field on one screen: the title and, where there are any, the tabs under it. 0 for a screen with none. */
export function headerBandHeight(fields: HeaderBandState['fields'], route: string | null): number {
  return route === null ? 0 : Object.values(fields[route] ?? {}).reduce((sum, h) => sum + h, 0);
}
