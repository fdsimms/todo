import {
  questionsForTree,
  answerFromDates,
  defaultAnswer,
  resolveAnswers,
  placeholderValuesFor,
  liveConditions,
  itemMatchesAnswers,
  initialLeafSelection,
  sortCheckedFirst,
  reselectForAnswers,
  toggleItemCondition,
  questionLabel,
  describeQuestion,
  describeConditions,
  describeConditionAnswers,
  numberInRange,
  setItemConditionRange,
  applyItemVariant,
  setVariantText,
  variantText,
  describeVariants,
  personIdsFromAnswer,
  personIdsToAnswer,
  personIdsForAnswers,
  answerValues,
  encodeAnswerValues,
  toggleAnswer,
  displayOptions,
  answerFromOnCall,
  onCallNote,
  canAnswerFromOnCall,
} from '../utils/templateQuestions';
import { normalizeTemplateItem, normalizeTemplateQuestion, buildApplyTree, substitutePlaceholders } from '../utils/templateUtils';
import type { TaskTemplate, TemplateItem, TemplateQuestion } from '../types';

const makeQuestion = (overrides: Partial<TemplateQuestion> = {}): TemplateQuestion => ({
  id: 'q-type',
  name: 'trip type',
  prompt: 'What kind of trip?',
  kind: 'choice',
  options: ['Work', 'Vacation'],
  defaultValue: '',
  fromDates: 'none',
  ...overrides,
});

const nights = makeQuestion({
  id: 'q-nights',
  name: 'nights',
  prompt: 'How many nights?',
  kind: 'number',
  options: [],
  fromDates: 'nights',
});

const makeItem = (overrides: Partial<TemplateItem> = {}): TemplateItem =>
  normalizeTemplateItem({ id: 'i1', title: 'Pack socks', ...overrides });

const makeTemplate = (overrides: Partial<TaskTemplate> = {}): TaskTemplate => ({
  id: 'tpl',
  name: 'Packing list',
  items: [],
  itemGroups: [],
  questions: [],
  createdAt: '2025-01-01T00:00:00.000Z',
  sortOrder: 1,
  category: null,
  applyContainer: 'stack',
  schedule: null,
  scheduleLastFiredKey: null,
  anchorsAreAway: false,
  ...overrides,
});

const treeOf = (templates: TaskTemplate[], rootId: string) => {
  const byId = new Map(templates.map(t => [t.id, t]));
  const root = byId.get(rootId)!;
  return { tree: buildApplyTree(root.items, root.id, byId), byId };
};

describe('answerFromDates', () => {
  const start = new Date('2026-03-03T09:00:00');
  const end = new Date('2026-03-10T18:00:00');

  it('counts nights between the anchors', () => {
    expect(answerFromDates(nights, { start, end })).toBe('7');
  });

  it('counts days as nights plus one — the 3rd to the 10th is 8 days', () => {
    expect(answerFromDates({ ...nights, fromDates: 'days' }, { start, end })).toBe('8');
  });

  // Both are the same day, so a day trip is 1 day and 0 nights.
  it('handles a same-day run', () => {
    expect(answerFromDates(nights, { start, end: start })).toBe('0');
    expect(answerFromDates({ ...nights, fromDates: 'days' }, { start, end: start })).toBe('1');
  });

  it('answers nothing without both anchors, or with an end before its start', () => {
    expect(answerFromDates(nights, { start, end: null })).toBeNull();
    expect(answerFromDates(nights, { start: null, end })).toBeNull();
    expect(answerFromDates(nights, { start: end, end: start })).toBeNull();
  });

  it('answers nothing for a question that doesn\'t read the dates', () => {
    expect(answerFromDates({ ...nights, fromDates: 'none' }, { start, end })).toBeNull();
    expect(answerFromDates(makeQuestion(), { start, end })).toBeNull();
  });
});

describe('defaultAnswer', () => {
  const noAnchors = { start: null, end: null };

  it('starts a choice on its first option', () => {
    expect(defaultAnswer(makeQuestion(), noAnchors, null)).toBe('Work');
  });

  it('starts a text/number question on its authored default', () => {
    expect(defaultAnswer(makeQuestion({ kind: 'text', options: [], defaultValue: 'Portland' }), noAnchors, null))
      .toBe('Portland');
  });

  it('prefers the dates to the authored default', () => {
    const question = { ...nights, defaultValue: '3' };
    expect(defaultAnswer(question, noAnchors, null)).toBe('3');
    expect(defaultAnswer(question, { start: new Date('2026-03-03'), end: new Date('2026-03-05') }, null)).toBe('2');
  });

  // Not the choice rule above (first option): a 'people' question starts at
  // nobody. normalizeTemplateQuestion is what guarantees defaultValue is ''
  // for this kind, which is what makes this safe for an unattended run.
  it('starts a people question at nobody', () => {
    const question = normalizeTemplateQuestion({ kind: 'people', name: 'ignored', defaultValue: 'ignored' });
    expect(defaultAnswer(question, noAnchors, null)).toBe('');
  });
});

