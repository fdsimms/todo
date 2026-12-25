/**
 * `unused_features`: app features this person's own data suggests they would
 * get something from, and are not using.
 *
 * `app_help` answers a question somebody asked. This answers the one they did
 * not know to ask, by comparing what the replica holds against a short list of
 * checks. Each check is a feature, a test for "the data looks like this person
 * would benefit and has not set it up", and one plain sentence on what it buys.
 *
 * Three rules keep it from becoming noise, and they are the reason it is a
 * hand-written table rather than something inferred from the settings index:
 *
 * - **Only a pattern in the data raises a check.** "You have not turned on X"
 *   is true of every feature for every person. A check fires when the data
 *   shows the need (forty open tasks and not one estimate), and says what it
 *   saw, so the agent can quote the evidence instead of a generic pitch.
 * - **A feature the person switched off is not a gap.** Simplified mode drops
 *   the `advanced` checks, since recommending a screen the app is hiding is the
 *   same lie `app_help` refuses to tell.
 * - **A "no thanks" is remembered.** An agent note that names a check's id
 *   (`remember` it when the person declines) silences that check, so a
 *   suggestion declined once is not repeated at every review.
 *
 * A check can also carry `since`, the day the feature shipped (the date of its
 * patch note). That is what answers "what have I not tried that is new": the
 * `since` input keeps only checks that shipped on or after that day. It is a
 * curated list on purpose. The patch notes number in the thousands and are
 * mostly small tweaks, so a feature gets a check here only when it is worth a
 * pitch and its adoption shows in the person's data or settings. A PR that
 * ships such a feature adds its check and sets `since` (see CLAUDE.md).
 *
 * Suggestions, not verdicts: the result never says the person is doing it
 * wrong, and the app-help-and-setup guide tells the agent the same.
 */
import { hasChoices } from '../../src/utils/savedMealChoice';
import { likelyRoutineCopies } from '../../src/utils/routineVersions';
import { slotInInUse } from '../../src/utils/slotIn';
import type { Task } from '../../src/types';
import type { Replica } from './replica';

export interface AdoptionContext {
  replica: Replica;
  /** Open top-level tasks. */
  open: Task[];
  /** Every top-level task, finished or not. */
  all: Task[];
}

export interface AdoptionCheck {
  /** Stable, so a declined suggestion can be silenced by naming it. */
  id: string;
  title: string;
  /** What it buys the person, in the app's own plain register. */
  benefit: string;
  /** A Settings search term, so the result can carry the path to tap. Omitted when the feature is not a setting. */
  settingsQuery?: string;
  /** Hidden along with the rest of the advanced half of the app in simplified mode. */
  advanced?: boolean;
  /** Groceries, recipes and the meal plan: never suggested while the person has that area switched off. */
  kitchen?: boolean;
  /** The day the feature shipped, `YYYY-MM-DD`. Absent on the older checks, which a `since` filter therefore leaves out. */
  since?: string;
  /** What the data showed, or null when the check does not apply. */
  evidence: (ctx: AdoptionContext) => string | null;
}

function share(count: number, of: number): number {
  return of === 0 ? 0 : count / of;
}

function percent(count: number, of: number): string {
  return `${Math.round(share(count, of) * 100)}%`;
}

