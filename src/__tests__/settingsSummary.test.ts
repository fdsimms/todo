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
      expect(summaries[group.id].join('').trim()).not.toBe('');
    }
  });

  describe('featureAreas', () => {
    it('says everything is on only when every area is', () => {
      expect(summarise().featureAreas).toEqual(['Everything on']);
    });

    it('names each switch once it is off/on', () => {
      expect(summarise({ kitchenEnabled: false }).featureAreas).toEqual(['Groceries & meals off']);
      expect(summarise({ simpleMode: true }).featureAreas).toEqual(['Simplified mode on']);
      expect(summarise({ kitchenEnabled: false, simpleMode: true }).featureAreas)
        .toEqual(['Groceries & meals off', 'Simplified mode on']);
    });

    // A fresh install: Rewards and Workouts both start off, and the line used
    // to say "Everything on" regardless.
    it('names Rewards and Workouts when they are off', () => {
      expect(summarise({ rewardsEnabled: false, workoutsEnabled: false }).featureAreas)
        .toEqual(['Rewards and Workouts off']);
      expect(summarise({ workoutsEnabled: false }).featureAreas).toEqual(['Workouts off']);
      expect(summarise({ writingEnabled: false }).featureAreas).toEqual(['Writing off']);
      expect(summarise({ kitchenEnabled: false, rewardsEnabled: false, workoutsEnabled: false }).featureAreas)
        .toEqual(['Groceries & meals, Rewards and Workouts off']);
    });
  });

  describe('appearance', () => {
    it('names the theme and the typeface', () => {
      expect(summarise().appearance).toEqual(['Black', 'System']);
    });

    it('mentions haptics only when they are off', () => {
      expect(summarise().appearance.join('\n')).not.toContain('haptics');
      expect(summarise({ hapticsEnabled: false }).appearance).toEqual(['Black', 'System', 'No haptics']);
    });

    // The stored names predate the themes they now mean (see `ThemeMode`).
    it('falls back to Black, the default, for an unrecognised theme', () => {
      expect(summarise({ themeMode: 'nonsense' }).appearance).toContain('Black');
    });

    it('names the stored darkPurple theme Dark', () => {
      expect(summarise({ themeMode: 'darkPurple' }).appearance[0]).toBe('Dark');
    });
  });

  describe('dayTime', () => {
    it('says only the day start when the formats are default', () => {
      expect(summarise().dayTime).toEqual(['Day starts 6:00 AM']);
    });

    it('honours the 24-hour setting', () => {
      const line = summarise({ use24HourTime: true, dayResetTime: '02:00' }).dayTime;
      expect(line).toContain('Day starts 02:00');
      expect(line).toContain('24-hour');
    });

    it('names the week start only when it is Monday', () => {
      expect(summarise().dayTime.join('\n')).not.toContain('Weeks from');
      expect(summarise({ weekStartsOn: 1 }).dayTime).toContain('Weeks from Monday');
    });
  });

  describe('groups with nothing switched on', () => {
    // Eight lines all reading "Off" makes a screen look broken rather than
    // default, so a quiet group says what it covers instead.
    it('says what tasks & projects covers', () => {
      expect(summarise().tasksProjects).toEqual(['New task defaults, rescheduling, projects']);
      expect(summarise().focus).toEqual(['Work stretches, breaks, blocking apps']);
    });

    it('says what privacy & AI covers', () => {
      expect(summarise().privacyAi).toEqual(['App lock, AI suggestions']);
    });

    it('switches to naming what is on', () => {
      expect(summarise({ autoRemoveExpiredTasks: 0 }).tasksProjects)
        .toEqual(['Expired tasks removed immediately']);
      expect(summarise({ autoRemoveExpiredTasks: 7 }).tasksProjects)
        .toEqual(['Expired tasks removed after 7 days']);
      expect(summarise({ appBlocking: true }).focus).toEqual(['Blocking apps']);
      expect(summarise({ simpleMode: true }).focus).toEqual(['Timers']);
      expect(summarise({ simpleMode: true, appBlocking: true }).focus).toEqual(['Timers']);
      expect(summarise({ vacationMode: true }).dayTime).toContain('Vacation on');
      expect(summarise({ appLockEnabled: true, hasApiKey: true }).privacyAi)
        .toEqual(['App lock on', 'API key set']);
    });
  });

  describe('dataReset', () => {
    it('reports the default retention as forever', () => {
      expect(summarise().dataReset).toEqual(['History kept forever']);
    });

    it('names a chosen window', () => {
      expect(summarise({ retentionLabel: '1 year' }).dataReset).toEqual(['History kept 1 year']);
    });

    it('flags demo mode, which disables the backup rows inside', () => {
      expect(summarise({ demoActive: true }).dataReset).toContain('Demo mode on');
    });
  });

  it('reports the version for About', () => {
    expect(summarise().about).toEqual(['1.0.0 (214)']);
  });

  it('reports the notification and capture state', () => {
    expect(summarise().notifications).toEqual(['Reminders only']);
    expect(summarise({ dailyAgendaEnabled: true }).notifications).toEqual(['Daily agenda on']);
    expect(summarise({ remindersImportEnabled: true }).capture).toEqual(['Importing from Apple Reminders']);
    expect(summarise({ groceryImportEnabled: true }).capture).toEqual(['Groceries from Apple Reminders']);
  });

  it('stops claiming the grocery import once the groceries area is off', () => {
    // groceryImportEnabled stays true underneath — the area being off is what
    // stops the drain, and the import resumes untouched when it comes back.
    // Reading the flag alone would advertise an import that isn't running.
    const off = summarise({ groceryImportEnabled: true, kitchenEnabled: false });
    expect(off.capture.join('\n')).not.toContain('Groceries');
    expect(off.capture).toEqual(['Off. Say “Hey Siri, remind me to…”']);
  });

  it('leaves the Inbox half of the capture line alone', () => {
    const off = summarise({
      remindersImportEnabled: true, groceryImportEnabled: true, kitchenEnabled: false,
    });
    expect(off.capture).toContain('Importing from Apple Reminders');
    expect(off.capture.join('\n')).not.toContain('Groceries');
  });

  it('counts the calendars being read', () => {
    expect(summarise({ calendarReadEnabled: true, calendarIds: ['a'] }).calendar)
      .toContain('Reading 1 calendar');
    expect(summarise({ calendarReadEnabled: true, calendarIds: ['a', 'b'] }).calendar)
      .toContain('Reading 2 calendars');
  });

  it('says so when events are written to a calendar even though none is read', () => {
    expect(summarise({ writesCalendar: true }).calendar).toEqual(['Writing events']);
    expect(summarise({ writesCalendar: true, calendarReadEnabled: true, calendarIds: ['a'] }).calendar)
      .toEqual(['Reading 1 calendar', 'Writing events']);
  });

  it('says nothing about calendars when the switch is on but none is picked', () => {
    // The two can disagree — an unreadable calendarIds row parses to none —
    // and claiming a read that isn't happening is the failure to avoid.
    const none = summarise({ calendarReadEnabled: true, calendarIds: [] });
    expect(none.calendar.join('\n')).not.toContain('Reading');
    expect(none.calendar).toEqual(['Off. Your calendar is not read or written']);
  });

  describe('workouts', () => {
    it('names the unit and the default rest', () => {
      expect(summarise().workouts).toEqual(['Kilograms', '1:30 rest']);
      expect(summarise({ workoutUnit: 'lb', workoutRestLabel: '2:00' }).workouts).toEqual(['Pounds', '2:00 rest']);
    });
  });
});
