# The calendar screen and projected occurrences

The calendar screen, and the walk that draws an occurrence which has no database row
(`calendarMonth.ts`, which `WhenPicker`, Look ahead and the snooze engine read).

Moved out of `CLAUDE.md` so it is read when it applies rather than on every
task. The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

---

## The calendar is a view of the calendar

The screen shows the person's calendar events first, and a task only when it has a clock time.
It used to list every task due, with a deadline or returning on the day, plus projected repeats and
completions, which made it read as one more task list. What it does now:

- **A day's list is an agenda** (`calendarAgenda.ts`, drawn by `CalendarAgenda`): its events and
  the tasks something places in the day (a time window, a reminder, a time block), one list in
  start order, with free stretches of an hour or more said between lines and a now line on today.
  "Has a time" is exactly what the Day view's clock places by, because the agenda is
  `buildDayTimeline` laid out as a list rather than a second reading of the day.
- **Every other task is one line, never rows** ("3 tasks without a time"), leading to the list that
  owns them: Today for today or a day gone by (an overdue task lives there), Later scrolled to the
  day for one still to come (`showTodayViewMode('later', dayKey)`, `laterTaskForDay`). Don't put
  task rows back on the day: the task lists already show them, and that duplication is what this
  replaced.
- **A timed task's box ticks, unticks or asks its question**, and anything else a row's box can
  mean (a target's unit, a slip, a meal pick) goes to the task's row on Today
  (`resetToLocateTask`) rather than restating `completionTapFor`'s whole switch here. Tapping the
  line (or a task block on a timeline) opens a peek card (`TaskPeekSheet`), whose Edit button opens the editor.
- **A cell's marks are its events**, a dot per event in its calendar's color, up to three
  (`dayEventColors`). A calendar's color is the one the person picked in Settings, Calendar colors
  (`calendarColors`, applied by `applyCalendarColors` where the calendar store takes a read), else the
  device's. It replaced the task-load shade and the deadline dot: those measured tasks,
  and the grid is now read for which days have things on them. `WhenPicker` keeps the shade, since
  picking a day for a task is exactly when task load is the question.
- **The month grid collapses to the selected week** (the chevron handle under it), so the day's
  list can have the screen. Month view only, session-only like `viewMode`. Collapsed, the arrows page
  by week (`stepDay(±7)`, which carries the month along). The toggle is a small pill that says what it
  shows next (Week, Month), not a bare chevron. There is no legend explaining the dots: it cost a row
  of the grid's space to say what the cells already show. The buckets are still built over the whole
  month, so nothing about the reads changes.
- **A sideways swipe turns the page, the same as the header's arrows** (`usePagePager`, `tapPeriod`),
  and the pages beside the current one move in with the finger, as in Google Calendar: on the grid it
  turns the month (the week, collapsed); on the Day, 3 Day and Week views it moves a day, three days or a
  week, header and hours together; on the month's day list under the grid it moves the selected day.
  Schedule doesn't page. The neighbors **stay mounted** a beat after a view opens (`ARM_DELAY_MS`), so a
  swipe never mounts them mid-drag (that stalled the JS thread as the finger moved, and a neighbor that
  had just mounted had not measured yet, which showed as a blank or half-laid-out page sliding in), and
  are never touchable. Pages sit on one strip and never move on it: page `n` is drawn
  at `n` widths and the strip's offset goes to `-n` widths, so a turn is the slide, then the screen's
  period and the pager's `page` changing in one commit. **The offset is never reset to zero**: resetting
  it raced the commit that swapped the page in and showed one frame of the wrong page (the header
  flashing or going missing). An arrow tapped while a page is still sliding waits its turn
  (`queueTurn`, up to three), rather than changing the page under the slide; a jump (Today, a tapped day)
  drops what is waiting and stops the slide. What a release does is `pageTurnFor`
  (`src/utils/pagePager.ts`). The pager claims a drag only once it is
  clearly sideways, in the bubble phase, so the timelines' long-press drags (which claim in the
  capture phase) and the vertical scroll keep theirs, and it is off while a timeline drag is live.
