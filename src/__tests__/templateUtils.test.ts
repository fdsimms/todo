import {
  normalizeTemplateItem,
  normalizeTemplateQuestion,
  resolveOffsetDate,
  buildDraftsFromTemplate,
  formatOffsetLabel,
  formatMinutesOffset,
  anchorLabel,
  formatOffsetWithAnchor,
  wouldCreateCycle,
  expandTemplateItems,
  buildDraftsFromTemplateTree,
  getDirectBrokenRefItemIds,
  templateHasBrokenRefs,
  findTemplatesReferencing,
  buildApplyTree,
  flattenApplyTree,
  expandSelectionWithAncestors,
  extractPlaceholders,
  itemPlaceholders,
  normalizePlaceholderName,
  withPlaceholder,
  withoutPlaceholder,
  substitutePlaceholders,
  describePlaceholderTokens,
  substituteDraftPlaceholders,
  declaresRunPlaceholder,
  usesItemGroups,
  resolveApplyContainer,
  majorityCategory,
  findMissingRefs,
  templateHasMissingRefs,
  describeMissingRefs,
  placeItemAtDrop,
  sectionApplyTree,
  type ApplyTreeNode,
} from '../utils/templateUtils';
import type { TaskTemplate, TemplateAnchor, TemplateItem, TemplateQuestion } from '../types';

const makeItem = (overrides: Partial<TemplateItem> = {}): TemplateItem => ({
  id: 'item-1',
  title: 'Pack bags',
  notes: '',
  optional: false,
  anchor: 'start',
  dueOffsetDays: null,
  deferOffsetDays: null,
  deadlineOffsetDays: null,
  windowStart: null,
  windowEnd: null,
  reminderOffsetMinutes: null,
  timeSegments: [],
  tags: [],
  category: null,
  priority: 0,
  effort: 0,
  polarity: 'positive',
  recurrenceType: 'none',
  recurrenceInterval: 1,
  recurrenceDays: [],
  recurrenceMonthDay: null,
  recurrenceMonth: null,
  recurrenceFromCompletion: false,
  recurrenceCount: null,
  vacationPause: false, excludeFromSuggestions: false,
  estimatedMinutes: null,
  completionTimerMinutes: null, completionTimerNote: null,
  penaltyMinutes: null,
  penaltyCutoffTime: null,
  gatesApps: false,
  medicationName: null,
  medicationAmount: null,
  medicationUnit: null,
  logMealSlot: null,
  deliverableKind: null,
  chainEnabled: false,
  chainItems: [],
  rotationEnabled: false,
  rotationItems: [],
  chainIndex: 0,
  subtasks: [],
  groupId: null,
  refTemplateId: null,
  refTemplateName: '',
  conditions: [],
  variants: [],
  ...overrides,
});

describe('normalizeTemplateItem', () => {
  it('drops the workout a rotation member names, which is a row of this person\'s own', () => {
    const item = normalizeTemplateItem({
      rotationItems: [{ id: 'a', title: 'Cardio', linkUrl: null, workoutRoutineId: 'r1' }, { id: 'b', title: 'Lift', linkUrl: null, workoutProgramId: 'p1' }],
    });
    expect(item.rotationItems).toEqual([{ id: 'a', title: 'Cardio', linkUrl: null }, { id: 'b', title: 'Lift', linkUrl: null }]);
  });

  it('keeps a known weatherGear and reads anything else as none', () => {
    expect(normalizeTemplateItem({ weatherGear: 'cold' }).weatherGear).toBe('cold');
    expect(normalizeTemplateItem({}).weatherGear).toBeNull();
    expect(normalizeTemplateItem({ weatherGear: 'foggy' as never }).weatherGear).toBeNull();
    expect(normalizeTemplateItem({ weatherGear: true as never }).weatherGear).toBeNull();
  });

  it('fills every default for an empty object', () => {
    const item = normalizeTemplateItem({});
    expect(item.id).toBeTruthy();
    expect(item.title).toBe('');
    expect(item.notes).toBe('');
    expect(item.optional).toBe(false);
    expect(item.anchor).toBe('start');
    expect(item.dueOffsetDays).toBeNull();
    expect(item.deferOffsetDays).toBeNull();
    expect(item.timeSegments).toEqual([]);
    expect(item.tags).toEqual([]);
    expect(item.category).toBeNull();
    expect(item.priority).toBe(0);
    expect(item.effort).toBe(0);
    expect(item.difficulty).toBeNull();
  });

  it('reads an unknown difficulty as unrated and keeps a known one', () => {
    expect(normalizeTemplateItem({ difficulty: 'hard' }).difficulty).toBe('hard');
    expect(normalizeTemplateItem({ difficulty: 'normal' }).difficulty).toBe('normal');
    expect(normalizeTemplateItem({ difficulty: 'brutal' as never }).difficulty).toBeNull();
  });

  it('preserves provided fields', () => {
    const item = normalizeTemplateItem({
      id: 'abc',
      title: 'Trash',
      optional: true,
      anchor: 'end',
      dueOffsetDays: 0,
      deferOffsetDays: -1,
      timeSegments: ['morning'],
      tags: ['travel'],
      category: 'Home',
      priority: 3,
      effort: 2,
    });
    expect(item).toMatchObject({
      id: 'abc',
      title: 'Trash',
      optional: true,
      anchor: 'end',
      dueOffsetDays: 0,
      deferOffsetDays: -1,
      timeSegments: ['morning'],
      tags: ['travel'],
      category: 'Home',
      priority: 3,
      effort: 2,
    });
  });

  it('coerces an unknown anchor value to "start"', () => {
    const raw = { anchor: 'middle' } as unknown as Partial<TemplateItem>;
    expect(normalizeTemplateItem(raw).anchor).toBe('start');
  });

  it('does not crash on unknown future fields', () => {
    const raw = { title: 'X', showWhen: { questionId: 'q1' } } as Partial<TemplateItem>;
    expect(() => normalizeTemplateItem(raw)).not.toThrow();
    expect(normalizeTemplateItem(raw).title).toBe('X');
  });

  it('keeps a zero offset (does not coerce to null)', () => {
    expect(normalizeTemplateItem({ dueOffsetDays: 0 }).dueOffsetDays).toBe(0);
  });

  it('defaults chainIndex to 0 for a template item saved before the field existed', () => {
    expect(normalizeTemplateItem({}).chainIndex).toBe(0);
  });

  it('preserves a stored chainIndex', () => {
    expect(normalizeTemplateItem({ chainIndex: 2 }).chainIndex).toBe(2);
  });

  it('defaults deliverableKind to null for an item saved before the field existed', () => {
    expect(normalizeTemplateItem({}).deliverableKind).toBeNull();
  });

  it('preserves a stored deliverableKind', () => {
    expect(normalizeTemplateItem({ deliverableKind: 'date' }).deliverableKind).toBe('date');
  });
});

describe('normalizeTemplateQuestion', () => {
  it('falls back to "text" for an empty or unrecognised kind', () => {
    expect(normalizeTemplateQuestion({}).kind).toBe('text');
    const raw = { kind: 'essay' } as unknown as Partial<TemplateQuestion>;
    expect(normalizeTemplateQuestion(raw).kind).toBe('text');
  });

  it('preserves each real kind, including people', () => {
    expect(normalizeTemplateQuestion({ kind: 'number' }).kind).toBe('number');
    expect(normalizeTemplateQuestion({ kind: 'choice' }).kind).toBe('choice');
    expect(normalizeTemplateQuestion({ kind: 'people' }).kind).toBe('people');
  });

  // A people question fills no blank and starts every run at nobody — forced
  // here rather than merely left blank by the editor, so a hand-edited or
  // restored row can't carry a stray name into a title substitution, or a
  // stray default into an unattended run's answer (see personIdsForAnswers).
  it('clears name and defaultValue for a people question regardless of what raw claims', () => {
    const question = normalizeTemplateQuestion({
      kind: 'people',
      name: 'guests',
      defaultValue: 'p1',
    });
    expect(question.name).toBe('');
    expect(question.defaultValue).toBe('');
  });

  it('keeps name and defaultValue for every other kind', () => {
    expect(normalizeTemplateQuestion({ kind: 'text', name: 'city', defaultValue: 'Portland' }))
      .toMatchObject({ name: 'city', defaultValue: 'Portland' });
    // 'choice' already had no author-set default before 'people' existed —
    // unaffected by this change, confirmed so the two don't drift apart.
    expect(normalizeTemplateQuestion({ kind: 'choice', name: 'type', defaultValue: 'Work' }))
      .toMatchObject({ name: 'type', defaultValue: '' });
  });

  it('does not crash on unknown future fields', () => {
    const raw = { kind: 'people', extra: true } as unknown as Partial<TemplateQuestion>;
    expect(() => normalizeTemplateQuestion(raw)).not.toThrow();
  });
});

