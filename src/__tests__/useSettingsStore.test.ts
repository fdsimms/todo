import { useSettingsStore } from '../store/useSettingsStore';
import { dbGetAllSettings, dbGetSetting, dbSetSetting } from '../db/database';
import type { MealSlot } from '../types';
import { loadAnthropicApiKey, saveAnthropicApiKey } from '../utils/secureApiKey';
import { setDeviceIsMac } from '../utils/deviceKind';

jest.mock('../db/database', () => ({
  dbGetSetting: jest.fn().mockReturnValue(null),
  dbGetAllSettings: jest.fn(),
  dbSetSetting: jest.fn(),
  dbGetDeviceId: jest.fn().mockReturnValue('device-self'),
  // The rule lists live in their own table (database.test.ts covers it).
  dbGetRuleBodies: jest.fn().mockReturnValue([]),
  dbRuleListStarted: jest.fn().mockReturnValue(true),
  dbSeedRuleList: jest.fn(),
  dbSaveRuleList: jest.fn(),
  dbClearRuleMarks: jest.fn(),
}));

// The key lives in the keychain now — see secureApiKey.test.ts for the module
// itself. Here it only matters that the store goes through it.
jest.mock('../utils/secureApiKey', () => ({
  loadAnthropicApiKey: jest.fn().mockResolvedValue(''),
  saveAnthropicApiKey: jest.fn().mockResolvedValue(true),
  loadSecureKey: jest.fn().mockResolvedValue(''),
  saveSecureKey: jest.fn().mockResolvedValue(true),
  saveLockedReadableKey: jest.fn().mockResolvedValue(true),
  ensureReadableWhileLocked: jest.fn().mockResolvedValue(undefined),
  API_KEY_SECURE_KEY: 'anthropicApiKey',
  FDC_KEY_SECURE_KEY: 'fdcApiKey',
  GO_UPC_KEY_SECURE_KEY: 'goUpcApiKey',
}));

// The store as it is before any test touches it, put back whole below. A list
// of fields to reset drifts behind the store, and every "defaults to …" test
// then reads whatever the previous test set.
const initialSettingsState = useSettingsStore.getState();

beforeEach(() => {
  jest.clearAllMocks();
  (dbGetSetting as jest.Mock).mockReturnValue(null);
  // `initialize` reads the settings table in one go rather than a key at a
  // time, but what each key answers is still the thing under test here — so
  // the bulk read is stood up as a view over the per-key mock, and every test
  // below goes on driving `dbGetSetting`. The real bulk read is covered in
  // database.test.ts.
  (dbGetAllSettings as jest.Mock).mockImplementation(() => ({
    get: (key: string) => (dbGetSetting as jest.Mock)(key) ?? undefined,
  }));
  (loadAnthropicApiKey as jest.Mock).mockResolvedValue('');
  useSettingsStore.setState(initialSettingsState, true);
});

// ─── initial state ────────────────────────────────────────────────────────────

describe('initial state', () => {
  it('has default dayResetTime of 00:00', () => {
    expect(useSettingsStore.getState().dayResetTime).toBe('00:00');
  });

  it('has default themeMode of dark', () => {
    expect(useSettingsStore.getState().themeMode).toBe('dark');
  });

  it('starts uninitialized', () => {
    expect(useSettingsStore.getState().initialized).toBe(false);
  });
});

// ─── initialize ──────────────────────────────────────────────────────────────

describe('initialize', () => {
  it('sets initialized to true', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().initialized).toBe(true);
  });

  it('uses stored dayResetTime when present', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'dayResetTime' ? '06:00' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().dayResetTime).toBe('06:00');
  });

  it('uses stored themeMode when present', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'themeMode' ? 'light' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().themeMode).toBe('light');
  });

  it('falls back to 00:00 when dayResetTime is not stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().dayResetTime).toBe('00:00');
  });

  it('falls back to dark when themeMode is not stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().themeMode).toBe('dark');
  });

  // ─── autoRemoveExpiredTasks migration (issue #898) ──────────────────────────
  // Still read from the same 'autoRemoveExpiredTasks' key the boolean used, so
  // an existing install's persisted 'true'/'false' has to keep meaning exactly
  // what it always did once the setting becomes a duration.

  it('defaults autoRemoveExpiredTasks to Never (null) when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().autoRemoveExpiredTasks).toBe(null);
  });

  it('migrates legacy "true" to Immediately (0)', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'autoRemoveExpiredTasks' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().autoRemoveExpiredTasks).toBe(0);
  });

  it('migrates legacy "false" to Never (null)', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'autoRemoveExpiredTasks' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().autoRemoveExpiredTasks).toBe(null);
  });

  it('reads a stored grace period in days', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'autoRemoveExpiredTasks' ? '7' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().autoRemoveExpiredTasks).toBe(7);
  });

  // ─── font randomization ────────────────────────────────────────────────────

  it('leaves the stored appFont alone when randomize is off', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => {
      if (key === 'appFont') return 'nunito';
      if (key === 'appFontRandomize') return 'false';
      if (key === 'appFontPool') return JSON.stringify(['bricolage', 'outfit']);
      return null;
    });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().appFont).toBe('nunito');
    expect(dbSetSetting).not.toHaveBeenCalledWith('appFont', expect.anything());
  });

  it('picks the pool\'s only font when randomize is on with one font checked', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => {
      if (key === 'appFont') return 'nunito';
      if (key === 'appFontRandomize') return 'true';
      if (key === 'appFontPool') return JSON.stringify(['outfit']);
      return null;
    });
    useSettingsStore.getState().initialize({ coldStart: true });
    expect(useSettingsStore.getState().appFont).toBe('outfit');
    // Written back so every other reader of the 'appFont' key — widget sync,
    // sync tracking, the next preload — sees the pick without knowing
    // randomization exists.
    expect(dbSetSetting).toHaveBeenCalledWith('appFont', 'outfit');
  });

  // 'appFont' syncs, and this load also runs after every sync that brings a
  // setting: picking again there changed the font mid-session and sent the
  // pick to the other devices, which picked again and sent theirs back.
  it('picks only on the load that opens the app, never on a later re-read', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => {
      if (key === 'appFont') return 'nunito';
      if (key === 'appFontRandomize') return 'true';
      if (key === 'appFontPool') return JSON.stringify(['outfit']);
      return null;
    });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().appFont).toBe('nunito');
    expect(dbSetSetting).not.toHaveBeenCalledWith('appFont', expect.anything());
  });

  it('leaves appFont as stored when randomize is on but the pool is empty', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => {
      if (key === 'appFont') return 'nunito';
      if (key === 'appFontRandomize') return 'true';
      if (key === 'appFontPool') return null;
      return null;
    });
    useSettingsStore.getState().initialize({ coldStart: true });
    expect(useSettingsStore.getState().appFont).toBe('nunito');
    expect(dbSetSetting).not.toHaveBeenCalledWith('appFont', expect.anything());
  });

  it('drops an unrecognized id from a stored pool', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => {
      if (key === 'appFontRandomize') return 'true';
      if (key === 'appFontPool') return JSON.stringify(['outfit', 'retired-font']);
      return null;
    });
    useSettingsStore.getState().initialize({ coldStart: true });
    expect(useSettingsStore.getState().appFontPool).toEqual(['outfit']);
    expect(useSettingsStore.getState().appFont).toBe('outfit');
  });
});

// ─── setDayResetTime ──────────────────────────────────────────────────────────

describe('setDayResetTime', () => {
  it('updates dayResetTime in state', () => {
    useSettingsStore.getState().setDayResetTime('08:00');
    expect(useSettingsStore.getState().dayResetTime).toBe('08:00');
  });

  it('persists the value to the database', () => {
    useSettingsStore.getState().setDayResetTime('03:30');
    expect(dbSetSetting).toHaveBeenCalledWith('dayResetTime', '03:30');
  });
});

describe('setMoodNudgeAfterDays', () => {
  it('keeps a value in range and persists it', () => {
    useSettingsStore.getState().setMoodNudgeAfterDays(5);
    expect(useSettingsStore.getState().moodNudgeAfterDays).toBe(5);
    expect(dbSetSetting).toHaveBeenCalledWith('moodNudgeAfterDays', '5');
  });

  it('floors at one day, since a nudge after none would fire on any logged day', () => {
    useSettingsStore.getState().setMoodNudgeAfterDays(0);
    expect(useSettingsStore.getState().moodNudgeAfterDays).toBe(1);
  });

  it('caps at two weeks, the longest run the setting row offers', () => {
    useSettingsStore.getState().setMoodNudgeAfterDays(40);
    expect(useSettingsStore.getState().moodNudgeAfterDays).toBe(14);
  });
});

// ─── setThemeMode ─────────────────────────────────────────────────────────────

describe('setThemeMode', () => {
  it('updates themeMode in state', () => {
    useSettingsStore.getState().setThemeMode('light');
    expect(useSettingsStore.getState().themeMode).toBe('light');
  });

  it('persists the value to the database', () => {
    useSettingsStore.getState().setThemeMode('light');
    expect(dbSetSetting).toHaveBeenCalledWith('themeMode', 'light');
  });

  it('can toggle back to dark', () => {
    useSettingsStore.getState().setThemeMode('light');
    useSettingsStore.getState().setThemeMode('dark');
    expect(useSettingsStore.getState().themeMode).toBe('dark');
  });
});

// ─── setAppFont / setAppFontRandomize / setAppFontPool ─────────────────────

describe('setAppFont', () => {
  it('updates appFont in state and persists it', () => {
    useSettingsStore.getState().setAppFont('spaceGrotesk');
    expect(useSettingsStore.getState().appFont).toBe('spaceGrotesk');
    expect(dbSetSetting).toHaveBeenCalledWith('appFont', 'spaceGrotesk');
  });
});

describe('setAppFontRandomize', () => {
  it('updates appFontRandomize in state and persists it', () => {
    useSettingsStore.getState().setAppFontRandomize(true);
    expect(useSettingsStore.getState().appFontRandomize).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('appFontRandomize', 'true');

    useSettingsStore.getState().setAppFontRandomize(false);
    expect(useSettingsStore.getState().appFontRandomize).toBe(false);
    expect(dbSetSetting).toHaveBeenCalledWith('appFontRandomize', 'false');
  });
});

describe('setAppFontPool', () => {
  it('updates appFontPool in state and persists it as JSON', () => {
    useSettingsStore.getState().setAppFontPool(['bricolage', 'nunito']);
    expect(useSettingsStore.getState().appFontPool).toEqual(['bricolage', 'nunito']);
    expect(dbSetSetting).toHaveBeenCalledWith('appFontPool', JSON.stringify(['bricolage', 'nunito']));
  });

  it('can clear the pool back to empty', () => {
    useSettingsStore.getState().setAppFontPool(['outfit']);
    useSettingsStore.getState().setAppFontPool([]);
    expect(useSettingsStore.getState().appFontPool).toEqual([]);
  });
});

// ─── setPatchNoteQaStatus ───────────────────────────────────────────────────