describe('resolveAnswers', () => {
  const anchors = { start: new Date('2026-03-03'), end: new Date('2026-03-10') };

  it('takes what was typed over the default', () => {
    expect(resolveAnswers([nights], { 'q-nights': '2' }, anchors, null)['q-nights']).toBe('2');
  });

  // Clearing the box is how a field is handed back to the dates.
  it('treats an emptied answer as untouched', () => {
    expect(resolveAnswers([nights], { 'q-nights': '  ' }, anchors, null)['q-nights']).toBe('7');
  });
});

describe('personIdsFromAnswer / personIdsToAnswer', () => {
  it('reads a missing or empty answer as nobody', () => {
    expect(personIdsFromAnswer('')).toEqual([]);
  });

  it('round-trips a set of ids', () => {
    expect(personIdsFromAnswer(personIdsToAnswer(['p1', 'p2']))).toEqual(['p1', 'p2']);
  });

  // '', not '[]' — resolveAnswers falls back to the default on a falsy typed
  // answer, and '[]' is truthy, so unpicking the last person by hand would
  // get stuck instead of handing the field back to its (empty) default.
  it('writes nobody picked as the empty string, not an empty array', () => {
    expect(personIdsToAnswer([])).toBe('');
  });

  // A hand-edited or corrupted answer reads as nobody rather than throwing —
  // resolve-or-shrug, same as every other cross-row pointer in the people layer.
  it('shrugs at an answer that is not a JSON array of strings', () => {
    expect(personIdsFromAnswer('not json')).toEqual([]);
    expect(personIdsFromAnswer('{"not":"an array"}')).toEqual([]);
    expect(personIdsFromAnswer('["p1",42,null]')).toEqual(['p1']);
  });
});

describe('personIdsForAnswers', () => {
  const whoQuestion = normalizeTemplateQuestion({ id: 'q-who', prompt: "Who's coming?", kind: 'people' });

  it("reads the ids a 'people' question answered", () => {
    const answers = { 'q-who': personIdsToAnswer(['p1', 'p2']) };
    expect(personIdsForAnswers([whoQuestion], answers)).toEqual(['p1', 'p2']);
  });

  it('unions several people questions and dedupes', () => {
    const second = { ...whoQuestion, id: 'q-who-2' };
    const answers = {
      'q-who': personIdsToAnswer(['p1', 'p2']),
      'q-who-2': personIdsToAnswer(['p2', 'p3']),
    };
    expect(personIdsForAnswers([whoQuestion, second], answers).sort()).toEqual(['p1', 'p2', 'p3']);
  });

  it('ignores a question that is not the people kind', () => {
    expect(personIdsForAnswers([makeQuestion()], { 'q-type': 'Work' })).toEqual([]);
  });

  // The safety property applyTemplate/checkScheduledTemplates depend on: an
  // unattended run never names anyone, even when the template has a 'people'
  // question, because resolveAnswers falls back to defaultAnswer — and
  // defaultAnswer never gives this kind anything but ''.
  it('is empty for an unattended run, even with a people question on the template', () => {
    const answers = resolveAnswers([whoQuestion], {}, { start: null, end: null }, null);
    expect(personIdsForAnswers([whoQuestion], answers)).toEqual([]);
  });
});

describe('placeholderValuesFor', () => {
  it('keys answers by the blank they fill', () => {
    expect(placeholderValuesFor([nights], { 'q-nights': '7' })).toEqual({ nights: '7' });
  });

  // Token lookup is lowercased, so the key has to be too: otherwise a question
  // named "Nights" never fills `{nights}` and the apply sheet asks for it twice.
  it('keys a capitalised name the way a token reads it', () => {
    expect(placeholderValuesFor([makeQuestion({ id: 'q-nights', name: 'Nights' })], { 'q-nights': '7' }))
      .toEqual({ nights: '7' });
  });

  it('skips a question that fills no blank', () => {
    const gate = makeQuestion({ name: '' });
    expect(placeholderValuesFor([gate], { 'q-type': 'Work' })).toEqual({});
  });

  it('gives a duplicated name to the first question that claims it', () => {
    const second = { ...nights, id: 'q-other' };
    expect(placeholderValuesFor([nights, second], { 'q-nights': '7', 'q-other': '2' }))
      .toEqual({ nights: '7' });
  });
});

