import type { Category, ProjectCategory, RecipeMealType, SectionColor, TemplateCategory } from '../types';
import { DEFAULT_AISLES, OTHER_AISLE } from './groceryAisles';

/** Pinned's own heading. */
export const PINNED_COLOR: SectionColor = 'gold';

/**
 * The colors a section's heading can take, in the order the app hands them out.
 * Neighbors in this list, and its two ends, are the ones that read furthest
 * apart, since categories that follow each other get colors that do.
 */
export const SECTION_COLORS: readonly SectionColor[] = ['blue', 'coral', 'green', 'rose', 'teal', 'purple', 'gold'];

/** For what sits near a section that is gold. */
const NOT_GOLD = SECTION_COLORS.filter(color => color !== PINNED_COLOR);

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

/**
 * `categoryColorOf` for a project category, by the same two rules. Apart because an
 * older reorder numbered these from 0, so the first two would share a color if 0 and
 * 1 were both the first place.
 */
export function projectCategoryColorOf(category: Pick<ProjectCategory, 'color' | 'sortOrder'>): SectionColor {
  if (isSectionColor(category.color)) return category.color;
  const count = SECTION_COLORS.length;
  return SECTION_COLORS[(((Math.round(category.sortOrder) - 1) % count) + count) % count];
}

/** `categoryColorOf` for a template category. Those are never reordered, so its place, and its color, can't change. */
export function templateCategoryColorOf(category: Pick<TemplateCategory, 'sortOrder'>): SectionColor {
  return categoryColorOf({ sortOrder: category.sortOrder });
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
  return colorFromKey(projectId, NOT_GOLD);
}

/**
 * A routine group's color on Workouts, worked out from its name, which is all a group
 * is (`routineGroups.ts`). By the name's own matching rule, so "Push" and "push " are one.
 * Never gold, which is this week's.
 */
export function routineGroupColorOf(name: string): SectionColor {
  return colorFromKey(name.trim().toLowerCase(), NOT_GOLD);
}

/**
 * The color of a group with none of its own to store (a store's or a recipe's
 * section on Groceries), worked out from its id so it never changes.
 */
export function colorFromKey(key: string, colors: readonly SectionColor[] = SECTION_COLORS): SectionColor {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return colors[hash % colors.length];
}

type BuiltInAisle = Exclude<(typeof DEFAULT_AISLES)[number], typeof OTHER_AISLE>;

// By what the aisle holds, and never the same as the aisle before it in the
// app's own order.
const AISLE_COLORS: Record<BuiltInAisle, SectionColor> = {
  Produce: 'green',
  Bakery: 'gold',
  Deli: 'rose',
  'Meat & Seafood': 'coral',
  'Dairy & Eggs': 'blue',
  Frozen: 'teal',
  Pantry: 'purple',
  'Canned & Jarred': 'coral',
  Snacks: 'gold',
  Beverages: 'teal',
  Breakfast: 'rose',
  'Baking & Spices': 'green',
  Household: 'blue',
  'Personal Care': 'purple',
};

/**
 * An aisle's color: chosen for the ones the app comes with, worked out from the
 * name for one somebody added or renamed. Null for Other, which is where an item
 * waits to be sorted rather than an aisle, so it is drawn gray.
 */
export function aisleColorOf(aisle: string): SectionColor | null {
  if (aisle === OTHER_AISLE) return null;
  const builtIn = Object.prototype.hasOwnProperty.call(AISLE_COLORS, aisle);
  return builtIn ? AISLE_COLORS[aisle as BuiltInAisle] : colorFromKey(aisle);
}

// Eight types and seven colors, so two have to share: the first and the last in
// the list, which nearly always have other sections between them.
const MEAL_TYPE_COLORS: Record<RecipeMealType, SectionColor> = {
  breakfast: 'coral',
  lunch: 'green',
  dinner: 'blue',
  side: 'teal',
  condiment: 'purple',
  snack: 'gold',
  dessert: 'rose',
  beverage: 'coral',
};

/** A kind of meal's color on Recipes and Food log. Null for one with no meal type, which is drawn gray. */
export function mealTypeColorOf(mealType: RecipeMealType | null | undefined): SectionColor | null {
  return mealType ? MEAL_TYPE_COLORS[mealType] : null;
}
