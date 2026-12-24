import type { GeneratedKind, SectionColor } from '../types';
import type { GeneratedKindSpec } from './generatedTasks';

/** The cards of the Automations screen that hold switches from the generator registry. */
export type AutomationGroupId =
  | 'rules' | 'tasks' | 'calendar' | 'people' | 'groceries' | 'mealPlan' | 'food' | 'health' | 'otherApps';

export interface AutomationGroup {
  id: AutomationGroupId;
  title: string;
  /** The color of its heading. Two that touch are never the same. */
  tone: SectionColor | 'gray';
}

/**
 * The cards, in the order the screen shows them. The rules somebody writes come first,
 * since they are what people come back to change; everything else is a switch set once.
 */
export const AUTOMATION_GROUPS: readonly AutomationGroup[] = [
  { id: 'rules', title: 'Your rules', tone: 'purple' },
  { id: 'tasks', title: 'Tasks & projects', tone: 'gold' },
  { id: 'calendar', title: 'Calendar', tone: 'coral' },
  { id: 'people', title: 'People', tone: 'blue' },
  { id: 'groceries', title: 'Groceries & pantry', tone: 'green' },
  { id: 'mealPlan', title: 'Meal plan', tone: 'coral' },
  { id: 'food', title: 'Food & water', tone: 'teal' },
  { id: 'health', title: 'Health & journal', tone: 'rose' },
  { id: 'otherApps', title: 'Other apps', tone: 'gray' },
];

/** The card under Food & water, for what Today shows from the food log. Neither of its switches adds a task. */
export const SHOWN_ON_TODAY_TITLE = 'Shown on Today';

/**
 * Which card each generator is on. A `Record`, so a new generator doesn't compile until
 * somebody has said where its switch goes. By subject, not by the category its tasks are
 * filed under: that is the person's to change, and the switch shouldn't move with it.
 *
 * `rules` is every generator that is a list of rules the person writes, whatever the rules
 * read (the forecast, an event, Health, screen time): "a rule that adds a task" is one idea,
 * and somebody who has met one of them should meet the others.
 */
const GROUP_OF: Record<GeneratedKind, AutomationGroupId> = {
  weather: 'rules',
  screenTime: 'rules',
  blockOffer: 'rules',
  health: 'rules',
  eventTask: 'rules',

  projectReview: 'tasks',
  supplyReorder: 'tasks',
  backfill: 'tasks',

  calendarReview: 'calendar',
  eventDetails: 'calendar',
  onCallSwap: 'calendar',
  travel: 'calendar',
  wakeUp: 'calendar',
  weekendNudge: 'calendar',
  bookEvent: 'calendar',

  birthday: 'people',
  birthdayGift: 'people',
  personDate: 'people',
  reachOut: 'people',
  waitingFollowUp: 'people',

  groceryUseUp: 'groceries',
  leftoverUseUp: 'groceries',
  pantryCheck: 'groceries',
  pantryReview: 'groceries',
  produceFloor: 'groceries',

  mealSlot: 'mealPlan',
  mealCook: 'mealPlan',
  mealPlanNudge: 'mealPlan',
  mealShortfall: 'mealPlan',
  mealThaw: 'mealPlan',
  mealLogNudge: 'mealPlan',

  waterShortfall: 'food',
  snackNudge: 'food',
  produceNudge: 'food',
  limitWarning: 'food',
  goalTarget: 'food',

  moodLog: 'health',
  moodNudge: 'health',
  weighIn: 'health',
  bloodPressureLog: 'health',
  symptomWatch: 'health',
  journalLog: 'health',
  dreamLog: 'health',

  wanikani: 'otherApps',
  franki: 'otherApps',
  recordmendations: 'otherApps',
};

/** The card a generator's switch is on. */
export function automationGroupOf(kind: GeneratedKind): AutomationGroup {
  return AUTOMATION_GROUPS.find(group => group.id === GROUP_OF[kind])!;
}

/** `specs` on their cards, in the screen's order, each card's in the order they came. A card with none is still there. */
export function groupAutomations(
  specs: readonly GeneratedKindSpec[],
): { group: AutomationGroup; specs: GeneratedKindSpec[] }[] {
  return AUTOMATION_GROUPS.map(group => ({ group, specs: specs.filter(spec => GROUP_OF[spec.kind] === group.id) }));
}
