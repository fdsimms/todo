import {
  CATEGORY_ICONS, CATEGORY_ICON_GROUPS, categoryIconWord, categoryMarkLabel, isCategoryIcon, NO_MARK,
  searchCategoryIcons, suggestCategoryIcons,
} from '../utils/categoryIcons';
import { isBeatIconName } from '../utils/beatIcon';

describe('category icons', () => {
  it('are all icons the app has, each offered once', () => {
    expect(CATEGORY_ICONS.filter(e => !isBeatIconName(e.icon))).toEqual([]);
    expect(new Set(CATEGORY_ICONS.map(e => e.icon)).size).toBe(CATEGORY_ICONS.length);
    expect(CATEGORY_ICON_GROUPS.every(g => g.name && g.entries.length > 0)).toBe(true);
  });

  it('leaves out the app\'s controls', () => {
    for (const control of ['back', 'close', 'add', 'more', 'search']) expect(isCategoryIcon(control)).toBe(false);
    expect(isCategoryIcon('home')).toBe(true);
  });

  it('are found by a word', () => {
    expect(searchCategoryIcons('laundry').map(e => e.icon)).toContain('basket');
    expect(searchCategoryIcons('')).toEqual([]);
  });

  it('are suggested by a category\'s name', () => {
    expect(suggestCategoryIcons('Pets')[0].icon).toBe('paw');
    expect(suggestCategoryIcons('Pay bills').map(e => e.icon)).toContain('wallet');
    expect(suggestCategoryIcons('Misc.')[0].icon).toBe('clown');
    expect(suggestCategoryIcons('Statistics')[0].icon).toBe('stats');
    expect(suggestCategoryIcons('Zzz')).toEqual([]);
  });

  it('are read aloud by their first word', () => {
    expect(categoryIconWord('bloodPressure')).toBe('pressure');
    expect(categoryMarkLabel({ emoji: null, icon: 'paw' })).toBe('Icon, paw');
    expect(categoryMarkLabel({ emoji: '🐾', icon: null })).toBe('Emoji, 🐾');
    expect(categoryMarkLabel(NO_MARK)).toBe('Emoji or icon, none set');
  });
});
