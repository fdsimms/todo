/**
 * Skills: what doesn't fit in SERVER_INSTRUCTIONS. The ones here are step-by-step guides for a routine;
 * areaGuides.ts has the ones that say what an area's fields mean.
 *
 * Each is served as a `skill://dundundun/<name>/SKILL.md` resource, for a client that lists a
 * server's skills, and by `get_dundundun_skill`, for one that doesn't. They hold the sequence and the
 * "never" rules for a routine; the tool descriptions still hold each tool's own details, and the
 * writing rule (preview_change, then the person's yes, then confirm_change) stays in
 * SERVER_INSTRUCTIONS and is only pointed at here.
 *
 * Plain data, so `skills.test.ts` can check that every tool a guide names is one the server registers.
 */

import { AREA_GUIDES } from './areaGuides';

export interface SkillDef {
  name: string;
  /** What the client reads to decide when to use it. */
  description: string;
  body: string;
}

const ROUTINES: SkillDef[] = [
  {
    name: 'meal-plan-to-grocery-list',
    description: 'Plan the week\'s meals and put what is needed on the grocery list. Use when the person says what they want to eat this week, asks what to cook, or asks for a shopping list for meals or a recipe.',
    body: `# Meal plan to grocery list

1. Call get_overview. If it says the meal plan or groceries are switched off, stop and say so.
2. Call list_meal_plan for the week. It shows what is already planned, the Recipe pool, and each recipe blank's inKitchen candidates.
3. Choose the meals.
   - They name dishes but not nights: add_to_week_pool for each. Never invent days. place_pool_meal only when they pick a night.
   - They name a night: plan_meal. A recipe is scaled to the household size.
   - A leftover in the fridge (list_pantry's leftovers) can be planned with plan_meal's leftoverId.
   - If they have no idea, list_recipes and offer a few. Meals on the Up next shelf are ones they already chose.
4. A recipe with a blank ("a grain, pick one") adds nothing to shopping until a meal fills it. Ask what they will use and fill it on the meal with update_meal's fills. Never edit the recipe for this.
5. Call add_ingredients_to_list for the week (or recipeId, with scale), and read the preview.
   - Ingredients the app thinks are needed are added. leftOff lists ones it thinks are on hand, staples, and optional lines.
   - Ask the person about leftOff. Pass include with the names they want, and exclude to drop one the default would add.
   - Pantry state is a guess: an item missing from list_pantry is unknown, not out. Ask before saying they have run out.
6. Either/or items ("butter or margarine") are add_choice_to_list; settle_choice decides it later.
7. Show the preview in your own message, wait for their yes, then confirm (the writing rule in the server instructions).

Never:
- put a day on a pooled meal the person didn't pick;
- add a blank's ingredients yourself;
- finish_grocery_trip or clear_grocery_list unless they say the shopping is done or ask for it;
- check things off to tidy the list.
`,
  },
  {
    name: 'recipe-import',
    description: 'Save a recipe to the app from a page, a photo, or what the person tells you. Use when they ask to save, add or import a recipe.',
    body: `# Recipe import

1. Read the source in full. If you can't read all of it (a photo you can't make out, a page that refused), say which part and ask. Never fill a gap from what a dish usually has.
2. Call list_recipes (and list_cookbooks if it comes from a book) to see whether it is already there. create_recipe refuses a name already in the same cookbook.
3. Write the ingredients as printed, one line per entry ("2 cloves garlic, minced"). The app reads the amount, name and prep out of each.
   - A heading ("For the sauce") goes in section.
   - Alternatives ("serrano or jalapeño") are one line each with the same alternativeGroup, never one line with "or".
   - A line a cook may leave out ("crusty bread, for serving") is optional: true.
   - Flavoring taken out before eating (kombu, a bay leaf) is excludeFromNutrition: true.
   - For a dish made from what is around (a grain bowl, a frittata), offer blanks rather than a long list of optional lines.
4. Steps are the recipe's own sentences. Give timerSeconds only when the sentence doesn't say how long. Put servings, times, ovenTemp and its unit, cookedWeightG and sourceUrl in only when the source gives them.
5. Never set vote (loved, liked, never) unless the person said how they feel about the dish.
6. Preview with preview_change, show every line the app will read, wait for their yes, then confirm. The result counts the ingredient lines the app could read: if some weren't, fix them with patch_recipe before moving on.
7. After a batch of imports, lint_recipes finds formatting problems (a note inside an amount, tracking parameters in a link). Fix them with patch_recipe's replaceIngredient and expect, once they agree.

Never invent an amount, a time or a temperature, and never save a recipe the person didn't ask you to.
`,
  },
  {
    name: 'receipt-to-pantry',
    description: 'Turn a receipt (a photo or its text) into checked-off groceries or pantry entries. Use when the person shares a receipt or says what they just bought.',
    body: `# Receipt to pantry

1. You read the receipt; this server can't see images. Write out its lines (name as printed, and price when it is shown) and check any you can't read with the person.
2. Decide the context with them: shopping (what was on the list is checked off and the trip finished with prices) or pantry (the items are marked on hand, nothing recorded as a purchase).
3. Call grocery_setup so aisles and stores you name are ones that exist.
4. Call match_receipt with the lines. Names this store printed before match first, then exact, likely and weak matches. It writes nothing.
5. Show the person every line you are unsure of (likely and weak matches, and anything unmatched) and ask what each is. Never accept a weak match for them.
6. Preview import_receipt with their decisions, read out the preview, wait for their yes, then confirm.
   - Each line needs an itemId (a match) or a name (which finds or creates the item).
   - shopping finishes the trip, which records everything checked off on the list, including items checked off before this receipt. Say so. finish: false only checks them off.
   - A new brand-named or shouted catalog item is worth catalog_audit afterwards, not a rename on the spot.

Never rate a variant (loved, fine, avoid) from a purchase: buying something is not liking it.
`,
  },
  {
    name: 'food-and-mood-logging',
    description: 'Log food, water, or a mood check-in the person tells you about. Use when they say what they ate or drank, or how they feel.',
    body: `# Food and mood logging

These are health logs. get_overview's logSync says whether their switch is on; a result carries a syncNote when it is off. Log only what the person told you.

Food:
1. A food saved as a recipe is log_recipe, not log_food. Give grams for what is on the plate (a weighed portion minus the bowl; list_cookware has the weights) or servings. Its figures come from the recipe, not your estimate.
2. Anything else is log_food, with a quantity the phone can count ("1 piece", "3 slices", "1 bowl of pho"), sizes and weights in the label. The person changes the amount on the phone by that count; a description in quantity gets a percent or a servings stepper instead.
3. log_food holds the entry by default: it counts in their day but isn't written to Apple Health until they confirm on the phone or an hour passes. Pass hold: false only when they say it is already eaten and the amount is final.
4. Water is log_water, never log_food.
5. Alcohol is alcoholG, grams of pure ethanol. Work it out from the drink ("a beer" is one standard drink: standardDrinkGrams in get_settings, 14 US, 10 Australia, 8 UK) and tell them the drink count back, not the grams. A target or limit on it is in grams too: two US drinks is 28.
6. To find an entry, pass query to list_food_log instead of reading a long range. duplicate_food_entry logs a food again at another amount, but refuses an entry logged from a recipe.
7. A nutrient nobody recorded is unknown, not zero. One in list_food_log's limits is a ceiling the person set (nutritionLimits in update_settings): read its target as a number to stay under, not to reach.
8. A day the person says they didn't log fully is marked with mark_food_day, so their averages leave it out.

Mood:
1. log_mood takes a rating from 1 to 5 only if they gave one. An unrated check-in is not a 3.
2. change (worse, same, better) is only what they say about their previous check-in. Never work it out from two ratings.
3. Symptoms, context tags and the note are their words. Never add one to describe how they seem.
4. Dreams and longer writing (a journal entry, or loose writing such as lyrics, kind "note") are log_journal_entry, apart from the check-in's short note. They reach this server only with the phone's Include journal, dreams and notes switch on, separate from Include health logs. Write only what the person gave you, tags and people included. Never interpret a dream. ||words|| is a spoiler they chose to hide: don't quote it back unless they ask.
5. Milestones (add_milestone) are the days something changed, only as they tell you. mood_insights reads before and after each one on its own: never pair a start with a later stop, and never say a milestone caused a change.

Experiments (a change tried for a set stretch of days, compared with the same number of days before):
1. When the start day isn't known yet (a prescription still to arrive, a referral to wait for), it is planned, not dated: add_experiment with planned: true, or plan_experiment to make it together with a task linked by experimentId, whose row offers "Start <label>". That starts the experiment today and checks the task off; a plain check-off asks first.
2. A planned experiment is compared with nothing. start_experiment (today, or an earlier day they really began) begins the comparison, and stop_experiment ends one with no end.
3. For one change at a time, give each start task waitsOn the one before. get_task shows it as experiment, or deleted: true when it is gone.
4. Report a symptom the person did not pick as what it was meant to change as possibly chance, and never say the experiment caused a difference.

Never infer a rating, a symptom or a quantity, grade a day, or say they rarely log from what this server holds: ask them.
`,
  },
];

export const SKILLS: SkillDef[] = [...ROUTINES, ...AREA_GUIDES];

export const SKILLS_BY_NAME = new Map(SKILLS.map(skill => [skill.name, skill]));

export function skillUri(name: string): string {
  return `skill://dundundun/${name}/SKILL.md`;
}

/** The skill as a SKILL.md: the front matter a client reads to decide when to use it, then the steps. */
export function skillDocument(skill: SkillDef): string {
  return `---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n\n${skill.body.trim()}\n`;
}

/** One line per skill, for the tool's list and its answer to an unknown name. */
export function skillCatalog(): string {
  return SKILLS.map(skill => `- ${skill.name}: ${skill.description}`).join('\n');
}