describe('conditions', () => {
  const questions = [makeQuestion(), nights];

  it('ignores a condition naming a deleted question, or offering no values', () => {
    const item = makeItem({
      conditions: [
        { questionId: 'q-gone', values: ['Work'] },
        { questionId: 'q-type', values: [] },
      ],
    });
    expect(liveConditions(item.conditions, questions)).toEqual([]);
    expect(itemMatchesAnswers(item, questions, { 'q-type': 'Vacation' })).toBe(true);
  });

  describe('on a number question', () => {
    const days = makeQuestion({ id: 'q-days', name: 'days', prompt: 'How many days?', kind: 'number', options: [] });
    const qs = [makeQuestion(), days];
    const longer = makeItem({ conditions: [{ questionId: 'q-days', values: [], min: 5 }] });

    it('matches an answer inside the range, both ends included', () => {
      expect(itemMatchesAnswers(longer, qs, { 'q-days': '5' })).toBe(true);
      expect(itemMatchesAnswers(longer, qs, { 'q-days': '12' })).toBe(true);
      expect(itemMatchesAnswers(longer, qs, { 'q-days': '4' })).toBe(false);
      const between = makeItem({ conditions: [{ questionId: 'q-days', values: [], min: 2, max: 4 }] });
      expect([1, 2, 4, 5].map(n => itemMatchesAnswers(between, qs, { 'q-days': String(n) }))).toEqual([false, true, true, false]);
    });

    it('matches nothing for an answer that is blank or not a number', () => {
      expect(numberInRange('', { min: 0 })).toBe(false);
      expect(numberInRange('soon', { min: 0 })).toBe(false);
      expect(itemMatchesAnswers(longer, qs, {})).toBe(false);
    });

    it('is inert with neither bound, and ANDs with a choice condition', () => {
      const empty = makeItem({ conditions: [{ questionId: 'q-days', values: [] }] });
      expect(liveConditions(empty.conditions, qs)).toEqual([]);
      expect(itemMatchesAnswers(empty, qs, {})).toBe(true);

      const both = makeItem({ conditions: [{ questionId: 'q-type', values: ['Work'] }, { questionId: 'q-days', values: [], min: 5 }] });
      expect(itemMatchesAnswers(both, qs, { 'q-type': 'Work', 'q-days': '6' })).toBe(true);
      expect(itemMatchesAnswers(both, qs, { 'q-type': 'Work', 'q-days': '3' })).toBe(false);
      expect(itemMatchesAnswers(both, qs, { 'q-type': 'Vacation', 'q-days': '6' })).toBe(false);
    });

    it('is re-decided when the answer moves, and summarised in words', () => {
      const nodes = buildApplyTree([longer], 't', new Map());
      expect([...initialLeafSelection(nodes, qs, { 'q-days': '3' })]).toEqual([]);
      expect([...reselectForAnswers(nodes, qs, { 'q-days': '7' }, new Set())]).toEqual([longer.id]);
      expect(describeConditions(longer.conditions, qs)).toBe('How many days? 5 or more');
      expect(describeConditionAnswers({ questionId: 'q', values: [], max: 3 })).toBe('3 or fewer');
      expect(describeConditionAnswers({ questionId: 'q', values: [], min: 2, max: 4 })).toBe('2 to 4');
    });

    it('writes a range, drops it with no bounds, and lifts a reversed one', () => {
      expect(setItemConditionRange([], 'q-days', 5, null)).toEqual([{ questionId: 'q-days', values: [], min: 5 }]);
      expect(setItemConditionRange([{ questionId: 'q-days', values: [], min: 5 }], 'q-days', null, null)).toEqual([]);
      expect(setItemConditionRange([], 'q-days', 6, 3)).toEqual([{ questionId: 'q-days', values: [], min: 6, max: 6 }]);
    });

    it('survives normalizing a stored item', () => {
      const item = normalizeTemplateItem({ title: 'x', conditions: [{ questionId: 'q-days', values: [], min: 5, max: 'bad' }] } as never);
      expect(item.conditions).toEqual([{ questionId: 'q-days', values: [], min: 5 }]);
    });
  });

  it('matches any one of a condition\'s values', () => {
    const item = makeItem({ conditions: [{ questionId: 'q-type', values: ['Work', 'Vacation'] }] });
    expect(itemMatchesAnswers(item, questions, { 'q-type': 'Vacation' })).toBe(true);
    expect(itemMatchesAnswers(item, questions, { 'q-type': 'Day trip' })).toBe(false);
  });

  it('ticks on any one condition when the item says any', () => {
    const flying = makeQuestion({ id: 'q-fly', name: 'flying', prompt: 'Flying?', options: ['Yes', 'No'] });
    const intl = makeQuestion({ id: 'q-intl', name: 'international', prompt: 'International?', options: ['Yes', 'No'] });
    const qs = [flying, intl];
    const conditions = [{ questionId: 'q-fly', values: ['Yes'] }, { questionId: 'q-intl', values: ['Yes'] }];
    const all = makeItem({ conditions });
    const any = makeItem({ conditions, conditionsMatch: 'any' });
    const answers = (fly: string, int: string) => ({ 'q-fly': fly, 'q-intl': int });
    expect([['Yes', 'Yes'], ['Yes', 'No'], ['No', 'Yes'], ['No', 'No']].map(([f, i]) => itemMatchesAnswers(all, qs, answers(f, i))))
      .toEqual([true, false, false, false]);
    expect([['Yes', 'Yes'], ['Yes', 'No'], ['No', 'Yes'], ['No', 'No']].map(([f, i]) => itemMatchesAnswers(any, qs, answers(f, i))))
      .toEqual([true, true, true, false]);
    expect(describeConditions(conditions, qs, 'any')).toBe('Flying? Yes or International? Yes');
    expect(describeConditions(conditions, qs)).toBe('Flying? Yes\nInternational? Yes');
  });

  it('reads an item stored without conditionsMatch as all', () => {
    expect(normalizeTemplateItem({ title: 'x' } as never).conditionsMatch).toBe('all');
    expect(normalizeTemplateItem({ title: 'x', conditionsMatch: 'any' } as never).conditionsMatch).toBe('any');
    expect(normalizeTemplateItem({ title: 'x', conditionsMatch: 'bogus' } as never).conditionsMatch).toBe('all');
  });

  it('requires every condition to match', () => {
    const item = makeItem({
      conditions: [
        { questionId: 'q-type', values: ['Work'] },
        { questionId: 'q-nights', values: ['7'] },
      ],
    });
    expect(itemMatchesAnswers(item, questions, { 'q-type': 'Work', 'q-nights': '7' })).toBe(true);
    expect(itemMatchesAnswers(item, questions, { 'q-type': 'Work', 'q-nights': '2' })).toBe(false);
  });
});

