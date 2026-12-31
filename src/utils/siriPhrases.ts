import { joinAnd } from './joinWords';

/** The parts of the app that can be switched off, as `useSettingsStore` names them. */
export interface SiriAreas {
  kitchenEnabled: boolean;
  workoutsEnabled: boolean;
}

type Area = 'kitchen' | 'workouts';

/**
 * One thing to say, as Settings lists it under "Everything you can say".
 *
 * `intent` is the Swift struct that takes it, so `siriPhrases.test.ts` can fail
 * when an intent is added with nothing here, or taken away with its phrase left
 * behind. `area` leaves the phrase out while that part of the app is off, when
 * Siri would only answer that it is.
 */
export interface SiriPhrase {
  say: string;
  intent: string;
  area?: Area;
}

export interface SiriPhraseSection {
  title: string;
  phrases: readonly SiriPhrase[];
}

const ASK: readonly SiriPhrase[] = [
  { say: 'What’s next today?', intent: 'NextTaskIntent' },
  { say: 'When did I last take ibuprofen?', intent: 'LastDoseIntent' },
  { say: 'What’s for dinner?', intent: 'PlannedMealIntent', area: 'kitchen' },
  { say: 'How much sodium do I have left?', intent: 'NutritionTodayIntent', area: 'kitchen' },
  { say: 'What food needs using up?', intent: 'UseUpFoodIntent', area: 'kitchen' },
];

const TASKS: readonly SiriPhrase[] = [
  { say: 'Check off laundry', intent: 'CheckOffTaskIntent' },
  { say: 'Move laundry to tomorrow', intent: 'MoveTaskIntent' },
  { say: 'Add one to my water target', intent: 'AddToTargetIntent' },
  { say: 'Add call the vet to Errands for Friday', intent: 'AddTaskIntent' },
  { say: 'Gift idea for Sam: a kite', intent: 'AddGiftIdeaIntent' },
  { say: 'Open the calendar', intent: 'OpenScreenIntent' },
];

/** What somebody has their hands full with, each named in the section's title only while it is on. */
const HANDS_FULL: readonly { name: string; phrases: readonly SiriPhrase[] }[] = [
  {
    name: 'cooking',
    phrases: [
      { say: 'Next step', intent: 'CookStepIntent', area: 'kitchen' },
      { say: 'How much flour?', intent: 'CookAmountIntent', area: 'kitchen' },
    ],
  },
  {
    name: 'workouts',
    phrases: [
      { say: 'Start my workout', intent: 'StartWorkoutIntent', area: 'workouts' },
      { say: 'Start the Push A routine', intent: 'StartRoutineIntent', area: 'workouts' },
      { say: '8 reps at 135', intent: 'LogSetIntent', area: 'workouts' },
    ],
  },
  {
    name: 'shopping',
    phrases: [
      { say: 'Got the milk', intent: 'GotGroceryIntent', area: 'kitchen' },
      { say: 'Add eggs to my grocery list', intent: 'AddGroceryItemIntent', area: 'kitchen' },
    ],
  },
];

const LOGGING: readonly SiriPhrase[] = [
  { say: 'I took ibuprofen', intent: 'LogMedicationIntent' },
  { say: 'I ate two eggs and toast', intent: 'LogFoodIntent', area: 'kitchen' },
  { say: 'Log two glasses of water', intent: 'LogWaterIntent', area: 'kitchen' },
  { say: 'Mark bananas as used up', intent: 'MarkDisposedIntent', area: 'kitchen' },
  { say: 'Log my mood as good', intent: 'LogMoodIntent' },
  { say: 'Write in my journal', intent: 'LogJournalIntent' },
  { say: 'Log a dream', intent: 'LogDreamIntent' },
];

const isOn = (phrase: SiriPhrase, on: SiriAreas): boolean =>
  phrase.area === undefined || (phrase.area === 'kitchen' ? on.kitchenEnabled : on.workoutsEnabled);

const handsFullOn = (on: SiriAreas) => HANDS_FULL
  .map(part => ({ ...part, phrases: part.phrases.filter(p => isOn(p, on)) }))
  .filter(part => part.phrases.length > 0);

const sentenceCase = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** What there is to say with these parts of the app on, in the order the sheet lists it. */
export function siriPhraseSections(on: SiriAreas): SiriPhraseSection[] {
  const handsFull = handsFullOn(on);
  return [
    { title: 'Ask', phrases: ASK },
    { title: 'Tasks', phrases: TASKS },
    { title: sentenceCase(joinAnd(handsFull.map(p => p.name))), phrases: handsFull.flatMap(p => p.phrases) },
    { title: 'Logging', phrases: LOGGING },
  ]
    .map(section => ({ ...section, phrases: section.phrases.filter(p => isOn(p, on)) }))
    .filter(section => section.phrases.length > 0);
}

/** The Settings row's line under "Everything you can say": what the sheet covers. */
export function siriPhrasesSummary(on: SiriAreas): string {
  return sentenceCase(joinAnd(['questions', 'tasks', ...handsFullOn(on).map(p => p.name), 'logging']));
}
