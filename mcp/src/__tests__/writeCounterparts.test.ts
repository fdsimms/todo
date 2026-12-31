/**
 * Every tool that creates something has a way to correct it, or a stated reason
 * it does not.
 *
 * `create_template` shipped with no edit, delete or reorder, and the log tools
 * with no way to fix an entry, because a create tool is the natural first thing
 * to build and nothing asks what happens after a mistake. This makes the
 * question a thing the build asks: a new creating tool (named create_*, log_*,
 * save_*, plan_*, add_* or quick_add) fails this suite until it is listed here
 * with the tools that correct it, or under `NO_COUNTERPART` with why not.
 *
 * "Corrects" is loose on purpose: an edit, an undo (archive, reopen) or a
 * delete all count, since which one is right depends on the thing. What is not
 * allowed is the entry being absent.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const server = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');
const toolNames = [...server.matchAll(/server\.tool\(\s*'([a-z_]+)'/g)].map(m => m[1]);

const CREATING = /^(create|log|save|plan|add)_|^quick_add$/;

/** A creating tool, and the tools that put right what it made. */
const COUNTERPARTS: Record<string, string[]> = {
  create_task: ['update_task', 'archive_task', 'reopen_task', 'delete_task'],
  quick_add: ['update_task', 'archive_task'],
  add_project_steps: ['update_task', 'archive_task'],
  create_project: ['update_project', 'update_task', 'delete_project'],
  create_category: ['update_category', 'delete_category'],
  create_stack: ['update_stack', 'assign_to_stack', 'delete_stack'],
  save_project_as_template: ['update_template', 'delete_template'],
  create_reward: ['update_reward', 'delete_reward'],
  create_unlock: ['update_unlock', 'delete_unlock'],
  log_slip: ['undo_slip'],
  keep_undone_task: ['undo_keep_undone_task'],
  create_template: ['update_template', 'delete_template', 'reorder'],
  create_person: ['update_person', 'delete_person'],
  add_person_note: ['update_person_note', 'delete_person_note'],
  log_food: ['update_food_entry', 'delete_food_entry'],
  // A water entry's figure is the stepper's own, not an estimate, so
  // update_food_entry will not restate it; the row is deleted and relogged.
  log_water: ['delete_food_entry'],
  save_meal_from_entries: ['delete_saved_meal'],
  save_meal: ['save_meal', 'delete_saved_meal'],
  log_recipe: ['update_food_entry', 'delete_food_entry', 'refresh_dish_entry'],
  log_saved_meal: ['update_food_entry', 'delete_food_entry'],
  log_mood: ['update_mood_log', 'delete_mood_log'],
  add_milestone: ['update_milestone', 'delete_milestone'],
  add_experiment: ['update_experiment', 'delete_experiment'],
  plan_experiment: ['update_experiment', 'delete_experiment', 'update_task'],
  start_experiment: ['stop_experiment'],
  add_cookware: ['update_cookware', 'delete_cookware'],
  save_routine: ['save_routine', 'delete_routine'],
  save_routine_group: ['save_routine_group', 'delete_routine_group'],
  save_gym: ['save_gym', 'delete_gym'],
  // An exercise is archived, never deleted, so its history keeps its name.
  create_exercise: ['update_exercise'],
  save_program: ['save_program', 'delete_program'],
  log_workout: ['update_workout', 'delete_workout'],
  log_journal_entry: ['update_journal_entry', 'delete_journal_entry'],
  request_calendar_event: ['cancel_calendar_request'],
  log_medication: ['update_medication_log', 'delete_medication_log'],
  add_medication: ['delete_medication', 'archive_medication', 'rename_medication'],
  plan_meal: ['update_meal', 'delete_meal'],
  add_to_week_pool: ['place_pool_meal', 'delete_pool_meal'],
  save_meal_as_recipe: ['update_meal', 'delete_recipe'],
  add_grocery_item: ['remove_from_grocery_list', 'check_off_grocery_item'],
  add_ingredients_to_list: ['remove_from_grocery_list', 'clear_grocery_list'],
  add_choice_to_list: ['settle_choice', 'remove_from_grocery_list'],
  add_to_pantry: ['update_pantry_item'],
  log_leftover: ['update_leftover'],
  create_grocery_list: ['update_grocery_list', 'delete_grocery_list'],
  save_rule: ['delete_rule'],
  create_recipe: ['update_recipe', 'delete_recipe'],
  add_person_history: ['reopen_task', 'archive_task'],
};

/** Creating tools with no counterpart, and why that is the right answer or a known gap. */
const NO_COUNTERPART: Record<string, string> = {
  plan_day: 'Proposes an order and writes nothing, so there is nothing to put right.',
  save_grocery_box: 'One tool adds, edits and deletes a box (boxId, delete: true), so it is its own correction.',
  save_person_group: 'One tool adds, renames (newName) and deletes (delete: true) a person group, so it is its own correction.',
  save_project_category: 'One tool adds, renames (newName) and deletes (delete: true) a project category, so it is its own correction.',
  save_store: 'Adds and renames a store; update_store deletes one.',
  log_cook_time: 'The app keeps a cook time the way the cook timer logs one, and has no way to take one back on the phone either; it is what the last time shows, so the next cook replaces it.',
  save_aisle: 'One tool adds, renames (newName) and deletes (delete: true) an aisle, so it is its own correction.',
};

describe('creating tools and their counterparts', () => {
  const creating = toolNames.filter(n => CREATING.test(n));

  it('finds the tools', () => {
    expect(toolNames.length).toBeGreaterThan(50);
    expect(creating).toContain('create_template');
  });

  it('has a decision for every creating tool', () => {
    const undecided = creating.filter(n => !(n in COUNTERPARTS) && !(n in NO_COUNTERPART));
    expect(undecided).toEqual([]);
  });

  it('names counterparts that exist', () => {
    const missing = Object.entries(COUNTERPARTS).flatMap(([creator, others]) =>
      others.filter(o => !toolNames.includes(o)).map(o => `${creator} -> ${o}`));
    expect(missing).toEqual([]);
  });

  it('lists nothing that is not a tool, or in both tables', () => {
    const stale = [...Object.keys(COUNTERPARTS), ...Object.keys(NO_COUNTERPART)].filter(n => !toolNames.includes(n));
    const both = Object.keys(COUNTERPARTS).filter(n => n in NO_COUNTERPART);
    expect({ stale, both }).toEqual({ stale: [], both: [] });
  });
});
