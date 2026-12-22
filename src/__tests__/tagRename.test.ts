import {
  removeTagFromTitleRules,
  removeTagFromGeneratedExtras,
  normalizeTagName,
  renameInTagList,
  renameTagInGeneratedExtras,
  renameTagInReminderCaptures,
} from '../utils/tagRename';
import type { GeneratedTaskExtras, ReminderCapture } from '../types';

describe('normalizeTagName', () => {
  it('stores a tag trimmed, lower case and without its #', () => {
    expect(normalizeTagName('  #Errands ')).toBe('errands');
  });
});

describe('renameInTagList', () => {
  it('swaps the name in place and folds a merge into one', () => {
    expect(renameInTagList(['a', 'errand', 'b'], 'errand', 'chores')).toEqual(['a', 'chores', 'b']);
    expect(renameInTagList(['chores', 'errand'], 'errand', 'chores')).toEqual(['chores']);
  });

  it('returns the same list when the tag is not in it', () => {
    const tags = ['a'];
    expect(renameInTagList(tags, 'errand', 'chores')).toBe(tags);
  });
});

describe('the shapes that name a tag', () => {
  it('rewrites a capture filing under the tag', () => {
    const captures = [{ id: 'c', filing: { kind: 'tag', tag: 'errand' } }] as ReminderCapture[];
    expect(renameTagInReminderCaptures(captures, 'errand', 'chores')[0].filing).toEqual({ kind: 'tag', tag: 'chores' });
  });

  it('returns only the generator extras that changed', () => {
    const extras: Record<string, GeneratedTaskExtras> = {
      birthday: { tags: ['people'], timeSegments: [], deliverableKind: null, deliverableOptions: [] },
      weather: { tags: ['outside'], timeSegments: [], deliverableKind: null, deliverableOptions: [] },
    };
    expect(Object.keys(renameTagInGeneratedExtras(extras, 'people', 'friends'))).toEqual(['birthday']);
  });
});

describe('a deleted tag', () => {
  it('leaves title rules and generator extras, and nothing else is rewritten', () => {
    const rules = [{ id: 'a', tags: ['x', 'keep'] }, { id: 'b', tags: [] }] as never[];
    expect(removeTagFromTitleRules(rules, 'x')).toEqual([{ id: 'a', tags: ['keep'] }, { id: 'b', tags: [] }]);
    expect(removeTagFromTitleRules(rules, 'other')).toBe(rules);
    const extras = { birthday: { tags: ['x'] }, weather: { tags: ['keep'] } } as never;
    expect(removeTagFromGeneratedExtras(extras, 'x')).toEqual({ birthday: { tags: [] } });
  });
});
