import {
  SETTINGS_GROUPS,
  SETTINGS_ENTRIES,
  settingsGroup,
  settingsEntryTarget,
  settingsGroupTarget,
  settingsIndexGroups,
  visibleSettingsGroups,
  visibleSettingsEntries,
} from '../utils/settingsIndex';
import { AI_FEATURES } from '../utils/aiFeatures';
import {
  GENERATED_KIND_LIST,
  generatedTaskCounts,
  type GeneratedEnabledKey,
} from '../utils/generatedTasks';
import { groupAutomations } from '../utils/automationGroups';

describe('settings index', () => {
  it('gives every group at least one entry', () => {
    // A group whose row list is empty is a destination that opens onto
    // nothing — the failure mode when a group is added and never filled in.
    for (const group of SETTINGS_GROUPS) {
      const entries = SETTINGS_ENTRIES.filter(e => e.groupId === group.id);
      expect(entries.length).toBeGreaterThan(0);
    }
  });

  it('has unique entry ids', () => {
    const ids = SETTINGS_ENTRIES.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has unique group ids', () => {
    const ids = SETTINGS_GROUPS.map(g => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('points every entry at a real group', () => {
    for (const entry of SETTINGS_ENTRIES) {
      expect(settingsGroup(entry.groupId)).toBeDefined();
    }
  });

  it('gives every entry a non-empty label and section', () => {
    for (const entry of SETTINGS_ENTRIES) {
      expect(entry.label.trim()).not.toBe('');
      expect(entry.section.trim()).not.toBe('');
    }
  });

  it('never lists a keyword already in its own label', () => {
    // A keyword the label already contains adds nothing and quietly rots when
    // the label is reworded.
    for (const entry of SETTINGS_ENTRIES) {
      for (const keyword of entry.keywords ?? []) {
        expect(entry.label.toLowerCase()).not.toContain(keyword.toLowerCase());
      }
    }
  });

  describe('AI features', () => {
    // PrivacyAiSettings renders this section by mapping over aiFeaturesFor(),
    // so its rows *are* AI_FEATURES. Two of them (substitutes, receiptImport)
    // once had no entry here at all and a third named a label the row had
    // stopped rendering, all three invisible to every structural check above —
    // they need the two lists compared, not each one checked on its own.
    const aiEntries = SETTINGS_ENTRIES.filter(e => e.section === 'AI features');

    it('indexes every feature that gets a row, and nothing else', () => {
      expect(aiEntries.map(e => e.label)).toEqual(AI_FEATURES.map(f => f.label));
    });

    it('files every one of them under Privacy & AI', () => {
      for (const entry of aiEntries) expect(entry.groupId).toBe('privacyAi');
    });

    it('hides a kitchen feature\'s entry exactly when its row goes', () => {
      // aiFeaturesFor drops the kitchen features when the area is off; an
      // entry that disagreed would be a search result opening onto nothing.
      for (const feature of AI_FEATURES) {
        const entry = aiEntries.find(e => e.label === feature.label);
        expect(entry?.kitchen ?? false).toBe(feature.kitchen ?? false);
      }
    });

    it('hides a workouts feature\'s entry exactly when its row goes', () => {
      for (const feature of AI_FEATURES) {
        const entry = aiEntries.find(e => e.label === feature.label);
        expect(entry?.requiresAll?.includes('workoutsEnabled') ?? false).toBe(feature.workouts ?? false);
      }
    });

    it('gives every one of them keywords, since the label is only half a name', () => {
      // "Recipe import" and "Meal ideas" are what the rows say; "paste",
      // "photo" and "dinner" are what someone types looking for them.
      for (const entry of aiEntries) expect(entry.keywords?.length ?? 0).toBeGreaterThan(0);
    });
  });

  describe('generated tasks', () => {
    // GeneratedTasksSection renders its rows by mapping over
    // listedGeneratedKinds(), so its rows *are* the registry — the same
    // arrangement the AI features are in, and so the same failure is available:
    // a generator added to GENERATED_KINDS grows a row on its own and only the
    // index has to be remembered separately. Comparing the two lists is what
    // makes that unrepresentable.
    const toggleEntries = SETTINGS_ENTRIES.filter(e => e.id.startsWith('gen:') && !e.id.endsWith(':category') && !e.id.endsWith(':defaults') && !e.id.endsWith(':taskSettings'));

    it('indexes every generator that gets a row, in order, and nothing else', () => {
      const onScreen = groupAutomations(GENERATED_KIND_LIST).flatMap(({ group, specs }) => specs.map(s => [group.title, s.label]));
      expect(onScreen).toHaveLength(GENERATED_KIND_LIST.length);
      expect(toggleEntries.map(e => [e.section, e.label])).toEqual(onScreen);
    });

    it('files every generated row under the group of its own', () => {
      const all = SETTINGS_ENTRIES.filter(e => e.id.startsWith('gen:'));
      for (const entry of all) expect(entry.groupId).toBe('generated');
    });

    it('marks an entry kitchen exactly when its generator is', () => {
      // The bug this replaces: the section sat inside Tasks & projects'
      // kitchenEnabled block, so switching the area off hid all twelve rows
      // while six of the generators behind them carried on writing tasks.
      for (const spec of GENERATED_KIND_LIST) {
        const entry = toggleEntries.find(e => e.label === spec.label);
        expect(entry?.kitchen ?? false).toBe(spec.kitchen);
      }
    });

    it('keeps the non-kitchen generators findable with the area off', () => {
      const off = visibleSettingsEntries('ios', false);
      const survivors = GENERATED_KIND_LIST.filter(s => !s.kitchen);
      // Not a vacuous check — there really are some, and they are the ones
      // whose passes never gated on the kitchen in the first place.
      expect(survivors.length).toBeGreaterThan(0);
      for (const spec of survivors) {
        expect(off.some(e => e.id === `gen:${spec.kind}`)).toBe(true);
      }
    });

    it('gives every generator one Category and defaults row, filed under its own name', () => {
      // Its category and defaults are in that sheet, so the two rows that held
      // them are gone.
      for (const spec of GENERATED_KIND_LIST) {
        const entry = SETTINGS_ENTRIES.find(e => e.id === `gen:${spec.kind}:taskSettings`);
        expect(entry?.section).toBe(spec.label);
        expect(SETTINGS_ENTRIES.some(e => e.id === `gen:${spec.kind}:category` || e.id === `gen:${spec.kind}:defaults`)).toBe(false);
      }
    });

    it('counts only the generators it would list', () => {
      const allOn = Object.fromEntries(
        GENERATED_KIND_LIST.map(s => [s.enabledKey, true])
      ) as Record<GeneratedEnabledKey, boolean>;
      expect(generatedTaskCounts(allOn, true).total).toBe(GENERATED_KIND_LIST.length);
      expect(generatedTaskCounts(allOn, true).on).toBe(GENERATED_KIND_LIST.length);
      // With the area off the total shrinks to match the rows on screen, so the
      // summary can't read "4 of 12" over a list of six.
      const withoutKitchen = GENERATED_KIND_LIST.filter(s => !s.kitchen).length;
      expect(generatedTaskCounts(allOn, false).total).toBe(withoutKitchen);
      expect(generatedTaskCounts(allOn, false).on).toBe(withoutKitchen);
    });
  });

  describe('platform gating', () => {
    it('drops every iOS-only group off iOS', () => {
      const android = visibleSettingsGroups('android');
      const iosOnly = SETTINGS_GROUPS.filter(g => g.iosOnly);
      // Asserted against the flag rather than a literal list, so a third
      // iOS-only group is covered by being marked rather than by being
      // remembered here.
      expect(iosOnly.length).toBeGreaterThan(1);
      for (const group of iosOnly) {
        expect(android.find(g => g.id === group.id)).toBeUndefined();
      }
      expect(android.length).toBe(SETTINGS_GROUPS.length - iosOnly.length);
    });

    it('keeps every group on iOS', () => {
      expect(visibleSettingsGroups('ios')).toHaveLength(SETTINGS_GROUPS.length);
    });

    it('drops a group simplified mode leaves with no rows, and only that group', () => {
      // On Android the only Focus row left in simplified mode is the timer's
      // Live Activity, which is iOS-only, so the group would open onto nothing.
      const android = visibleSettingsGroups('android', true, true).map(g => g.id);
      expect(android).not.toContain('focus');
      // On iOS that one row survives, so the group stays.
      const ios = visibleSettingsGroups('ios', true, true).map(g => g.id);
      expect(ios).toContain('focus');
      // Off by default: a caller that doesn't pass the mode gets every group.
      expect(visibleSettingsGroups('android').map(g => g.id)).toContain('focus');
      // Every group it keeps has at least one row it will draw.
      for (const id of ios) {
        const group = SETTINGS_GROUPS.find(g => g.id === id)!;
        if (group.screen) continue;
        expect(visibleSettingsEntries('ios', true, true).some(e => e.groupId === id)).toBe(true);
      }
    });

    it('takes the hidden groups’ entries with them', () => {
      const android = visibleSettingsEntries('android');
      for (const group of SETTINGS_GROUPS.filter(g => g.iosOnly)) {
        expect(android.some(e => e.groupId === group.id)).toBe(false);
      }
      expect(visibleSettingsEntries('ios')).toHaveLength(SETTINGS_ENTRIES.length);
    });
  });

  describe('kitchen gating', () => {
    it('drops every kitchen row when the area is off', () => {
      const off = visibleSettingsEntries('ios', false);
      expect(off.some(e => e.kitchen)).toBe(false);
      // Not a no-op test: the rows it removes are spread over four groups, so
      // a gate wired into only one of them would still pass a spot check.
      const dropped = SETTINGS_ENTRIES.filter(e => e.kitchen);
      expect(new Set(dropped.map(e => e.groupId)).size).toBeGreaterThan(1);
      // The kitchenOnly group takes its own rows too, and those carry no
      // `kitchen` flag of their own — the group gate is their only gate, which
      // is the arrangement the flag's doc comment describes.
      const inKitchenGroup = SETTINGS_ENTRIES.filter(e => e.groupId === 'kitchen' && !e.kitchen);
      expect(inKitchenGroup.length).toBeGreaterThan(0);
      expect(off).toHaveLength(
        SETTINGS_ENTRIES.length - dropped.length - inKitchenGroup.length);
    });

    it('keeps them all when it is on, and by default', () => {
      expect(visibleSettingsEntries('ios', true)).toHaveLength(SETTINGS_ENTRIES.length);
      expect(visibleSettingsEntries('ios')).toHaveLength(SETTINGS_ENTRIES.length);
    });

    it('keeps the master switch itself, which is the way back', () => {
      const off = visibleSettingsEntries('ios', false);
      expect(off.find(e => e.id === 'kitchenEnabled')).toBeDefined();
    });

    it('leaves no kitchen row stranded in a group it emptied', () => {
      // A group left with no visible rows is a destination that opens onto
      // nothing — the same failure the whole-index check above guards against,
      // but reachable here by turning the area off rather than by editing.
      const off = visibleSettingsEntries('ios', false);
      // Against the groups actually on offer with the area off — a group the
      // switch removes outright is not a group left empty, it's gone.
      for (const group of visibleSettingsGroups('ios', false)) {
        expect(off.filter(e => e.groupId === group.id).length).toBeGreaterThan(0);
      }
    });
  });

  describe('workouts gating', () => {
    it('drops the Workouts group while its switch is off, and offers it otherwise', () => {
      expect(visibleSettingsGroups('ios', true, false, false).map(g => g.id)).not.toContain('workouts');
      expect(visibleSettingsGroups('ios').map(g => g.id)).toContain('workouts');
      expect(settingsIndexGroups('ios', true, false, false).map(g => g.id)).not.toContain('workouts');
      expect(settingsIndexGroups('android', true, false, true).map(g => g.id)).toContain('workouts');
    });

    it('sits right after Groceries & meals, as its menu row does', () => {
      const ids = settingsIndexGroups('ios').map(g => g.id);
      expect(ids.indexOf('workouts')).toBe(ids.indexOf('kitchen') + 1);
    });
  });

  describe('per-row platform gating', () => {
    // SettingsGroup.iosOnly covers a whole group and was the only platform flag
    // there was, so rows sitting in cross-platform groups behind their own
    // Platform.OS check stayed in the index on Android.
    it('drops an iOS-only row on another platform', () => {
      const android = visibleSettingsEntries('android');
      expect(android.some(e => e.iosOnly)).toBe(false);
      expect(SETTINGS_ENTRIES.filter(e => e.iosOnly).length).toBeGreaterThan(0);
    });

    it('keeps it on iOS', () => {
      const ios = visibleSettingsEntries('ios');
      expect(ios.some(e => e.id === 'timerLiveActivity')).toBe(true);
      expect(ios.some(e => e.id === 'focusShield')).toBe(true);
    });
  });

  describe('rows nested under another row', () => {
    // Searching "do not disturb" with quiet hours off, or "reschedule
    // threshold" with the postpone check off, used to return a row that isn't
    // on the page.
    it('drops a row whose gating row is off', () => {
      const off = visibleSettingsEntries('ios', true, false, new Set());
      expect(off.some(e => e.id === 'quietHoursStart')).toBe(false);
      expect(off.some(e => e.id === 'postponeCheckThreshold')).toBe(false);
      expect(off.some(e => e.id === 'vacationEnd')).toBe(false);
    });

    it('keeps it once that row is on', () => {
      const on = visibleSettingsEntries('ios', true, false, new Set(['quietHours']));
      expect(on.some(e => e.id === 'quietHoursStart')).toBe(true);
      expect(on.some(e => e.id === 'quietHoursEnd')).toBe(true);
      // Still gone: a different gate, still off.
      expect(on.some(e => e.id === 'postponeCheckThreshold')).toBe(false);
    });

    it('applies no such filter for a caller with no store to read', () => {
      const all = visibleSettingsEntries('ios');
      expect(all.some(e => e.id === 'quietHoursStart')).toBe(true);
    });

    // A typo here would silently hide a row from search for ever, since the
    // named parent could never be in the set.
    it('names a real row in every requires', () => {
      const ids = new Set(SETTINGS_ENTRIES.map(e => e.id));
      for (const entry of SETTINGS_ENTRIES) {
        for (const parent of [entry.requires ?? [], entry.requiresAll ?? []].flat()) {
          expect(ids.has(parent)).toBe(true);
        }
      }
      expect(SETTINGS_ENTRIES.filter(e => e.requires).length).toBeGreaterThan(0);
    });

    // The screen renders "Category and defaults" inside the generator's open options,
    // so every derived row is gated on its own generator's toggle.
    it('gates every generator Task settings row on its own generator', () => {
      const rows = SETTINGS_ENTRIES.filter(e => e.id.endsWith(':taskSettings'));
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.requires).toBe(row.id.replace(/:taskSettings$/, ''));
      }
    });

    // The same `on && …` gate holds a generator's own options (its rules, its
    // lead days), and searching "weather rules" with weather tasks off used to
    // land on a group with no such row in it.
    it('gates a generator option on its generator', () => {
      const off = visibleSettingsEntries('ios', true, false, new Set());
      for (const id of ['weatherRules', 'eventRules', 'healthRules', 'screenTimeRules', 'birthdayLeadDays', 'travelLeadMinutes']) {
        expect(off.some(e => e.id === id)).toBe(false);
      }
      const weather = visibleSettingsEntries('ios', true, false, new Set(['gen:weather']));
      expect(weather.some(e => e.id === 'weatherRules')).toBe(true);
      expect(weather.some(e => e.id === 'healthRules')).toBe(false);
    });

    it('gates a nested leave-by option on its own switch, not just the generator', () => {
      const travelOnly = visibleSettingsEntries('ios', true, false, new Set(['gen:travel']));
      expect(travelOnly.some(e => e.id === 'travelLeadMinutes')).toBe(true);
      expect(travelOnly.some(e => e.id === 'travelOrigin')).toBe(false);
      expect(travelOnly.some(e => e.id === 'transitLines')).toBe(false);
    });

    it('keeps a row with several parents while any one of them is on', () => {
      const none = visibleSettingsEntries('ios', true, false, new Set());
      expect(none.some(e => e.id === 'useUpTaskCap')).toBe(false);
      expect(none.some(e => e.id === 'syncNow')).toBe(false);
      const leftovers = visibleSettingsEntries('ios', true, false, new Set(['gen:leftoverUseUp']));
      expect(leftovers.some(e => e.id === 'useUpTaskCap')).toBe(true);
      const server = visibleSettingsEntries('ios', true, false, new Set(['syncServerToken']));
      expect(server.some(e => e.id === 'syncNow')).toBe(true);
    });

    it('gates the rows that only render once a read or import is on', () => {
      const off = visibleSettingsEntries('ios', true, false, new Set());
      for (const id of ['healthToday', 'healthWriteNutrients', 'calendarToday', 'remindersImportReview']) {
        expect(off.some(e => e.id === id)).toBe(false);
      }
      const on = visibleSettingsEntries('ios', true, false, new Set(['healthRead', 'calendarRead']));
      expect(on.some(e => e.id === 'healthToday')).toBe(true);
      expect(on.some(e => e.id === 'calendarToday')).toBe(true);
      expect(on.some(e => e.id === 'healthWriteNutrients')).toBe(false);
    });
  });

  describe('simplified-mode gating', () => {
    it('drops every flagged row when the mode is on', () => {
      const on = visibleSettingsEntries('ios', true, true);
      expect(on.some(e => e.simple)).toBe(false);
      // Same reasoning as the kitchen check above: the rows it removes are
      // spread over more than one group, so a gate wired into only one of them
      // would still pass a spot check.
      const dropped = SETTINGS_ENTRIES.filter(e => e.simple);
      expect(dropped.length).toBeGreaterThan(0);
      expect(new Set(dropped.map(e => e.groupId)).size).toBeGreaterThan(1);
      expect(on).toHaveLength(SETTINGS_ENTRIES.length - dropped.length);
    });

    it('keeps them all while the mode is off, and by default', () => {
      expect(visibleSettingsEntries('ios', true, false)).toHaveLength(SETTINGS_ENTRIES.length);
      expect(visibleSettingsEntries('ios', true)).toHaveLength(SETTINGS_ENTRIES.length);
    });

    it('keeps the master switch itself, which is the way back', () => {
      const on = visibleSettingsEntries('ios', true, true);
      expect(on.find(e => e.id === 'simpleMode')).toBeDefined();
    });

    // Searching a food by name survives simplified mode, and a failed search's
    // "Open Settings" lands on the key row. Hidden, it landed on nothing.
    it('keeps the food search switch and key, and drops only the scanner\'s rows', () => {
      const on = visibleSettingsEntries('ios', true, true).map(e => e.id);
      expect(on).toContain('productLookupEnabled');
      expect(on).toContain('fdcApiKey');
      expect(on).not.toContain('goUpcApiKey');
      expect(on).not.toContain('clearGtinLookups');
    });

    it('composes with the kitchen gate rather than overriding it', () => {
      const both = visibleSettingsEntries('ios', false, true);
      expect(both.some(e => e.kitchen)).toBe(false);
      expect(both.some(e => e.simple)).toBe(false);
      expect(both.find(e => e.id === 'kitchenEnabled')).toBeDefined();
      expect(both.find(e => e.id === 'simpleMode')).toBeDefined();
    });

    // The bug this guards: Focus sessions is rendered behind a single
    // `!simpleMode` gate in TasksProjectsSettings, so the whole section leaves
    // together — but three of its ten rows had no flag, and searching
    // "distraction" or "social media" in simplified mode returned rows that
    // don't render. Section-wide rather than row-by-row because that is how the
    // screen gates it, and the next row added to the section inherits the check.
    it('flags every row in a section simplified mode hides wholesale', () => {
      const focus = SETTINGS_ENTRIES.filter(
        e => e.groupId === 'focus' && e.section === 'Focus sessions');
      expect(focus.length).toBeGreaterThan(1);
      expect(focus.filter(e => !e.simple)).toEqual([]);
    });

    it('leaves no group emptied by either switch', () => {
      const on = visibleSettingsEntries('ios', false, true);
      // The groups Settings draws a row for. A group that lives on a screen of
      // its own has no row here, and its screen is hidden wholesale in
      // simplified mode (`screenTimeScreen` in simpleMode.ts), so emptying it
      // strands nothing.
      for (const group of settingsIndexGroups('ios', false)) {
        expect(on.filter(e => e.groupId === group.id).length).toBeGreaterThan(0);
      }
    });
  });

  describe('settingsEntryTarget', () => {
    it('reads the group off the entry rather than trusting a caller', () => {
      expect(settingsEntryTarget('healthWrite'))
        .toEqual({ kind: 'group', groupId: 'health', entryId: 'healthWrite' });
    });

    it('sends a setting that lives on its own screen to that screen, with no row to focus', () => {
      expect(settingsEntryTarget('groceryAislesStores')).toEqual({ kind: 'screen', route: 'Groceries' });
      expect(settingsEntryTarget('projectCategories')).toEqual({ kind: 'screen', route: 'Projects' });
    });

    it('refuses an id no entry has, rather than landing somewhere arbitrary', () => {
      expect(settingsEntryTarget('noSuchRow')).toBeNull();
    });

    // Every id a jump is written against, checked against the index itself —
    // a renamed row would otherwise only surface as a button that goes nowhere.
    it('resolves every row the app links to from outside Settings', () => {
      for (const id of ['healthWrite', 'healthRead', 'apiKey', 'deadlineCalendar',
        'completionCalendar', 'mealCalendar', 'calendarRead']) {
        expect(SETTINGS_ENTRIES.find(e => e.id === id)).toBeDefined();
      }
    });
  });

  describe('a group on a screen of its own', () => {
    it('sends the automatic-task rows to Automations, still on the matched row', () => {
      expect(settingsEntryTarget('gen:weather'))
        .toEqual({ kind: 'screen', route: 'Automations', entryId: 'gen:weather' });
      expect(settingsGroupTarget('generated'))
        .toEqual({ kind: 'screen', route: 'Automations', entryId: undefined });
    });

    it('keeps its rows searchable', () => {
      expect(visibleSettingsEntries('ios').some(e => e.groupId === 'generated')).toBe(true);
    });

    it('leaves them out of the list of groups Settings draws, and only them', () => {
      const drawn = settingsIndexGroups('ios').map(g => g.id);
      expect(drawn).not.toContain('generated');
      expect(drawn).not.toContain('screenTime');
      expect(drawn).toHaveLength(visibleSettingsGroups('ios').length - 2);
    });

    it('sends the Screen Time rows to the Screen Time screen, still on the matched row', () => {
      expect(settingsEntryTarget('gateShield'))
        .toEqual({ kind: 'screen', route: 'ScreenTime', entryId: 'gateShield' });
      expect(settingsEntryTarget('nfcKeyLock'))
        .toEqual({ kind: 'screen', route: 'ScreenTime', entryId: 'nfcKeyLock' });
    });

    it('is off Android, where Screen Time does not exist', () => {
      expect(visibleSettingsEntries('android').some(e => e.groupId === 'screenTime')).toBe(false);
    });

    // IndexedSettingsGroupId excludes these by name, so a third group given a
    // screen would type-check while its summary line went missing.
    it('is only the two groups the summaries type leaves out', () => {
      expect(SETTINGS_GROUPS.filter(g => g.screen).map(g => g.id)).toEqual(['screenTime', 'generated']);
    });
  });
});
