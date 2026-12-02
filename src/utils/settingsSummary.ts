import { formatHHMM } from './clockTime';
import type { IndexedSettingsGroupId } from './settingsIndex';
import { expiredTaskGraceLabel, type ExpiredTaskGraceDays } from './expiredTaskGrace';

/**
 * Everything the index needs to describe a group in one line.
 *
 * Deliberately all synchronous settings state and nothing else. The obvious
 * omission is permission status — "Allowed · Daily agenda off" would be a
 * better line than "Daily agenda off" — but reading it means the three async
 * permission probes (notifications, Reminders, app lock) run on the index,
 * whether or not you open any of those groups. Splitting the screen is what
 * got rid of that; putting it back for a subtitle isn't worth it. Surfacing a
 * *denied* permission on the index is worth doing, and wants its own signal
 * rather than a summary line.
 */
export interface SettingsSummaryInput {
  themeMode: string;
  fontLabel: string;
  hapticsEnabled: boolean;
  dayResetTime: string;
  use24HourTime: boolean;
  weekStartsOn: 0 | 1;
  dailyAgendaEnabled: boolean;
  remindersImportEnabled: boolean;
  groceryImportEnabled: boolean;
  /**
   * Whether the groceries/recipes/meal plan area is shown at all. The grocery
   * import doesn't run without it, so the Capture line must not claim it does
   * — the setting is deliberately left switched on underneath (it resumes when
   * the area comes back), which is exactly why this can't be read off
   * `groceryImportEnabled` alone.
   */
  kitchenEnabled: boolean;
  /** The other two areas with a switch in Feature areas, both off on a fresh install. */
  rewardsEnabled: boolean;
  workoutsEnabled: boolean;
  /** Writing (Journal, Dreams, Notes), on by default like the kitchen. */
  writingEnabled: boolean;
  calendarReadEnabled: boolean;
  /**
   * Read alongside the switch rather than trusting it, and the count is the
   * summary's whole content anyway. The two can disagree: an unreadable
   * `calendarIds` row parses to none picked while the switch stays on, and a
   * line claiming the app is reading calendars when it is reading nothing is
   * the one thing this summary must not say.
   */
  calendarIds: string[];
  healthReadEnabled: boolean;
  simpleMode: boolean;
  /** Whether the day's meals show as rows on Today. */
  mealsOnToday: boolean;
  /** Already-rendered, like `fontLabel` — null when amounts show as written. */
  unitSystemLabel: string | null;
  vacationMode: boolean;
  /**
   * A calendar is chosen for deadlines, completions or (with the groceries area
   * on) meals to be written to. The Calendar line named only the read, so it
   * said "Off" while events were being added.
   */
  writesCalendar: boolean;
  /** Any of the three Screen Time shields (focus, gate, penalty) is switched on. */
  appBlocking: boolean;
  autoRemoveExpiredTasks: ExpiredTaskGraceDays;
  autoCompleteProjectsOnDone: boolean;
  appLockEnabled: boolean;
  hasApiKey: boolean;
  /**
   * Already-rendered, like `fontLabel` — null means forever. Resolved by the
   * caller so this module stays free of `retention.ts`, which reaches the
   * settings store and so `expo-sqlite`, which can't load under Jest.
   */
  retentionLabel: string | null;
  demoActive: boolean;
  appVersion: string;
  workoutUnit: 'kg' | 'lb';
  /** Already-rendered, like `fontLabel`: "1:30". */
  workoutRestLabel: string;
}

const THEME_LABELS: Record<string, string> = {
  dark: 'Black',
  light: 'Light',
  darkPurple: 'Dark',
  system: 'System',
};

/** "Rewards and Workouts", "Groceries & meals, Rewards and Workouts". */
function andList(names: readonly string[]): string {
  return names.length <= 2
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Joins the parts that are worth saying, dropping the ones that aren't. */
function line(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' · ');
}

/**
 * The one-line state under each group on the index.
 *
 * The bias is toward naming what's *on*, since a list of eight "Off"s reads as
 * broken rather than as default. A group with nothing switched on says what it
 * covers instead.
 */