describe('setPatchNoteQaStatus', () => {
  it('has an empty default', () => {
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({});
  });

  it('marks a note as passed', () => {
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', 'pass');
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({ 'some-note': 'pass' });
  });

  it('marks a note as failed', () => {
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', 'fail');
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({ 'some-note': 'fail' });
  });

  it('overwrites an existing status for the same note', () => {
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', 'pass');
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', 'fail');
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({ 'some-note': 'fail' });
  });

  it('clears the status when passed null', () => {
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', 'pass');
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', null);
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({});
  });

  it('persists the map to the database', () => {
    useSettingsStore.getState().setPatchNoteQaStatus('some-note', 'pass');
    expect(dbSetSetting).toHaveBeenCalledWith('patchNotesQaStatus', JSON.stringify({ 'some-note': 'pass' }));
  });

  it('keeps statuses for other notes independent', () => {
    useSettingsStore.getState().setPatchNoteQaStatus('note-a', 'pass');
    useSettingsStore.getState().setPatchNoteQaStatus('note-b', 'fail');
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({ 'note-a': 'pass', 'note-b': 'fail' });
  });

  it('restores stored statuses on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'patchNotesQaStatus' ? JSON.stringify({ 'note-a': 'pass' }) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().patchNotesQaStatus).toEqual({ 'note-a': 'pass' });
  });
});

// ─── setMealSlotStepEstimate ────────────────────────────────────────────────

describe('setMealSlotStepEstimate', () => {
  it('has an empty default', () => {
    expect(useSettingsStore.getState().mealSlotStepEstimates).toEqual({});
  });

  it('remembers a minute value for a step id', () => {
    useSettingsStore.getState().setMealSlotStepEstimate('breakfast-choose', 2);
    expect(useSettingsStore.getState().mealSlotStepEstimates).toEqual({ 'breakfast-choose': 2 });
  });

  it('overwrites an existing value for the same step id', () => {
    useSettingsStore.getState().setMealSlotStepEstimate('breakfast-choose', 2);
    useSettingsStore.getState().setMealSlotStepEstimate('breakfast-choose', 5);
    expect(useSettingsStore.getState().mealSlotStepEstimates).toEqual({ 'breakfast-choose': 5 });
  });

  it('keeps values for other step ids independent', () => {
    useSettingsStore.getState().setMealSlotStepEstimate('breakfast-choose', 2);
    useSettingsStore.getState().setMealSlotStepEstimate('lunch-choose', 3);
    expect(useSettingsStore.getState().mealSlotStepEstimates).toEqual({ 'breakfast-choose': 2, 'lunch-choose': 3 });
  });

  it('persists the map to the database', () => {
    useSettingsStore.getState().setMealSlotStepEstimate('breakfast-choose', 2);
    expect(dbSetSetting).toHaveBeenCalledWith('mealSlotStepEstimates', JSON.stringify({ 'breakfast-choose': 2 }));
  });

  it('restores stored estimates on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'mealSlotStepEstimates' ? JSON.stringify({ 'breakfast-choose': 2 }) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealSlotStepEstimates).toEqual({ 'breakfast-choose': 2 });
  });
});

describe('setNutritionTargets', () => {
  it('has an empty default', () => {
    expect(useSettingsStore.getState().nutritionTargets).toEqual({});
  });

  it('fills in several nutrients in one write', () => {
    useSettingsStore.getState().setNutritionTargets({ calciumMg: 1300, ironMg: 18, potassiumMg: 4700 });
    expect(useSettingsStore.getState().nutritionTargets).toEqual({
      calciumMg: 1300, ironMg: 18, potassiumMg: 4700,
    });
  });

  it('merges onto targets already set rather than replacing them', () => {
    useSettingsStore.getState().setNutritionTarget('proteinG', 90);
    useSettingsStore.getState().setNutritionTargets({ calciumMg: 1300 });
    expect(useSettingsStore.getState().nutritionTargets).toEqual({ proteinG: 90, calciumMg: 1300 });
  });

  it('stores a target of zero rather than clearing it, and clears only on null', () => {
    useSettingsStore.getState().setNutritionTarget('caffeineMg', 0);
    expect(useSettingsStore.getState().nutritionTargets).toEqual({ caffeineMg: 0 });
    useSettingsStore.getState().setNutritionTarget('caffeineMg', null);
    expect(useSettingsStore.getState().nutritionTargets).toEqual({});
  });

  it('persists the merged map in a single database write', () => {
    useSettingsStore.getState().setNutritionTargets({ calciumMg: 1300, ironMg: 18 });
    expect(dbSetSetting).toHaveBeenCalledTimes(1);
    expect(dbSetSetting).toHaveBeenCalledWith(
      'nutritionTargets',
      JSON.stringify({ calciumMg: 1300, ironMg: 18 }),
    );
  });
});

describe('syncWeightGoalCalorieTarget', () => {
  const goal = { startKg: 80, startDayKey: '2026-09-01', targetKg: 75, rateKgPerWeek: 0.5 };
  const profile = { heightCm: 170, birthYear: 1990, sex: 'female' as const, activity: 'sedentary' as const };

  it('does nothing without a weight goal', () => {
    useSettingsStore.setState({ weightGoal: null });
    useSettingsStore.getState().syncWeightGoalCalorieTarget(78);
    expect(useSettingsStore.getState().nutritionTargets.calorieKcal).toBeUndefined();
  });

  it('writes a calorie target once a goal and a complete profile exist', () => {
    useSettingsStore.getState().setWeightGoal(goal);
    useSettingsStore.getState().setBodyProfile(profile);
    useSettingsStore.getState().syncWeightGoalCalorieTarget(80);
    expect(useSettingsStore.getState().nutritionTargets.calorieKcal).toEqual(expect.any(Number));
  });

  it('re-syncs to a new figure when the weight moves', () => {
    useSettingsStore.getState().setWeightGoal(goal);
    useSettingsStore.getState().setBodyProfile(profile);
    useSettingsStore.getState().syncWeightGoalCalorieTarget(80);
    const first = useSettingsStore.getState().nutritionTargets.calorieKcal;
    useSettingsStore.getState().syncWeightGoalCalorieTarget(70);
    expect(useSettingsStore.getState().nutritionTargets.calorieKcal).not.toBe(first);
  });

  it('leaves an existing target alone when the profile cannot support an estimate', () => {
    useSettingsStore.getState().setWeightGoal(goal);
    // Explicit rather than relying on the shared beforeEach: bodyProfile
    // isn't one of the fields it resets, so a prior test's complete profile
    // would otherwise leak in here and produce a real estimate.
    useSettingsStore.getState().setBodyProfile({ heightCm: null, birthYear: null, sex: null, activity: 'sedentary' });
    useSettingsStore.getState().setNutritionTarget('calorieKcal', 1800);
    useSettingsStore.getState().syncWeightGoalCalorieTarget(80);
    expect(useSettingsStore.getState().nutritionTargets.calorieKcal).toBe(1800);
  });
});

describe('syncProteinToWeight', () => {
  it('does nothing while the pin is off', () => {
    useSettingsStore.getState().setNutritionTarget('proteinG', 120);
    useSettingsStore.getState().syncProteinToWeight(80);
    expect(useSettingsStore.getState().nutritionTargets.proteinG).toBe(120);
  });

  it('writes the stored target from the ratio and the weight', () => {
    useSettingsStore.getState().setProteinPerWeight({ unit: 'kg', gramsPerUnit: 2 });
    useSettingsStore.getState().syncProteinToWeight(80);
    expect(useSettingsStore.getState().nutritionTargets.proteinG).toBe(160);
  });

  it('follows the weight when it moves', () => {
    useSettingsStore.getState().setProteinPerWeight({ unit: 'kg', gramsPerUnit: 2 });
    useSettingsStore.getState().syncProteinToWeight(80);
    useSettingsStore.getState().syncProteinToWeight(78.5);
    expect(useSettingsStore.getState().nutritionTargets.proteinG).toBe(157);
  });

  it('leaves the stored target alone when there is no weight', () => {
    useSettingsStore.getState().setProteinPerWeight({ unit: 'kg', gramsPerUnit: 2 });
    useSettingsStore.getState().setNutritionTarget('proteinG', 140);
    useSettingsStore.getState().syncProteinToWeight(null);
    expect(useSettingsStore.getState().nutritionTargets.proteinG).toBe(140);
  });

  it('does not write when the target already matches', () => {
    useSettingsStore.getState().setProteinPerWeight({ unit: 'kg', gramsPerUnit: 2 });
    useSettingsStore.getState().syncProteinToWeight(80);
    (dbSetSetting as jest.Mock).mockClear();
    useSettingsStore.getState().syncProteinToWeight(80);
    expect(dbSetSetting).not.toHaveBeenCalled();
  });

  it('persists the ratio and clears it with null', () => {
    useSettingsStore.getState().setProteinPerWeight({ unit: 'lb', gramsPerUnit: 0.8 });
    expect(dbSetSetting).toHaveBeenCalledWith('proteinPerWeight', JSON.stringify({ unit: 'lb', gramsPerUnit: 0.8 }));
    useSettingsStore.getState().setProteinPerWeight(null);
    expect(dbSetSetting).toHaveBeenLastCalledWith('proteinPerWeight', '');
    expect(useSettingsStore.getState().proteinPerWeight).toBeNull();
  });
});

// ─── setVacationMode / setVacationEnd ───────────────────────────────────────

describe('setVacationMode', () => {
  it('turns on with a vacationStart timestamp and no end date by default', () => {
    useSettingsStore.getState().setVacationMode(true);
    const state = useSettingsStore.getState();
    expect(state.vacationMode).toBe(true);
    expect(state.vacationStart).not.toBeNull();
    expect(state.vacationEnd).toBeNull();
  });

  it('turns on with an optional end date', () => {
    useSettingsStore.getState().setVacationMode(true, '2025-07-10T23:59:59.999Z');
    expect(useSettingsStore.getState().vacationEnd).toBe('2025-07-10T23:59:59.999Z');
  });

  it('clears vacationStart and vacationEnd when turned off', () => {
    useSettingsStore.getState().setVacationMode(true, '2025-07-10T23:59:59.999Z');
    useSettingsStore.getState().setVacationMode(false);
    const state = useSettingsStore.getState();
    expect(state.vacationMode).toBe(false);
    expect(state.vacationStart).toBeNull();
    expect(state.vacationEnd).toBeNull();
  });

  it('clears a scheduled start when switched on, by hand or by its day arriving', () => {
    useSettingsStore.getState().setVacationScheduledStart('2025-07-01T12:00:00.000Z');
    expect(useSettingsStore.getState().vacationScheduledStart).toBe('2025-07-01T12:00:00.000Z');
    useSettingsStore.getState().setVacationMode(true);
    expect(useSettingsStore.getState().vacationScheduledStart).toBeNull();
  });

  it('restores a stored vacationScheduledStart on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'vacationScheduledStart' ? '2025-08-01T12:00:00.000Z' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().vacationScheduledStart).toBe('2025-08-01T12:00:00.000Z');
  });

  it('restores a stored vacationEnd on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'vacationEnd' ? '2025-08-01T23:59:59.999Z' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().vacationEnd).toBe('2025-08-01T23:59:59.999Z');
  });
});

// ─── resetToDefaults ─────────────────────────────────────────────────────────