describe('toggleItemCondition', () => {
  it('starts a new condition for the question', () => {
    expect(toggleItemCondition([], 'q-type', 'Work')).toEqual([{ questionId: 'q-type', values: ['Work'] }]);
  });

  it('adds a second value onto an existing condition', () => {
    const conditions = [{ questionId: 'q-type', values: ['Work'] }];
    expect(toggleItemCondition(conditions, 'q-type', 'Vacation')).toEqual([
      { questionId: 'q-type', values: ['Work', 'Vacation'] },
    ]);
  });

  it('unticking the last value drops the condition entirely, not an empty one', () => {
    const conditions = [{ questionId: 'q-type', values: ['Work'] }];
    expect(toggleItemCondition(conditions, 'q-type', 'Work')).toEqual([]);
  });

  it('leaves conditions on other questions untouched', () => {
    const conditions = [
      { questionId: 'q-type', values: ['Work'] },
      { questionId: 'q-nights', values: ['7'] },
    ];
    expect(toggleItemCondition(conditions, 'q-type', 'Vacation')).toEqual([
      { questionId: 'q-nights', values: ['7'] },
      { questionId: 'q-type', values: ['Work', 'Vacation'] },
    ]);
  });
});

describe('initialLeafSelection', () => {
  const questions = [makeQuestion()];
  const laptop = makeItem({
    id: 'laptop',
    title: 'Pack laptop',
    conditions: [{ questionId: 'q-type', values: ['Work'] }],
  });
  const socks = makeItem({ id: 'socks', title: 'Pack socks' });
  const snorkel = makeItem({ id: 'snorkel', title: 'Pack snorkel', optional: true });

  const { tree } = treeOf(
    [makeTemplate({ items: [socks, laptop, snorkel], questions })],
    'tpl'
  );

  it('ticks a conditioned item only for the answers it names', () => {
    expect(initialLeafSelection(tree, questions, { 'q-type': 'Work' }))
      .toEqual(new Set(['socks', 'laptop']));
    expect(initialLeafSelection(tree, questions, { 'q-type': 'Vacation' }))
      .toEqual(new Set(['socks']));
  });

  // Conditions replace `optional` rather than stacking with it — otherwise an
  // item that's off for one answer and on for another could never be on.
  it('lets a matched condition tick an item its author also marked optional', () => {
    const optionalLaptop = { ...laptop, optional: true };
    const { tree: t } = treeOf([makeTemplate({ items: [optionalLaptop], questions })], 'tpl');
    expect(initialLeafSelection(t, questions, { 'q-type': 'Work' })).toEqual(new Set(['laptop']));
  });

  it('leaves an unconditioned item to the optional flag', () => {
    expect(initialLeafSelection(tree, questions, { 'q-type': 'Work' }).has('snorkel')).toBe(false);
  });

  it('still suppresses everything under an optional nested-template block', () => {
    const nested = makeTemplate({ id: 'inner', name: 'Work kit', items: [laptop], questions });
    const outer = makeTemplate({
      id: 'outer',
      items: [makeItem({ id: 'ref', optional: true, refTemplateId: 'inner', refTemplateName: 'Work kit' })],
    });
    const { tree: t } = treeOf([outer, nested], 'outer');
    expect(initialLeafSelection(t, questions, { 'q-type': 'Work' })).toEqual(new Set());
  });

  describe('weather gear', () => {
    // Optional on purpose: weather gear replaces `optional`, as conditions do.
    const umbrella = makeItem({ id: 'umbrella', weatherGear: 'rainy', optional: true });
    const coat = makeItem({ id: 'coat', weatherGear: 'cold' });
    const { tree: gearTree } = treeOf([makeTemplate({ items: [socks, umbrella, coat], questions })], 'tpl');

    it('starts ticked when the forecast says to, whatever optional says', () => {
      expect(initialLeafSelection(gearTree, questions, {}, { rainy: true, cold: true }))
        .toEqual(new Set(['socks', 'umbrella', 'coat']));
    });

    it('starts unticked only for the weather the forecast says is absent', () => {
      expect(initialLeafSelection(gearTree, questions, {}, { rainy: false, cold: true }))
        .toEqual(new Set(['socks', 'coat']));
      expect(initialLeafSelection(gearTree, questions, {}, { rainy: true, cold: false }))
        .toEqual(new Set(['socks', 'umbrella']));
    });

    it('is ticked by default, which is what a caller with no forecast gets', () => {
      expect(initialLeafSelection(gearTree, questions, {})).toEqual(new Set(['socks', 'umbrella', 'coat']));
    });

    it('still needs its conditions to match', () => {
      const conditioned = makeItem({
        id: 'poncho',
        weatherGear: 'rainy',
        conditions: [{ questionId: 'q-type', values: ['Outdoors'] }],
      });
      const { tree: t } = treeOf([makeTemplate({ items: [conditioned], questions })], 'tpl');
      expect(initialLeafSelection(t, questions, { 'q-type': 'Work' }, { rainy: true })).toEqual(new Set());
      expect(initialLeafSelection(t, questions, { 'q-type': 'Outdoors' }, { rainy: true })).toEqual(new Set(['poncho']));
      expect(initialLeafSelection(t, questions, { 'q-type': 'Outdoors' }, { rainy: false })).toEqual(new Set());
    });

    it('is suppressed under an optional nested-template block like everything else', () => {
      const inner = makeTemplate({ id: 'inner', items: [umbrella], questions });
      const outer = makeTemplate({
        id: 'outer',
        items: [makeItem({ id: 'ref', optional: true, refTemplateId: 'inner', refTemplateName: 'Rain kit' })],
      });
      const { tree: t } = treeOf([outer, inner], 'outer');
      expect(initialLeafSelection(t, questions, {}, { rainy: true })).toEqual(new Set());
    });
  });
});