- **Nothing on a page changes as it arrives.** Each of these was a jump or a pop-in on a turn, and a
  change to what a page draws has to keep all of them:
  - **A neighbor is the page it becomes**: the same component (`CalendarDayPage`, `CalendarAgendaPage`,
    `CalendarMonthGrid`, `MultiDayHeader`, `MultiDayTimeline`), keyed by its place on the strip, given the
    same props but for its refresh control. Neighbors once took simpler props (no event colors, no note
    on an empty day), and those arrived a frame after the page did.
  - **A page's data is cached by the page** (`usePageCache`) **and its handlers are stable**, taking the day
    they are about, so a turn redraws nothing but the one page that comes in at the far side. A new inline
    handler or a fresh array on one of these memoized pages undoes that without a type error.
  - **What sits above or beside a page is the same size on every page**, but for the 3 Day and Week
    header, which has only the rows its days need (`headerRowCount`; the owner's choice, 28 December 2026,
    over a fixed height that left empty rows). A turn that changes the count goes through `animateLayout`, so
    the hours slide. A taller neighbor's last row is clipped until the swipe lands, since the page showing
    gives the track its height. Unfolding lasts through paging (`allDaySlots` is the screen's). The month's grid is
    as tall with a trip as without (`fitGridRows` takes the band out of the rows' spare height). The title
    keeps room for the longest one its view has (`PeriodNav`'s `widest`), so the arrows hold still.
  - **Nothing is measured on arrival.** How many lines a short event's title takes is measured
    off screen a page ahead (`MultiDayTitles`, `DayTitles`, kept in `titleLines.ts`), and a column's width starts
    as the last one measured.
  - **Each page scrolls by itself** (`usePageScrolls`), so a short list never moves the page being left.
    The Day view's neighbors are lined up to the same time of day as a turn starts (`alignedOffset`); 3 Day
    and Week share one scroll view, since their hours are the same height.
  - The tasks are bucketed two pages past the days shown (`PAGE_MARGIN_DAYS`, a month for the month grid),
    for the neighbors and the titles measured past them.
- **Month has a pager inside a pager.** The month's slides the grid and the day's list together; the day's
  slides only the list, and refuses (`canTurn`) a day that is off the grid's page, which the month's then
  takes, so the grid never changes without sliding. Where a turn lands is `monthPageAt`
  (`calendarPages.ts`), for the page drawn beside this one and the turn itself. **The outer pager refuses
  while the inner one is `busy`**: React Native goes on offering a drag to the views above the one that has
  it, so an outer pager that says yes takes a day swipe away and turns the month.
- **The events read reaches six weeks past the days shown, each side** (`GRID_READ_MARGIN_DAYS`). The
  read is async and the store keeps the old window until the new one lands, so a swipe to the
  next or previous page lands on days that are already read instead of unknown (blank). Task
  buckets and meals are synchronous and need no margin.
- **Hidden events are left off the grid and the agenda** (`useHiddenEventsStore`), as on Today,
  but stay in the event sheet a tap opens, which is where they are unhidden.
- **There is no bulk selection, no task drag onto a day, and no projected repeats** on this screen
  any more. The first two needed task rows; the third drew tasks that have no time to place them by.
- **Its own route, not a fifth Today lens** — see the Navigation note in `CLAUDE.md`. And paging months carries
  the selection with it: an agenda naming a day outside the grid would be about a day the
  buckets don't reach.
- **Five views: Day, 3 Day, Week, Month and Schedule.** Schedule is the two weeks from today as
  one list (`scheduleBlocks` folds each run of empty days into one line; today is always its own
  section). Each day is a section card, so Schedule alone is on `colors.page` (`useCardPage`). All five read the same buckets and events, built over `rangeDays`: the month's grid,
  two days past it (so 3 Day starting on the grid's last cell has its other columns), and in
  Schedule the two weeks from today. Switching to Schedule moves the month to today's, which keeps
  that range short. Week was once dropped for Schedule and came back as a time grid, which shows
  something no other view does (the whole week's busy stretches at once) rather than a second list.
- **The Day, 3 Day and Week axes always span the whole logical day** (`buildDayTimeline`: `firstMinute` 0, `lastMinute` `MINUTES_IN_DAY`), so any slot can be tapped for a quick add. A shorter default span once hid everything before 8 AM. Where the page opens is a scroll, `openingMinute` through `useTimelineOpenScroll`: an hour before now on today, else half an hour before the earliest entry, else 8 AM on the clock.
- **3 Day** (`MultiDayTimeline`, with its header `MultiDayHeader` drawn above the scroll so it stays in view) is `buildDayTimeline` for each day on one shared axis; a
  column's header opens that day in the Day view. Its columns are a third of the width, so it
  spends the width on titles: 4pt side margins, a one-line hour gutter, and overlaps that
  **cascade** (`cascadeEntries`: a later start sits on top, offset 22pt, at an opaque fill) where
  Day splits them into lanes, because a half-width lane left about 40pt of text. A stack only
  works while every covered title keeps a readable line, so a covered title whose top a later
  start lands on moves down to the first uncovered stretch (`titleFrom`, under the covering entry),
  and a run of overlaps splits into lanes after all only when an entry has no uncovered 20 minutes
  anywhere in it, or when it is five deep.
  Lanes are sized per cluster, not per run (`assignLanes`): an entry is one share of the most
  entries running at once during its own span, so a pair of short events stay halves even when a
  longer event in the same chain of overlaps has four beside it.
  An all-day event on several days is one bar across them (`layoutAllDay`). The header is
  folded to at most two all-day rows; with more than fit, the second says how many each day has left, "+N more" (`+N` seven
  across), which unfolds them all, and a chevron in the hour gutter folds them again (the bars
  stay lined up with their days, which a toggle at the row's end would not allow). One total in
  the gutter didn't say which day, so it was easy to miss. Changing views folds it again; paging
  doesn't. All-day events live only in the
  header, as Google Calendar does: the days' columns used to carry a line down their left edge for
  one, which read as a long timed event's rail and was taken out.
- **Week** is `MultiDayTimeline` with seven columns (`narrow`), the week holding the selected day from
  `weekStartsOn` (so its days are always inside the grid's range), paged a week at a time. Overlaps
  cascade as in 3 Day but with an 8pt step (`NARROW_CASCADE_STEP`), since a column is about 50pt and
  22pt would leave a covered block 28pt of title. A run that `cascadeEntries` marks `split` (an entry with no
  uncovered 20 minutes, or deeper than three) falls back to side-by-side lanes, so every event
  stays on screen and tappable, with no hidden "+N" count. Blocks carry no times or location (the grid is the time), the weekday
  sits over the date, and the task counts sit under the dates as bare numbers, above the all-day bars.
  Every point of width goes to titles (the owner's choice, 31 December 2026): a 24pt gutter with hours as "1p",
  no edge inset, a point between blocks, and titles in medium cut at the edge with no "…".
- **A short event's title runs on into an outlined tail, in Day, 3 Day and Week** (`EventTail`,
  `tailLimitMinutes` and `tailHeightFor` in `eventTail.ts`). A block under about 36pt shows one line of
  title, so most of a half-hour event's title was an ellipsis. When the title wraps to more lines (read off
  screen by `TitleLineMeasurer`, since React Native can't say without drawing it) and nothing else shares the
  event's column, the rest of the title continues below the block, up to three lines, inside an unfilled
  outline with a right and a bottom edge (the owner's choice, 31 December 2026, over diagonal stripes and a
  fainter outline). The block squares its bottom right corner so the right edge runs straight down from it.
  The tail is not part of the event: it takes no time, a tap on it opens the event, and it stops
  at the next entry's start, so it never overlaps one. It ends just under the last whole line that fits
  there, and is left off when no further line does, so there is never an outline with no title in it. Any
  overlap, a task, a rail, an instant, a merged event or a block being dragged gets none.
  Day's short block is under about 35pt and it keeps its lane's inset, so it is the same rule.
  The title needs a height of its own for that: laid out with none inside the block, Yoga measures it at most as tall as the block's inside and iOS cuts it to the lines that fit, so the tail drew but stayed empty.
- **A long entry is a rail, in Day and 3 Day** (`TimelineEntry.rail`, `assignRails`): one of four
  hours or more (`RAIL_MIN_MINUTES`; an on-call shift, a workday) is a one-line header at its start and
  a thin line down the column's left edge, and only the header takes part in the lane packing. Drawn as
  a block, a shift running all day made the whole day one overlapping run, so every other event was
  split into a third of the column. Blocks beside a rail sit in past its line (`inset`, placed in points
  by `laneBox`, since a lane's percentage can't take a fixed inset off first). Rails that start together
  stack their headers rather than share a line (`labelMinutes`). A header sits on its own line (its
  inset is its slot, and it wins ties for the first lane), with a left edge as wide as the line, a square
  foot and the line starting right under it, so the two read as one stroke. A rail's header has no
  grip. It is a line tall at the least and grows to the lines its title needs, as far as the next entry that starts in the column (`railHeaderRoomMinutes`), so it never lands on another event. The line starts a one-line header's height down and a taller header is drawn over it, so nothing waits for the header to be measured. In 3 Day and Week the header never takes the stacking step right (`stackShift`) that an overlapped block does, because its line stays at the column's edge and the two would come apart.
- **The header is the period**: the title slot holds the range with its arrows (`PeriodNav`'s
  `inline`, a step under title size so the rest fits), the five views are one menu beside it (`CalendarViewMenu`,
  the owner's choice, 31 December 2026, over tabs under the header), Go to today is the one other icon (Sync, Search
  and Calendar settings are behind the "…"), and adding is the add button
  (a new event on the selected day, with no menu; a task in demo mode, which can't write events), all so the hour grid starts as high as it can.
- **The add button can be dragged onto the Day, 3 Day and Week grids** (`useCalendarFabDrag`,
  `useTimelineFabAim`, `aimAtGrid` in `calendarFabAim.ts`): the way to add on a slot an event covers, where a tap opens
  the event. The grid reads the slot `FAB_AIM_OFFSET` above the finger, since the button hides the
  spot under it, and draws it as the tap menu's placeholder plus a tint down the column. The aim
  lives in the timeline's own state (`useTimelineFabAim`, shared by `DayTimeline` and
  `MultiDayTimeline`; a move re-renders the grid, not the screen). The list
  autoscrolls from its end bands, and the grid's measured top is shifted by the scroll since the
  drag began (`axisTopAfterScroll`). A drop opens the same menu as a tap on an empty slot.
- **Dragging works in Day and 3 Day** (`DayTimeline`, `MultiDayTimeline`): a long-press on empty time then a drag down
  makes an event that long (the quick-add card opens with the span), a long-press on an event
  moves it, and its foot's grip stretches it. The arithmetic is `draggedRange` (quarter-hour
  snaps, never shorter than one, kept inside the day). Only an event wholly on the day can be
  lifted: a block the day clipped is part of an event. The responder is a descendant of the
  screen's scroll view, so the drag switches that scroll off for its length (`onDragStateChange`),
  the SortableList rule. A move goes through `moveEvent` in `useEventPeopleStore`, which carries
  the people linked to the event over to its new start (the link is keyed by occurrence) and
  writes one occurrence of a repeating event, never the series (`rescheduleEventDirect`, through
  `rewriteEvent`). The moved block is drawn at its new time until the next read brings it back
  there (`pendingMove`, matched on the occurrence's start as well as its id, since a repeating
  event's occurrences share one). In 3 Day a moved block also tracks sideways and lands on the
  column it is dropped over, at the same clock position (`draggedColumn`, whole columns, past
  halfway); making and stretching stay on their own day.
- **Tapping an event opens a peek card first** (`EventPeekSheet`): a card in the middle of the screen
  (`CardSheet`) with the time, calendar, location, who it is with, the reminder, and the open tasks planned
  around it, plus Directions and Join call. It only reads, so closing it confirms nothing. Its
  Details button opens the event sheet on that event
  (`TodayEventsSheet`'s `focus`): the sheet narrows to it with its details open, says how soon it
  starts, and offers Join when its URL or notes hold a call link (`videoCallLink`, read on the
  tap since notes are never kept). Edit, reminder, hide and plan-from-template live only there.
  In 3 Day the tap leaves the selected day alone (`eventDayKey`), since the first column is the selected day
  and the columns would move under the card.

- **Search is a panel over the screen** (`CalendarSearchPanel`, rules in `calendarSearch.ts`): Search events in the header's "…", absent when nothing is being read. It reads events itself with `fetchEvents`, a year each way (`CALENDAR_SEARCH_DAYS`), when it opens and drops them when it closes, so the store's windows stay as they are. It matches every typed word against title and location (notes are never kept), skips hidden events, and groups by start day under Upcoming, Past or All. A result moves the month to its day and opens the peek card.

## Projected occurrences

`calendarMonth.ts` reads a month of `dueDate` / `deadline` / `deferUntil` and owns the rules for
walking a repeat forward. The calendar screen uses its buckets only to find each day's real rows.
No schema change and no new column: it's a read over dates that already exist.

- **A dot may be projected; a row may not.** A recurring task's future occurrences aren't in the
  database — completing one spawns the next — so drawing the schedule means rendering something
  that doesn't exist. That's the thing the Series note in `CLAUDE.md` rejected for Later, and it's rejected
  there for a reason that doesn't apply here: a ghost in a *task list* needs a non-completable,
  non-selectable row type threaded through `TaskItem`/`TodayScreen`/`useTaskSelection`, whereas
  nothing on a day cell was ever tappable. So the boundary is drawn at the row: `dayDetail` returns
  real `Task`s and `{taskId, title}` captions for the projections. Deliberately not `Task` — hand a
  caption a Task and it ends up rendered as one.
- **Four things are never projected**, each of them a schedule the app doesn't actually promise:
  a **completed row** (recurrence leaves a tombstone per completion *and* spawns the successor, so
  walking tombstones draws every future occurrence once per completion the task has ever had —
  the same unbounded growth `groupRoster` exists to collapse); **`recurrenceFromCompletion`**
  (anchored to a completion that hasn't happened, so `getNextDueDate` answers from *today* and a
  walk would lay a fictional track from now to the edge of the grid); a **live chain** (completing
  advances `chainIndex` and spawns the next step *undated* — the recurrence only advances at chain
  end, so `getNextDueDate` isn't its next date at all); and an **archived row**. `canProject` is
  the one place that list lives.
- **Nor is a day before today, on a grid a person reads** (`projectFrom`, which `WhenPicker` passes as
  the logical today). An overdue recurring task is walked from its stored
  date, so its walk crosses days already gone, and no path will ever put a row there: a completion
  lands after today and a skip on today. The real overdue row still shows on its own day. Windows
  that start today (Look ahead, the weekend read) don't need it.
- **The walk decrements `recurrenceCount` itself.** It's "occurrences remaining, including this
  one" and `completeTask` takes one off per spawn — walking without it projects a repeat-3-times
  task all the way to the edge of the grid, because `getNextDueDate` reads the count off the row
  it's handed and that row never runs down. `recurrenceEndDate` needs no such care; it already
  returns null.
- **A relative deadline is projected with its occurrence** (`deadlineOffsetDays`,
  `deadlineMonthDay`), reusing `getDeadlineFromOffset`/`getDeadlineFromMonthDay` rather than
  restating the arithmetic — the sign is the whole meaning of that field. A *fixed* `deadline`
  doesn't carry forward, so it has nothing to project.
- **Placement, not visibility.** A task shows on its day whether or not it's actionable there —
  vacation-paused, blocked, behind a time segment. The grid answers "what date is this on";
  `isTaskVisible` is Today's question. (Pinning is the opposite call: `pinnedTasks()` ignores the
  clock gates, except that a pin-each-occurrence pin counts only while its task is visible, and it
  drops blocked, vacation-paused and paused-project tasks.) `windowStart`/`windowEnd`
  are correspondingly *not* a fourth signal: they're clock times within a day, with no cell to
  land in.
- **The reset time deliberately doesn't reach the bucketing.** `getTaskDayStart` only moves the
  clock time inside the date it was handed and never rolls it to another day, so
  `dayKeyOf(getTaskDayStart(d, r))` is `dayKeyOf(d)` for every `r`. Threading `dayResetTime`
  through the buckets would read like it did something. Projection takes it because
  `getNextDueDate` does.
- **A projected step carries the holiday anchor the real successor would.** `stepOccurrence` asks
  `getNextOccurrence`, and when a holiday moved the occurrence (`Task.recurrenceHolidays`) it
  puts the rule's own day on the cursor as `recurrenceAnchorDate`. Cleared instead, as every
  other step clears it, the projection would step from the moved day and drift a day per holiday,
  so the grid would disagree with the rows the app actually writes.
- **A shade, in `WhenPicker`.** The tint behind a day's date steps up with how much is on it
  (`shadeFor` in `dayLoad.ts`: something, busy, full, the last two at `weightFor`'s thresholds).
  It replaced a dot per mark kind in three states, up to fourteen symbols with no legend, which read
  as noise. Don't add a second mark back to a cell without a reason that outweighs that.

## What else the grid shows about a day

`calendarExtras.ts` buckets the things the app already knows about a date that aren't a task's own
date: a project's away span (drawn as a named band under each row of the grid), planned meals (listed under
the day, not marked on the cell, and read through `entriesInRangeLive`, never the meal store's loaded window, which is only the week
Meal Plan last opened), birthdays and project deadlines.

- **Kept out of the task buckets.** A bucket's marks are read as work by `dayLoad` and the
  outstanding counts. None of these is work landing on the day, so they live in their own map and
  touch none of those.
- **The trip band asks `isAwayDay`**, the same as the away dashes `WhenPicker` draws, so the return
  day is never covered and a trip with no return date covers its departure only. Being away doesn't
  shade a cell; the band says it.

## Where a day's events come from

- **One lookup for a day's events, `eventsForDay`,** used by every view. The store's fortnight
  read answers first, then the grid read (`refreshGrid`, every event over `rangeDays`,
  taken on focus, on paging and whenever the fortnight read changes), then the trip read 90 days
  out, which holds multi-day events only. A day none of them covers is "not read", never "nothing
  scheduled", and the agenda says which.
- **The grid read is its own read**, like the trip and past reads: only this screen draws a far
  day's meetings, so it reads them while it is shown rather than widening the read every
  foreground pays for.
- **An empty stretch of a timeline is tappable**, in the Day view and in each 3 Day column
  (`slotMinutesAt` snaps it down to the quarter hour): a task at that time is seeded with
  `windowStart` on the column's day, the field that places a task on the axis, and an event with
  an hour-long span. Blocks sit above the tap layer and keep their own taps.

## One event on several calendars

- **The Day and 3 Day timelines draw one block for an event several calendars carry**
  (`mergeCalendarEvents.ts`, called from `buildDayTimeline`, switched by the `mergeDuplicateEvents`
  setting). Without it each copy takes a lane, and a dinner added to three calendars is three slivers.
- **The match is loose on purpose:** different calendars, starts within 10 minutes, overlapping, and
  one title inside the other as whole words ("Reservation at X", "Dinner at X" and "X" are one
  event). Links are closed over every pair, so the order events arrive in never changes the groups.
  A calendar appears once per group: two events on the same calendar are never merged.
- **The longest copy stands for the group** (its title, its hours, what a tap opens) and the block
  says "N calendars", or "×N" when it is too short for that (`MergedCalendarsBadge`). A merged block
  can't be dragged, since the other copies would stay where they were.
- **The agenda lists merge too** (`buildDayAgenda` takes the same flag; the line's meta reads "3 calendars"),
  and the peek sheet lists the other calendars under "Also on" (`otherCopiesOf`, so it asks the same
  function the block was drawn from). The widget and the month grid's dots keep one entry per copy.
- **Display only:** nothing on any calendar changes.