export const ADOPTION_CHECKS: readonly AdoptionCheck[] = [
  {
    id: 'estimates',
    title: 'Time estimates',
    benefit: 'With estimates the look-ahead can tell when a day holds more than fits, and lightening an overloaded day has something to work from.',
    evidence: ({ open }) => {
      const withEstimate = open.filter(t => t.estimatedMinutes != null).length;
      return open.length >= 10 && share(withEstimate, open.length) < 0.25
        ? `${withEstimate} of ${open.length} open tasks have a time estimate.`
        : null;
    },
  },
  {
    id: 'priorities',
    title: 'Priority',
    benefit: 'A priority lets a list be sorted by what matters, and is what the app reaches for when a day needs trimming.',
    evidence: ({ open }) =>
      open.length >= 10 && open.every(t => !t.priority) ? `None of ${open.length} open tasks has a priority set.` : null,
  },
  {
    id: 'reminders',
    title: 'Reminders',
    benefit: 'A task with a date only appears on its day. A reminder notifies you at a time you choose.',
    evidence: ({ open }) => {
      const dated = open.filter(t => t.dueDate);
      return dated.length >= 10 && dated.every(t => !t.reminderTime)
        ? `${dated.length} open tasks have a date and none has a reminder.`
        : null;
    },
  },
  {
    id: 'categories',
    title: 'Categories',
    benefit: 'Categories group Today into sections and can carry their own hours, such as work tasks only showing on weekdays.',
    settingsQuery: 'categories',
    evidence: ({ open }) => {
      const without = open.filter(t => !t.category).length;
      return open.length >= 15 && share(without, open.length) >= 0.6
        ? `${without} of ${open.length} open tasks (${percent(without, open.length)}) have no category.`
        : null;
    },
  },
  {
    id: 'tags',
    title: 'Tags',
    benefit: 'Tags cut across categories (a place, a person, a kind of errand) and can be used to filter and search.',
    evidence: ({ open, replica }) =>
      open.length >= 20 && replica.tagRegistry().length === 0 ? `${open.length} open tasks and no tags exist.` : null,
  },
  {
    id: 'repeating_tasks',
    title: 'Repeating tasks',
    benefit: 'A task that comes back on its own (daily, weekly, monthly, or every few hours) saves re-adding it, and builds a streak.',
    evidence: ({ all }) =>
      all.length >= 20 && all.every(t => t.recurrenceType === 'none')
        ? `None of ${all.length} tasks repeats.`
        : null,
  },
  {
    id: 'pinning',
    title: 'Pinning',
    benefit: 'Pinning copies a task to a block at the top of Today, so the few things that must happen are not buried in a long day.',
    evidence: ({ open, replica }) => {
      const today = open.filter(t => replica.isVisible(t));
      return today.length >= 8 && open.every(t => !t.pinned)
        ? `Today holds ${today.length} tasks and nothing is pinned.`
        : null;
    },
  },
  {
    id: 'templates',
    title: 'Templates',
    benefit: 'A template builds a whole set of tasks in one go (a trip, a move, a weekly reset), with questions it asks first.',
    advanced: true,
    evidence: ({ replica }) => {
      const projects = replica.projects().filter(p => !p.archived);
      return projects.length >= 3 && replica.templates().length === 0
        ? `${projects.length} projects and no templates.`
        : null;
    },
  },
  {
    id: 'project_defaults',
    title: 'Project task defaults',
    benefit: 'A project can answer priority, difficulty and estimate once for all its tasks, so the app stops asking about each one.',
    advanced: true,
    evidence: ({ replica }) => {
      const big = replica
        .projects()
        .filter(p => !p.archived && !p.completed && !p.taskDefaults)
        .map(p => ({ title: p.title, left: (() => { const { done, total } = replica.projectProgress(p.id); return total - done; })() }))
        .filter(p => p.left >= 5)
        .sort((a, b) => b.left - a.left);
      return big.length > 0
        ? `${big.slice(0, 3).map(p => `"${p.title}" (${p.left} left)`).join(', ')} ${big.length === 1 ? 'has' : 'have'} no task defaults.`
        : null;
    },
  },
  {
    id: 'dependencies',
    title: 'Waiting on another task',
    benefit: 'A task can wait on another and stay out of Today until that one is done, so a project shows only the step that can be started.',
    advanced: true,
    evidence: ({ open, replica }) => {
      const stepped = replica.projects().filter(p => !p.archived && !p.completed && replica.projectProgress(p.id).total >= 5);
      return stepped.length > 0 && open.every(t => !t.blockedById)
        ? `${stepped.length} project${stepped.length === 1 ? ' has' : 's have'} five or more steps and no task waits on another.`
        : null;
    },
  },
  {
    id: 'automations',
    title: 'Automation rules',
    benefit: 'Rules add tasks for you when something happens: a title contains a word, the weather turns, a calendar event appears, a Health number is reached.',
    settingsQuery: 'automations',
    advanced: true,
    evidence: ({ replica }) => {
      const lists = replica.ruleLists();
      return Object.values(lists).every(rules => rules.length === 0) && replica.tasks().length >= 30
        ? 'No automation rules are set up.'
        : null;
    },
  },
  {
    id: 'meal_plan',
    title: 'Meal plan',
    benefit: 'Planning meals on the calendar lets the app add the shopping and cooking tasks for them, and check what you already have.',
    kitchen: true,
    evidence: ({ replica }) => {
      const recipes = replica.recipes().length;
      const today = replica.todayKey();
      const planned = replica.mealPlan(replica.shiftDayKey(today, -14), replica.shiftDayKey(today, 14)).length;
      return recipes >= 5 && planned === 0
        ? `${recipes} recipes are saved and nothing is planned in the four weeks around today.`
        : null;
    },
  },
  {
    id: 'recipe_blanks',
    title: 'Recipes filled from your kitchen',
    benefit: 'A recipe can have blanks, like a grain or any vegetables, instead of a long list of optional lines. Each time you plan it you pick what fills them from what is in your kitchen, and only those are shopped for and counted.',
    kitchen: true,
    advanced: true,
    since: '2026-10-16',
    evidence: ({ replica }) => {
      const loose = replica.recipes().filter(r => (r.blanks ?? []).length === 0 && r.ingredients.filter(i => i.optional).length >= 4);
      return loose.length > 0
        ? `${loose.map(r => r.name).slice(0, 3).join(', ')} ${loose.length === 1 ? 'has' : 'have'} four or more optional lines and no blanks.`
        : null;
    },
  },
  {
    id: 'birthdays',
    title: 'Birthdays',
    benefit: 'A birthday on a person adds a reminder on the day, and optionally a task to get a gift ahead of it.',
    advanced: true,
    evidence: ({ replica }) => {
      const people = replica.people().filter(p => !p.archived && p.kind === 'individual');
      return people.length >= 3 && people.every(p => p.birthdayMonth == null)
        ? `${people.length} people are saved and none has a birthday.`
        : null;
    },
  },
  {
    id: 'personDates',
    title: 'Dates for people',
    benefit: 'An anniversary, the day you met, or any other date on a person adds a reminder a few days before it, the way a birthday does.',
    advanced: true,
    since: '2026-10-22',
    evidence: ({ replica }) => {
      const people = replica.people().filter(p => !p.archived && p.kind === 'individual');
      return people.length >= 3 && people.every(p => (p.dates ?? []).length === 0)
        ? `${people.length} people are saved and none has a date besides a birthday.`
        : null;
    },
  },
  {
    id: 'projectBoard',
    title: 'Project boards',
    benefit: 'A project with sections can be shown as a board, a column per section, with tasks dragged from one column to another.',
    advanced: true,
    since: '2026-10-22',
    evidence: ({ replica }) => {
      const open = replica.projects().filter(p => !p.archived && !p.completed);
      if (open.some(p => p.boardView)) return null;
      const sectioned = open.filter(p => replica.stacks().filter(g => g.projectId === p.id).length >= 3);
      return sectioned.length > 0
        ? `${sectioned.length === 1 ? `"${sectioned[0].title}" has` : `${sectioned.length} projects have`} three or more sections and no project is shown as a board.`
        : null;
    },
  },
  {
    id: 'milestones',
    title: 'Milestones',
    benefit: 'Marking the day something changed (a new medicine, a new job) lets the Experiments screen compare how you felt before and after.',
    advanced: true,
    evidence: ({ replica }) => {
      const logs = replica.allMoodLogs().length;
      return logs >= 14 && replica.milestones().length === 0
        ? `${logs} mood check-ins are logged and no milestone is marked.`
        : null;
    },
  },
  {
    id: 'experiments',
    title: 'Experiments',
    benefit: 'Trying a change for a set number of days (no caffeine after noon, an earlier bedtime) lets the Experiments screen compare your mood and the symptoms you pick during it with the same number of days before.',
    advanced: true,
    since: '2026-11-11',
    evidence: ({ replica }) => {
      const symptomDays = new Set(replica.allMoodLogs().filter(l => l.symptoms.length > 0).map(l => l.dayKey)).size;
      return symptomDays >= 10 && replica.experiments().length === 0
        ? `Symptoms are logged on ${symptomDays} days and no experiment has been tried.`
        : null;
    },
  },
  {
    id: 'experiment_start_tasks',
    title: 'Planned experiments',
    benefit: 'An experiment can be planned before its start day is known (a prescription still to arrive), and a task can carry a Start button that begins it and checks the task off, so each change starts on the day it really does.',
    advanced: true,
    since: '2026-11-17',
    evidence: ({ replica }) => {
      const experiments = replica.experiments();
      if (experiments.length === 0) return null;
      const linked = replica.tasks().some(t => t.experimentId);
      return !linked && experiments.every(e => e.startDate)
        ? `${experiments.length} experiment${experiments.length === 1 ? ' has' : 's have'} been started and none was planned ahead with a start task.`
        : null;
    },
  },
  {
    id: 'workout_task_link',
    title: 'Workouts on the schedule',
    benefit: 'A task can name a workout routine. Its row then starts the workout, and finishing the workout completes the task, with its streak and coins.',
    advanced: true,
    since: '2026-10-17',
    evidence: ({ replica, all }) => {
      if (!replica.settings().workoutsEnabled) return null;
      const routines = replica.workoutRoutines().length;
      return routines > 0 && !all.some(t => t.workoutRoutineId)
        ? `${routines} workout ${routines === 1 ? 'routine is' : 'routines are'} saved and no task names one.`
        : null;
    },
  },
  {
    id: 'workout_programs',
    title: 'Workout programs',
    benefit: 'A program runs routines in turn and works out which one is next. Workout mode then suggests each exercise\'s next weight from what was lifted last time, as a suggestion to accept with a tap. The Programs view has four ready-made ones to start from.',
    advanced: true,
    since: '2026-10-18',
    evidence: ({ replica }) => {
      if (!replica.settings().workoutsEnabled) return null;
      const routines = replica.workoutRoutines().length;
      return routines >= 2 && replica.workoutPrograms().length === 0
        ? `${routines} workout routines are saved and none is in a program.`
        : null;
    },
  },
  {
    id: 'routine_history',
    title: 'Routine history',
    benefit: 'A routine keeps its earlier versions: History in the routine shows each one, what changed and how its workouts went, and can restore one, start a workout from one or copy it out. Merge in another routine folds a copy made by hand (like "Day One v2") into one history.',
    advanced: true,
    since: '2026-10-21',
    evidence: ({ replica }) => {
      if (!replica.settings().workoutsEnabled) return null;
      const routines = replica.workoutRoutines().filter(r => r && typeof r.name === 'string');
      const pair = likelyRoutineCopies(routines)[0];
      if (!pair) return null;
      const name = (id: string) => routines.find(r => r.id === id)?.name ?? '';
      return `"${name(pair.copyId)}" looks like a copy of "${name(pair.originalId)}", and the two could share one history.`;
    },
  },
  {
    id: 'workout_gyms',
    title: 'Gyms for workouts',
    benefit: 'A gym is a place and the equipment it has. A workout picks the gym from where the phone is, flags an exercise the gym can\'t do and offers a replacement, and shows the notes you keep for each exercise there. Gyms are under the Workouts menu.',
    advanced: true,
    since: '2026-10-20',
    evidence: ({ replica }) => {
      if (!replica.settings().workoutsEnabled || replica.gyms().length > 0) return null;
      const done = replica.workoutSessions('0000-01-01', '9999-12-31').filter(s => s.endedAt !== null).length;
      return done >= 3 ? `${done} workouts are logged and no gym is saved.` : null;
    },
  },
  {
    id: 'holiday_repeats',
    title: 'Repeating tasks and holidays',
    benefit: 'A repeating task can skip a public holiday or move to the next day, like a trash pickup after a holiday. It is chosen under Repeat in the task editor.',
    since: '2026-10-08',
    evidence: ({ open }) => {
      const repeating = open.filter(t => t.recurrenceType !== 'none');
      return repeating.length >= 3 && repeating.every(t => !t.recurrenceHolidays)
        ? `${repeating.length} open tasks repeat and none skips or moves off holidays.`
        : null;
    },
  },
  {
    id: 'supplement_nutrients',
    title: 'Supplement contents',
    benefit: 'A supplement can list what one serving contains, typed in or read from a photo of the label. Each dose then adds those vitamins and minerals to the day and to Apple Health.',
    since: '2026-10-10',
    advanced: true,
    evidence: ({ replica }) => {
      const supplements = replica
        .medicationSettings()
        .filter(m => /vitamin|magnesium|zinc|omega|fish oil|iron|calcium|multi|b12|d3|probiotic|supplement/i.test(m.name));
      const bare = supplements.filter(m => !m.nutrients);
      return bare.length > 0 ? `${bare.map(m => m.name).slice(0, 3).join(', ')} ${bare.length === 1 ? 'has' : 'have'} no contents listed.` : null;
    },
  },
  {
    id: 'trip_destination',
    title: 'Trip destination forecast',
    benefit: 'A trip can say where you are going and show the forecast for your dates there. It stays off until the destination forecast is turned on in Settings, because looking a place up sends it out.',
    since: '2026-09-05',
    settingsQuery: 'destination forecast',
    advanced: true,
    evidence: ({ replica }) => {
      const trips = replica.projects().filter(p => !p.archived && !p.completed && p.awayStart && !p.destination);
      return trips.length > 0
        ? `${trips.map(p => `"${p.title}"`).slice(0, 3).join(', ')} ${trips.length === 1 ? 'has' : 'have'} away dates and no destination.`
        : null;
    },
  },
  {
    id: 'weather_gear',
    title: 'Weather gear in a packing template',
    benefit: 'An item marked with a kind of weather (an umbrella for rainy, a warm coat for cold) starts checked when the destination forecast has that weather during the trip, or when there is no forecast to check, and says why on the row. It starts unchecked only when the forecast covers the whole trip and has none. It uses the destination forecast setting.',
    since: '2026-11-12',
    advanced: true,
    evidence: ({ replica }) => {
      const gear: [RegExp, string][] = [
        [/umbrella|rain ?(coat|jacket|boots|gear)|poncho|waterproof/i, 'rainy'],
        [/snow ?(boots|pants|gear)|ski (jacket|pants)/i, 'snowy'],
        [/sunscreen|sun ?(hat|block)|sunglasses/i, 'sunny'],
        [/(warm|winter|heavy) (coat|jacket)|gloves|scarf|beanie|thermal/i, 'cold'],
      ];
      const unmarked = replica.templates().flatMap(t =>
        t.items
          .filter(i => i.refTemplateId === null && !i.weatherGear)
          .flatMap(i => {
            const match = gear.find(([pattern]) => pattern.test(i.title));
            return match ? [`"${i.title}" in "${t.name}" (${match[1]})`] : [];
          }));
      return unmarked.length > 0
        ? `${unmarked.slice(0, 3).join(', ')} ${unmarked.length === 1 ? 'is' : 'are'} not marked with a kind of weather.`
        : null;
    },
  },
  {
    id: 'bounty',
    title: 'Bounty on a task you keep putting off',
    benefit: 'A bounty pays extra coins when a task is done and shrinks each time it is moved to a later day. It is turned on in the task editor, one at a time.',
    since: '2026-10-04',
    advanced: true,
    evidence: ({ open, replica }) => {
      if (!replica.settings().rewardsEnabled) return null;
      const pushed = open.filter(t => (t.postponeCount ?? 0) >= 3);
      return pushed.length > 0 && open.every(t => t.bountyPushes == null)
        ? `${pushed.length} open task${pushed.length === 1 ? ' has' : 's have'} been moved to a later day three or more times and no bounty is posted.`
        : null;
    },
  },
  {
    id: 'goal_savings',
    title: 'Savings for the reward you are saving for',
    benefit: 'Choosing a goal can set a share of every coin aside for it, so smaller rewards come out of what is left and never set the goal back. It is set from the goal button on a reward.',
    since: '2026-10-31',
    advanced: true,
    evidence: ({ replica }) => {
      const s = replica.settings();
      if (!s.rewardsEnabled || !s.rewardGoalId) return null;
      return s.rewardGoalPlan?.rewardId === s.rewardGoalId ? null : 'A goal is set, and nothing is set aside for it.';
    },
  },
  {
    id: 'reward_food_words',
    title: 'Rewards that ask when you log a food',
    benefit: 'A reward can name foods, such as brownie or ice cream for a dessert. Logging one then asks whether to claim the reward, so the coins get spent on what you were having anyway. The foods are set in the reward\'s form, under Ask when I log food.',
    since: '2026-12-19',
    advanced: true,
    evidence: ({ replica }) => {
      if (!replica.settings().rewardsEnabled) return null;
      const repeatable = replica.rewardState().rewards.filter(r => !r.oneTime && !r.taskId);
      if (repeatable.length === 0 || repeatable.some(r => r.foodWords.length > 0)) return null;
      const today = replica.todayKey();
      const logged = replica.foodLogEntries(replica.shiftDayKey(today, -14), replica.shiftDayKey(today, -1)).length;
      return logged >= 10 ? `${logged} foods were logged in the last two weeks, and no reward names a food.` : null;
    },
  },
  {
    id: 'unlocks',
    title: 'Unlocks',
    benefit: 'An unlock opens a treat (an hour of a game, an episode) once a share of the day\'s work is done, with no coins spent. It can keep a timer and a code such as a console PIN.',
    since: '2026-10-31',
    advanced: true,
    evidence: ({ replica }) => {
      if (!replica.settings().rewardsEnabled) return null;
      return replica.rewardState().unlocks.length === 0 ? 'Coins are on and no unlock is set up.' : null;
    },
  },
  {
    id: 'block_for_coins',
    title: 'Coins for blocking apps',
    benefit: 'A rule offers a task each day to block a group of apps for a set time. Checking it off after the block ends pays a fixed number of coins, and ending the block early forfeits them.',
    since: '2026-10-19',
    settingsQuery: 'block for coins',
    advanced: true,
    evidence: ({ replica }) => {
      return replica.settings().rewardsEnabled && !replica.generatorEnabled('blockOfferTasks') && replica.ruleLists().blockOffer.length === 0
        ? 'Coins are on and no block-for-coins rule is written.'
        : null;
    },
  },
  {
    id: 'wake_up_alarm',
    title: 'Wake-up alarm for early starts',
    benefit: 'The evening before an event that starts earlier than you usually get up, a task says when to be up (the trip, arriving early and getting ready taken off the start) and the phone sets that alarm for you, for that morning only.',
    since: '2026-10-25',
    settingsQuery: 'wake-up alarm',
    evidence: ({ all, replica }) => {
      if (replica.generatorEnabled('wakeUpTasks')) return null;
      const alarmTasks = all.filter(t => t.alarmLink).length;
      return alarmTasks > 0 ? `${alarmTasks} of your tasks already point at tomorrow's alarm, and the wake-up alarm is off.` : null;
    },
  },
  {
    id: 'meal_strip_skip',
    title: 'Skipping a meal on the meal strip',
    benefit: 'A meal you skipped can be marked skipped from the meal strip at the top of Today, so it stops asking you to choose one and the "Log this meal?" nudge leaves it alone.',
    kitchen: true,
    since: '2026-11-07',
    evidence: ({ replica }) => {
      if (replica.settings().mealsOnToday !== 'top') return null;
      const today = replica.todayKey();
      const from = replica.shiftDayKey(today, -14);
      const to = replica.shiftDayKey(today, -1);
      if (replica.mealSkips(from, to).length > 0) return null;
      // Breakfasts with nothing logged over the last two weeks: the meal most
      // often skipped, and the one the strip kept asking about.
      const logged = new Set(replica.foodLogEntries(from, to).filter(e => e.slot === 'breakfast').map(e => e.dayKey));
      const empty = 14 - logged.size;
      return empty >= 5 ? `The meal strip is on and ${empty} of the last 14 breakfasts have nothing logged.` : null;
    },
  },
  {
    id: 'slot_in',
    title: 'Waiting for a lighter day',
    benefit: 'A task or a whole category can wait for a day that isn\u2019t already full instead of piling onto a busy one. At least one waiting task still shows every day, longest wait first, and nothing waits more than a few days (3 unless you change it).',
    since: '2026-10-19',
    evidence: ({ open, replica }) => {
      if (slotInInUse(open, replica.categories())) return null;
      const pushed = open.filter(t => (t.postponeCount ?? 0) >= 2);
      return pushed.length >= 3
        ? `${pushed.length} open tasks have been moved to a later day by hand twice or more, and nothing is set to wait for a lighter day.`
        : null;
    },
  },
  {
    id: 'meal_choices',
    title: 'Either/or foods in a saved meal',
    benefit: 'A saved meal can hold several foods as options of one choice (which broth, which milk). Logging it, or ticking a task that logs it, asks which one you had and logs only that food.',
    kitchen: true,
    since: '2026-12-10',
    evidence: ({ replica }) => {
      const meals = replica.savedMeals();
      return meals.length >= 3 && meals.every(m => !hasChoices(m))
        ? `${meals.length} saved meals exist and none has an either/or food in it.`
        : null;
    },
  },
  {
    id: 'category_icons',
    title: 'Icons for categories',
    benefit: 'A category can have one of the app\u2019s own icons in place of its emoji, drawn in the color of its heading. Tap the square at the top of the category to pick one.',
    since: '2026-12-25',
    evidence: ({ replica }) => {
      const categories = replica.categories();
      const withEmoji = categories.filter(c => c.emoji).length;
      return withEmoji >= 3 && categories.every(c => !c.icon) ? `${withEmoji} categories have an emoji and none has an icon.` : null;
    },
  },
  {
    id: 'retention',
    title: 'Keeping completed tasks',
    benefit: 'Every completion leaves a row behind, so repeating tasks pile up. A retention window clears old ones and keeps the app quick.',
    settingsQuery: 'completed tasks',
    evidence: ({ all, replica }) => {
      const done = all.filter(t => t.completed).length;
      return done >= 2000 && replica.settings().completedRetentionDays === null
        ? `${done} completed tasks are kept for ever.`
        : null;
    },
  },
];