describe('resolveOffsetDate', () => {
  const anchor = new Date('2026-06-20T15:30:00');

  it('returns null without an anchor', () => {
    expect(resolveOffsetDate(null, -1)).toBeNull();
  });

  it('returns null without an offset', () => {
    expect(resolveOffsetDate(anchor, null)).toBeNull();
  });

  it('normalizes to noon on the anchor day for offset 0', () => {
    const d = new Date(resolveOffsetDate(anchor, 0)!);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(5);
    expect(d.getDate()).toBe(20);
    expect(d.getHours()).toBe(12);
    expect(d.getMinutes()).toBe(0);
  });

  it('handles negative offsets (days before)', () => {
    const d = new Date(resolveOffsetDate(anchor, -3)!);
    expect(d.getDate()).toBe(17);
    expect(d.getHours()).toBe(12);
  });

  it('handles positive offsets (days after)', () => {
    const d = new Date(resolveOffsetDate(anchor, 2)!);
    expect(d.getDate()).toBe(22);
  });

  it('crosses month boundaries', () => {
    const d = new Date(resolveOffsetDate(new Date('2026-07-01T08:00:00'), -2)!);
    expect(d.getMonth()).toBe(5); // June
    expect(d.getDate()).toBe(29);
  });
});

describe('buildDraftsFromTemplate', () => {

  const start = new Date('2026-06-20T09:00:00');
  const end = new Date('2026-06-27T09:00:00');
  const noAnchors = { start: null, end: null };

  it('carries a deadline time onto the task, and only with a deadline', () => {
    const [timed] = buildDraftsFromTemplate([makeItem({ dueOffsetDays: 3, deadlineOffsetDays: 1, deadlineTime: '17:00' })], { start, end });
    expect(timed.deadlineTime).toBe('17:00');
    const [noDeadline] = buildDraftsFromTemplate([makeItem({ dueOffsetDays: 3, deadlineTime: '17:00' })], { start, end });
    expect(noDeadline.deadlineTime).toBeNull();
  });

  it('carries a window that follows the sun onto the task, beside its clock fallback', () => {
    const [draft] = buildDraftsFromTemplate(
      [makeItem({ windowStart: '15:00', windowEnd: '18:40', windowEndSun: 'sunset-30' })], { start, end },
    );
    expect(draft).toMatchObject({ windowStart: '15:00', windowEnd: '18:40', windowStartSun: null, windowEndSun: 'sunset-30' });
    // A template stored before the fields existed reads as a plain clock window.
    expect(normalizeTemplateItem({ windowStart: '08:00' })).toMatchObject({ windowStartSun: null, windowEndSun: null });
  });

  it('normalizes a deadline time away when the item has no deadline', () => {
    expect(normalizeTemplateItem({ deadlineOffsetDays: 2, deadlineTime: '09:30' }).deadlineTime).toBe('09:30');
    expect(normalizeTemplateItem({ deadlineTime: '09:30' }).deadlineTime).toBeNull();
  });

  // completeTask carries a deadline only as an offset and moves a reminder by
  // whole days, so a repeating item's fixed dates alone stop at the first one.
  it('gives a repeating item a deadline and reminder that carry to later occurrences', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({
      recurrenceType: 'weekly', dueOffsetDays: 3, deadlineOffsetDays: 1, reminderOffsetMinutes: 24 * 60,
    })], { start, end });
    expect(draft.deadlineOffsetDays).toBe(2);
    expect(draft.reminderOffsetDays).toBe(1);
  });

  it('leaves a one-off item and a same-day deadline on fixed dates', () => {
    const [once] = buildDraftsFromTemplate([makeItem({ dueOffsetDays: 3, deadlineOffsetDays: 1, reminderOffsetMinutes: 1440 })], { start, end });
    expect(once.deadlineOffsetDays).toBeNull();
    expect(once.reminderOffsetDays).toBeNull();
    const [sameDay] = buildDraftsFromTemplate([makeItem({ recurrenceType: 'daily', dueOffsetDays: 0, deadlineOffsetDays: 0, reminderOffsetMinutes: 60 })], { start, end });
    expect(sameDay.deadlineOffsetDays).toBeNull();
    expect(sameDay.reminderOffsetDays).toBeNull();
    expect(sameDay.deadline).not.toBeNull();
  });

  it('seeds a target, phone, email and the 2nd-weekday repeat, each only where it applies', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({
      targetCount: 8, targetUnit: 'glasses', quotaReminders: true, phoneNumber: '555', emailAddress: 'a@b.c',
      recurrenceType: 'monthly', recurrenceDays: [2], recurrenceWeekOrdinal: 2,
    })], noAnchors);
    expect(draft).toMatchObject({ targetCount: 8, targetUnit: 'glasses', quotaReminders: true, phoneNumber: '555', emailAddress: 'a@b.c', recurrenceWeekOrdinal: 2 });
    // An ordinal means nothing on a weekly repeat, and a target's options
    // nothing without the target.
    const [weekly] = buildDraftsFromTemplate([makeItem({ recurrenceType: 'weekly', recurrenceWeekOrdinal: 2, quotaReminders: true, targetUnit: 'x' })], noAnchors);
    expect(weekly).toMatchObject({ recurrenceWeekOrdinal: null, quotaReminders: false, targetUnit: null, targetCount: null });
  });

  it('seeds a ramp-up only on a plain counted target', () => {
    const ramp = { targetCount: 10, quotaRampStep: 2, quotaRampEvery: 3, quotaRampGoal: 30 };
    expect(buildDraftsFromTemplate([makeItem({ recurrenceType: 'daily', ...ramp })], noAnchors)[0])
      .toMatchObject({ quotaRampStep: 2, quotaRampEvery: 3, quotaRampGoal: 30 });
    // No target, or one that rides the day out, has nothing for a ramp to move.
    expect(buildDraftsFromTemplate([makeItem({ recurrenceType: 'daily', ...ramp, targetCount: null })], noAnchors)[0].quotaRampStep).toBeFalsy();
    expect(buildDraftsFromTemplate([makeItem({ recurrenceType: 'daily', ...ramp, allowOvershoot: true })], noAnchors)[0].quotaRampStep).toBeFalsy();
  });

  it('seeds a chain step per repeat only on a chain that repeats', () => {
    const chain = { chainEnabled: true, chainItems: [{ id: 'a', title: 'A', estimatedMinutes: null }, { id: 'b', title: 'B', estimatedMinutes: null }], chainStepOnSchedule: true };
    expect(buildDraftsFromTemplate([makeItem({ ...chain, recurrenceType: 'daily' })], noAnchors)[0].chainStepOnSchedule).toBe(true);
    expect(buildDraftsFromTemplate([makeItem(chain)], noAnchors)[0].chainStepOnSchedule).toBe(false);
  });

  it('reads a target below two, and a blocker on the item itself, as none', () => {
    expect(normalizeTemplateItem({ targetCount: 1 }).targetCount).toBeNull();
    expect(normalizeTemplateItem({ id: 'x', blockedByItemIds: ['x', 'y', 'y'] }).blockedByItemIds).toEqual(['y']);
  });

  it('seeds the task with the item difficulty', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({ difficulty: 'hard' })], noAnchors);
    expect(draft.difficulty).toBe('hard');
  });

  it('seeds "If the day is full", and no answer when the item has none', () => {
    const [waits] = buildDraftsFromTemplate([makeItem({ slotIn: true })], noAnchors);
    expect(waits.slotIn).toBe(true);
    const [keeps] = buildDraftsFromTemplate([makeItem({ slotIn: false })], noAnchors);
    expect(keeps.slotIn).toBe(false);
    const [plain] = buildDraftsFromTemplate([makeItem()], noAnchors);
    expect(plain.slotIn).toBeNull();
    expect(normalizeTemplateItem({}).slotIn).toBeNull();
  });

  it('seeds a weather wait on a one-off item, and an older item without one reads as none', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({ weatherWait: 'sunny' })], noAnchors);
    expect(draft.weatherWait).toBe('sunny');
    const [plain] = buildDraftsFromTemplate([makeItem()], noAnchors);
    expect(plain.weatherWait).toBeNull();
    expect(normalizeTemplateItem({}).weatherWait).toBeNull();
  });

  it('seeds no weather wait on an item that repeats or is a chain', () => {
    const [repeating] = buildDraftsFromTemplate([makeItem({ weatherWait: 'sunny', recurrenceType: 'daily' })], noAnchors);
    expect(repeating.weatherWait).toBeNull();
    const [chain] = buildDraftsFromTemplate([makeItem({ weatherWait: 'rainy', chainEnabled: true })], noAnchors);
    expect(chain.weatherWait).toBeNull();
  });

  it('carries a link onto the draft, and an older item without one reads as none', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({ linkUrl: 'https://example.com/book' })], noAnchors);
    expect(draft.linkUrl).toBe('https://example.com/book');
    const [plain] = buildDraftsFromTemplate([makeItem()], noAnchors);
    expect(plain.linkUrl).toBeNull();
  });

  it('carries a location onto the draft, and an older item without one reads as none', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({ location: '156 William Street' })], noAnchors);
    expect(draft.location).toBe('156 William Street');
    const [plain] = buildDraftsFromTemplate([makeItem()], noAnchors);
    expect(plain.location).toBeNull();
  });

  it('carries a gate onto the draft', () => {
    // A morning-routine template whose point is that nothing else happens
    // before the walk would otherwise hand out tasks that gate nothing.
    const [draft] = buildDraftsFromTemplate([makeItem({ gatesApps: true })], noAnchors);
    expect(draft.gatesApps).toBe(true);
  });

  it('carries the apps-blocked cost onto the draft, but never a charge', () => {
    // A morning-routine template whose point is that the walk costs something
    // would otherwise hand out tasks that cost nothing. There is no
    // penaltyFiredAt to carry: the cost is configuration, the charge is not.
    const item = makeItem({ penaltyMinutes: 120, penaltyCutoffTime: '08:00' });
    const [draft] = buildDraftsFromTemplate([item], noAnchors);
    expect(draft.penaltyMinutes).toBe(120);
    expect(draft.penaltyCutoffTime).toBe('08:00');
    expect('penaltyFiredAt' in draft).toBe(false);
  });

  it('maps all item fields onto the draft, resolved against the start anchor', () => {
    const item = makeItem({
      title: 'Pick up rental car',
      notes: 'Take photos of existing damage',
      anchor: 'start',
      dueOffsetDays: -1,
      deferOffsetDays: -2,
      timeSegments: ['afternoon'],
      tags: ['travel', 'car'],
      category: 'Errands',
      priority: 2,
      effort: 1,
    });
    const [draft] = buildDraftsFromTemplate([item], { start, end: null });
    expect(draft.title).toBe('Pick up rental car');
    expect(draft.notes).toBe('Take photos of existing damage');
    expect(new Date(draft.dueDate!).getDate()).toBe(19);
    expect(new Date(draft.deferUntil!).getDate()).toBe(18);
    expect(draft.timeSegments).toEqual(['afternoon']);
    expect(draft.tags).toEqual(['travel', 'car']);
    expect(draft.category).toBe('Errands');
    expect(draft.priority).toBe(2);
    expect(draft.effort).toBe(1);
  });

  it('resolves items anchored to "end" against the end anchor', () => {
    const item = makeItem({ anchor: 'end', dueOffsetDays: -2 });
    const [draft] = buildDraftsFromTemplate([item], { start, end });
    expect(new Date(draft.dueDate!).getDate()).toBe(25);
  });

  it('ignores the start anchor for an item anchored to "end"', () => {
    const item = makeItem({ anchor: 'end', dueOffsetDays: 0 });
    const [draft] = buildDraftsFromTemplate([item], { start, end: null });
    expect(draft.dueDate).toBeNull();
  });

  it('copies tags and timeSegments rather than aliasing the item arrays', () => {
    const item = makeItem({ tags: ['travel'], timeSegments: ['morning'] });
    const [draft] = buildDraftsFromTemplate([item], { start, end: null });
    expect(draft.tags).not.toBe(item.tags);
    expect(draft.timeSegments).not.toBe(item.timeSegments);
  });

  it('leaves dates null when no anchor is picked, even with offsets', () => {
    const item = makeItem({ dueOffsetDays: 0, deferOffsetDays: -1 });
    const [draft] = buildDraftsFromTemplate([item], noAnchors);
    expect(draft.dueDate).toBeNull();
    expect(draft.deferUntil).toBeNull();
  });

  it('builds one draft per item, in order', () => {
    const drafts = buildDraftsFromTemplate(
      [makeItem({ id: 'a', title: 'A' }), makeItem({ id: 'b', title: 'B' })],
      noAnchors
    );
    expect(drafts.map(d => d.title)).toEqual(['A', 'B']);
  });

  it('carries chainIndex onto the draft, so a task can start mid-chain (#788)', () => {
    const item = makeItem({
      chainEnabled: true,
      chainItems: [{ id: 'c1', title: 'Warm up', estimatedMinutes: null }, { id: 'c2', title: 'Main set', estimatedMinutes: null }],
      chainIndex: 1,
    });
    const [draft] = buildDraftsFromTemplate([item], noAnchors);
    expect(draft.chainIndex).toBe(1);
  });

  it('carries deliverableKind onto the draft, so an applied item asks on completion (#1471)', () => {
    const [draft] = buildDraftsFromTemplate([makeItem({ deliverableKind: 'date' })], noAnchors);
    expect(draft.deliverableKind).toBe('date');
  });

  it('leaves deliverableKind null for an ordinary item', () => {
    const [draft] = buildDraftsFromTemplate([makeItem()], noAnchors);
    expect(draft.deliverableKind).toBeNull();
  });

  it('clamps chainIndex against a chain that has since shrunk', () => {
    const item = makeItem({
      chainEnabled: true,
      chainItems: [{ id: 'c1', title: 'Only step', estimatedMinutes: null }],
      chainIndex: 4,
    });
    const [draft] = buildDraftsFromTemplate([item], noAnchors);
    expect(draft.chainIndex).toBe(0);
  });

  it('defaults chainIndex to 0 for an item with no chain steps', () => {
    const [draft] = buildDraftsFromTemplate([makeItem()], noAnchors);
    expect(draft.chainIndex).toBe(0);
  });
});