describe('resetToDefaults', () => {
  it('restores appearance and day/time settings to their defaults', () => {
    useSettingsStore.getState().setThemeMode('light');
    useSettingsStore.getState().setDayResetTime('06:00');
    useSettingsStore.getState().setAfternoonStart('13:00');
    useSettingsStore.getState().setAutoRemoveExpiredTasks(7);
    useSettingsStore.getState().setAutoCompleteProjectsOnDone(true);
    useSettingsStore.getState().setHideCategories(true);
    useSettingsStore.getState().setHideHelpText(true);
    useSettingsStore.getState().setTimerLiveActivity(false);
    useSettingsStore.getState().setTripLiveActivity(false);
    useSettingsStore.getState().setWorkoutLiveActivity(false);

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.themeMode).toBe('dark');
    expect(state.dayResetTime).toBe('00:00');
    expect(state.morningStart).toBe('06:00');
    expect(state.afternoonStart).toBe('12:00');
    expect(state.eveningStart).toBe('18:00');
    expect(state.nightStart).toBe('21:00');
    expect(state.activeHoursStart).toBe('08:00');
    expect(state.activeHoursEnd).toBe('22:00');
    // Deletes tasks unattended, like completedRetentionDays — a reset must not
    // silently change how aggressively it does that.
    expect(state.autoRemoveExpiredTasks).toBe(7);
    expect(state.autoCompleteProjectsOnDone).toBe(false);
    expect(state.hideCategories).toBe(false);
    expect(state.hideHelpText).toBe(false);
    expect(state.timerLiveActivity).toBe(true);
    expect(state.tripLiveActivity).toBe(true);
    expect(state.workoutLiveActivity).toBe(true);
    expect(state.exerciseImagesEnabled).toBe(false);
  });

  /**
   * The reason this is tested rather than left to DEFAULT_SETTINGS' mechanical
   * array rule: importing *deletes* the user's reminders, so a reset that left
   * a confirmed-list id in place would let the capture start draining again
   * without anybody re-answering the alert that names the list and the count.
   * The two fixed legs are cleared by hand for exactly this, and a capture is
   * the same hazard in an array.
   */
  it('clears every capture list and its confirmation, keeping the captures themselves', () => {
    useSettingsStore.getState().setReminderCaptures([{
      id: 'c1',
      title: 'Food',
      enabled: true,
      listId: 'list-food',
      confirmedListId: 'list-food',
      deleteAfterImport: true,
      filing: { kind: 'meal', slot: null },
    }]);

    useSettingsStore.getState().resetToDefaults();

    const captures = useSettingsStore.getState().reminderCaptures;
    expect(captures).toHaveLength(1);
    // The preference survives; what it was allowed to do does not.
    expect(captures[0].title).toBe('Food');
    expect(captures[0].filing).toEqual({ kind: 'meal', slot: null });
    expect(captures[0].listId).toBeNull();
    expect(captures[0].confirmedListId).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('reminderCaptures', JSON.stringify(captures));
  });

  it('persists each default to the database', () => {
    useSettingsStore.getState().resetToDefaults();
    expect(dbSetSetting).toHaveBeenCalledWith('themeMode', 'dark');
    expect(dbSetSetting).toHaveBeenCalledWith('dayResetTime', '00:00');
  });

  it('writes an object default as JSON, never as "[object Object]"', () => {
    useSettingsStore.getState().resetToDefaults();
    const written = (dbSetSetting as jest.Mock).mock.calls.filter(([key]) => key === 'moodContextSources');
    expect(written).toHaveLength(1);
    expect(written[0][1]).not.toContain('[object');
    expect(JSON.parse(written[0][1])).toEqual(useSettingsStore.getState().moodContextSources);
  });

  it('resets the font to system and randomize off, but keeps the chosen pool', () => {
    useSettingsStore.getState().setAppFont('nunito');
    useSettingsStore.getState().setAppFontRandomize(true);
    useSettingsStore.getState().setAppFontPool(['nunito', 'outfit']);

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.appFont).toBe('system');
    expect(state.appFontRandomize).toBe(false);
    // Array-typed, like titleRules/newTaskDefaults — String(value) doesn't
    // round-trip it, so a reset leaves it for whoever re-enables randomize.
    expect(state.appFontPool).toEqual(['nunito', 'outfit']);
  });

  // Same reasoning as the app lock below: a reset is about appearance and
  // formatting, not about putting a whole feature area back in someone's menu.
  it('does not put the groceries area back', () => {
    useSettingsStore.getState().setKitchenEnabled(false);

    useSettingsStore.getState().resetToDefaults();

    expect(useSettingsStore.getState().kitchenEnabled).toBe(false);
    expect(dbSetSetting).not.toHaveBeenCalledWith('kitchenEnabled', 'true');
  });

  it('does not touch the API key or vacation mode', () => {
    useSettingsStore.getState().setAnthropicApiKey('sk-ant-secret');
    useSettingsStore.getState().setVacationMode(true);

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.anthropicApiKey).toBe('sk-ant-secret');
    expect(state.vacationMode).toBe(true);
  });

  // "Reset appearance and formatting" must not be a way to take the lock off
  // the app.
  it('does not turn the app lock off', () => {
    useSettingsStore.getState().setAppLockEnabled(true);
    useSettingsStore.getState().setAppLockGraceSeconds(900);

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.appLockEnabled).toBe(true);
    expect(state.appLockGraceSeconds).toBe(900);
    expect(dbSetSetting).not.toHaveBeenCalledWith('appLockEnabled', 'false');
  });

  // DEFAULT_SETTINGS carries two null category defaults (mealCookTaskCategory,
  // groceryUseUpTaskCategory). A bare String(value) over the whole object
  // would write the literal text "null" for both, which every reader here
  // treats as a category *named* "null" rather than "no category" — Today
  // would grow a section header to match. '' is the stored form of "no
  // category" everywhere else in this file.
  it('resets every null category default to no category, not to the string "null"', () => {
    useSettingsStore.getState().setMealCookTaskCategory('Home');
    useSettingsStore.getState().setGroceryUseUpTaskCategory('Errands');

    useSettingsStore.getState().resetToDefaults();

    expect(dbSetSetting).toHaveBeenCalledWith('mealCookTaskCategory', '');
    expect(dbSetSetting).toHaveBeenCalledWith('groceryUseUpTaskCategory', '');
    expect(dbSetSetting).not.toHaveBeenCalledWith('mealCookTaskCategory', 'null');
    expect(dbSetSetting).not.toHaveBeenCalledWith('groceryUseUpTaskCategory', 'null');
    const state = useSettingsStore.getState();
    expect(state.mealCookTaskCategory).toBeNull();
    expect(state.groceryUseUpTaskCategory).toBeNull();
  });
});

// ─── the API key ─────────────────────────────────────────────────────────────

describe('the API key', () => {
  it('never goes into the settings table', () => {
    useSettingsStore.getState().setAnthropicApiKey('sk-ant-secret');

    expect(useSettingsStore.getState().anthropicApiKey).toBe('sk-ant-secret');
    expect(saveAnthropicApiKey).toHaveBeenCalledWith('sk-ant-secret');
    expect(dbSetSetting).not.toHaveBeenCalledWith('anthropicApiKey', expect.anything());
  });

  it('is not read out of the settings table by initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'anthropicApiKey' ? 'sk-ant-plaintext' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().anthropicApiKey).toBe('');
  });

  it('comes from the keychain', async () => {
    (loadAnthropicApiKey as jest.Mock).mockResolvedValue('sk-ant-secure');
    await useSettingsStore.getState().initializeSecrets();
    expect(useSettingsStore.getState().anthropicApiKey).toBe('sk-ant-secure');
  });

  // The keychain read is in flight for a moment at launch; a key typed in that
  // window has already been written, and must not be overwritten by it.
  it('does not clobber a key set while the keychain read was in flight', async () => {
    let resolveLoad: (key: string) => void = () => {};
    (loadAnthropicApiKey as jest.Mock).mockReturnValue(
      new Promise<string>(resolve => { resolveLoad = resolve; })
    );

    const pending = useSettingsStore.getState().initializeSecrets();
    useSettingsStore.getState().setAnthropicApiKey('sk-ant-typed');
    resolveLoad('sk-ant-stale');
    await pending;

    expect(useSettingsStore.getState().anthropicApiKey).toBe('sk-ant-typed');
  });
});

// ─── app lock ────────────────────────────────────────────────────────────────

describe('app lock settings', () => {
  it('is off with a one-minute grace period until someone turns it on', () => {
    const state = useSettingsStore.getState();
    expect(state.appLockEnabled).toBe(false);
    expect(state.appLockGraceSeconds).toBe(60);
  });

  it('persists both halves', () => {
    useSettingsStore.getState().setAppLockEnabled(true);
    useSettingsStore.getState().setAppLockGraceSeconds(300);
    expect(dbSetSetting).toHaveBeenCalledWith('appLockEnabled', 'true');
    expect(dbSetSetting).toHaveBeenCalledWith('appLockGraceSeconds', '300');
  });

  it('reads both back', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'appLockEnabled' ? 'true' : key === 'appLockGraceSeconds' ? '0' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().appLockEnabled).toBe(true);
    expect(useSettingsStore.getState().appLockGraceSeconds).toBe(0);
  });

  it('falls back to the default grace period for a garbled value', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'appLockGraceSeconds' ? '99999' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().appLockGraceSeconds).toBe(60);
  });
});

// ─── Apple Reminders import ──────────────────────────────────────────────────

describe('reminders import settings', () => {
  it('is off with no list until someone turns it on', () => {
    const state = useSettingsStore.getState();
    expect(state.remindersImportEnabled).toBe(false);
    expect(state.remindersImportListId).toBeNull();
    expect(state.remindersImportConfirmedListId).toBeNull();
  });

  it('round-trips the list ids through the settings table', () => {
    useSettingsStore.getState().setRemindersImportListId('list-1');
    useSettingsStore.getState().setRemindersImportConfirmedListId('list-1');
    expect(dbSetSetting).toHaveBeenCalledWith('remindersImportListId', 'list-1');
    expect(dbSetSetting).toHaveBeenCalledWith('remindersImportConfirmedListId', 'list-1');

    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'remindersImportListId' || key === 'remindersImportConfirmedListId' ? 'list-1'
      : key === 'remindersImportEnabled' ? 'true'
      : null
    );
    useSettingsStore.getState().initialize();
    const state = useSettingsStore.getState();
    expect(state.remindersImportEnabled).toBe(true);
    expect(state.remindersImportListId).toBe('list-1');
    expect(state.remindersImportConfirmedListId).toBe('list-1');
  });

  it('reads a cleared list id back as null rather than an empty string', () => {
    useSettingsStore.getState().setRemindersImportListId(null);
    expect(dbSetSetting).toHaveBeenCalledWith('remindersImportListId', '');

    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'remindersImportListId' ? '' : null
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().remindersImportListId).toBeNull();
  });

  it('resetToDefaults disarms it completely, ids included', () => {
    useSettingsStore.getState().setRemindersImportEnabled(true);
    useSettingsStore.getState().setRemindersImportListId('list-1');
    useSettingsStore.getState().setRemindersImportConfirmedListId('list-1');

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.remindersImportEnabled).toBe(false);
    // Leaving the confirmed id matching the chosen one would let a later
    // re-enable skip the confirmation, which is the whole safeguard.
    expect(state.remindersImportListId).toBeNull();
    expect(state.remindersImportConfirmedListId).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('remindersImportConfirmedListId', '');
  });
});