export function settingsSummaries(s: SettingsSummaryInput): Record<IndexedSettingsGroupId, string> {
  return {
    // Every area switched off is named, in the rows' own order: Rewards and
    // Workouts are off on a fresh install, so "Everything on" was only ever
    // true for whoever had turned both on.
    featureAreas: (() => {
      const off = [
        !s.kitchenEnabled && 'Groceries & meals',
        !s.rewardsEnabled && 'Rewards',
        !s.workoutsEnabled && 'Workouts',
        !s.writingEnabled && 'Writing',
      ].filter((name): name is string => !!name);
      return line(
        off.length > 0 && `${andList(off)} off`,
        s.simpleMode && 'Simplified mode on',
      ) || 'Everything on';
    })(),

    appearance: line(
      THEME_LABELS[s.themeMode] ?? 'Black',
      s.fontLabel,
      !s.hapticsEnabled && 'No haptics',
    ),

    // Only the non-default halves of the format pair get a mention: naming
    // both pushed this line onto a second row, which made one index row taller
    // than the other seven for the sake of restating a default.
    dayTime: line(
      `Day starts ${formatHHMM(s.dayResetTime, s.use24HourTime)}`,
      s.use24HourTime && '24-hour',
      s.weekStartsOn === 1 && 'Weeks from Monday',
      s.vacationMode && 'Vacation on',
    ),

    notifications: s.dailyAgendaEnabled ? 'Daily agenda on' : 'Reminders only',

    capture: line(
      s.remindersImportEnabled && 'Importing from Apple Reminders',
      s.groceryImportEnabled && s.kitchenEnabled && 'Groceries from Apple Reminders',
    ) || 'Off. Say “Hey Siri, remind me to…”',

    calendar: line(
      s.calendarReadEnabled && s.calendarIds.length > 0 && (
        s.calendarIds.length === 1 ? 'Reading 1 calendar' : `Reading ${s.calendarIds.length} calendars`
      ),
      s.writesCalendar && 'Writing events',
    ) || 'Off. Your calendar is not read or written',

    tasksProjects: line(
      s.autoRemoveExpiredTasks !== null && (
        s.autoRemoveExpiredTasks === 0
          ? 'Expired tasks removed immediately'
          : `Expired tasks removed after ${expiredTaskGraceLabel(s.autoRemoveExpiredTasks).toLowerCase()}`
      ),
      s.autoCompleteProjectsOnDone && 'Projects auto-complete',
    ) || 'New task defaults, rescheduling, projects',

    // Simplified mode hides every focus and blocking row, which leaves only the
    // timer's Live Activity; the usual line would name things that are gone.
    focus: s.simpleMode ? 'Timers' : s.appBlocking ? 'Blocking apps' : 'Work stretches, breaks, blocking apps',

    // The switch alone, with no reading named beside it. The number this group
    // shows is a step count that changes by the minute and is often absent
    // altogether, and a summary line that said "4,120 steps" would be stale on
    // the index before it was read — or, worse, would say "No steps" at the one
    // moment it means "Health isn't sharing", which is the confusion the rows
    // themselves are written to avoid.
    health: s.healthReadEnabled ? 'Reading steps' : 'Off. Nothing is read from Health',

    kitchen: line(
      s.mealsOnToday && 'Meals on Today',
      s.unitSystemLabel,
    ) || 'Meals on Today, amounts, swaps',

    workouts: line(
      s.workoutUnit === 'lb' ? 'Pounds' : 'Kilograms',
      `${s.workoutRestLabel} rest`,
    ),

    // No live status here, for the reason this file's own header comment
    // gives for every group: reading it would run permission probes on the
    // index whether or not this group is ever opened. This line only says
    // what the group is for.
    permissions: 'What the app can access, and where to fix it',

    privacyAi: line(
      s.appLockEnabled && 'App lock on',
      s.hasApiKey && 'API key set',
    ) || 'App lock, AI suggestions',

    dataReset: line(
      s.retentionLabel === null
        ? 'History kept forever'
        : `History kept ${s.retentionLabel.toLowerCase()}`,
      s.demoActive && 'Demo mode on',
    ),

    about: s.appVersion,
  };
}
