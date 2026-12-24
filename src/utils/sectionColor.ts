import type { Category, SectionColor } from '../types';

/** Pinned's own heading. */
export const PINNED_COLOR: SectionColor = 'gold';

/**
 * The colors a section's heading can take, in the order the app hands them out.
 * Neighbors in this list, and its two ends, are the ones that read furthest
 * apart, since categories that follow each other get colors that do.
 */
export const SECTION_COLORS: readonly SectionColor[] = ['blue', 'coral', 'green', 'rose', 'teal', 'purple', 'gold'];

const PROJECT_COLORS = SECTION_COLORS.filter(color => color !== PINNED_COLOR);

export const SECTION_COLOR_LABELS: Record<SectionColor, string> = {
  blue: 'Blue', coral: 'Coral', green: 'Green', rose: 'Rose', teal: 'Teal', purple: 'Purple', gold: 'Gold',
};

export function isSectionColor(value: unknown): value is SectionColor {
  return typeof value === 'string' && (SECTION_COLORS as readonly string[]).includes(value);
}

/**
 * The color a category's heading is drawn in: the one picked for it, or, until
 * one is, the one for its place in the category order.
 *
 * Reordering would move that place, so `reorderCategories` writes each category's
 * color down first: a color somebody has learned to look for never changes because
 * a different category moved.
 */
export function categoryColorOf(category: Pick<Category, 'color' | 'sortOrder'>): SectionColor {
  if (isSectionColor(category.color)) return category.color;
  const place = Math.max(0, Math.round(category.sortOrder) - 1);
  return SECTION_COLORS[place % SECTION_COLORS.length];
}

/** `categoryColorOf` by name; null for a name with no category behind it, which is drawn gray. */
export function categoryColorByName(name: string, categories: readonly Category[]): SectionColor | null {
  const category = categories.find(c => c.name === name);
  return category ? categoryColorOf(category) : null;
}

/**
 * A project's color where it heads a section on Today. Worked out from its id, so
 * it is the same on every device and never changes. Never gold: projects come
 * straight after Pinned, which is.
 */
export function projectColorOf(projectId: string): SectionColor {
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  return PROJECT_COLORS[hash % PROJECT_COLORS.length];
}
