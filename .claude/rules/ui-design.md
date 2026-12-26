---
paths:
  - "src/components/**"
  - "src/screens/**"
  - "src/theme/**"
  - "src/navigation/**"
  - "src/hooks/**"
  - "App.tsx"
---

# UI: design tokens, layout, editors, list rows, navigation

Moved out of `CLAUDE.md`, verbatim, so it loads only with the code it governs (see "Rules that load by path" there).
The shared primitives are `ui-primitives.md`; sheets, keyboards, swipes and drag and drop are `ui-sheets-and-lists.md`.

## Design system

`src/theme/index.ts` exports design tokens (`spacing`, `radius`, `font`, `fontWeight`, `border`, `iconSize`, `animation`, `interaction`, plus `lineHeight`, `checkboxRadius` and the `flattenOverlay` helper) and the color palettes (`lightColors`, `nightColors` for Dark, and `darkColors` for Black; the stored `ThemeMode` strings predate the names, see its doc comment). Components consume colors via `useColors()` or `useTheme()` (which also exposes theme-aware `shadows`) from `src/theme/ThemeContext.tsx`. The top-level `colors` export is kept only for non-themed static uses.

**The spacing scale has eight steps, not five.** `xs` (4) through `xl` (32) double at each step and
are the backbone; `xxs` (2), `xsm` (6) and `smd` (12) fill the gaps between 4 and 8, and between 8
and 16, which is where raw numbers had clustered: a scale nobody can hit is a scale nobody uses.
**The values still *between* the steps (1, 3, 5, 7, 10, 14) are
deliberately literals and deliberately not rounded onto a token** — they're optical nudges (a
chevron aligned against a cap height, a border's width taken back out of a padding) where the exact
number is the point. Radii are their own question: a `borderRadius` is usually geometry (half an
element's size, for a circle) rather than a scale step.

**Text grows with the system text size, so a box holding text never has a fixed `height`.** Use
`minHeight`; a shape whose size is the point caps its text instead, and an alignment column or a row
pinned for `getItemLayout` scales with `useTextScale()`. The cap and the reasoning are on `textScale`
in `src/theme/index.ts`.

**The font scale bottoms out at `xxs` (11), and nothing goes below it.** That is the caption size
(a badge count, the weekday letter under a chart bar, the chips on a task row). **A container too
small to hold 11pt is the container that's wrong** — grow the box with `minWidth` +
`paddingHorizontal` instead of shrinking the text, the way `ScreenHeader`'s, `HubPills`' and
Today's view-mode badges do. Literal font sizes are for what the scale isn't for: an emoji glyph
sized as an icon, a large hero number (a focus countdown, an estimate's total), and
`ErrorBoundary.tsx`, which sits outside `ThemeProvider` and can't import tokens at all.

**When adding a new element above/below existing ones, give it margin on both sides it needs, not just the side that happened to matter for its own layout.** A recurring mistake here: a new row/bar gets `marginTop` to clear whatever's above it, but no `marginBottom`, so the *next* element — which itself has no `marginTop` — ends up jammed right against it. Don't assume the neighboring element already accounts for spacing on its side — check it, and default to `spacing.md` (16) between stacked blocks, `spacing.lg` (24) between denser groups, rather than shipping a cramped gap and letting it get caught in review.

**Never put a `numberOfLines={1}` name/title next to one or more action buttons in the same flex row — an identifying piece of text has to win the row, or say the row's own thing on its own line.** The pills claim their full label width first and the name gets what's left ("Monkfruit sweetener" became "Monkfrui…", the one thing the row exists to show). `numberOfLines={1}` is fine; a fixed-width sibling eating the row before the flexible text gets a fair share of it is the bug. Instead, stack the name on its own full-width row, put the actions in a `flexWrap: 'wrap'` row underneath. If a name truly has to share a row with something else (an icon, a count, a chevron), the something else should be the thing that's short and fixed, never a button whose label can grow, and the name gets `flex: 1` in a row with nothing else claiming width ahead of it. Check this whenever a row pairs a data-derived string (an ingredient, a task title, a store name, anything the user typed or picked) with one or more `InlineAction`/button siblings in the same row.

**Never hardcode** hex/rgba colors, shadow styles, spring params, `activeOpacity`, or `delayLongPress`. The tokens to reach for:

- `colors.backdrop` — every modal/sheet dim layer
- `colors.blurFallback` — tint overlay behind `SafeBlurView` content
- `colors.onAccent` — text/icons on an `accent`/`accentFill` surface. The accent is ink in Light and marigold in Dark and Black, so this follows it: white in Light, ink in the dark themes
- **Never tell two states apart by `accent` against `text` alone**: in Light both are ink, so a selected and an unselected mark look the same there. Add a ring, a fill, a weight or a checkmark. `colors.accentRing` outlines something already filled with `accentFill`
- `colors.onFill` — text/icons on every other coloured fill: a status `…Fill`, a tag, category or priority colour, a photo, the camera, a `backdrop` scrim (always white). A fill picked at runtime that may be either goes through `textOnFill(fill, colors)`
- `colors.done`/`colors.onDone` — the gold of finishing: a checked completion checkbox anywhere (task, subtask, chain step, met target, checked grocery row), coins and streaks, with an ink check on it. Green is not "done"; it is a status hue. `doneEdge` is a checked box's outline and `doneMark` a bare gold mark with no edge to lean on, since marigold alone is too light on a white page
- `colors.redText`/`orangeText`/`greenText`/`purpleText`/`warningText` for a status colour as **text** (and an orange or warning icon), `colors.redFill`/`orangeFill`/`greenFill`/`purpleFill` for a status colour **under `onFill`**; the plain hue is for dots, bars, borders, tints and red/green/purple icons. Same split as `accent`/`accentText`/`accentFill`, and `themeContrast.test.ts` holds each role to its floor
- `priorityInk(priority, colors)` — an unchecked box's outline, which is how a row says its priority; `colors.accentTint` is the pale fill behind a tinted pill or tile
- `colors.controlBorder` — the outline of an empty checkbox-shaped control or a field's only boundary (3:1), never `bgQuaternary`, which is a surface
- `colors.timeMorning/timeAfternoon/timeEvening` — time-of-day segment colors
- `interaction.activeOpacity` (0.7), `interaction.pressScale`, `interaction.delayLongPress` — press behavior
- `animation.spring.snappy/smooth/bouncy` and `animation.duration.*` — every Animated call
- `getShadows(isDark)` via `useTheme().shadows` (`card`, `fab`, `sheet`) — every shadow
- `useSheetMotion(visible)` (`src/hooks/`) — a hand-built bottom sheet's whole entrance and
  exit: `show()` in the open effect, `hide(after)` on the way out, `onCardLayout` on the card. It
  measures the card and travels only that far (a window-height spring makes a short menu spend
  most of its entrance off screen), and leaves on a timed curve (`animation.duration.sheetExit`),
  because a spring only reports done once it settles and holds the modal, and every touch behind
  it, until then. A new bottom sheet uses it rather than writing the springs out again, and never
  re-arms `translateY` in `hide`'s callback (see `useSheetHiddenOffset`'s doc comment for why).

**Editors are progressive disclosure.** `TaskEditor`, `TemplateItemEditor`, `TaskGroupEditor`, `ProjectEditor` and `TemplateEditor` all follow the same shape: title/notes, then runs of rows under `groupLabel` headings, rarely-changed rows last. The name being edited is the sheet's title (`editorTitle`), so the header row has none. The task and template item editors name their groups for a question and share one order (When → How it repeats → Priority & effort → Filed under → Waits for → Who and where → Opens from the task → When you check it off), with Subtasks under the notes; a field added to one goes in the same card in the other. The task editor's `CollapsibleField`s pass `icon`, so they read as `EditorRow`s. Both editors have a jump bar over those cards (`EditorJumpBar`, positions in `editorJump.ts`), whose dots read each row's `set`, so a new task-editor row says whether it holds a value; one worth reading back also gets a clause in `buildTaskSummary` (`taskSummary.ts`), which both editors' summary sentences use, and an entry in each editor's opener map (`summaryOpeners`, `summaryTargets`). Nothing renders its picker expanded by default — every pill grid lives inside a `CollapsibleField` that shows only its current value until tapped, and picking a single-choice value collapses the section again (`closeField`). Inline controls hung off an `EditorRow` (time-of-day pills, time window, link picker) render only while that row is expanded. When adding a field, give it a `hint` that says what it does in one line: that hint is the only in-app documentation these options have.

**The task editor's fields are searchable, and the index is the JSX.** The magnifier in
`TaskEditor`'s header opens a `SearchField` that filters the sheet down to matching rows
(`src/utils/editorSearch.ts`, `searchTerms` on `EditorGroup`) — groups with no hit disappear.
Every field always renders regardless of search; search only narrows which of them are on screen.
Three decisions worth not re-deriving:

- **An `EditorGroupRow` carries its own `keywords`**, so there is no `taskEditorIndex.ts` to keep in
  step with the form the way `settingsIndex.ts` must. The rows already declare `label`, which is
  exactly the index a search needs; a separate file would be a second copy that goes stale, and
  #1229 correctly sized that as the expensive part. **The keywords are the feature**, not a nicety
  — a tidier layout can't help someone looking for *blocked*, *away*, *snooze* or *url*, and that
  gets worse with every field added.
- **It filters in place; it does not scroll to a row.** `searchSettings` ranks and jumps because
  Settings renders a *result list* over rows that live behind a navigation step. These rows are the
  form, so the match is shown where it lives — which is also why `filterEditorRows` is deliberately
  unranked (a form that re-sorts as you type is one you can't learn).
- **It's behind the magnifier, not a permanent bar.** The sheet is dense, and a bar every task edit
  pays for to serve the edits that need it is the trade that made the editor long in the first place.
  Closing clears the query, and reopening the sheet resets it — handing someone back a filtered form
  with no visible reason why is the one way this breaks.

**A hub screen's sections are cards with a colored heading; rows on a detail page, in an editor and in Settings sit on the page.** The first version of this look had no cards anywhere, and on a long Today the headings and the tasks ran together, so the owner had nothing to steer by. On the screens in `CARD_PAGE_ROUTES` (`columnCap.ts`) each section is one card: `SectionHeading` with a `tone` is the strip across its top, and every row under it is in a `SectionCardRow`, on a page a shade darker (`colors.page`, `PageColors`). A list stays flat, so a row draws its own piece of the card, and `cardEdges` (`src/utils/sectionCards.ts`) says which edges are its; a screen that is a scroll of sections (Mood, Stats, Rewards) uses `CardSection`, which draws the whole card. A lone thing with nothing to say above it (the link to Health, a row of figures) is a card with no strip. The strip's color is the section's own: a category's (`categoryColorOf`, picked in its editor or handed out by its place in the order, and written down on a reorder so it never changes by itself), a project's (`projectColorOf`), a project category's (`projectCategoryColorOf`, kept through a reorder the same way), an aisle's (`aisleColorOf`, chosen by what it holds, so Produce is always green on Groceries and in Pantry, where `pantrySectionColorOf` adds the fridge and the freezer), a kind of meal's (`mealTypeColorOf`, the same on Recipes and Food log), a routine group's (`routineGroupColorOf`, from its name), a template category's (`templateCategoryColorOf`, by its place), one set where a screen's sections are fixed (Medications, Insights, Stats and Screen Time, where every section on one topic shares a color, Tips, in `TIP_AREAS`, and Automations, in `AUTOMATION_GROUPS`), gold for what is now (Pinned, Up next, today, what is running, the latest reading), gray for a past day, a state or a list of what's over. A day's card is named with `pastDayHeading` (Today, Yesterday, a weekday, then the date beside it). The color is on the strip, the category's emoji tile and the tile a recipe with no photo has, never on the rest of a row, whose own colors (priority, due, done) have to stay the loudest thing in the card. A banner between the header and the list takes its side margin from `useBannerInset`, so its edges line up with the cards. A row's styles have to come from `useColors()` inside the `SectionCardRow`, not from the screen's own, or it is painted in the page's colors in the dark themes; a screen that styles its own rows gets them from `useCardColors()`. Still plain, with rows on the page: Archived, Categories, Tags, Stacks, Backfill, the Calendar's grids, and every detail page, editor and Settings. Screen Time and Automations are settings rows on cards: their sections are `SettingsCard`s, where Settings has `SettingsSection`s.

**A row is painted in `colors.bg` wherever it is.** `CardColors` and `PageColors` hand what is under them a palette where `bg` is the card or the gray page, so a component never asks where it is drawn. What a row raises over everything (a sheet, a menu) goes in `RootColors`, or it comes up in the card's colors.

**A list row** is full width, `colors.bg` behind it (opaque, so it can slide over a swipe panel), `rowTitle` (17pt) over `rowMeta` (14pt), and spacing or a hairline parts it from the next; `TaskItem` is the reference. What says where one group stops and the next starts is the heading: `SectionHeading` in a list (it has a count, a fold, controls at the far end), `sectionHead` over a block on a screen or in an editor, `sheetHead` in a sheet, all in the display face, at 17pt on a card's strip and 20 to 24pt anywhere else. **Never uppercase**: small gray capitals over rounded white rows were the look this replaced (`docs/redesign/README.md` has why). `fieldLabel` is for the name of one field or figure, a step below a heading. The greys are a ladder, `textSecondary` at 7:1 and `textTertiary` at 4.5:1 on the page and a card (`themeContrast.test.ts`); `textTertiary` is right where dimness is the *signal* (a field with no value, a placeholder).

**A raised card (`bgSecondary`) is for one thing that isn't a row**: a figure, a chart, a banner, a group of controls. A run of rows in an editor, Settings or a detail page takes `rowRun`, not a card. A stack is drawn as a row (`TaskGroupHeader`, with `StackIcon` where a task has its checkbox), and its open tasks are set in under it (`TaskGroupBody`).

**The header is quiet, and gold means finished, the chosen tab or the title.** Every screen opens with a color field (`ScreenHeader`, `HeaderTabs`, `DetailHeader`): in Light the same gray as the page behind section cards, and plum with a gold title in Dark and Black, with a gold line under the chosen tab in all three (`headerMark`). It was a whole field of gold in Light, then a darker gray with a 54pt title; both were louder than the sections under them, so don't fill a large area with gold or set a title above 34pt. The one screen that does is the end of a pushup mission (`PushupFinish`): it is the moment of finishing, it is the app icon, and it leaves by itself. Under it, ink is what can be tapped in Light and gold is in the dark themes (`accent*`), and `done` is the gold of a finished thing. Anything drawn on the field takes its colors from `useHeaderColors()`, never the page's. Progress is a row of dots ending in the icon's check (`Beats`), not a bar, wherever each dot is a thing to do.

**A card page has two left edges.** Boxes (a card, a search field, a chip) start at `sectionCard.inset`, and text starts at `sectionCard.textInset`: the title, the facts, the tabs' labels (`useHeaderInset`), what is on a card, and any loose line between cards. On any other page the header and the rows share `spacing.md`. A control in a section's strip is no taller than `sectionCard.headLine`, or that one strip comes out taller than the rest.

**Don't put `flex: 1` on text stacked in a column.** Outside a scroll view it can take no height and vanish, and so can a `flex: 1` column in a row with `alignItems: 'center'`. A style that needs it in a row gets a second style without it for the column.

## Button placement

**A button that acts on the message, card or form above it sits at the right, at least `spacing.smd` below it** (the owner's choice, 25 December 2026): Undo, Try again, Open Settings, Claim, Save. In a column that is `alignSelf: 'flex-end'` on the button (with no `alignSelf` a pill stretches full width with its label at the left); in a row of buttons, `justifyContent: 'flex-end'`. The space counts the parent's `gap`. **An "Add" button stays at the left**, where the next item of its list would start, as do "Show more" and rows of chips or suggestions. Centered empty states and full-width buttons are unchanged.

## Mock a visual change

**Mock a visual change instead of describing it.** There are no component tests and no way to
run the app from here, so a change to spacing, hierarchy, colour or a row treatment otherwise
ships as a paragraph asking the user to imagine it. Don't do that. Build a throwaway HTML mock
in the scratchpad using the real values from `src/theme/index.ts`, screenshot it with the
Chromium that's already in the sandbox, **look at the screenshot yourself**, then send it
alongside the answer:

```bash
/opt/pw-browsers/chromium_headless_shell-*/chrome-linux/headless_shell \
  --no-sandbox --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
  --window-size=1330,620 --screenshot=mock.png mock.html
```

Worth doing properly: before and after side by side, at a real device width (390pt), in both
themes — a redesign that only works in dark is the usual way one of these goes wrong, and
seeing them next to each other is most of the value. Hardcode the hex values in the mock; it's
a throwaway file, not app code, and the tokens are what you're checking.

It is a proxy, not a screenshot of the app: CSS flexbox is not Yoga, RN's text metrics differ,
and nothing about gestures, animation or `SwipeableRow` is being exercised. It proves the layout
numbers and the visual hierarchy and nothing else, so label it that way when you send it.

**Always mock a UI change that isn't trivial, and do it before writing the component code.** The
mock is the proposal: send the screenshot, and build the real change once it looks right (or the
user has redirected it). Non-trivial means any new element, row, sheet or screen, a change to
layout, spacing, hierarchy or colour, an empty or error state, or a restyle of a shared component
that several screens render. Trivial, and exempt, is a copy edit, a one-line spacing or token
swap, an icon swap, or anything with no visible result (logic, refactors, tests, tooling). When
you can't tell which side a change is on, treat it as non-trivial. Don't skip the mock because the
change "looks obvious" in the code: that is when a cramped gap or a dark-theme-only treatment
ships. The PR body says `Mock: <shown and approved>` or `Mock: exempt, <which trivial case>`, so a
skipped mock is a stated decision rather than a quiet one.

## Navigation

`src/navigation/AppNavigator.tsx` uses a bottom tab bar with three tabs the user picks (`tabRoutes`, default Today, Groceries, Projects; Settings › Feature areas › Tab bar) plus More, with the screen's add button at the end of the bar (`AppTabBar`, `useFabDockStore`). **That end is never empty**: a screen with something of its own to add renders a `Fab` or `FabMenu` for it (outside `PageColors`, with `useFabClearance()` in its list's bottom padding), and never puts that add in its header instead; anywhere else the bar draws an Add a task button itself (`BarAddButton`), which opens quick add over the screen you are on (`BarQuickAdd.tsx`). Every screen is a tab route in `TAB_SCREENS`; the ones without a button are hidden and reached via `SideMenuDrawer`, which overlays the full screen and is opened by tapping "More" or by edge-swipe from the left. A chosen tab whose screen is switched off (`kitchenEnabled`, simplified mode) drops out of the bar (`visibleTabRoutes`), mirroring the drawer. Jumping to a tab route from code goes through `navigateToTab` (`noBareTabNavigate.test.ts`).

**What the menu contains is `src/utils/navHubs.ts`, not the drawer component.** Read it for the
current rows: some are single destinations and some are **hubs**, one menu row standing in for
several screens, with a row of tabs (`HubPills`) at the bottom of each member screen's header to move between them
(Groceries & Meals, Organize, History and Health are hubs today). Four things follow from that and
are worth not re-deriving:

- **A hub row names its members in a subtitle, built from the members that survived the gates**
  rather than written out. A row promising Stats while simplified mode has taken Stats away is a
  lie the user finds out about one tap later.
- **The drawer has a find field, and it is not optional decoration.** A hub hides several
  destinations behind one label, and some screens (`NAV_EXTRA_DESTINATIONS`) have no row at all.
  `menuDestinations` builds the index from the same rows the menu draws, so a screen the menu is
  hiding is not findable either: a result opening a feature you switched off is a way back into
  it that the switch didn't intend.
- **Route sets are derived, not listed twice.** `MENU_ROUTES`, `RESTORABLE_SCREENS` and
  `KITCHEN_SCREENS` all come off `NAV_MENU_ROWS`/`NAV_HUBS`. Adding a screen to the menu is one
  edit, plus its line in `TAB_SCREENS`.
- **A hub row drops out when every member is gone** (simplified mode, or `kitchenEnabled` off for
  Groceries & Meals). A member hidden by a feature says so as `screen:` on that feature in
  `simpleMode.ts`, so one gate answers for the menu row, the pill and the cold-launch restore.

Today, Later, Unscheduled and Inbox are **not** separate screens — they're four `viewMode` sub-views of `TodayScreen`, switched by the tabs in its header, and they share one set of screen state (selection mode, expanded row, quick-add, editor). They're disjoint lenses over the same tasks (`isUnscheduledTask()` excludes inbox tasks, `isTaskVisible()` excludes both), each backed by its own store selector. Keep it that way when adding a fifth: a sub-view as its own route has to be handed over as a navigation param, which paints a frame of the *previous* sub-view before the param lands. A segmented control shouldn't navigate.

## Copy in a field

Moved from CLAUDE.md's "User-facing copy", which still holds the rules for every line of copy.

**A placeholder that gives an example starts with "e.g.".** Placeholder text is `textTertiary`,
which is also the hint colour, so a bare example sitting in a field reads as a value already
saved — "margaritas, gideong…", "Low fat, 4%, crunchy…" and "Pepper, Cheese…" all did, and #1613
was someone looking at a form they thought they'd already filled in. A trailing "…" doesn't fix
it; the two characters at the *front* do, because that's where the eye lands. A placeholder that
merely names the field ("Recipe name", "Add an ingredient", "Search recipes") needs nothing —
it can't be mistaken for a value because it isn't one.

**And say what a field means where the field is, not in terms of the data model.** "Alternative
for" over a text box holding a *grouping key* was unanswerable without knowing that the first
option of a pair has to be filed as an alternative for itself. If a label only makes sense once
you've read the type, it's the wrong label — name the state the user is choosing between
("Always needed" / "One of a choice") and let the control carry the mechanism.

**A line that explains a control uses `HelpText`, not `Text`.** Settings › Hide help text is meant to
remove every static explanation under a field, and a hint rendered with a plain `Text` ignores it.
`HelpText` (`src/components/HelpText.tsx`) renders nothing while the setting is on, so use it for
the one-liner under a field, option or section ("Used only to calculate the figure below"). It is
not for text that is the content: a count, a preview, a warning, an error, an empty state, or a
consequence the person has to see before confirming. `SettingsRow`, `EditorRow` and
`CollapsibleField` already check the setting themselves, so their `hint` props need nothing extra.
No test enforces this (whether a line is help text is a judgment call), so check it on sight when
adding a hint.

**A field that saves on blur shows what was saved, not what was typed.** A draft kept in local state
and committed on `onBlur`/`onEndEditing` has to be set from the store afterwards, because the store
trims, collapses spaces, drops repeats and clamps (`setOnCallWords`, `clampCookedWeight`). Left alone,
the field keeps showing "On call,  on call" or "999999" after "On call" or 50000 was stored, and it
never feels set. Read the value back from the store (or the same clean function it calls) and write it
into the draft. Leave it alone only where the text is not the stored value (a scale reading with
cookware picked), and clear it where the field is write-only (a token).

**A refusal the store can make is said under the field while it is typed, never as an alert after
Save.** Show it with `FieldError` (`src/components/FieldError.tsx`), turn Done or Save off while it
holds, and get the check from the same function the store refuses on (`src/utils/nameTaken.ts`,
`groupNameTaken` in `appGroups.ts`, `shopNameTaken` in `groceryItemWrite.ts`), never a lookalike
`toLowerCase()` compare: that is how a sheet comes to flag a name the store accepts, or let one
through that it refuses. A name that has to be asked for from a native `Alert.prompt` has nowhere to
put the message, so ask for it with `NameSheet` instead. Where the way out is a button far from the
field, an alert is still right for that button.