describe('grocery import settings', () => {
  it('is off with no list until someone turns it on', () => {
    const state = useSettingsStore.getState();
    expect(state.groceryImportEnabled).toBe(false);
    expect(state.groceryImportListId).toBeNull();
    expect(state.groceryImportConfirmedListId).toBeNull();
  });

  it('round-trips its own list ids, independently of the task import', () => {
    useSettingsStore.getState().setGroceryImportListId('list-2');
    useSettingsStore.getState().setGroceryImportConfirmedListId('list-2');
    expect(dbSetSetting).toHaveBeenCalledWith('groceryImportListId', 'list-2');
    expect(dbSetSetting).toHaveBeenCalledWith('groceryImportConfirmedListId', 'list-2');

    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'groceryImportListId' || key === 'groceryImportConfirmedListId' ? 'list-2'
      : key === 'groceryImportEnabled' ? 'true'
      : null
    );
    useSettingsStore.getState().initialize();
    const state = useSettingsStore.getState();
    expect(state.groceryImportEnabled).toBe(true);
    expect(state.groceryImportListId).toBe('list-2');
    expect(state.groceryImportConfirmedListId).toBe('list-2');
    // The task-side import is untouched by any of it.
    expect(state.remindersImportEnabled).toBe(false);
  });

  it('reads a cleared list id back as null rather than an empty string', () => {
    useSettingsStore.getState().setGroceryImportListId(null);
    expect(dbSetSetting).toHaveBeenCalledWith('groceryImportListId', '');

    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'groceryImportListId' ? '' : null
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryImportListId).toBeNull();
  });

  it('resetToDefaults disarms it completely, ids included', () => {
    useSettingsStore.getState().setGroceryImportEnabled(true);
    useSettingsStore.getState().setGroceryImportListId('list-2');
    useSettingsStore.getState().setGroceryImportConfirmedListId('list-2');

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.groceryImportEnabled).toBe(false);
    // Same safeguard as the task side: a matching confirmed id would let a
    // later re-enable skip the confirmation entirely.
    expect(state.groceryImportListId).toBeNull();
    expect(state.groceryImportConfirmedListId).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('groceryImportConfirmedListId', '');
  });
});

describe('the delete-after-importing settings', () => {
  it('both default on, which is what the feature has always done', () => {
    const state = useSettingsStore.getState();
    expect(state.remindersImportDelete).toBe(true);
    expect(state.groceryImportDelete).toBe(true);
  });

  it('round-trips each independently of the other', () => {
    useSettingsStore.getState().setRemindersImportDelete(false);
    expect(dbSetSetting).toHaveBeenCalledWith('remindersImportDelete', 'false');
    expect(useSettingsStore.getState().remindersImportDelete).toBe(false);
    expect(useSettingsStore.getState().groceryImportDelete).toBe(true);

    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'remindersImportDelete' ? 'false' : null
    );
    useSettingsStore.getState().initialize();
    const state = useSettingsStore.getState();
    expect(state.remindersImportDelete).toBe(false);
    // Absent row, and absent must read as on — see below.
    expect(state.groceryImportDelete).toBe(true);
  });

  // The important one. An install that predates the setting has been deleting
  // reminders all along; reading the missing row as "off" would silently switch
  // it to leaving them behind, duplicating anything the name index missed.
  it('reads a missing row as on rather than off', () => {
    (dbGetSetting as jest.Mock).mockImplementation(() => null);
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().remindersImportDelete).toBe(true);
    expect(useSettingsStore.getState().groceryImportDelete).toBe(true);
  });

  it('resetToDefaults puts both back on', () => {
    useSettingsStore.getState().setRemindersImportDelete(false);
    useSettingsStore.getState().setGroceryImportDelete(false);

    useSettingsStore.getState().resetToDefaults();

    expect(useSettingsStore.getState().remindersImportDelete).toBe(true);
    expect(useSettingsStore.getState().groceryImportDelete).toBe(true);
  });
});

describe('projectReviewTasks', () => {
  it('defaults on, unlike the opt-in generators beside it', () => {
    expect(useSettingsStore.getState().projectReviewTasks).toBe(true);
  });

  it('stores and persists the switch', () => {
    useSettingsStore.getState().setProjectReviewTasks(false);
    expect(useSettingsStore.getState().projectReviewTasks).toBe(false);
    expect(dbSetSetting).toHaveBeenCalledWith('projectReviewTasks', 'false');
  });

  it('stores the category, clearing back to null through an empty string', () => {
    useSettingsStore.getState().setProjectReviewTaskCategory('Projects');
    expect(useSettingsStore.getState().projectReviewTaskCategory).toBe('Projects');
    expect(dbSetSetting).toHaveBeenCalledWith('projectReviewTaskCategory', 'Projects');

    useSettingsStore.getState().setProjectReviewTaskCategory(null);
    expect(useSettingsStore.getState().projectReviewTaskCategory).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('projectReviewTaskCategory', '');
  });
});

describe('calendarReviewTasks', () => {
  it('defaults off, the opt-in reading pantryCheckTasks takes rather than projectReviewTasks\' — see the field note', () => {
    expect(useSettingsStore.getState().calendarReviewTasks).toBe(false);
    expect(useSettingsStore.getState().calendarReviewLastDayKey).toBeNull();
  });

  it('stores and persists the switch', () => {
    useSettingsStore.getState().setCalendarReviewTasks(true);
    expect(useSettingsStore.getState().calendarReviewTasks).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('calendarReviewTasks', 'true');
  });

  it('stores and clears the day-key mark through an empty string', () => {
    useSettingsStore.getState().setCalendarReviewLastDayKey('2026-08-26');
    expect(useSettingsStore.getState().calendarReviewLastDayKey).toBe('2026-08-26');
    expect(dbSetSetting).toHaveBeenCalledWith('calendarReviewLastDayKey', '2026-08-26');

    useSettingsStore.getState().setCalendarReviewLastDayKey(null);
    expect(useSettingsStore.getState().calendarReviewLastDayKey).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('calendarReviewLastDayKey', '');
  });

  it('resetToDefaults leaves it alone, like pantryCheckTasks and projectReviewTasks beside it', () => {
    useSettingsStore.getState().setCalendarReviewTasks(true);
    useSettingsStore.getState().setCalendarReviewLastDayKey('2026-08-26');
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().calendarReviewTasks).toBe(true);
    expect(useSettingsStore.getState().calendarReviewLastDayKey).toBe('2026-08-26');
  });
});

describe('moodLogTimeSegments', () => {
  it('defaults to any time (empty), so the check-in does not move for anyone already using it', () => {
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual([]);
  });

  it('stores a list of segments and clears it back to any time', () => {
    useSettingsStore.getState().setMoodLogTimeSegments(['morning', 'evening']);
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual(['morning', 'evening']);
    expect(dbSetSetting).toHaveBeenCalledWith('moodLogTimeSegments', JSON.stringify(['morning', 'evening']));

    useSettingsStore.getState().setMoodLogTimeSegments([]);
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual([]);
    expect(dbSetSetting).toHaveBeenCalledWith('moodLogTimeSegments', '[]');
  });

  it('reads a stored list back on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'moodLogTimeSegments' ? JSON.stringify(['afternoon', 'night']) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual(['afternoon', 'night']);
  });

  it('drops unrecognised segments from a stored list', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'moodLogTimeSegments' ? JSON.stringify(['afternoon', 'lunchtime']) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual(['afternoon']);
  });

  it('migrates the legacy single-segment setting when the list has never been saved', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'moodLogTimeSegment' ? 'evening' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual(['evening']);
  });

  it('falls back to any time when neither the list nor the legacy value is a segment', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'moodLogTimeSegment' ? 'lunchtime' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().moodLogTimeSegments).toEqual([]);
  });
});

describe('lastVisitedScreen', () => {
  it('defaults to null when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().lastVisitedScreen).toBeNull();
  });

  it('uses the stored screen name when present', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'lastVisitedScreen' ? 'Groceries' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().lastVisitedScreen).toBe('Groceries');
  });

  it('stores and persists the screen name', () => {
    useSettingsStore.getState().setLastVisitedScreen('Groceries');
    expect(useSettingsStore.getState().lastVisitedScreen).toBe('Groceries');
    expect(dbSetSetting).toHaveBeenCalledWith('lastVisitedScreen', 'Groceries');
  });

  it('clears back to null through an empty string', () => {
    useSettingsStore.getState().setLastVisitedScreen(null);
    expect(useSettingsStore.getState().lastVisitedScreen).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('lastVisitedScreen', '');
  });

  it('is untouched by resetToDefaults, like other remembered state', () => {
    useSettingsStore.getState().setLastVisitedScreen('Groceries');
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().lastVisitedScreen).toBe('Groceries');
  });
});

describe('meal plan nudge settings', () => {
  it('defaults to off, Sunday, 09:00, and never fired', () => {
    expect(useSettingsStore.getState().mealPlanNudgeEnabled).toBe(false);
    expect(useSettingsStore.getState().mealPlanNudgeWeekday).toBe(0);
    expect(useSettingsStore.getState().mealPlanNudgeTime).toBe('09:00');
    expect(useSettingsStore.getState().mealPlanNudgeLastFiredWeekKey).toBeNull();
  });

  it('stores and persists mealPlanNudgeEnabled', () => {
    useSettingsStore.getState().setMealPlanNudgeEnabled(true);
    expect(useSettingsStore.getState().mealPlanNudgeEnabled).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeEnabled', 'true');
  });

  it('stores and persists mealPlanNudgeIgnoresVacation', () => {
    useSettingsStore.getState().setMealPlanNudgeIgnoresVacation(true);
    expect(useSettingsStore.getState().mealPlanNudgeIgnoresVacation).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeIgnoresVacation', 'true');
  });

  it('stores and persists mealPlanNudgeWeekday', () => {
    useSettingsStore.getState().setMealPlanNudgeWeekday(5);
    expect(useSettingsStore.getState().mealPlanNudgeWeekday).toBe(5);
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeWeekday', '5');
  });

  it('stores and persists mealPlanNudgeTime', () => {
    useSettingsStore.getState().setMealPlanNudgeTime('18:30');
    expect(useSettingsStore.getState().mealPlanNudgeTime).toBe('18:30');
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeTime', '18:30');
  });

  it('stores and clears mealPlanNudgeLastFiredWeekKey through an empty string', () => {
    useSettingsStore.getState().setMealPlanNudgeLastFiredWeekKey('2026-08-09');
    expect(useSettingsStore.getState().mealPlanNudgeLastFiredWeekKey).toBe('2026-08-09');
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeLastFiredWeekKey', '2026-08-09');

    useSettingsStore.getState().setMealPlanNudgeLastFiredWeekKey(null);
    expect(useSettingsStore.getState().mealPlanNudgeLastFiredWeekKey).toBeNull();
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeLastFiredWeekKey', '');
  });

  // #1730: the nudge asks about the week it fires in, so a fixed Sunday
  // default fired a Monday-start week's reminder on that week's last day.
  it('fires on the first day of the week when no day was picked', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'weekStartsOn' ? '1' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealPlanNudgeWeekday).toBe(1);
  });

  it('moves an unpicked nudge day with the week start, without recording it as a pick', () => {
    useSettingsStore.getState().setWeekStartsOn(1);
    expect(useSettingsStore.getState().mealPlanNudgeWeekday).toBe(1);
    expect(dbSetSetting).not.toHaveBeenCalledWith('mealPlanNudgeWeekday', expect.anything());
  });

  it('leaves a day the user picked alone when the week start changes', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'mealPlanNudgeWeekday' ? '0' : null));
    useSettingsStore.getState().initialize();
    useSettingsStore.getState().setWeekStartsOn(1);
    expect(useSettingsStore.getState().mealPlanNudgeWeekday).toBe(0);
  });

  it('resetToDefaults hands the nudge day back to the week start', () => {
    useSettingsStore.getState().resetToDefaults();
    const writes = (dbSetSetting as jest.Mock).mock.calls
      .filter(([key]) => key === 'mealPlanNudgeWeekday')
      .map(([, value]) => value);
    // The defaults loop writes Sunday first; the empty value after it wins.
    expect(writes[writes.length - 1]).toBe('');
  });

  it('reads an out-of-range stored weekday back as the default rather than trusting it', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'mealPlanNudgeWeekday' ? '9' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealPlanNudgeWeekday).toBe(0);
  });

  it('resetToDefaults turns the nudge back off without touching the idempotency key', () => {
    useSettingsStore.getState().setMealPlanNudgeEnabled(true);
    useSettingsStore.getState().setMealPlanNudgeLastFiredWeekKey('2026-08-09');
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().mealPlanNudgeEnabled).toBe(false);
    expect(useSettingsStore.getState().mealPlanNudgeLastFiredWeekKey).toBe('2026-08-09');
  });

  it('defaults mealPlanNudgeSlots to all three meals', () => {
    expect(useSettingsStore.getState().mealPlanNudgeSlots).toEqual(['breakfast', 'lunch', 'dinner']);
  });

  it('stores and persists a narrowed mealPlanNudgeSlots', () => {
    useSettingsStore.getState().setMealPlanNudgeSlots(['dinner']);
    expect(useSettingsStore.getState().mealPlanNudgeSlots).toEqual(['dinner']);
    expect(dbSetSetting).toHaveBeenCalledWith('mealPlanNudgeSlots', JSON.stringify(['dinner']));
  });

  it('reorders a hand-edited mealPlanNudgeSlots into breakfast/lunch/dinner order', () => {
    useSettingsStore.getState().setMealPlanNudgeSlots(['dinner', 'breakfast']);
    expect(useSettingsStore.getState().mealPlanNudgeSlots).toEqual(['breakfast', 'dinner']);
  });

  it('drops snack from a hand-edited or synced mealPlanNudgeSlots', () => {
    // Not offered by the picker (see MEAL_PLAN_NUDGE_SLOTS), so a value that
    // somehow carries it — a synced row from a future version, say — is
    // filtered down rather than trusted.
    useSettingsStore.getState().setMealPlanNudgeSlots(['dinner', 'snack'] as MealSlot[]);
    expect(useSettingsStore.getState().mealPlanNudgeSlots).toEqual(['dinner']);
  });

  it('reads a missing mealPlanNudgeSlots row back as the shipped default', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'mealPlanNudgeSlots' ? null : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealPlanNudgeSlots).toEqual(['breakfast', 'lunch', 'dinner']);
  });

  it('reads a stored mealPlanNudgeSlots back on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'mealPlanNudgeSlots' ? JSON.stringify(['dinner']) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealPlanNudgeSlots).toEqual(['dinner']);
  });
});