describe('reselectForAnswers', () => {
  const questions = [makeQuestion()];
  const laptop = makeItem({
    id: 'laptop',
    conditions: [{ questionId: 'q-type', values: ['Work'] }],
  });
  const snorkel = makeItem({ id: 'snorkel', optional: true });
  const { tree } = treeOf([makeTemplate({ items: [laptop, snorkel], questions })], 'tpl');

  it('re-decides the conditioned items when the answer moves', () => {
    const afterWork = reselectForAnswers(tree, questions, { 'q-type': 'Work' }, new Set());
    expect(afterWork.has('laptop')).toBe(true);
    const afterVacation = reselectForAnswers(tree, questions, { 'q-type': 'Vacation' }, afterWork);
    expect(afterVacation.has('laptop')).toBe(false);
  });

  it('keeps a hand-ticked item that no question governs', () => {
    const picked = new Set(['snorkel']);
    expect(reselectForAnswers(tree, questions, { 'q-type': 'Work' }, picked).has('snorkel')).toBe(true);
  });

  it('re-decides a weather gear item when the forecast settles, and leaves the rest alone', () => {
    const umbrella = makeItem({ id: 'umbrella', weatherGear: 'rainy' });
    const { tree: t } = treeOf([makeTemplate({ items: [umbrella, snorkel], questions })], 'tpl');
    const start = new Set(['umbrella', 'snorkel']);
    const dry = reselectForAnswers(t, questions, {}, start, { rainy: false });
    expect(dry.has('umbrella')).toBe(false);
    expect(dry.has('snorkel')).toBe(true);
    expect(reselectForAnswers(t, questions, {}, dry, { rainy: true }).has('umbrella')).toBe(true);
  });
});

describe('questionsForTree', () => {
  it('collects the template\'s own questions and each nested template\'s, once each', () => {
    const inner = makeTemplate({ id: 'inner', items: [makeItem({ id: 'i-inner' })], questions: [nights] });
    const outer = makeTemplate({
      id: 'outer',
      questions: [makeQuestion()],
      items: [
        makeItem({ id: 'r1', refTemplateId: 'inner', refTemplateName: 'Packing' }),
        makeItem({ id: 'r2', refTemplateId: 'inner', refTemplateName: 'Packing' }),
      ],
    });
    const { tree, byId } = treeOf([outer, inner], 'outer');
    expect(questionsForTree(tree, byId).map(q => q.id)).toEqual(['q-type', 'q-nights']);
  });
});

