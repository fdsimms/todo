import { sectionCard, spacing } from '../theme';
import { CARD_PAGE_ROUTES } from './columnCap';

/**
 * The side margin of what is in a screen's header: the title, the facts, the tabs'
 * labels. On a page of cards that is where the text on a card starts, and on any
 * other where a row does, so a screen has one left edge from its title down.
 *
 * It goes by the route alone, not by which view is on show: the Calendar is a card
 * page only in Schedule, and its tabs must not move under the finger that tapped one.
 */
export function headerInsetFor(route: string | null | undefined): number {
  return route != null && CARD_PAGE_ROUTES.has(route) ? sectionCard.textInset : spacing.md;
}
