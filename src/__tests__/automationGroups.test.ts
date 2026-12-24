import { AUTOMATION_GROUPS, automationGroupOf, groupAutomations } from '../utils/automationGroups';
import { GENERATED_KIND_LIST, listedGeneratedKinds } from '../utils/generatedTasks';

describe('groupAutomations', () => {
  it('puts every generator with a switch on one card', () => {
    const kinds = groupAutomations(GENERATED_KIND_LIST).flatMap(({ specs }) => specs.map(s => s.kind));
    expect([...kinds].sort()).toEqual(GENERATED_KIND_LIST.map(s => s.kind).sort());
  });

  it('leaves no card without a switch', () => {
    for (const { group, specs } of groupAutomations(GENERATED_KIND_LIST)) {
      expect({ card: group.title, empty: specs.length === 0 }).toEqual({ card: group.title, empty: false });
    }
  });

  it('keeps the order it was given within a card', () => {
    const order = GENERATED_KIND_LIST.map(s => s.kind);
    for (const { specs } of groupAutomations(GENERATED_KIND_LIST)) {
      const places = specs.map(s => order.indexOf(s.kind));
      expect(places).toEqual([...places].sort((a, b) => a - b));
    }
  });

  it('empties the kitchen cards, and no others, with the area off', () => {
    const empty = groupAutomations(listedGeneratedKinds(false)).filter(({ specs }) => specs.length === 0);
    expect(empty.map(({ group }) => group.id)).toEqual(['groceries', 'mealPlan']);
  });
});

describe('automationGroupOf', () => {
  it('keeps a pair of generators that share a switch on one card', () => {
    expect(automationGroupOf('mealCook')).toBe(automationGroupOf('mealSlot'));
    expect(automationGroupOf('personDate')).toBe(automationGroupOf('birthday'));
  });
});

describe('AUTOMATION_GROUPS', () => {
  it('never gives two cards that touch the same color, with or without the kitchen', () => {
    const kitchen = ['groceries', 'mealPlan'];
    for (const cards of [AUTOMATION_GROUPS, AUTOMATION_GROUPS.filter(g => !kitchen.includes(g.id))]) {
      cards.slice(1).forEach((card, i) => expect(card.tone).not.toBe(cards[i].tone));
    }
  });
});