describe('formatOffsetLabel', () => {
  it.each([
    [null, 'No date'],
    [0, 'Same day'],
    [-1, '1 day before'],
    [-3, '3 days before'],
    [1, '1 day after'],
    [2, '2 days after'],
  ] as Array<[number | null, string]>)('formats %p as %p', (offset, label) => {
    expect(formatOffsetLabel(offset)).toBe(label);
  });
});

describe('formatMinutesOffset', () => {
  it('formats whole days', () => {
    expect(formatMinutesOffset(1440)).toBe('1 day before');
    expect(formatMinutesOffset(2880)).toBe('2 days before');
  });

  it('formats whole hours', () => {
    expect(formatMinutesOffset(60)).toBe('1 hour before');
    expect(formatMinutesOffset(120)).toBe('2 hours before');
  });

  it('falls back to raw minutes otherwise', () => {
    expect(formatMinutesOffset(45)).toBe('45 min before');
    expect(formatMinutesOffset(90)).toBe('90 min before');
  });
});

describe('anchorLabel', () => {
  it('labels "start" and "end"', () => {
    expect(anchorLabel('start')).toBe('Start date');
    expect(anchorLabel('end')).toBe('End date');
  });
});

describe('formatOffsetWithAnchor', () => {
  // A trip template's anchors are the days you leave and get back.
  it('names a trip template\'s anchors as leaving and coming back', () => {
    expect(formatOffsetWithAnchor(-42, 'start', true)).toBe('42 days before leaving');
    expect(formatOffsetWithAnchor(1, 'end', true)).toBe("1 day after you’re back");
    expect(formatOffsetWithAnchor(0, 'start', true)).toBe('The day you leave');
  });

  it.each([
    [null, 'start', 'No date'],
    [0, 'start', 'On start date'],
    [0, 'end', 'On end date'],
    [-1, 'start', '1 day before start date'],
    [-3, 'end', '3 days before end date'],
    [1, 'start', '1 day after start date'],
    [2, 'end', '2 days after end date'],
  ] as Array<[number | null, TemplateAnchor, string]>)('formats %p / %p as %p', (offset, anchor, label) => {
    expect(formatOffsetWithAnchor(offset, anchor)).toBe(label);
  });
});