describe('work mode', () => {
  it('starts off with nothing picked', () => {
    expect(useSettingsStore.getState().workMode).toEqual({ enabled: false, categories: [], projectIds: [] });
  });

  it('refuses to turn on with nothing picked', () => {
    useSettingsStore.getState().setWorkMode({ enabled: true });
    expect(useSettingsStore.getState().workMode.enabled).toBe(false);
  });

  it('turns on once something is picked and persists it', () => {
    useSettingsStore.getState().setWorkMode({ categories: ['Work'], enabled: true });
    expect(useSettingsStore.getState().workMode).toEqual({ enabled: true, categories: ['Work'], projectIds: [] });
    expect(dbSetSetting).toHaveBeenCalledWith('workMode', JSON.stringify({ enabled: true, categories: ['Work'], projectIds: [] }));
  });

  it('turns itself off when the last pick is removed', () => {
    useSettingsStore.getState().setWorkMode({ categories: ['Work'], enabled: true });
    useSettingsStore.getState().setWorkMode({ categories: [] });
    expect(useSettingsStore.getState().workMode.enabled).toBe(false);
  });

  it('loads a stored value', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'workMode' ? JSON.stringify({ enabled: true, categories: ['Work'], projectIds: ['p1'] }) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().workMode).toEqual({ enabled: true, categories: ['Work'], projectIds: ['p1'] });
  });
});

describe('setVacationEnd', () => {
  it('updates vacationEnd independently of vacationMode', () => {
    useSettingsStore.getState().setVacationEnd('2025-09-01T23:59:59.999Z');
    expect(useSettingsStore.getState().vacationEnd).toBe('2025-09-01T23:59:59.999Z');
  });

  it('persists the value to the database', () => {
    useSettingsStore.getState().setVacationEnd('2025-09-01T23:59:59.999Z');
    expect(dbSetSetting).toHaveBeenCalledWith('vacationEnd', '2025-09-01T23:59:59.999Z');
  });

  it('clears the end date when passed null', () => {
    useSettingsStore.getState().setVacationEnd('2025-09-01T23:59:59.999Z');
    useSettingsStore.getState().setVacationEnd(null);
    expect(useSettingsStore.getState().vacationEnd).toBeNull();
  });
});

// ─── formatting, haptics, and the persisted sort & filter ────────────────────

describe('use24HourTime', () => {
  it('defaults to 12-hour', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().use24HourTime).toBe(false);
  });

  it('round-trips through the settings table', () => {
    useSettingsStore.getState().setUse24HourTime(true);
    expect(dbSetSetting).toHaveBeenCalledWith('use24HourTime', 'true');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'use24HourTime' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().use24HourTime).toBe(true);
  });
});

describe('mealsOnToday', () => {
  it('reads the meal strip back as itself', () => {
    useSettingsStore.getState().setMealsOnToday('top');
    expect(dbSetSetting).toHaveBeenCalledWith('mealsOnToday', 'top');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'mealsOnToday' ? 'top' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealsOnToday).toBe('top');
  });

  it('reads the retired strip forward to the list, so an old row cannot stop the meal tasks', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'mealsOnToday' ? 'strip' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mealsOnToday).toBe('inline');
  });
});

describe('unitSystem', () => {
  it('defaults to as-written, so an existing install reads exactly as it did', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().unitSystem).toBe('asWritten');
  });

  it('round-trips through the settings table', () => {
    useSettingsStore.getState().setUnitSystem('metric');
    expect(dbSetSetting).toHaveBeenCalledWith('unitSystem', 'metric');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'unitSystem' ? 'metric' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().unitSystem).toBe('metric');
  });

  it('falls back to as-written for a value that is not a system', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'unitSystem' ? 'imperial' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().unitSystem).toBe('asWritten');
  });
});

describe('householdServings', () => {
  it('defaults to not set, so a planned meal keeps starting as written (#2910)', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().householdServings).toBe(0);
  });

  it('round-trips through the settings table', () => {
    useSettingsStore.getState().setHouseholdServings(4);
    expect(dbSetSetting).toHaveBeenCalledWith('householdServings', '4');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'householdServings' ? '4' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().householdServings).toBe(4);
  });

  it('stores clearing it as 0, and holds a count to the stepper cap', () => {
    useSettingsStore.getState().setHouseholdServings(0);
    expect(useSettingsStore.getState().householdServings).toBe(0);
    useSettingsStore.getState().setHouseholdServings(-2);
    expect(useSettingsStore.getState().householdServings).toBe(0);
    useSettingsStore.getState().setHouseholdServings(500);
    expect(useSettingsStore.getState().householdServings).toBe(99);
  });

  it('reads a missing or unparseable row as not set', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'householdServings' ? 'lots' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().householdServings).toBe(0);
  });
});

describe('currencySymbol', () => {
  it('defaults to $', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().currencySymbol).toBe('$');
  });

  it('accepts a symbol outside the preset list (#1476)', () => {
    useSettingsStore.getState().setCurrencySymbol('₪');
    expect(dbSetSetting).toHaveBeenCalledWith('currencySymbol', '₪');
    expect(useSettingsStore.getState().currencySymbol).toBe('₪');
  });

  it('accepts a multi-character symbol up to the length cap', () => {
    useSettingsStore.getState().setCurrencySymbol('R$');
    expect(useSettingsStore.getState().currencySymbol).toBe('R$');
  });

  it('falls back to the default for a symbol over the length cap', () => {
    useSettingsStore.getState().setCurrencySymbol('TOOLONG');
    expect(useSettingsStore.getState().currencySymbol).toBe('$');
  });

  it('falls back to the default for whitespace or an empty string', () => {
    useSettingsStore.getState().setCurrencySymbol('a b');
    expect(useSettingsStore.getState().currencySymbol).toBe('$');
    useSettingsStore.getState().setCurrencySymbol('   ');
    expect(useSettingsStore.getState().currencySymbol).toBe('$');
  });

  it('trims surrounding whitespace', () => {
    useSettingsStore.getState().setCurrencySymbol('  ₩  ');
    expect(useSettingsStore.getState().currencySymbol).toBe('₩');
  });

  it('round-trips a stored custom symbol through initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'currencySymbol' ? 'R$' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().currencySymbol).toBe('R$');
  });

  it('falls back to the default when the stored value is malformed', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'currencySymbol' ? 'a very long stored value' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().currencySymbol).toBe('$');
  });
});

describe('use-up task settings', () => {
  const stored = (rows: Record<string, string>) =>
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => rows[key] ?? null);

  it('defaults off — the one setting here that can put rows on a task list by itself', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpTasks).toBe(false);
  });

  it('round-trips through the settings table', () => {
    useSettingsStore.getState().setGroceryUseUpTasks(true);
    expect(dbSetSetting).toHaveBeenCalledWith('groceryUseUpTasks', 'true');
    stored({ groceryUseUpTasks: 'true' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpTasks).toBe(true);
  });

  it('defaults the lead time to a day rather than reading a missing row as zero', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpLeadDays).toBe(1);
  });

  it('keeps a stored zero — "on the use-by day" is a real answer', () => {
    stored({ groceryUseUpLeadDays: '0' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpLeadDays).toBe(0);
  });

  it('falls back for a value out of range or not a number', () => {
    stored({ groceryUseUpLeadDays: '400' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpLeadDays).toBe(1);

    stored({ groceryUseUpLeadDays: 'soon' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpLeadDays).toBe(1);
  });

  it('clamps what the setter is given rather than storing it', () => {
    useSettingsStore.getState().setGroceryUseUpLeadDays(99);
    expect(dbSetSetting).toHaveBeenCalledWith('groceryUseUpLeadDays', '14');
    useSettingsStore.getState().setGroceryUseUpLeadDays(-3);
    expect(dbSetSetting).toHaveBeenCalledWith('groceryUseUpLeadDays', '0');
  });

  it('stores no category as an empty string, and reads it back as null', () => {
    useSettingsStore.getState().setGroceryUseUpTaskCategory(null);
    expect(dbSetSetting).toHaveBeenCalledWith('groceryUseUpTaskCategory', '');
    stored({ groceryUseUpTaskCategory: '' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().groceryUseUpTaskCategory).toBeNull();
  });
});

describe('useUpTaskCap', () => {
  const stored = (rows: Record<string, string>) =>
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => rows[key] ?? null);

  it('defaults to unlimited — an existing install is unchanged until someone sets one', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().useUpTaskCap).toBeNull();
  });

  it('round-trips a stored cap', () => {
    stored({ useUpTaskCap: '3' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().useUpTaskCap).toBe(3);
  });

  it('falls back to unlimited for a value out of range or not a number', () => {
    stored({ useUpTaskCap: '400' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().useUpTaskCap).toBeNull();

    stored({ useUpTaskCap: 'lots' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().useUpTaskCap).toBeNull();
  });

  it('clamps what the setter is given rather than storing it', () => {
    useSettingsStore.getState().setUseUpTaskCap(99);
    expect(dbSetSetting).toHaveBeenCalledWith('useUpTaskCap', '20');
    useSettingsStore.getState().setUseUpTaskCap(-3);
    expect(dbSetSetting).toHaveBeenCalledWith('useUpTaskCap', '1');
  });

  it('stores unlimited as an empty string, and reads it back as null', () => {
    useSettingsStore.getState().setUseUpTaskCap(null);
    expect(dbSetSetting).toHaveBeenCalledWith('useUpTaskCap', '');
    stored({ useUpTaskCap: '' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().useUpTaskCap).toBeNull();
  });
});

describe('weekStartsOn', () => {
  it('defaults to Sunday', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().weekStartsOn).toBe(0);
  });

  it('round-trips Monday', () => {
    useSettingsStore.getState().setWeekStartsOn(1);
    expect(dbSetSetting).toHaveBeenCalledWith('weekStartsOn', '1');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'weekStartsOn' ? '1' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().weekStartsOn).toBe(1);
  });

  it('falls back to Sunday for a value that is neither 0 nor 1', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'weekStartsOn' ? '5' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().weekStartsOn).toBe(0);
  });
});

