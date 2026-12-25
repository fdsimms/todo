import type { Category } from '../types';
import type { BeatIconName } from './beatIcon';

/**
 * A category's name with its emoji in front, for text that has to be one string.
 * An icon can't go in a string, so a category marked with one is just its name
 * here; anything that can draw uses `CategoryName` instead.
 */
export function categoryLabel(name: string | null | undefined, categories: Category[]): string {
  if (!name) return '';
  const emoji = categories.find(c => c.name === name)?.emoji;
  return emoji ? `${emoji} ${name}` : name;
}

/** The icon a category is marked with, by name; null for one with an emoji, or with neither. */
export function categoryIconByName(name: string, categories: readonly Category[]): BeatIconName | null {
  return categories.find(c => c.name === name)?.icon ?? null;
}