const makeTemplate = (overrides: Partial<TaskTemplate> = {}): TaskTemplate => ({
  id: 'tpl-1',
  name: 'Template',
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

const refItem = (id: string, refTemplateId: string, overrides: Partial<TemplateItem> = {}) =>
  makeItem({ id, refTemplateId, refTemplateName: refTemplateId, ...overrides });

describe('wouldCreateCycle', () => {
  it('flags self-reference', () => {
    expect(wouldCreateCycle([makeTemplate({ id: 'a' })], 'a', 'a')).toBe(true);
  });

  it('flags a direct 2-hop cycle (A -> B, adding B -> A)', () => {
    const templates = [
      makeTemplate({ id: 'a', items: [refItem('a1', 'b')] }),
      makeTemplate({ id: 'b', items: [] }),
    ];
    // A already references B, so adding B -> A would close the loop.
    expect(wouldCreateCycle(templates, 'b', 'a')).toBe(true);
    // But B -> some unrelated template C is fine.
    const withC = [...templates, makeTemplate({ id: 'c', items: [] })];
    expect(wouldCreateCycle(withC, 'b', 'c')).toBe(false);
  });

  it('flags a 3-hop cycle (A -> B -> C, adding C -> A)', () => {
    const templates = [
      makeTemplate({ id: 'a', items: [refItem('a1', 'b')] }),
      makeTemplate({ id: 'b', items: [refItem('b1', 'c')] }),
      makeTemplate({ id: 'c', items: [] }),
    ];
    expect(wouldCreateCycle(templates, 'c', 'a')).toBe(true);
  });

  it('does not flag a non-cyclic chain', () => {
    const templates = [
      makeTemplate({ id: 'a', items: [refItem('a1', 'b')] }),
      makeTemplate({ id: 'b', items: [refItem('b1', 'c')] }),
      makeTemplate({ id: 'c', items: [] }),
    ];
    expect(wouldCreateCycle(templates, 'a', 'c')).toBe(false);
    expect(wouldCreateCycle(templates, 'b', 'c')).toBe(false);
  });
});

describe('getDirectBrokenRefItemIds / templateHasBrokenRefs', () => {
  it('flags a directly dangling reference', () => {
    const template = makeTemplate({ id: 'trip', items: [refItem('t1', 'missing')] });
    const templatesById = new Map([[template.id, template]]);
    expect(getDirectBrokenRefItemIds(template, templatesById)).toEqual(new Set(['t1']));
    expect(templateHasBrokenRefs(template, templatesById)).toBe(true);
  });

  it('flags a transitively broken reference without flagging it directly', () => {
    const packing = makeTemplate({ id: 'packing', items: [refItem('p1', 'missing')] });
    const trip = makeTemplate({ id: 'trip', items: [refItem('t1', 'packing')] });
    const templatesById = new Map([[packing.id, packing], [trip.id, trip]]);
    expect(getDirectBrokenRefItemIds(trip, templatesById)).toEqual(new Set());
    expect(templateHasBrokenRefs(trip, templatesById)).toBe(true);
  });

  it('does not flag a healthy reference', () => {
    const packing = makeTemplate({ id: 'packing', items: [makeItem({ id: 'p1' })] });
    const trip = makeTemplate({ id: 'trip', items: [refItem('t1', 'packing')] });
    const templatesById = new Map([[packing.id, packing], [trip.id, trip]]);
    expect(templateHasBrokenRefs(trip, templatesById)).toBe(false);
  });

  it('does not infinite-loop on cyclic data', () => {
    const a = makeTemplate({ id: 'a', items: [refItem('a1', 'b')] });
    const b = makeTemplate({ id: 'b', items: [refItem('b1', 'a')] });
    const templatesById = new Map([[a.id, a], [b.id, b]]);
    expect(() => templateHasBrokenRefs(a, templatesById)).not.toThrow();
    expect(templateHasBrokenRefs(a, templatesById)).toBe(false);
  });
});

describe('findTemplatesReferencing', () => {
  it('finds every template that directly references the target', () => {
    const packing = makeTemplate({ id: 'packing' });
    const trip = makeTemplate({ id: 'trip', items: [refItem('t1', 'packing')] });
    const move = makeTemplate({ id: 'move', items: [refItem('m1', 'packing')] });
    const unrelated = makeTemplate({ id: 'unrelated' });
    const result = findTemplatesReferencing([packing, trip, move, unrelated], 'packing');
    expect(result.map(t => t.id).sort()).toEqual(['move', 'trip']);
  });

  it('returns [] when nothing references the target', () => {
    const packing = makeTemplate({ id: 'packing' });
    expect(findTemplatesReferencing([packing], 'packing')).toEqual([]);
  });
});

describe('expandTemplateItems / buildDraftsFromTemplateTree', () => {
  const end = new Date('2026-06-27T09:00:00');

  it('expands a nested template reference into its own leaf items', () => {
    const packing = makeTemplate({
      id: 'packing',
      items: [
        makeItem({ id: 'p1', title: 'Pack bag', anchor: 'end', dueOffsetDays: -1 }),
        makeItem({ id: 'p2', title: 'Charger' }),
      ],
    });
    const trip = makeTemplate({
      id: 'trip',
      items: [
        makeItem({ id: 't1', title: 'Book flights' }),
        refItem('t2', 'packing'),
      ],
    });
    const templatesById = new Map([[packing.id, packing], [trip.id, trip]]);
    const selected = new Set(['t1', 't2', 'p1', 'p2']);

    const expanded = expandTemplateItems(trip.items, trip.id, selected, templatesById);
    expect(expanded.map(e => e.item.title)).toEqual(['Book flights', 'Pack bag', 'Charger']);
    expect(expanded.filter(e => e.sourceTemplateId === 'packing')).toHaveLength(2);

    const drafts = buildDraftsFromTemplateTree(expanded, { start: null, end });
    expect(new Date(drafts[1].dueDate!).getDate()).toBe(26);
  });

  it('contributes zero leaves for a deleted or empty nested template', () => {
    const trip = makeTemplate({ id: 'trip', items: [refItem('t1', 'missing')] });
    const templatesById = new Map([[trip.id, trip]]);
    const expanded = expandTemplateItems(trip.items, trip.id, new Set(['t1']), templatesById);
    expect(expanded).toEqual([]);
  });

  it('only expands the selected descendant leaves', () => {
    const packing = makeTemplate({
      id: 'packing',
      items: [makeItem({ id: 'p1', title: 'Pack bag' }), makeItem({ id: 'p2', title: 'Charger' })],
    });
    const trip = makeTemplate({ id: 'trip', items: [refItem('t1', 'packing')] });
    const templatesById = new Map([[packing.id, packing], [trip.id, trip]]);
    const expanded = expandTemplateItems(trip.items, trip.id, new Set(['t1', 'p1']), templatesById);
    expect(expanded.map(e => e.item.title)).toEqual(['Pack bag']);
  });

  // Identical copies can't be told apart by a selection keyed by item id, and
  // the run's gate wiring keys by item id too, so a template reached twice
  // contributes its items once.
  it('expands a template reached twice only once', () => {
    const shared = makeTemplate({ id: 's', items: [makeItem({ id: 's1', title: 'Charger' })] });
    const mid = makeTemplate({ id: 'm', items: [refItem('m1', 's')] });
    const top = makeTemplate({ id: 't', items: [refItem('t1', 's'), refItem('t2', 's'), refItem('t3', 'm')] });
    const templatesById = new Map([[shared.id, shared], [mid.id, mid], [top.id, top]]);
    const expanded = expandTemplateItems(top.items, top.id, new Set(['t1', 't2', 't3', 'm1', 's1']), templatesById);
    expect(expanded.map(e => e.item.title)).toEqual(['Charger']);
  });

  it('does not infinite-loop on a cyclic reference', () => {
    const a = makeTemplate({ id: 'a', items: [refItem('a1', 'b')] });
    const b = makeTemplate({ id: 'b', items: [refItem('b1', 'a')] });
    const templatesById = new Map([[a.id, a], [b.id, b]]);
    const expanded = expandTemplateItems(a.items, a.id, new Set(['a1', 'b1']), templatesById);
    expect(expanded).toEqual([]);
  });
});

describe('buildApplyTree / flattenApplyTree / expandSelectionWithAncestors', () => {
  it('builds a nested tree and flattens it back to leaves', () => {
    const packing = makeTemplate({
      id: 'packing',
      items: [makeItem({ id: 'p1', title: 'Pack bag' })],
    });
    const trip = makeTemplate({
      id: 'trip',
      items: [makeItem({ id: 't1', title: 'Book flights' }), refItem('t2', 'packing')],
    });
    const templatesById = new Map([[packing.id, packing], [trip.id, trip]]);

    const tree = buildApplyTree(trip.items, trip.id, templatesById);
    expect(tree).toHaveLength(2);
    expect(tree[1].children.map(c => c.item.title)).toEqual(['Pack bag']);
    expect(tree[1].broken).toBe(false);

    const leaves = flattenApplyTree(tree);
    expect(leaves.map(l => l.item.title)).toEqual(['Book flights', 'Pack bag']);
  });

  it('marks a node broken when its target is missing, contributing no children', () => {
    const trip = makeTemplate({ id: 'trip', items: [refItem('t1', 'missing')] });
    const templatesById = new Map([[trip.id, trip]]);
    const tree = buildApplyTree(trip.items, trip.id, templatesById);
    expect(tree[0].broken).toBe(true);
    expect(tree[0].children).toEqual([]);
    expect(flattenApplyTree(tree)).toEqual([]);
  });

  it('expandSelectionWithAncestors adds the ref item id whenever any descendant leaf is selected', () => {
    const packing = makeTemplate({
      id: 'packing',
      items: [makeItem({ id: 'p1' }), makeItem({ id: 'p2' })],
    });
    const trip = makeTemplate({ id: 'trip', items: [refItem('t2', 'packing')] });
    const templatesById = new Map([[packing.id, packing], [trip.id, trip]]);
    const tree = buildApplyTree(trip.items, trip.id, templatesById);

    const flat = expandSelectionWithAncestors(tree, new Set(['p1']));
    expect(flat).toEqual(new Set(['t2', 'p1']));

    const none = expandSelectionWithAncestors(tree, new Set());
    expect(none).toEqual(new Set());
  });
});

describe('extractPlaceholders', () => {
  // A rotation member's blank is substituted at apply time, so it has to be
  // asked for too, or it always comes out empty.
  it('reads blanks in rotation members', () => {
    const item = normalizeTemplateItem({ title: 'Weekly cleaning', rotationEnabled: true, rotationItems: [
      { id: 'r1', title: 'Clean {room}' },
      { id: 'r2', title: 'Hoover' },
    ] as TemplateItem['rotationItems'] });
    expect(extractPlaceholders([item])).toEqual(['room']);
    expect(itemPlaceholders(item)).toEqual(['room']);
  });

  it("reads a blank that appears only in an item's location", () => {
    expect(extractPlaceholders([makeItem({ title: 'Check in', location: '{hotel}' })])).toEqual(['hotel']);
  });

  it('returns distinct names in first-appearance order', () => {
    const items = [
      makeItem({ id: 'i1', title: 'Book {where}' }),
      makeItem({ id: 'i2', title: 'Tell {who} about {where}' }),
    ];
    expect(extractPlaceholders(items)).toEqual(['where', 'who']);
  });

  it('reads notes, subtasks and chain steps too', () => {
    const items = [makeItem({
      title: 'Pack',
      notes: 'for {trip}',
      subtasks: [{ id: 's1', title: 'Charge the {device}' }],
      chainItems: [{ id: 'c1', title: 'Confirm with {who}', estimatedMinutes: null }],
    })];
    expect(extractPlaceholders(items)).toEqual(['trip', 'device', 'who']);
  });

  it("reads a chain step's own note", () => {
    const items = [makeItem({
      title: 'Party',
      chainItems: [{ id: 'c1', title: 'Shop', estimatedMinutes: null, notes: 'Bring {gift}' }],
    })];
    expect(extractPlaceholders(items)).toEqual(['gift']);
  });

  it('excludes the reserved run placeholder, which is bound to the run name', () => {
    expect(extractPlaceholders([makeItem({ title: 'Put in for PTO for {run}' })])).toEqual([]);
  });

  it('matches case-insensitively and normalizes to lowercase', () => {
    expect(extractPlaceholders([makeItem({ title: '{Where} then {WHERE}' })])).toEqual(['where']);
  });

  it('ignores braces that are not placeholders', () => {
    expect(extractPlaceholders([makeItem({ title: 'Fix {} and {2} and {' })])).toEqual([]);
  });
});

describe('itemPlaceholders', () => {
  it('reads every field of one item, in first-appearance order', () => {
    const item = makeItem({
      title: 'Pack for {where}',
      notes: 'ask {who}',
      location: '{hotel}, {where}',
      subtasks: [{ id: 's1', title: 'Charge the {device}' }],
      chainItems: [{ id: 'c1', title: 'Confirm with {who}', estimatedMinutes: null }],
    });
    expect(itemPlaceholders(item)).toEqual(['where', 'who', 'hotel', 'device']);
  });

  // The apply sheet hides `run` (it's bound to the run name); the editor can't,
  // or a title that is nothing but `{run}` would show as having no blanks.
  it('includes run, unlike extractPlaceholders', () => {
    const item = makeItem({ title: 'Put in for PTO for {run}' });
    expect(itemPlaceholders(item)).toEqual(['run']);
    expect(extractPlaceholders([item])).toEqual([]);
  });
});

describe('normalizePlaceholderName', () => {
  it('lowercases, trims and unwraps braces the user typed', () => {
    expect(normalizePlaceholderName('  {Where}  ')).toBe('where');
    expect(normalizePlaceholderName('Who Is Coming')).toBe('who is coming');
  });

  it('collapses inner whitespace so the name matches what the pattern reads back', () => {
    expect(normalizePlaceholderName('who  is\tcoming')).toBe('who is coming');
  });

  it('refuses a name the pattern would not match again', () => {
    expect(normalizePlaceholderName('')).toBeNull();
    expect(normalizePlaceholderName('   ')).toBeNull();
    expect(normalizePlaceholderName('2 nights')).toBeNull();  // must start with a letter
    expect(normalizePlaceholderName('where?')).toBeNull();
    expect(normalizePlaceholderName('a{b}c')).toBeNull();
  });

  it('accepts a name that survives a round trip through the extractor', () => {
    const name = normalizePlaceholderName('{Check-in Date}')!;
    expect(extractPlaceholders([makeItem({ title: `Book {${name}}` })])).toEqual([name]);
  });
});

describe('withPlaceholder', () => {
  it('appends the token to a title', () => {
    expect(withPlaceholder('Book flights', 'where')).toBe('Book flights {where}');
  });

  it('is the whole title when there was none', () => {
    expect(withPlaceholder('', 'where')).toBe('{where}');
    expect(withPlaceholder('   ', 'where')).toBe('{where}');
  });

  it('leaves a name the text already declares where the user put it', () => {
    expect(withPlaceholder('Book {where} flights', 'where')).toBe('Book {where} flights');
    expect(withPlaceholder('Book {Where} flights', 'where')).toBe('Book {Where} flights');
  });

  it('does not double the space before the token', () => {
    expect(withPlaceholder('Book flights ', 'where')).toBe('Book flights {where}');
  });
});

describe('withoutPlaceholder', () => {
  it('removes the token and tidies what it left behind', () => {
    expect(withoutPlaceholder('Book flights to {where}', 'where')).toBe('Book flights to');
    expect(withoutPlaceholder('Pack {what} bags', 'what')).toBe('Pack bags');
    expect(withoutPlaceholder('Call {who}, then pack', 'who')).toBe('Call, then pack');
  });

  it('leaves other blanks alone', () => {
    expect(withoutPlaceholder('Tell {who} about {where}', 'who')).toBe('Tell about {where}');
  });

  it('matches case-insensitively, like every other read', () => {
    expect(withoutPlaceholder('Book {Where}', 'where')).toBe('Book');
  });

  // Same guarantee substitutePlaceholders makes: text this doesn't touch is
  // never quietly reformatted.
  it('returns text that never declared the name byte for byte', () => {
    expect(withoutPlaceholder('Buy  tickets  -', 'where')).toBe('Buy  tickets  -');
    expect(withoutPlaceholder('Book {other}', 'where')).toBe('Book {other}');
  });
});

describe('placeholder arithmetic', () => {
  const values = { nights: '7', where: 'Denver' };

  it('does the sum a packing list actually needs', () => {
    expect(substitutePlaceholders('Pack {nights} shirts', values)).toBe('Pack 7 shirts');
    expect(substitutePlaceholders('Pack {nights - 2} sweaters', values)).toBe('Pack 5 sweaters');
    expect(substitutePlaceholders('Pack {nights + 1} pairs of socks', values)).toBe('Pack 8 pairs of socks');
    expect(substitutePlaceholders('Pack {nights * 2} snacks', values)).toBe('Pack 14 snacks');
  });

  // Three and a half pairs of jeans means four — coming up short is the failure
  // that matters when the answer is what to put in a bag.
  it('rounds a fraction up', () => {
    expect(substitutePlaceholders('Pack {nights / 2} pairs of jeans', values)).toBe('Pack 4 pairs of jeans');
    expect(substitutePlaceholders('Pack {nights / 7} bags', values)).toBe('Pack 1 bags');
  });

  it('never goes below zero', () => {
    expect(substitutePlaceholders('Pack {nights - 20} sweaters', values)).toBe('Pack 0 sweaters');
  });

  it('writes the answer verbatim when no arithmetic is asked for', () => {
    expect(substitutePlaceholders('Book a hotel in {where}', values)).toBe('Book a hotel in Denver');
  });

  it('drops a sum it can\'t do rather than printing one that\'s wrong', () => {
    expect(substitutePlaceholders('Pack {where - 2} shirts', values)).toBe('Pack shirts');
    expect(substitutePlaceholders('Pack {missing / 2} shirts', values)).toBe('Pack shirts');
    expect(substitutePlaceholders('Pack {nights / 0} shirts', values)).toBe('Pack shirts');
  });

  it('spaces around the operator are optional', () => {
    expect(substitutePlaceholders('{nights-2} and {nights - 2}', values)).toBe('5 and 5');
  });

  it('reports the blank a sum reads, so it\'s asked for once', () => {
    const item = makeItem({ title: 'Pack {nights} shirts', notes: 'and {nights / 2} pairs of jeans' });
    expect(extractPlaceholders([item])).toEqual(['nights']);
  });

  it('refuses to mint a blank whose name would read as a sum', () => {
    expect(normalizePlaceholderName('nights-2')).toBeNull();
    expect(normalizePlaceholderName('check-in')).toBe('check-in');
  });

  it('takes the sums with the blank when it\'s removed', () => {
    expect(withoutPlaceholder('Pack {nights / 2} pairs of jeans', 'nights')).toBe('Pack pairs of jeans');
  });
});

describe('placeholder cap', () => {
  it('limits a count to the ceiling', () => {
    expect(substitutePlaceholders('Pack {days + 1 max 7} shirts', { days: '14' })).toBe('Pack 7 shirts');
    expect(substitutePlaceholders('Pack {days + 1 max 7} shirts', { days: '3' })).toBe('Pack 4 shirts');
  });

  it('rounds up before capping', () => {
    expect(substitutePlaceholders('{days / 2 max 3}', { days: '5' })).toBe('3');
    expect(substitutePlaceholders('{days / 2 max 9}', { days: '5' })).toBe('3');
  });

  it('works without an operator', () => {
    expect(substitutePlaceholders('Pack {days max 7} shirts', { days: '10' })).toBe('Pack 7 shirts');
  });

  it('drops a cap on a non-number or a blank answer', () => {
    expect(substitutePlaceholders('Pack {days max 7} shirts', { days: 'lots' })).toBe('Pack shirts');
    expect(substitutePlaceholders('Pack {days max 7} shirts', {})).toBe('Pack shirts');
  });

  it('reads the blank once and refuses it as a name', () => {
    expect(extractPlaceholders([makeItem({ title: '{days} and {days + 1 max 7}' })])).toEqual(['days']);
    expect(normalizePlaceholderName('days max 7')).toBeNull();
    expect(normalizePlaceholderName('maximum days')).toBe('maximum days');
  });
});

describe('placeholder choice switch', () => {
  const title = 'Pack {laundry access = Yes ? days / 2 : days + 1} shirts';

  it('picks the branch the answer names, case-insensitively', () => {
    expect(substitutePlaceholders(title, { 'laundry access': 'Yes', days: '8' })).toBe('Pack 4 shirts');
    expect(substitutePlaceholders(title, { 'laundry access': 'yes', days: '8' })).toBe('Pack 4 shirts');
    expect(substitutePlaceholders(title, { 'laundry access': 'No', days: '8' })).toBe('Pack 9 shirts');
  });

  it('rounds up and honors a cap inside a branch', () => {
    expect(substitutePlaceholders(title, { 'laundry access': 'Yes', days: '7' })).toBe('Pack 4 shirts');
    expect(substitutePlaceholders('{w = Work ? days max 5 : days max 9}', { w: 'Work', days: '12' })).toBe('5');
  });

  it('accepts a literal number as a branch', () => {
    expect(substitutePlaceholders('Pack {pool = Yes ? 2 : days} suits', { pool: 'Yes', days: '3' })).toBe('Pack 2 suits');
    expect(substitutePlaceholders('Pack {pool = Yes ? 2 : days} suits', { pool: 'No', days: '3' })).toBe('Pack 3 suits');
  });

  it('drops the token when the answer or the chosen branch is blank', () => {
    expect(substitutePlaceholders(title, { days: '8' })).toBe('Pack shirts');
    expect(substitutePlaceholders(title, { 'laundry access': 'Yes' })).toBe('Pack shirts');
  });

  it('reports every blank it reads and drops with any of them', () => {
    const item = makeItem({ title });
    expect(extractPlaceholders([item])).toEqual(['laundry access', 'days']);
    expect(withoutPlaceholder(title, 'days')).toBe('Pack shirts');
  });

  it('asks for a blank used only in a variant, and for {run} there', () => {
    const item = makeItem({
      title: 'Pack shirts',
      variants: [{ questionId: 'q', answer: 'Yes', title: 'Pack {count} shirts for {run}' }],
    });
    expect(extractPlaceholders([item])).toEqual(['count']);
    expect(declaresRunPlaceholder([item])).toBe(true);
  });

  it('leaves a malformed switch as literal text', () => {
    expect(substitutePlaceholders('Fix {a = b ? c} here', { a: 'b', c: '1' })).toBe('Fix {a = b ? c} here');
  });
});

describe('substitutePlaceholders', () => {
  it('substitutes a value', () => {
    expect(substitutePlaceholders('Book {where}', { where: 'Denver' })).toBe('Book Denver');
  });

  it('matches the name case-insensitively', () => {
    expect(substitutePlaceholders('Book {Where}', { where: 'Denver' })).toBe('Book Denver');
  });

  // The other half of case-insensitive: a caller (the MCP server, a question
  // named as typed) can hand over a capitalised key.
  it('reads a value keyed with capitals', () => {
    expect(substitutePlaceholders('Pack {nights} socks', { Nights: '7' })).toBe('Pack 7 socks');
    expect(substitutePlaceholders('Book {where}', { ' Where ': 'Denver' })).toBe('Book Denver');
  });

  it('replaces every occurrence', () => {
    expect(substitutePlaceholders('{x} and {x}', { x: 'a' })).toBe('a and a');
  });

  it('leaves text with no placeholders byte for byte, including odd spacing', () => {
    expect(substitutePlaceholders('Buy  tickets  -', {})).toBe('Buy  tickets  -');
  });

  it('drops an unfilled placeholder rather than leaving a literal brace in a task title', () => {
    expect(substitutePlaceholders('Put in for PTO for {what}', {})).toBe('Put in for PTO for');
    expect(substitutePlaceholders('Put in for PTO for {what}', { what: '   ' })).toBe('Put in for PTO for');
  });

  it('tidies the gap and the dangling separator a dropped value leaves behind', () => {
    expect(substitutePlaceholders('Pack {what} bags', {})).toBe('Pack bags');
    expect(substitutePlaceholders('Book flights — {where}', {})).toBe('Book flights');
    expect(substitutePlaceholders('Call {who}, then pack', {})).toBe('Call, then pack');
  });

  it('trims the value it substitutes', () => {
    expect(substitutePlaceholders('Book {where}', { where: '  Denver  ' })).toBe('Book Denver');
  });

  it('is not left stateful by a previous call (the pattern is a /g regex)', () => {
    const text = 'Book {where}';
    expect(substitutePlaceholders(text, { where: 'A' })).toBe('Book A');
    expect(substitutePlaceholders(text, { where: 'B' })).toBe('Book B');
    expect(substitutePlaceholders(text, { where: 'C' })).toBe('Book C');
  });
});

describe('substituteDraftPlaceholders', () => {
  it('fills a location, and drops one that was only an unfilled blank', () => {
    expect(substituteDraftPlaceholders({ location: '{hotel}, {where}' }, { hotel: 'The Brown', where: 'Denver' }).location)
      .toBe('The Brown, Denver');
    expect(substituteDraftPlaceholders({ location: '{hotel}' }, {}).location).toBeNull();
    expect(substituteDraftPlaceholders({ location: null }, {}).location).toBeNull();
  });

  it('substitutes into title, notes and chain steps', () => {
    const out = substituteDraftPlaceholders({
      title: 'Pack for {trip}',
      notes: 'ask {who}',
      chainItems: [{ id: 'c1', title: 'Confirm {who}', estimatedMinutes: null }],
    }, { trip: 'Denver', who: 'Dan', when: 'Friday' });
    expect(out.title).toBe('Pack for Denver');
    expect(out.notes).toBe('ask Dan');
    expect(out.chainItems).toEqual([{ id: 'c1', title: 'Confirm Dan', estimatedMinutes: null }]);
  });

  it("substitutes into a chain step's note, and leaves a step with none alone", () => {
    const out = substituteDraftPlaceholders({
      chainItems: [
        { id: 'c1', title: 'Shop', estimatedMinutes: null, notes: 'Bring {gift}' },
        { id: 'c2', title: 'Go', estimatedMinutes: null },
      ],
    }, { gift: 'wine' });
    expect(out.chainItems).toEqual([
      { id: 'c1', title: 'Shop', estimatedMinutes: null, notes: 'Bring wine' },
      { id: 'c2', title: 'Go', estimatedMinutes: null },
    ]);
  });

  it('leaves an absent title/notes/chain absent rather than turning it into a blank string', () => {
    expect(substituteDraftPlaceholders({ dueDate: null }, {})).toEqual({ dueDate: null });
  });
});

describe('declaresRunPlaceholder', () => {
  it('is true when {run} appears anywhere on an item', () => {
    expect(declaresRunPlaceholder([makeItem({ title: 'PTO for {run}' })])).toBe(true);
    expect(declaresRunPlaceholder([makeItem({ notes: 'for {run}' })])).toBe(true);
    expect(declaresRunPlaceholder([makeItem({ location: '{run} venue' })])).toBe(true);
    expect(declaresRunPlaceholder([makeItem({
      subtasks: [{ id: 's', title: '{run}' }],
    })])).toBe(true);
  });

  it('is false for ordinary items and for other placeholders', () => {
    expect(declaresRunPlaceholder([makeItem({ title: 'Buy tickets' })])).toBe(false);
    expect(declaresRunPlaceholder([makeItem({ title: 'Book {where}' })])).toBe(false);
  });
});

describe('usesItemGroups / resolveApplyContainer', () => {
  const grouped = makeTemplate({
    id: 'trip',
    itemGroups: [{ id: 'g1', title: 'Flights', sortOrder: 1 }],
    questions: [],
    items: [makeItem({ id: 'i1', groupId: 'g1' })],
  });
  const plain = makeTemplate({ id: 'plain', items: [makeItem({ id: 'i2' })] });
  const byId = new Map([[grouped.id, grouped], [plain.id, plain]]);

  const expandedOf = (t: TaskTemplate) => t.items.map(item => ({ item, sourceTemplateId: t.id }));

  it('detects a live item group', () => {
    expect(usesItemGroups(expandedOf(grouped), byId)).toBe(true);
    expect(usesItemGroups(expandedOf(plain), byId)).toBe(false);
  });

  it('ignores a groupId whose group no longer exists', () => {
    const orphan = makeTemplate({ id: 'orphan', items: [makeItem({ id: 'i3', groupId: 'deleted' })] });
    expect(usesItemGroups(expandedOf(orphan), new Map([[orphan.id, orphan]]))).toBe(false);
  });

  it('upgrades stack to project when item groups are in play — a stack cannot hold a stack', () => {
    expect(resolveApplyContainer('stack', expandedOf(grouped), byId)).toBe('project');
  });

  it('leaves stack alone without item groups', () => {
    expect(resolveApplyContainer('stack', expandedOf(plain), byId)).toBe('stack');
  });

  it('never changes an explicit project or none', () => {
    expect(resolveApplyContainer('project', expandedOf(grouped), byId)).toBe('project');
    expect(resolveApplyContainer('none', expandedOf(grouped), byId)).toBe('none');
  });

  it('never changes an explicit task, even with item groups in play — they flatten instead of upgrading', () => {
    expect(resolveApplyContainer('task', expandedOf(grouped), byId)).toBe('task');
  });

  it('sees item groups contributed by a nested template, not just the top-level one', () => {
    // The expanded list spans templates, so the check has to be per-source.
    const expanded = [...expandedOf(plain), ...expandedOf(grouped)];
    expect(resolveApplyContainer('stack', expanded, byId)).toBe('project');
  });
});

describe('majorityCategory', () => {
  it('is null for an empty list or when nobody names a category', () => {
    expect(majorityCategory([])).toBeNull();
    expect(majorityCategory([null, null])).toBeNull();
  });

  it('picks the one category everyone shares', () => {
    expect(majorityCategory(['Home', 'Home', 'Home'])).toBe('Home');
  });

  it('picks whichever category is named most', () => {
    expect(majorityCategory(['Home', 'Work', 'Home'])).toBe('Home');
  });

  it('breaks a tie in favor of whichever category appeared first', () => {
    expect(majorityCategory(['Work', 'Home'])).toBe('Work');
  });

  it('does not let an uncategorized minority outvote a real category', () => {
    expect(majorityCategory(['Home', 'Home', null])).toBe('Home');
  });
});

describe('findMissingRefs', () => {
  const categories = ['Errands', 'Home'];
  const tags = ['travel', 'car'];

  it('returns nothing when every name still resolves', () => {
    const item = makeItem({ category: 'Errands', tags: ['travel', 'car'] });
    expect(findMissingRefs(item, categories, tags)).toEqual([]);
  });

  it('returns nothing for an item with no category and no tags', () => {
    expect(findMissingRefs(makeItem(), categories, tags)).toEqual([]);
  });

  it('flags a category that no longer exists', () => {
    const item = makeItem({ category: 'Deleted' });
    expect(findMissingRefs(item, categories, tags)).toEqual([
      { kind: 'category', name: 'Deleted' },
    ]);
  });

  it('flags each tag that no longer exists, keeping the item order', () => {
    const item = makeItem({ tags: ['travel', 'gone', 'alsogone'] });
    expect(findMissingRefs(item, categories, tags)).toEqual([
      { kind: 'tag', name: 'gone' },
      { kind: 'tag', name: 'alsogone' },
    ]);
  });

  it('reports the category before the tags when both are missing', () => {
    const item = makeItem({ category: 'Deleted', tags: ['gone'] });
    expect(findMissingRefs(item, categories, tags)).toEqual([
      { kind: 'category', name: 'Deleted' },
      { kind: 'tag', name: 'gone' },
    ]);
  });

  it('matches exactly, the way getCategoryByName resolves a name', () => {
    // A rename to different casing leaves the old name genuinely unresolvable.
    expect(findMissingRefs(makeItem({ category: 'errands' }), categories, tags)).toEqual([
      { kind: 'category', name: 'errands' },
    ]);
  });

  it('skips a reference item, whose task fields are ignored at apply time', () => {
    const item = makeItem({
      refTemplateId: 'tpl-2',
      category: 'Deleted',
      tags: ['gone'],
    });
    expect(findMissingRefs(item, categories, tags)).toEqual([]);
  });

  it('flags everything when nothing is registered at all', () => {
    const item = makeItem({ category: 'Errands', tags: ['travel'] });
    expect(findMissingRefs(item, [], [])).toEqual([
      { kind: 'category', name: 'Errands' },
      { kind: 'tag', name: 'travel' },
    ]);
  });
});

describe('templateHasMissingRefs', () => {
  const categories = ['Home'];
  const tags = ['travel'];

  it('is false for a template whose items all resolve', () => {
    const tpl = makeTemplate({ items: [makeItem({ category: 'Home', tags: ['travel'] })] });
    expect(templateHasMissingRefs(tpl, categories, tags)).toBe(false);
  });

  it('is false for a template with no items', () => {
    expect(templateHasMissingRefs(makeTemplate({ items: [] }), categories, tags)).toBe(false);
  });

  it('is true when any one item is stale', () => {
    const tpl = makeTemplate({
      items: [makeItem({ id: 'a', category: 'Home' }), makeItem({ id: 'b', category: 'Gone' })],
    });
    expect(templateHasMissingRefs(tpl, categories, tags)).toBe(true);
  });

  it('does not recurse into a nested template — that one reports for itself', () => {
    const nested = makeTemplate({ id: 'child', items: [makeItem({ category: 'Gone' })] });
    const parent = makeTemplate({
      id: 'parent',
      items: [makeItem({ refTemplateId: nested.id, refTemplateName: 'Child' })],
    });
    expect(templateHasMissingRefs(parent, categories, tags)).toBe(false);
    expect(templateHasMissingRefs(nested, categories, tags)).toBe(true);
  });
});

describe('describeMissingRefs', () => {
  it('returns null when nothing is missing', () => {
    expect(describeMissingRefs([])).toBeNull();
  });

  it('describes a single missing category', () => {
    expect(describeMissingRefs([{ kind: 'category', name: 'Errands' }]))
      .toBe('Category "Errands" no longer exists');
  });

  it('describes a single missing tag, capitalised as the start of the sentence', () => {
    expect(describeMissingRefs([{ kind: 'tag', name: 'car' }]))
      .toBe('Tag "car" no longer exists');
  });

  it('pluralises the verb and the noun for several missing tags', () => {
    expect(describeMissingRefs([
      { kind: 'tag', name: 'car' },
      { kind: 'tag', name: 'boat' },
    ])).toBe('Tags "car", "boat" no longer exist');
  });

  it('joins a category and tags into one sentence, lower-casing the second noun', () => {
    expect(describeMissingRefs([
      { kind: 'category', name: 'Errands' },
      { kind: 'tag', name: 'car' },
    ])).toBe('Category "Errands" and tag "car" no longer exist');
  });

  it('handles several of both', () => {
    expect(describeMissingRefs([
      { kind: 'category', name: 'A' },
      { kind: 'category', name: 'B' },
      { kind: 'tag', name: 'x' },
      { kind: 'tag', name: 'y' },
    ])).toBe('Categories "A", "B" and tags "x", "y" no longer exist');
  });
});

describe('describePlaceholderTokens', () => {
  it('spells out a choice switch with its cap', () => {
    expect(describePlaceholderTokens('Socks x{laundry access = Yes ? days / 2 : days + 1 max 5}'))
      .toBe('Socks x (days ÷ 2 if laundry access is Yes, otherwise days + 1, up to 5)');
  });

  it('spells out a sum and a bare cap', () => {
    expect(describePlaceholderTokens('Shirts x{days + 1 max 7}')).toBe('Shirts x (days + 1, up to 7)');
    expect(describePlaceholderTokens('Shirts {days max 7}')).toBe('Shirts (days, up to 7)');
    expect(describePlaceholderTokens('Pairs {guests * 2}')).toBe('Pairs (guests × 2)');
  });

  it('reads a literal branch as its number', () => {
    expect(describePlaceholderTokens('Towels {pool = Yes ? 2 : days}'))
      .toBe('Towels (2 if pool is Yes, otherwise days)');
  });

  it('does not double a space and handles a token that starts the text', () => {
    expect(describePlaceholderTokens('{days + 1} shirts')).toBe('(days + 1) shirts');
    expect(describePlaceholderTokens('Shirts {days + 1}')).toBe('Shirts (days + 1)');
  });

  it('returns text with no computed token byte for byte', () => {
    expect(describePlaceholderTokens('Pack for {where}')).toBe('Pack for {where}');
    expect(describePlaceholderTokens('Plain  title')).toBe('Plain  title');
  });
});

describe('placeItemAtDrop', () => {
  const a = makeItem({ id: 'a' });
  const b = makeItem({ id: 'b' });
  const c = makeItem({ id: 'c' });
  const fresh = makeItem({ id: 'new' });

  it('puts the item above or below the row it was dropped on', () => {
    expect(placeItemAtDrop([a, b, c, fresh], 'new', 'b', true)?.ids).toEqual(['a', 'new', 'b', 'c']);
    expect(placeItemAtDrop([a, b, c, fresh], 'new', 'b', false)?.ids).toEqual(['a', 'b', 'new', 'c']);
  });

  it('handles the two ends of the list', () => {
    expect(placeItemAtDrop([a, b, c, fresh], 'new', 'a', true)?.ids).toEqual(['new', 'a', 'b', 'c']);
    expect(placeItemAtDrop([a, b, c, fresh], 'new', 'c', false)?.ids).toEqual(['a', 'b', 'c', 'new']);
  });

  it('joins a group only when dropped between two of its members', () => {
    const g1 = makeItem({ id: 'g1', groupId: 'grp' });
    const g2 = makeItem({ id: 'g2', groupId: 'grp' });
    const other = makeItem({ id: 'o', groupId: null });
    const items = [g1, g2, other, fresh];
    expect(placeItemAtDrop(items, 'new', 'g1', false)?.groupId).toBe('grp');
    expect(placeItemAtDrop(items, 'new', 'g1', true)?.groupId).toBeNull();
    expect(placeItemAtDrop(items, 'new', 'g2', false)?.groupId).toBeNull();
  });

  it('refuses a row or item that is not there', () => {
    expect(placeItemAtDrop([a, b, fresh], 'new', 'gone', true)).toBeNull();
    expect(placeItemAtDrop([a, b], 'new', 'a', true)).toBeNull();
    expect(placeItemAtDrop([a, fresh], 'new', 'new', true)).toBeNull();
  });
});

describe('sectionApplyTree', () => {
  const node = (id: string, groupId: string | null) =>
    ({ item: { id, groupId }, sourceTemplateId: 't', children: [], broken: false }) as unknown as ApplyTreeNode;
  const groups = [
    { id: 'g2', title: 'Tech', sortOrder: 1 },
    { id: 'g1', title: 'Clothes', sortOrder: 0 },
    { id: 'g3', title: 'Empty', sortOrder: 2 },
  ];

  it('puts loose items first, then sections in order, keeping row order and dropping empty sections', () => {
    const result = sectionApplyTree(
      [node('a', 'g2'), node('b', null), node('c', 'g1'), node('d', 'g2'), node('e', 'gone')],
      groups,
    );
    expect(result.map(s => [s.group?.title ?? null, s.nodes.map(n => n.item.id)])).toEqual([
      [null, ['b', 'e']],
      ['Clothes', ['c']],
      ['Tech', ['a', 'd']],
    ]);
  });

  it('is one unheaded section for a template with no sections', () => {
    const result = sectionApplyTree([node('a', null), node('b', null)], []);
    expect(result).toHaveLength(1);
    expect(result[0].group).toBeNull();
  });
});