describe('fabHand', () => {
  it('defaults to the right corner, so an existing install is unchanged', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().fabHand).toBe('right');
  });

  it('round-trips left', () => {
    useSettingsStore.getState().setFabHand('left');
    expect(dbSetSetting).toHaveBeenCalledWith('fabHand', 'left');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'fabHand' ? 'left' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().fabHand).toBe('left');
  });

  it('falls back to right for anything that is not exactly "left"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'fabHand' ? 'LEFT' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().fabHand).toBe('right');
  });
});

describe('mapsApp', () => {
  it('defaults to Apple Maps, so an existing install is unchanged', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mapsApp).toBe('apple');
  });

  it('round-trips a pick', () => {
    useSettingsStore.getState().setMapsApp('waze');
    expect(dbSetSetting).toHaveBeenCalledWith('mapsApp', 'waze');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'mapsApp' ? 'google' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mapsApp).toBe('google');
  });

  it('falls back to Apple Maps for an unknown stored value', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'mapsApp' ? 'bing' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mapsApp).toBe('apple');
  });
});

describe('placeSuggestionsEnabled', () => {
  it('is off by default, so nothing is sent to Apple until someone turns it on', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().placeSuggestionsEnabled).toBe(false);
  });

  it('round-trips on', () => {
    useSettingsStore.getState().setPlaceSuggestionsEnabled(true);
    expect(dbSetSetting).toHaveBeenCalledWith('placeSuggestionsEnabled', 'true');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'placeSuggestionsEnabled' ? 'true' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().placeSuggestionsEnabled).toBe(true);
  });
});

describe('travel estimates', () => {
  it('are off and driving by default, so nothing is sent until someone turns them on', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelEstimates).toBe(false);
    expect(useSettingsStore.getState().travelMode).toBe('driving');
  });

  it('compare modes is on by default and stays off once switched off', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelCompareModes).toBe(true);
    useSettingsStore.getState().setTravelCompareModes(false);
    expect(dbSetSetting).toHaveBeenCalledWith('travelCompareModes', 'false');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'travelCompareModes' ? 'false' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelCompareModes).toBe(false);
  });

  it('round-trip, and an unknown mode falls back to driving', () => {
    useSettingsStore.getState().setTravelEstimates(true);
    useSettingsStore.getState().setTravelMode('transit');
    expect(dbSetSetting).toHaveBeenCalledWith('travelEstimates', 'true');
    expect(dbSetSetting).toHaveBeenCalledWith('travelMode', 'transit');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'travelEstimates' ? 'true' : key === 'travelMode' ? 'transit' : null);
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelEstimates).toBe(true);
    expect(useSettingsStore.getState().travelMode).toBe('transit');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'travelMode' ? 'teleport' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelMode).toBe('driving');
  });

  it('walk-under is off by default, keeps a typed value off the step, and reads back clamped', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelWalkUnderMinutes).toBe(0);
    useSettingsStore.getState().setTravelWalkUnderMinutes(22);
    expect(dbSetSetting).toHaveBeenCalledWith('travelWalkUnderMinutes', '22');
    expect(useSettingsStore.getState().travelWalkUnderMinutes).toBe(22);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'travelWalkUnderMinutes' ? '999' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().travelWalkUnderMinutes).toBe(60);
  });
});

describe('wanikaniApprenticeCap', () => {
  it('saves a number typed into the stepper as typed, not snapped to its step of ten', () => {
    useSettingsStore.getState().setWanikaniApprenticeCap(37);
    expect(dbSetSetting).toHaveBeenCalledWith('wanikaniApprenticeCap', '37');
    expect(useSettingsStore.getState().wanikaniApprenticeCap).toBe(37);
  });
});

describe('hapticsEnabled', () => {
  // Defaults on rather than off, so an install predating the setting doesn't
  // silently lose the haptics it already had.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().hapticsEnabled).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'hapticsEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().hapticsEnabled).toBe(false);
  });
});

describe('shakeToUndoEnabled', () => {
  // Same reasoning as hapticsEnabled: defaults on so an install predating the
  // setting keeps the gesture it already had.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().shakeToUndoEnabled).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'shakeToUndoEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().shakeToUndoEnabled).toBe(false);
  });

  it('round-trips through setShakeToUndoEnabled', () => {
    useSettingsStore.getState().setShakeToUndoEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('shakeToUndoEnabled', 'false');
    expect(useSettingsStore.getState().shakeToUndoEnabled).toBe(false);
  });
});

describe('textSize', () => {
  it('defaults to 1, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().textSize).toBe(1);
  });

  it('reads a stored step and ignores a value that is not one', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'textSize' ? '1.3' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().textSize).toBe(1.3);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'textSize' ? '7' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().textSize).toBe(1);
  });

  it('round-trips through setTextSize', () => {
    useSettingsStore.getState().setTextSize(1.5);
    expect(dbSetSetting).toHaveBeenCalledWith('textSize', '1.5');
    expect(useSettingsStore.getState().textSize).toBe(1.5);
  });
});

describe('mirroringMode', () => {
  // Off by default: it changes how rows and the UndoBar look, so an install
  // upgrading into it must see nothing new until someone turns it on.
  it('defaults to off, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mirroringMode).toBe(false);
  });

  it('only turns on for an explicit "true"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'mirroringMode' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mirroringMode).toBe(true);
  });

  it('round-trips through setMirroringMode', () => {
    useSettingsStore.getState().setMirroringMode(true);
    expect(dbSetSetting).toHaveBeenCalledWith('mirroringMode', 'true');
    expect(useSettingsStore.getState().mirroringMode).toBe(true);
  });

  describe('on a Mac', () => {
    beforeEach(() => setDeviceIsMac(true));
    afterEach(() => setDeviceIsMac(false));

    it('is on when nobody has been asked', () => {
      useSettingsStore.getState().initialize();
      expect(useSettingsStore.getState().mirroringMode).toBe(true);
    });

    // The default used to be set once after launch, and every later initialize()
    // (after a sync that applied rows, entering or leaving demo mode, a restore)
    // read the absent value back as off. So the hover buttons, ⌘Z and Escape went
    // quiet on a Mac the first time it synced, with the setting reading "off".
    it('is still on after initialize runs again', () => {
      useSettingsStore.getState().initialize();
      useSettingsStore.getState().initialize();
      useSettingsStore.getState().initialize();
      expect(useSettingsStore.getState().mirroringMode).toBe(true);
    });

    it('writes nothing, so the default keeps following the device', () => {
      useSettingsStore.getState().initialize();
      expect(dbSetSetting).not.toHaveBeenCalledWith('mirroringMode', expect.anything());
    });

    it('stays off for someone who turned it off', () => {
      (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
        key === 'mirroringMode' ? 'false' : null,
      );
      useSettingsStore.getState().initialize();
      useSettingsStore.getState().initialize();
      expect(useSettingsStore.getState().mirroringMode).toBe(false);
    });
  });

  it('is off on a phone with nothing stored, however often initialize runs', () => {
    useSettingsStore.getState().initialize();
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().mirroringMode).toBe(false);
  });
});

describe('beatSoundEnabled', () => {
  // Off by default, unlike haptics: the sound is an opt-in on top of the beat's
  // haptic, and an install predating it never had one.
  it('defaults to off, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().beatSoundEnabled).toBe(false);
  });

  it('only turns on for an explicit "true"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'beatSoundEnabled' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().beatSoundEnabled).toBe(true);
  });

  it('round-trips through setBeatSoundEnabled', () => {
    useSettingsStore.getState().setBeatSoundEnabled(true);
    expect(dbSetSetting).toHaveBeenCalledWith('beatSoundEnabled', 'true');
    expect(useSettingsStore.getState().beatSoundEnabled).toBe(true);
  });
});

describe('pushupSoundEnabled', () => {
  // Off by default for beatSoundEnabled's reason: every rep has its haptic already.
  it('is off unless stored as "true"', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().pushupSoundEnabled).toBe(false);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'pushupSoundEnabled' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().pushupSoundEnabled).toBe(true);
  });

  it('round-trips through setPushupSoundEnabled', () => {
    useSettingsStore.getState().setPushupSoundEnabled(true);
    expect(dbSetSetting).toHaveBeenCalledWith('pushupSoundEnabled', 'true');
    expect(useSettingsStore.getState().pushupSoundEnabled).toBe(true);
  });
});

describe('restChimeEnabled', () => {
  // On unless stored as "false": a rest is something the person is waiting on,
  // and the chime follows the silent switch, so an install predating it gets it.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().restChimeEnabled).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'restChimeEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().restChimeEnabled).toBe(false);
  });

  it('round-trips through setRestChimeEnabled', () => {
    useSettingsStore.getState().setRestChimeEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('restChimeEnabled', 'false');
    expect(useSettingsStore.getState().restChimeEnabled).toBe(false);
  });
});

describe('beatLastDayKey', () => {
  it('loads the stored day, or null when there is none', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().beatLastDayKey).toBeNull();
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'beatLastDayKey' ? '2026-10-05' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().beatLastDayKey).toBe('2026-10-05');
  });

  it('stores an empty string for null so the next load reads it as never', () => {
    useSettingsStore.getState().setBeatLastDayKey(null);
    expect(dbSetSetting).toHaveBeenCalledWith('beatLastDayKey', '');
  });
});

describe('hideHelpText', () => {
  // Off by default, so an install predating the setting keeps showing the
  // hints it already had.
  it('defaults to off, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().hideHelpText).toBe(false);
  });

  it('reads a stored "true"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'hideHelpText' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().hideHelpText).toBe(true);
  });

  it('round-trips through setHideHelpText', () => {
    useSettingsStore.getState().setHideHelpText(true);
    expect(dbSetSetting).toHaveBeenCalledWith('hideHelpText', 'true');
    expect(useSettingsStore.getState().hideHelpText).toBe(true);
  });
});

describe('reopenLastScreen', () => {
  // On by default, as the app has always reopened where it left off, and
  // `!== 'false'` in initialize so an install that predates the setting does
  // not start opening on Today.
  it('defaults on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().reopenLastScreen).toBe(true);
  });

  it('reads a stored "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'reopenLastScreen' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().reopenLastScreen).toBe(false);
  });

  it('round-trips through setReopenLastScreen', () => {
    useSettingsStore.getState().setReopenLastScreen(false);
    expect(dbSetSetting).toHaveBeenCalledWith('reopenLastScreen', 'false');
    expect(useSettingsStore.getState().reopenLastScreen).toBe(false);
  });

  it('keeps recording the last screen while it is off, so turning it back on has somewhere to go', () => {
    useSettingsStore.getState().setReopenLastScreen(false);
    useSettingsStore.getState().setLastVisitedScreen('Stats');
    expect(useSettingsStore.getState().lastVisitedScreen).toBe('Stats');
    useSettingsStore.getState().setReopenLastScreen(true);
    expect(useSettingsStore.getState().lastVisitedScreen).toBe('Stats');
  });

  it('is written back on by a settings reset', () => {
    useSettingsStore.getState().setReopenLastScreen(false);
    useSettingsStore.getState().resetToDefaults();
    expect(dbSetSetting).toHaveBeenCalledWith('reopenLastScreen', 'true');
  });
});