describe('labels', () => {
  it('falls back to the blank when a question has no prompt', () => {
    expect(questionLabel(makeQuestion({ prompt: '' }))).toBe('{trip type}');
    expect(questionLabel(makeQuestion({ prompt: '', name: '' }))).toBe('Question');
  });

  it('names a question\'s answers rather than counting them', () => {
    expect(describeQuestion(makeQuestion())).toEqual(['Work or Vacation', '{trip type}']);
    expect(describeQuestion(makeQuestion({ options: [] }))).toEqual(['No answers yet', '{trip type}']);
    expect(describeQuestion(nights)).toEqual(['A number, from the dates (nights)', '{nights}']);
    expect(describeQuestion({ ...nights, fromDates: 'none' })).toEqual(['A number', '{nights}']);
    // No trailing '{name}' — normalizeTemplateQuestion always clears name
    // for this kind, so there's never a blank for it to fill.
    expect(describeQuestion(normalizeTemplateQuestion({ kind: 'people' }))).toEqual(['Who']);
  });

  it('describes what an item is conditioned on, without doubling up the punctuation', () => {
    const questions = [makeQuestion(), nights];
    expect(describeConditions([], questions)).toBeNull();
    // A prompt that doesn't ask a question keeps its colon.
    expect(describeConditions(
      [{ questionId: 'q-type', values: ['Work'] }],
      [{ ...questions[0], prompt: 'Trip type' }],
    )).toBe('Trip type: Work');
    expect(describeConditions([{ questionId: 'q-type', values: ['Work', 'Vacation'] }], questions))
      .toBe('What kind of trip? Work or Vacation');
    expect(describeConditions(
      [{ questionId: 'q-type', values: ['Work'] }, { questionId: 'q-nights', values: ['7'] }],
      questions,
    )).toBe('What kind of trip? Work\nHow many nights? 7');
  });
});

describe('item variants', () => {
  const item = makeItem({
    title: 'Pack {days + 1} shirts',
    notes: 'base notes',
    variants: [
      { questionId: 'q-type', answer: 'Work', title: 'Pack {days} dress shirts' },
      { questionId: 'q-type', answer: 'Vacation', notes: 'beach notes' },
    ],
  });

  it('replaces the title for the matching answer and keeps the notes', () => {
    const out = applyItemVariant(item, { 'q-type': 'Work' });
    expect(out.title).toBe('Pack {days} dress shirts');
    expect(out.notes).toBe('base notes');
  });

  it('replaces only the notes when the variant gives only notes', () => {
    const out = applyItemVariant(item, { 'q-type': 'Vacation' });
    expect(out.title).toBe('Pack {days + 1} shirts');
    expect(out.notes).toBe('beach notes');
  });

  it('returns the item untouched for another answer, none, or a deleted question', () => {
    expect(applyItemVariant(item, { 'q-type': 'Other' })).toBe(item);
    expect(applyItemVariant(item, {})).toBe(item);
    expect(applyItemVariant(item, { 'q-gone': 'Work' })).toBe(item);
  });

  it('takes the first variant when two match', () => {
    const two = makeItem({
      title: 'base',
      variants: [
        { questionId: 'q-type', answer: 'Work', title: 'first' },
        { questionId: 'q-type', answer: 'Work', title: 'second' },
      ],
    });
    expect(applyItemVariant(two, { 'q-type': 'Work' }).title).toBe('first');
  });

  it('writes, edits and clears a variant through setVariantText', () => {
    let v = setVariantText([], 'q-type', 'Work', 'title', 'Dress shirts');
    expect(v).toEqual([{ questionId: 'q-type', answer: 'Work', title: 'Dress shirts' }]);
    v = setVariantText(v, 'q-type', 'Work', 'notes', 'Iron them');
    expect(variantText(v, 'q-type', 'Work', 'notes')).toBe('Iron them');
    v = setVariantText(v, 'q-type', 'Work', 'title', '');
    expect(v).toHaveLength(1);
    v = setVariantText(v, 'q-type', 'Work', 'notes', '  ');
    expect(v).toEqual([]);
  });

  it('summarizes the answers that have their own text', () => {
    expect(describeVariants(item.variants, [makeQuestion()])).toBe('Work, Vacation');
    expect(describeVariants(item.variants, [])).toBeNull();
    expect(describeVariants([], [makeQuestion()])).toBeNull();
  });

  it('normalizes stored variants, dropping junk and blank text', () => {
    const n = normalizeTemplateItem({
      variants: [
        { questionId: 'q', answer: 'A', title: 'x', notes: '  ' },
        { questionId: 'q', answer: '' },
        { answer: 'B' },
        'nope',
      ],
    } as unknown as Partial<TemplateItem>);
    expect(n.variants).toEqual([{ questionId: 'q', answer: 'A', title: 'x' }]);
    expect(normalizeTemplateItem({}).variants).toEqual([]);
  });
});

const NO_DATES = { start: null, end: null };

