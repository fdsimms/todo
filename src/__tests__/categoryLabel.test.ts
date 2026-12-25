import { categoryIconByName, categoryLabel } from '../utils/categoryLabel';
import type { Category } from '../types';

const cat = (name: string, emoji?: string): Category =>
  ({ id: name, name, emoji, sortOrder: 1 } as Category);

const categories = [cat('Work', '💼'), cat('Errands')];

describe('categoryLabel', () => {
  it('prefixes the name with the category emoji', () => {
    expect(categoryLabel('Work', categories)).toBe('💼 Work');
  });

  it('leaves a category with no emoji as its bare name', () => {
    expect(categoryLabel('Errands', categories)).toBe('Errands');
  });

  // A task can name a category that has since been deleted or renamed, and the
  // name it carries is still what should be shown.
  it('shows a name that matches no known category', () => {
    expect(categoryLabel('Gone', categories)).toBe('Gone');
  });

  it('has nothing to say about a task with no category', () => {
    expect(categoryLabel(null, categories)).toBe('');
    expect(categoryLabel(undefined, categories)).toBe('');
    expect(categoryLabel('', categories)).toBe('');
  });

  it('works with no categories loaded', () => {
    expect(categoryLabel('Work', [])).toBe('Work');
  });

  it('is the bare name for a category marked with an icon, which a string can\'t hold', () => {
    expect(categoryLabel('Home', [{ ...cat('Home'), icon: 'home' }])).toBe('Home');
  });
});

describe('categoryIconByName', () => {
  it('finds the icon, and is null for an emoji, for neither and for no such category', () => {
    const all = [...categories, { ...cat('Home'), icon: 'home' as const }];
    expect(categoryIconByName('Home', all)).toBe('home');
    expect(categoryIconByName('Work', all)).toBeNull();
    expect(categoryIconByName('Errands', all)).toBeNull();
    expect(categoryIconByName('Gone', all)).toBeNull();
  });
});