describe('tips', () => {
  // On by default, and `!== 'false'` in initialize, so an install that
  // upgrades into the feature actually gets the tips rather than silence.
  it('defaults tipsEnabled on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().tipsEnabled).toBe(true);
  });

  it('reads a stored "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'tipsEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().tipsEnabled).toBe(false);
  });

  it('round-trips through setTipsEnabled', () => {
    useSettingsStore.getState().setTipsEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('tipsEnabled', 'false');
    expect(useSettingsStore.getState().tipsEnabled).toBe(false);
  });

  it('starts with nothing seen and nothing stamped', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().seenTips).toEqual([]);
    expect(useSettingsStore.getState().lastTipShown).toBeNull();
  });

  it('reads stored seenTips and lastTipShown back as JSON', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => {
      if (key === 'seenTips') return JSON.stringify(['swipe-actions', 'pin-tasks']);
      if (key === 'lastTipShown') return JSON.stringify({ id: 'pin-tasks', day: '2026-08-23' });
      return null;
    });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().seenTips).toEqual(['swipe-actions', 'pin-tasks']);
    expect(useSettingsStore.getState().lastTipShown).toEqual({ id: 'pin-tasks', day: '2026-08-23' });
  });

  // Failing open here means one extra tip, which is the right way round to
  // fail: the alternative is a parse error taking the whole settings load down.
  it('falls back to nothing seen when the stored JSON is unreadable', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'seenTips' || key === 'lastTipShown' ? '{not json' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().seenTips).toEqual([]);
    expect(useSettingsStore.getState().lastTipShown).toBeNull();
  });

  it('ignores a stored seenTips that is not an array of strings', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'seenTips' ? JSON.stringify(['ok', 7, null]) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().seenTips).toEqual(['ok']);
  });

  it('ignores a stored lastTipShown missing either half', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'lastTipShown' ? JSON.stringify({ id: 'pin-tasks' }) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().lastTipShown).toBeNull();
  });

  it('marks a tip seen once, without duplicating it', () => {
    useSettingsStore.getState().initialize();
    useSettingsStore.getState().markTipSeen('pin-tasks');
    useSettingsStore.getState().markTipSeen('pin-tasks');
    expect(useSettingsStore.getState().seenTips).toEqual(['pin-tasks']);
    expect(dbSetSetting).toHaveBeenCalledWith('seenTips', JSON.stringify(['pin-tasks']));
  });

  it('merges markAllTipsSeen with what was already seen', () => {
    useSettingsStore.getState().initialize();
    useSettingsStore.getState().markTipSeen('a');
    useSettingsStore.getState().markAllTipsSeen(['a', 'b', 'c']);
    expect(useSettingsStore.getState().seenTips).toEqual(['a', 'b', 'c']);
  });

  it('stamps the tip shown with the day it was given', () => {
    useSettingsStore.getState().stampTipShown('pin-tasks', '2026-08-23');
    expect(useSettingsStore.getState().lastTipShown).toEqual({ id: 'pin-tasks', day: '2026-08-23' });
    expect(dbSetSetting).toHaveBeenCalledWith(
      'lastTipShown',
      JSON.stringify({ id: 'pin-tasks', day: '2026-08-23' }),
    );
  });

  // The day stamp has to go too. Asking for the tips back and then getting
  // none until tomorrow reads as the button having done nothing.
  it('clears the day stamp as well as the seen list on reset', () => {
    useSettingsStore.getState().markTipSeen('a');
    useSettingsStore.getState().stampTipShown('a', '2026-08-23');
    useSettingsStore.getState().resetTips();
    expect(useSettingsStore.getState().seenTips).toEqual([]);
    expect(useSettingsStore.getState().lastTipShown).toBeNull();
  });
});

describe('timerLiveActivity', () => {
  // Same reasoning as hapticsEnabled/shakeToUndoEnabled: defaults on so an
  // install predating the setting keeps the Live Activity it already had.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().timerLiveActivity).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'timerLiveActivity' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().timerLiveActivity).toBe(false);
  });

  it('round-trips through setTimerLiveActivity', () => {
    useSettingsStore.getState().setTimerLiveActivity(false);
    expect(dbSetSetting).toHaveBeenCalledWith('timerLiveActivity', 'false');
    expect(useSettingsStore.getState().timerLiveActivity).toBe(false);
  });
});

describe('leaveWindowMinutes', () => {
  it('defaults to 60 and clamps a stored value', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().leaveWindowMinutes).toBe(60);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'leaveWindowMinutes' ? '9999' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().leaveWindowMinutes).toBe(240);
  });

  it('round-trips through setLeaveWindowMinutes', () => {
    useSettingsStore.getState().setLeaveWindowMinutes(90);
    expect(dbSetSetting).toHaveBeenCalledWith('leaveWindowMinutes', '90');
    expect(useSettingsStore.getState().leaveWindowMinutes).toBe(90);
  });
});

describe('leaveLiveActivity', () => {
  it('defaults to on, and only turns off for an explicit "false"', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().leaveLiveActivity).toBe(true);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'leaveLiveActivity' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().leaveLiveActivity).toBe(false);
  });

  it('round-trips through setLeaveLiveActivity', () => {
    useSettingsStore.getState().setLeaveLiveActivity(false);
    expect(dbSetSetting).toHaveBeenCalledWith('leaveLiveActivity', 'false');
    expect(useSettingsStore.getState().leaveLiveActivity).toBe(false);
  });
});

describe('alarmLiveActivity', () => {
  it('defaults to on, and only turns off for an explicit "false"', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().alarmLiveActivity).toBe(true);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'alarmLiveActivity' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().alarmLiveActivity).toBe(false);
  });

  it('round-trips through setAlarmLiveActivity', () => {
    useSettingsStore.getState().setAlarmLiveActivity(false);
    expect(dbSetSetting).toHaveBeenCalledWith('alarmLiveActivity', 'false');
    expect(useSettingsStore.getState().alarmLiveActivity).toBe(false);
  });
});

describe('workoutLiveActivity', () => {
  // timerLiveActivity's reasoning: on unless someone turned it off.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().workoutLiveActivity).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'workoutLiveActivity' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().workoutLiveActivity).toBe(false);
  });

  it('round-trips through setWorkoutLiveActivity', () => {
    useSettingsStore.getState().setWorkoutLiveActivity(false);
    expect(dbSetSetting).toHaveBeenCalledWith('workoutLiveActivity', 'false');
    expect(useSettingsStore.getState().workoutLiveActivity).toBe(false);
  });
});

describe('exerciseImagesEnabled', () => {
  // The inverse of workoutLiveActivity: it makes a network request nobody
  // asked for by a tap, so it is off unless someone turned it on.
  it('defaults to off, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().exerciseImagesEnabled).toBe(false);
  });

  it('only turns on for an explicit "true"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'exerciseImagesEnabled' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().exerciseImagesEnabled).toBe(true);
  });

  it('round-trips through setExerciseImagesEnabled', () => {
    useSettingsStore.getState().setExerciseImagesEnabled(true);
    expect(dbSetSetting).toHaveBeenCalledWith('exerciseImagesEnabled', 'true');
    expect(useSettingsStore.getState().exerciseImagesEnabled).toBe(true);
  });
});

describe('tripLiveActivity', () => {
  // Same reasoning as timerLiveActivity: defaults on so an install predating
  // the setting keeps the Live Activity it already had.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().tripLiveActivity).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'tripLiveActivity' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().tripLiveActivity).toBe(false);
  });

  it('round-trips through setTripLiveActivity', () => {
    useSettingsStore.getState().setTripLiveActivity(false);
    expect(dbSetSetting).toHaveBeenCalledWith('tripLiveActivity', 'false');
    expect(useSettingsStore.getState().tripLiveActivity).toBe(false);
  });
});

describe('cookRecapEnabled', () => {
  // Defaults on, same reading as restockOfferEnabled below: the sheet is
  // already gated section by section on having something to ask, so this is
  // the switch for someone who wants a tick to be only a tick.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().cookRecapEnabled).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'cookRecapEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().cookRecapEnabled).toBe(false);
  });

  it('round-trips through setCookRecapEnabled', () => {
    useSettingsStore.getState().setCookRecapEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('cookRecapEnabled', 'false');
    expect(useSettingsStore.getState().cookRecapEnabled).toBe(false);
  });
});

describe('runningLowAddsToList', () => {
  // Defaults on because that is how marking "Running low" has always behaved.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().runningLowAddsToList).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'runningLowAddsToList' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().runningLowAddsToList).toBe(false);
  });

  it('round-trips through setRunningLowAddsToList', () => {
    useSettingsStore.getState().setRunningLowAddsToList(false);
    expect(dbSetSetting).toHaveBeenCalledWith('runningLowAddsToList', 'false');
    expect(useSettingsStore.getState().runningLowAddsToList).toBe(false);
  });
});

describe('restockOfferEnabled', () => {
  // Same reasoning as timerLiveActivity: defaults on, since the offer itself
  // is already gated on having something to offer (#1481) — this is a toggle
  // for someone who never wants it, not a bad default to correct for.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().restockOfferEnabled).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'restockOfferEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().restockOfferEnabled).toBe(false);
  });

  it('round-trips through setRestockOfferEnabled', () => {
    useSettingsStore.getState().setRestockOfferEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('restockOfferEnabled', 'false');
    expect(useSettingsStore.getState().restockOfferEnabled).toBe(false);
  });
});

describe('keepOpenAfterFoodLog', () => {
  // Off by default, same reasoning as simpleMode below: an install that
  // predates the setting keeps the close-on-save behavior it already had.
  it('defaults to off when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().keepOpenAfterFoodLog).toBe(false);
  });

  it('only turns on for an explicit "true"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'keepOpenAfterFoodLog' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().keepOpenAfterFoodLog).toBe(true);
  });

  it('round-trips through setKeepOpenAfterFoodLog', () => {
    useSettingsStore.getState().setKeepOpenAfterFoodLog(true);
    expect(dbSetSetting).toHaveBeenCalledWith('keepOpenAfterFoodLog', 'true');
    expect(useSettingsStore.getState().keepOpenAfterFoodLog).toBe(true);
  });
});

describe('simpleMode', () => {
  // Off by default, unlike kitchenEnabled: it takes features away, so an
  // install that upgrades into it has to see the app it already had.
  it('defaults to off when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().simpleMode).toBe(false);
  });

  it('only turns on for an explicit "true"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'simpleMode' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().simpleMode).toBe(true);
  });

  it('round-trips through setSimpleMode', () => {
    useSettingsStore.getState().setSimpleMode(true);
    expect(dbSetSetting).toHaveBeenCalledWith('simpleMode', 'true');
    expect(useSettingsStore.getState().simpleMode).toBe(true);
  });

  // The whole promise of the setting, and the same one kitchenEnabled makes
  // below: it hides, it doesn't reconfigure. Anything it wrote on the way
  // through would come back changed when it was turned off again.
  it('leaves every setting for a feature it hides exactly as it was', () => {
    useSettingsStore.getState().setVacationMode(true);
    useSettingsStore.getState().setFocusRestMinutes(9);
    useSettingsStore.getState().setTripLiveActivity(false);
    (dbSetSetting as jest.Mock).mockClear();

    useSettingsStore.getState().setSimpleMode(true);

    expect(useSettingsStore.getState().vacationMode).toBe(true);
    expect(useSettingsStore.getState().focusRestMinutes).toBe(9);
    expect(useSettingsStore.getState().tripLiveActivity).toBe(false);
    // One write, and it's the switch itself.
    expect(dbSetSetting).toHaveBeenCalledTimes(1);
    expect(dbSetSetting).toHaveBeenCalledWith('simpleMode', 'true');
  });

  it('composes with simpleTaskForm rather than replacing it', () => {
    useSettingsStore.getState().setSimpleTaskForm(true);
    useSettingsStore.getState().setSimpleMode(true);
    expect(useSettingsStore.getState().simpleTaskForm).toBe(true);
    useSettingsStore.getState().setSimpleMode(false);
    expect(useSettingsStore.getState().simpleTaskForm).toBe(true);
  });
});

