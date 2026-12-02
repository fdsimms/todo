import { settingsSummaries, type SettingsSummaryInput } from '../utils/settingsSummary';
import { settingsIndexGroups } from '../utils/settingsIndex';

const defaults: SettingsSummaryInput = {
  themeMode: 'dark',
  fontLabel: 'System',
  hapticsEnabled: true,
  dayResetTime: '06:00',
  use24HourTime: false,
  weekStartsOn: 0,
  dailyAgendaEnabled: false,
  remindersImportEnabled: false,
  groceryImportEnabled: false,
  kitchenEnabled: true,
  rewardsEnabled: true,
  workoutsEnabled: true,
  writingEnabled: true,
  simpleMode: false,
  mealsOnToday: false,
  unitSystemLabel: null,
  calendarReadEnabled: false,
  calendarIds: [],
  healthReadEnabled: false,
  vacationMode: false,
  writesCalendar: false,
  appBlocking: false,
  autoRemoveExpiredTasks: null,
  autoCompleteProjectsOnDone: false,
  appLockEnabled: false,
  hasApiKey: false,
  retentionLabel: null,
  demoActive: false,
  appVersion: '1.0.0 (214)',
  workoutUnit: 'kg',
  workoutRestLabel: '1:30',
};

const summarise = (over: Partial<SettingsSummaryInput> = {}) =>
  settingsSummaries({ ...defaults, ...over });

