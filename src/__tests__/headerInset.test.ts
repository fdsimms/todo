jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 0.5 } }));

import { headerInsetFor } from '../utils/headerInset';
import { CARD_PAGE_ROUTES } from '../utils/columnCap';
import { sectionCard, spacing } from '../theme';

describe('headerInsetFor', () => {
  it('starts where the text on a card does, on a page of cards', () => {
    for (const route of CARD_PAGE_ROUTES) expect(headerInsetFor(route)).toBe(sectionCard.textInset);
  });

  it('starts where a row does on any other page', () => {
    expect(headerInsetFor('Categories')).toBe(spacing.md);
    expect(headerInsetFor('Settings')).toBe(spacing.md);
    expect(headerInsetFor(null)).toBe(spacing.md);
    expect(headerInsetFor(undefined)).toBe(spacing.md);
  });

  // A card page in one of its views only: its tabs would move under the finger.
  it('keeps the Calendar in one place whatever view is on show', () => {
    expect(headerInsetFor('Calendar')).toBe(spacing.md);
  });
});