describe('a question that takes several answers', () => {
  const trip = makeQuestion({ options: ['Work', 'Beach', 'Outdoors', 'Camping'], multiple: true });

  it('reads a stored answer as its set, and a plain one as itself', () => {
    expect(answerValues('')).toEqual([]);
    expect(answerValues('Work')).toEqual(['Work']);
    expect(answerValues('["Work","Beach"]')).toEqual(['Work', 'Beach']);
    // An option that merely starts with a bracket is still just itself.
    expect(answerValues('[draft] Work')).toEqual(['[draft] Work']);
    expect(encodeAnswerValues([])).toBe('');
  });

  it('starts on the first option, like any choice', () => {
    expect(answerValues(defaultAnswer(trip, NO_DATES, null))).toEqual(['Work']);
    expect(defaultAnswer({ ...trip, multiple: false }, NO_DATES, null)).toBe('Work');
  });

  it('toggles a pick in the question\'s own option order, and keeps the last one', () => {
    let answer = defaultAnswer(trip, NO_DATES, null);
    answer = toggleAnswer(trip, answer, 'Camping');
    answer = toggleAnswer(trip, answer, 'Beach');
    expect(answerValues(answer)).toEqual(['Work', 'Beach', 'Camping']);
    answer = toggleAnswer(trip, answer, 'Work');
    answer = toggleAnswer(trip, answer, 'Beach');
    expect(answerValues(answer)).toEqual(['Camping']);
    expect(toggleAnswer(trip, answer, 'Camping')).toBe(answer);
  });

  it('a single-answer choice still just takes the tapped option', () => {
    expect(toggleAnswer({ ...trip, multiple: false }, 'Work', 'Beach')).toBe('Beach');
  });

  it('matches a condition on any picked answer, and a variant on any too', () => {
    const answers = { [trip.id]: encodeAnswerValues(['Beach', 'Camping']) };
    const camping = makeItem({ conditions: [{ questionId: trip.id, values: ['Camping', 'Winter'] }] });
    const work = makeItem({ conditions: [{ questionId: trip.id, values: ['Work'] }] });
    expect(itemMatchesAnswers(camping, [trip], answers)).toBe(true);
    expect(itemMatchesAnswers(work, [trip], answers)).toBe(false);
    const withVariant = makeItem({ variants: [{ questionId: trip.id, answer: 'Camping', title: 'Pack tent' }] });
    expect(applyItemVariant(withVariant, answers).title).toBe('Pack tent');
  });

  it('fills a title with the picks joined, never the stored JSON', () => {
    const answers = { [trip.id]: encodeAnswerValues(['Work', 'Beach']) };
    expect(substitutePlaceholders('Packing for {trip type}', placeholderValuesFor([trip], answers))).toBe('Packing for Work, Beach');
    // One pick reads as itself.
    expect(substitutePlaceholders('{trip type}', { 'trip type': encodeAnswerValues(['Work']) })).toBe('Work');
  });

  it('lets a count switch match any pick', () => {
    const values = (picks: string[]) => placeholderValuesFor([trip], { [trip.id]: encodeAnswerValues(picks) });
    const token = 'Pack {trip type = camping ? 2 : 4} layers';
    expect(substitutePlaceholders(token, values(['Beach', 'Camping']))).toBe('Pack 2 layers');
    expect(substitutePlaceholders(token, values(['Camping']))).toBe('Pack 2 layers');
    expect(substitutePlaceholders(token, values(['Work', 'Beach']))).toBe('Pack 4 layers');
  });

  it('is only ever a choice, and survives normalizing', () => {
    expect(normalizeTemplateQuestion({ kind: 'choice', multiple: true }).multiple).toBe(true);
    expect(normalizeTemplateQuestion({ kind: 'number', multiple: true }).multiple).toBe(false);
    expect(normalizeTemplateQuestion({}).showForecast).toBe(false);
    expect(normalizeTemplateQuestion({ showForecast: true }).showForecast).toBe(true);
  });
});

describe('displayOptions', () => {
  it('always shows a Yes/No pair as Yes then No, leaving the default alone', () => {
    const flipped = makeQuestion({ options: ['No', 'Yes'] });
    expect(displayOptions(flipped)).toEqual(['Yes', 'No']);
    expect(defaultAnswer(flipped, NO_DATES, null)).toBe('No');
    expect(displayOptions(makeQuestion({ options: ['yes', 'no'] }))).toEqual(['yes', 'no']);
  });

  it('leaves every other set in the author\'s order', () => {
    expect(displayOptions(makeQuestion({ options: ['No', 'Maybe'] }))).toEqual(['No', 'Maybe']);
    expect(displayOptions(makeQuestion({ options: ['Work', 'Beach', 'City'] }))).toEqual(['Work', 'Beach', 'City']);
  });
});