export interface UnusedFeature {
  id: string;
  title: string;
  /** What the person's data showed. */
  seen: string;
  benefit: string;
  /** When the feature shipped, for a check that records it. */
  shipped?: string;
  /** Where to turn it on or learn more, when it is a setting. */
  settings?: { label: string; path: string }[];
}

export interface UnusedFeaturesResult {
  suggestions: UnusedFeature[];
  /** Checks that applied but were left out because there were more than `limit`. */
  more?: number;
  /** Checks silenced by a note, so the agent can mention it if asked. */
  silencedByNotes: string[];
}

export const DEFAULT_SUGGESTION_LIMIT = 4;

export interface UnusedFeaturesInput {
  limit?: number;
  /** `YYYY-MM-DD`. Only features that shipped on or after this day, newest first. */
  since?: string;
}

export function unusedFeatures(
  replica: Replica,
  input: UnusedFeaturesInput = {},
  checks: readonly AdoptionCheck[] = ADOPTION_CHECKS,
): UnusedFeaturesResult {
  const limit = Math.max(1, input.limit ?? DEFAULT_SUGGESTION_LIMIT);
  const { simpleMode: simple, kitchenEnabled: kitchenOn } = replica.settings();
  const all = replica.tasks().filter(t => !t.parentId);
  const ctx: AdoptionContext = { replica, all, open: all.filter(t => !t.completed && !t.archived) };
  const notes = replica.agentNotes().map(n => n.text.toLowerCase());
  const since = input.since;
  const pool = since
    ? checks.filter(c => c.since !== undefined && c.since >= since).sort((a, b) => b.since!.localeCompare(a.since!))
    : checks;

  const silencedByNotes: string[] = [];
  const found: UnusedFeature[] = [];
  for (const check of pool) {
    if (simple && check.advanced) continue;
    if (!kitchenOn && check.kitchen) continue;
    const seen = check.evidence(ctx);
    if (!seen) continue;
    if (notes.some(text => text.includes(check.id))) {
      silencedByNotes.push(check.id);
      continue;
    }
    const settings = check.settingsQuery
      ? replica.searchSettings(check.settingsQuery).slice(0, 2).map(h => ({ label: h.label, path: h.path }))
      : [];
    found.push({
      id: check.id,
      title: check.title,
      seen,
      benefit: check.benefit,
      ...(check.since ? { shipped: check.since } : {}),
      ...(settings.length > 0 ? { settings } : {}),
    });
  }

  return {
    suggestions: found.slice(0, limit),
    ...(found.length > limit ? { more: found.length - limit } : {}),
    silencedByNotes,
  };
}