describe('settingsSummaries', () => {
  it('describes every group Settings draws', () => {
    const summaries = summarise();
    for (const group of settingsIndexGroups('ios')) {
      expect(summaries[group.id].trim()).not.toBe('');
    }
  });

  describe('featureAreas', () => {
    it('says everything is on only when every area is', () => {
      expect(summarise().featureAreas).toBe('Everything on');
    });

    it('names each switch once it is off/on', () => {
      expect(summarise({ kitchenEnabled: false }).featureAreas).toBe('Groceries & meals off');
      expect(summarise({ simpleMode: true }).featureAreas).toBe('Simplified mode on');
      expect(summarise({ kitchenEnabled: false, simpleMode: true }).featureAreas)
        .toBe('Groceries & meals off · Simplified mode on');
    });

    // A fresh install: Rewards and Workouts both start off, and the line used
    // to say "Everything on" regardless.
    it('names Rewards and Workouts when they are off', () => {
      expect(summarise({ rewardsEnabled: false, workoutsEnabled: false }).featureAreas)
        .toBe('Rewards and Workouts off');
      expect(summarise({ workoutsEnabled: false }).featureAreas).toBe('Workouts off');
      expect(summarise({ writingEnabled: false }).featureAreas).toBe('Writing off');
      expect(summarise({ kitchenEnabled: false, rewardsEnabled: false, workoutsEnabled: false }).featureAreas)
        .toBe('Groceries & meals, Rewards and Workouts off');
    });
  });

  describe('appearance', () => {
    it('names the theme and the typeface', () => {
      expect(summarise().appearance).toBe('Black · System');
    });

    it('mentions haptics only when they are off', () => {
      expect(summarise().appearance).not.toContain('haptics');
      expect(summarise({ hapticsEnabled: false }).appearance).toBe('Black · System · No haptics');
    });

    // The stored names predate the themes they now mean (see `ThemeMode`).
    it('falls back to Black, the default, for an unrecognised theme', () => {
      expect(summarise({ themeMode: 'nonsense' }).appearance).toContain('Black');
    });

    it('names the stored darkPurple theme Dark', () => {
      expect(summarise({ themeMode: 'darkPurple' }).appearance).toMatch(/^Dark/);
    });
  });

  describe('dayTime', () => {
    it('says only the day start when the formats are default', () => {
      expect(summarise().dayTime).toBe('Day starts 6:00 AM');
    });

    it('honours the 24-hour setting', () => {
      const line = summarise({ use24HourTime: true, dayResetTime: '02:00' }).dayTime;
      expect(line).toContain('Day starts 02:00');
      expect(line).toContain('24-hour');
    });

    it('names the week start only when it is Monday', () => {
      expect(summarise().dayTime).not.toContain('Weeks from');
      expect(summarise({ weekStartsOn: 1 }).dayTime).toContain('Weeks from Monday');
    });
  });

  describe('groups with nothing switched on', () => {
    // Eight lines all reading "Off" makes a screen look broken rather than
    // default, so a quiet group says what it covers instead.
    it('says what tasks & projects covers', () => {
      expect(summarise().tasksProjects).toBe('New task defaults, rescheduling, projects');
      expect(summarise().focus).toBe('Work stretches, breaks, blocking apps');
    });

    it('says what privacy & AI covers', () => {
      expect(summarise().privacyAi).toBe('App lock, AI suggestions');
    });

    it('switches to naming what is on', () => {
      expect(summarise({ autoRemoveExpiredTasks: 0 }).tasksProjects)
        .toBe('Expired tasks removed immediately');
      expect(summarise({ autoRemoveExpiredTasks: 7 }).tasksProjects)
        .toBe('Expired tasks removed after 7 days');
      expect(summarise({ appBlocking: true }).focus).toBe('Blocking apps');
      expect(summarise({ simpleMode: true }).focus).toBe('Timers');
      expect(summarise({ simpleMode: true, appBlocking: true }).focus).toBe('Timers');
      expect(summarise({ vacationMode: true }).dayTime).toContain('Vacation on');
      expect(summarise({ appLockEnabled: true, hasApiKey: true }).privacyAi)
        .toBe('App lock on · API key set');
    });
  });

  describe('dataReset', () => {
    it('reports the default retention as forever', () => {
      expect(summarise().dataReset).toBe('History kept forever');
    });

    it('names a chosen window', () => {
      expect(summarise({ retentionLabel: '1 year' }).dataReset).toContain('History kept');
      expect(summarise({ retentionLabel: '1 year' }).dataReset).not.toContain('forever');
    });

    it('flags demo mode, which disables the backup rows inside', () => {
      expect(summarise({ demoActive: true }).dataReset).toContain('Demo mode on');
    });
  });

  it('reports the version for About', () => {
    expect(summarise().about).toBe('1.0.0 (214)');
  });

  it('reports the notification and capture state', () => {
    expect(summarise().notifications).toBe('Reminders only');
    expect(summarise({ dailyAgendaEnabled: true }).notifications).toBe('Daily agenda on');
    expect(summarise({ remindersImportEnabled: true }).capture).toContain('Importing');
    expect(summarise({ groceryImportEnabled: true }).capture).toContain('Groceries');
  });

  it('stops claiming the grocery import once the groceries area is off', () => {
    // groceryImportEnabled stays true underneath — the area being off is what
    // stops the drain, and the import resumes untouched when it comes back.
    // Reading the flag alone would advertise an import that isn't running.
    const off = summarise({ groceryImportEnabled: true, kitchenEnabled: false });
    expect(off.capture).not.toContain('Groceries');
    expect(off.capture).toBe('Off. Say “Hey Siri, remind me to…”');
  });

  it('leaves the Inbox half of the capture line alone', () => {
    const off = summarise({
      remindersImportEnabled: true, groceryImportEnabled: true, kitchenEnabled: false,
    });
    expect(off.capture).toContain('Importing from Apple Reminders');
    expect(off.capture).not.toContain('Groceries');
  });

  it('counts the calendars being read', () => {
    expect(summarise({ calendarReadEnabled: true, calendarIds: ['a'] }).calendar)
      .toContain('Reading 1 calendar');
    expect(summarise({ calendarReadEnabled: true, calendarIds: ['a', 'b'] }).calendar)
      .toContain('Reading 2 calendars');
  });

  it('says so when events are written to a calendar even though none is read', () => {
    expect(summarise({ writesCalendar: true }).calendar).toBe('Writing events');
    expect(summarise({ writesCalendar: true, calendarReadEnabled: true, calendarIds: ['a'] }).calendar)
      .toBe('Reading 1 calendar · Writing events');
  });

  it('says nothing about calendars when the switch is on but none is picked', () => {
    // The two can disagree — an unreadable calendarIds row parses to none —
    // and claiming a read that isn't happening is the failure to avoid.
    const none = summarise({ calendarReadEnabled: true, calendarIds: [] });
    expect(none.calendar).not.toContain('Reading');
    expect(none.calendar).toBe('Off. Your calendar is not read or written');
  });

  describe('workouts', () => {
    it('names the unit and the default rest', () => {
      expect(summarise().workouts).toBe('Kilograms · 1:30 rest');
      expect(summarise({ workoutUnit: 'lb', workoutRestLabel: '2:00' }).workouts).toBe('Pounds · 2:00 rest');
    });
  });
});