describe('sortCheckedFirst', () => {
  const a = makeItem({ id: 'a', title: 'A', optional: true });
  const b = makeItem({ id: 'b', title: 'B' });
  const c = makeItem({ id: 'c', title: 'C', optional: true });
  const d = makeItem({ id: 'd', title: 'D' });
  const { tree } = treeOf([makeTemplate({ items: [a, b, c, d] })], 'tpl');
  const ids = (nodes: { item: { id: string } }[]) => nodes.map(n => n.item.id);

  it('puts checked items first and keeps template order within each half', () => {
    expect(ids(sortCheckedFirst(tree, new Set(['b', 'd'])))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('leaves the order alone when nothing, or everything, is checked', () => {
    expect(ids(sortCheckedFirst(tree, new Set()))).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(sortCheckedFirst(tree, new Set(['a', 'b', 'c', 'd'])))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does not mutate the tree it was given', () => {
    sortCheckedFirst(tree, new Set(['d']));
    expect(ids(tree)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('a question that reads the on-call shifts', () => {
  const onCallQ = makeQuestion({
    id: 'q-oncall', name: 'on call', prompt: 'On call during this trip?', options: ['Yes', 'No'], fromOnCall: true,
  });
  // Fixtures are local times. A shift from 6 PM on the 5th to 6 PM on the 6th.
  const shift = { start: new Date(2026, 2, 5, 18).getTime(), end: new Date(2026, 2, 6, 18).getTime(), allDay: false };
  const reading = { spans: [shift], dayResetTime: '04:00' };
  const during = { start: new Date(2026, 2, 4, 12), end: new Date(2026, 2, 8, 12) };
  const before = { start: new Date(2026, 2, 10, 12), end: new Date(2026, 2, 12, 12) };

  it('answers Yes when a day of the run is on call and No when none is', () => {
    expect(answerFromOnCall(onCallQ, during, reading)).toBe('Yes');
    expect(answerFromOnCall(onCallQ, before, reading)).toBe('No');
  });

  it('answers a run with only a start date as that one day', () => {
    expect(answerFromOnCall(onCallQ, { start: new Date(2026, 2, 5, 12), end: null }, reading)).toBe('Yes');
    expect(answerFromOnCall(onCallQ, { start: new Date(2026, 2, 9, 12), end: null }, reading)).toBe('No');
  });

  it('returns the options as the author spelled them, whatever the order', () => {
    const flipped = { ...onCallQ, options: ['no', 'YES'] };
    expect(answerFromOnCall(flipped, during, reading)).toBe('YES');
    expect(answerFromOnCall(flipped, before, reading)).toBe('no');
  });

  it('cannot tell, and starts on the first option, with no dates or no shifts read', () => {
    expect(answerFromOnCall(onCallQ, { start: null, end: null }, reading)).toBeNull();
    expect(answerFromOnCall(onCallQ, during, null)).toBeNull();
    expect(defaultAnswer(onCallQ, during, null)).toBe('Yes');
    expect(defaultAnswer({ ...onCallQ, options: ['No', 'Yes'] }, during, null)).toBe('No');
  });

  it('does nothing unless the question asks for it and is a single-answer Yes/No', () => {
    expect(answerFromOnCall({ ...onCallQ, fromOnCall: false }, during, reading)).toBeNull();
    expect(answerFromOnCall({ ...onCallQ, options: ['Work', 'Beach'] }, during, reading)).toBeNull();
    expect(answerFromOnCall({ ...onCallQ, multiple: true }, during, reading)).toBeNull();
    expect(canAnswerFromOnCall({ kind: 'text', multiple: false, options: ['Yes', 'No'] })).toBe(false);
  });

  it('lets a typed answer win and a cleared one hand the question back to the dates', () => {
    expect(resolveAnswers([onCallQ], { 'q-oncall': 'No' }, during, reading)['q-oncall']).toBe('No');
    expect(resolveAnswers([onCallQ], { 'q-oncall': '' }, during, reading)['q-oncall']).toBe('Yes');
  });

  it('ticks an item conditioned on it, alongside a work trip', () => {
    const laptop = normalizeTemplateItem({
      id: 'laptop', title: 'Work laptop', conditionsMatch: 'any',
      conditions: [
        { questionId: 'q-type', values: ['Work'] },
        { questionId: 'q-oncall', values: ['Yes'] },
      ],
    });
    const tripType = makeQuestion({ options: ['Beach', 'Work'] });
    const answers = resolveAnswers([tripType, onCallQ], {}, during, reading);
    expect(answers['q-type']).toBe('Beach');
    expect(itemMatchesAnswers(laptop, [tripType, onCallQ], answers)).toBe(true);
    const off = resolveAnswers([tripType, onCallQ], {}, before, reading);
    expect(itemMatchesAnswers(laptop, [tripType, onCallQ], off)).toBe(false);
  });

  it('says what it found, or why it found nothing', () => {
    expect(onCallNote(onCallQ, during, reading)).toBe('You\u2019re on call on 1 of these 5 days');
    expect(onCallNote(onCallQ, before, reading)).toBe('You\u2019re not on call on these dates.');
    expect(onCallNote(onCallQ, { start: null, end: null }, reading)).toBe('Pick the trip dates to check your on-call shifts.');
    expect(onCallNote(onCallQ, during, null)).toBe('Your on-call shifts can\u2019t be read, so pick the answer yourself.');
    expect(onCallNote({ ...onCallQ, fromOnCall: false }, during, reading)).toBeNull();
  });

  it('is dropped by the normalizer for anything but a single-answer choice', () => {
    expect(normalizeTemplateQuestion({ ...onCallQ }).fromOnCall).toBe(true);
    expect(normalizeTemplateQuestion({ ...onCallQ, multiple: true }).fromOnCall).toBe(false);
    expect(normalizeTemplateQuestion({ ...onCallQ, kind: 'number' }).fromOnCall).toBe(false);
  });
});