describe('kitchenEnabled', () => {
  // Same `!== 'false'` reading as timerLiveActivity above: every install that
  // predates this setting keeps the groceries area it already had.
  it('defaults to on, including when nothing is stored', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().kitchenEnabled).toBe(true);
  });

  it('only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'kitchenEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().kitchenEnabled).toBe(false);
  });

  it('round-trips through setKitchenEnabled', () => {
    useSettingsStore.getState().setKitchenEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('kitchenEnabled', 'false');
    expect(useSettingsStore.getState().kitchenEnabled).toBe(false);
  });

  // The whole promise of the setting: it hides, it doesn't reconfigure. A
  // turn-off that wrote these to their own "off" values would lose what the
  // user had chosen, and turning the area back on would return it changed.
  it('leaves every downstream kitchen setting exactly as it was', () => {
    useSettingsStore.getState().setMealsOnToday('off');
    useSettingsStore.getState().setMealCookTasks(false);
    useSettingsStore.getState().setMealPlanNudgeEnabled(true);
    useSettingsStore.getState().setGroceryImportEnabled(true);
    useSettingsStore.getState().setGroceryImportListId('list-1');
    useSettingsStore.getState().setGroceryImportConfirmedListId('list-1');

    useSettingsStore.getState().setKitchenEnabled(false);

    const state = useSettingsStore.getState();
    expect(state.mealsOnToday).toBe('off');
    expect(state.mealCookTasks).toBe(false);
    expect(state.mealPlanNudgeEnabled).toBe(true);
    expect(state.groceryImportEnabled).toBe(true);
    // The confirmed-list pair especially: clearing it would make re-enabling
    // re-ask for a confirmation the user already gave.
    expect(state.groceryImportListId).toBe('list-1');
    expect(state.groceryImportConfirmedListId).toBe('list-1');
  });
});

describe('persisted sort', () => {
  it('defaults to the user-defined order', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().sortOption).toBe('default');
  });

  it('round-trips a real sort option', () => {
    useSettingsStore.getState().setSortOption('due-date');
    expect(dbSetSetting).toHaveBeenCalledWith('sortOption', 'due-date');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'sortOption' ? 'due-date' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().sortOption).toBe('due-date');
  });

  it('rejects a stored value that is not a sort option', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'sortOption' ? 'by-vibes' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().sortOption).toBe('default');
  });
});

describe('persisted filters', () => {
  const storing = (values: Record<string, string>) =>
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => values[key] ?? null);

  it('defaults to no filters', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterPriorities).toEqual([]);
    expect(useSettingsStore.getState().filterEfforts).toEqual([]);
  });

  it('round-trips both filter arrays as JSON', () => {
    useSettingsStore.getState().setFilterPriorities([2, 4]);
    useSettingsStore.getState().setFilterEfforts([0, 6]);
    expect(dbSetSetting).toHaveBeenCalledWith('filterPriorities', '[2,4]');
    expect(dbSetSetting).toHaveBeenCalledWith('filterEfforts', '[0,6]');
    storing({ filterPriorities: '[2,4]', filterEfforts: '[0,6]' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterPriorities).toEqual([2, 4]);
    expect(useSettingsStore.getState().filterEfforts).toEqual([0, 6]);
  });

  // A filter hides tasks, so a value that survives validation but isn't a real
  // priority would empty Today with nothing to explain it.
  it('drops entries outside the valid range', () => {
    storing({ filterPriorities: '[0,4,9,-1]', filterEfforts: '[3,6,7]' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterPriorities).toEqual([0, 4]);
    expect(useSettingsStore.getState().filterEfforts).toEqual([3, 6]);
  });

  it('drops non-integer and non-numeric entries', () => {
    storing({ filterPriorities: '[1,"2",2.5,null]' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterPriorities).toEqual([1]);
  });

  it('round-trips the type filter and drops chips it does not know', () => {
    expect(dbGetSetting).toBeDefined();
    useSettingsStore.getState().setFilterTypes(['timed', 'repeating']);
    expect(dbSetSetting).toHaveBeenCalledWith('filterTypes', '["timed","repeating"]');
    storing({ filterTypes: '["chain","nonsense",3]' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterTypes).toEqual(['chain']);
    storing({ filterTypes: 'not json' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterTypes).toEqual([]);
  });

  it('falls back to no filter for unparseable or non-array JSON', () => {
    storing({ filterPriorities: 'not json', filterEfforts: '{"a":1}' });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().filterPriorities).toEqual([]);
    expect(useSettingsStore.getState().filterEfforts).toEqual([]);
  });

});

describe('persisted recipe sort & filter', () => {
  it('defaults to the box\'s original order and no loved-only filter', () => {
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().recipeSortOption).toBe('default');
    expect(useSettingsStore.getState().recipeLovedOnly).toBe(false);
  });

  it('round-trips a real sort option', () => {
    useSettingsStore.getState().setRecipeSortOption('name');
    expect(dbSetSetting).toHaveBeenCalledWith('recipeSortOption', 'name');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'recipeSortOption' ? 'name' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().recipeSortOption).toBe('name');
  });

  it('rejects a stored value that is not a recipe sort option', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'recipeSortOption' ? 'by-vibes' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().recipeSortOption).toBe('default');
  });

  it('round-trips lovedOnly', () => {
    useSettingsStore.getState().setRecipeLovedOnly(true);
    expect(dbSetSetting).toHaveBeenCalledWith('recipeLovedOnly', 'true');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'recipeLovedOnly' ? 'true' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().recipeLovedOnly).toBe(true);
  });
});

// ─── postpone check ───

describe('postpone check settings', () => {
  it('defaults to on, at a threshold of 3', () => {
    expect(useSettingsStore.getState().postponeCheckEnabled).toBe(true);
    expect(useSettingsStore.getState().postponeCheckThreshold).toBe(3);
  });

  it('stays on for an install that predates the setting', () => {
    // Nothing stored: the read is `!== 'false'`, so an upgrade arrives with the
    // prompt available rather than silently off.
    (dbGetSetting as jest.Mock).mockReturnValue(null);
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().postponeCheckEnabled).toBe(true);
  });

  it('only turns off for an explicitly stored "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'postponeCheckEnabled' ? 'false' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().postponeCheckEnabled).toBe(false);
  });

  it('stores and persists postponeCheckEnabled', () => {
    useSettingsStore.getState().setPostponeCheckEnabled(false);
    expect(useSettingsStore.getState().postponeCheckEnabled).toBe(false);
    expect(dbSetSetting).toHaveBeenCalledWith('postponeCheckEnabled', 'false');
  });

  it('stores and persists postponeCheckThreshold', () => {
    useSettingsStore.getState().setPostponeCheckThreshold(6);
    expect(useSettingsStore.getState().postponeCheckThreshold).toBe(6);
    expect(dbSetSetting).toHaveBeenCalledWith('postponeCheckThreshold', '6');
  });

  it('clamps a threshold that would put the prompt out of reach', () => {
    useSettingsStore.getState().setPostponeCheckThreshold(999);
    expect(useSettingsStore.getState().postponeCheckThreshold).toBe(15);
    useSettingsStore.getState().setPostponeCheckThreshold(0);
    expect(useSettingsStore.getState().postponeCheckThreshold).toBe(2);
  });

  it('reads an unparseable stored threshold back as the default', () => {
    // NaN would compare false against every count and silently disable the
    // prompt, which is the failure mode worth guarding.
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'postponeCheckThreshold' ? 'null' : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().postponeCheckThreshold).toBe(3);
  });

  it('resetToDefaults restores both', () => {
    useSettingsStore.getState().setPostponeCheckEnabled(false);
    useSettingsStore.getState().setPostponeCheckThreshold(9);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().postponeCheckEnabled).toBe(true);
    expect(useSettingsStore.getState().postponeCheckThreshold).toBe(3);
  });
});

describe('generatedTaskExtras', () => {
  const extras = { tags: ['cooking'], timeSegments: ['evening' as const], deliverableKind: null, deliverableOptions: [] };

  it('stores a kind\'s extras and clears them when nothing is left', () => {
    useSettingsStore.getState().setGeneratedTaskExtras('groceryUseUp', extras);
    expect(useSettingsStore.getState().generatedTaskExtras.groceryUseUp).toEqual(extras);
    expect(dbSetSetting).toHaveBeenCalledWith('generatedTaskExtras', JSON.stringify({ groceryUseUp: extras }));
    useSettingsStore.getState().setGeneratedTaskExtras('groceryUseUp', { ...extras, tags: [], timeSegments: [] });
    expect(useSettingsStore.getState().generatedTaskExtras.groceryUseUp).toBeUndefined();
  });

  it('reads them back on initialize', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'generatedTaskExtras' ? JSON.stringify({ birthday: extras }) : null,
    );
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().generatedTaskExtras).toEqual({ birthday: extras });
  });
});

describe('calendarRequestAsksFirst', () => {
  it('turns on when the first device is chosen to write Claude\'s events', () => {
    useSettingsStore.getState().setCalendarRequestCalendar('cal-1');
    expect(useSettingsStore.getState().calendarRequestAsksFirst).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('calendarRequestAsksFirst', 'true');
  });

  it('is left alone by a writer that existed before the switch did', () => {
    useSettingsStore.setState({ calendarRequestDeviceId: 'device-self' });
    useSettingsStore.getState().setCalendarRequestCalendar('cal-2');
    expect(useSettingsStore.getState().calendarRequestAsksFirst).toBe(false);
    expect(dbSetSetting).not.toHaveBeenCalledWith('calendarRequestAsksFirst', expect.anything());
  });

  it('never overwrites an answer the person already gave', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'calendarRequestAsksFirst' ? 'false' : null));
    useSettingsStore.getState().setCalendarRequestCalendar('cal-1');
    expect(useSettingsStore.getState().calendarRequestAsksFirst).toBe(false);
  });

  it('is set by the toggle and read back on initialize', () => {
    useSettingsStore.getState().setCalendarRequestAsksFirst(true);
    expect(dbSetSetting).toHaveBeenCalledWith('calendarRequestAsksFirst', 'true');
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'calendarRequestAsksFirst' ? 'true' : null));
    useSettingsStore.setState({ calendarRequestAsksFirst: false });
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().calendarRequestAsksFirst).toBe(true);
  });
});

describe('leaveBanner', () => {
  it('defaults to on, and only turns off for an explicit "false"', () => {
    (dbGetSetting as jest.Mock).mockImplementation(() => null);
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().leaveBanner).toBe(true);
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === 'leaveBanner' ? 'false' : null));
    useSettingsStore.getState().initialize();
    expect(useSettingsStore.getState().leaveBanner).toBe(false);
  });

  it('round-trips through setLeaveBanner', () => {
    useSettingsStore.getState().setLeaveBanner(false);
    expect(dbSetSetting).toHaveBeenCalledWith('leaveBanner', 'false');
    expect(useSettingsStore.getState().leaveBanner).toBe(false);
  });
});
