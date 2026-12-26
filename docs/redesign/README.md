# Redesign directions

In December 2026 the app's look was swept end to end and three directions were drawn: **A, The beat**,
**B, Color by area** and **C, Quiet**. A was picked and is what the app was rebuilt to. B and C are
kept here because the owner likes both and may want one later, whole or in part.

Each board is a 390 x 844 phone screen over demo mode's content: `<letter>-<screen>.html` opens in any
browser (it loads its typeface from Google Fonts) and `.png` is what it looks like. The HTML is the source
of the exact values: every color, size and radius is inline. They are mocks, so nothing in them is app code.

| | Today | Today, dark | Project | Food log | Edit task |
|---|---|---|---|---|---|
| A | [html](a-today.html) [png](a-today.png) | [html](a-today-dark.html) [png](a-today-dark.png) | [html](a-project.html) [png](a-project.png) | [html](a-food-log.html) [png](a-food-log.png) | [html](a-edit-task.html) [png](a-edit-task.png) |
| B | [html](b-today.html) [png](b-today.png) | [html](b-today-dark.html) [png](b-today-dark.png) | [html](b-project.html) [png](b-project.png) | [html](b-food-log.html) [png](b-food-log.png) | [html](b-edit-task.html) [png](b-edit-task.png) |
| C | [html](c-today.html) [png](c-today.png) | [html](c-today-dark.html) [png](c-today-dark.png) | [html](c-project.html) [png](c-project.png) | [html](c-food-log.html) [png](c-food-log.png) | [html](c-edit-task.html) [png](c-edit-task.png) |

## What the sweep found wrong with the old look

All three directions answer the same five problems, so a later one should too.

- Every earlier restyle changed only the color. The structure (gray page, white rounded rows, uppercase
  gray labels) stayed the iOS default.
- The app icon (marigold, two dots and a check) and the app (violet, no marigold) looked like two products.
- Violet meant too much: selected, tappable, progress, links and decoration, about 13 times on one screen.
- Almost all text sat between 11 and 15pt, so nothing on a screen was clearly the first thing to read.
- Rows were busy. Each was its own box, and carried a pin, a note marker, a chevron and a chip whether or
  not they said anything.

## A. The beat (picked)

The app icon, used as the design. The header is a marigold field with a big Bricolage title, the views are
folder tabs cut out of it, and progress is the icon's own dots running up to its check. Lists sit straight
on a white page with no cards. Ink is the button color, and gold means done.

| | Light | Dark |
|---|---|---|
| Page | `#FFFFFF` | `#141018` |
| Header | `#FFB020` | `#241E2B`, title in `#FFB020` |
| Text on the header | `#17131C`, second line `#4A3300` | `#F7F3EE`, second line `#C3BBC9` |
| Text | `#17131C`, second `#5F5968` | `#F7F3EE`, second `#ADA5B4` |
| Hairline | `#E8E5EA` | `#2F2936` |
| Raised surface | `#F6F4F7` | `#221C29` |
| Done | `#FFB020` with an ink outline | `#FFB020` |
| Empty checkbox | `#8A8496` | `#85798F` |
| Overdue | `#C70A00` | `#FF8276` |
| Button | ink, white label, gold plus | gold, ink label |

Type: Bricolage Grotesque 800 for the title (54, 46 or 44) and section heads (24), the system face for
everything else (rows 17 at medium, second lines 14).

What it costs: the header is tall and always the loudest thing on screen, and rows with no card have to be
told apart by spacing alone.

## B. Color by area

Each part of life has a hue, and the hue is the interface. On Today every section is one rounded panel in
its area's tint with white checkboxes; an area's own page (a project, the food log) is that tint edge to
edge with white panels on it. The task editor is a two-column grid of tiles in the category's hue, so
everything set on a task is visible at once.

| Hue | Text | Panel | Marks | Panel, dark | Text, dark |
|---|---|---|---|---|---|
| Gold | `#6A4300` | `#FFEBC4` | `#A66A00` | `#4D3505` | `#FFD07A` |
| Teal | `#07504B` | `#CDEFEA` | `#0C7F77` | `#0A433E` | `#8FE3DA` |
| Blue | `#1B3C90` | `#DBE5FF` | `#3564D8` | `#1D3270` | `#B6CAFF` |
| Coral | `#85290F` | `#FFE0D5` | `#C9481F` | `#632611` | `#FFC1AA` |
| Green | `#1F5216` | `#DCF2D1` | `#36821F` | `#1E4712` | `#B2E59C` |
| Rose | `#861B4B` | `#FFDCE9` | `#C5316D` | `#42142A` | `#FFB4D0` |

Page `#FFFFFF`, text `#1D1B22` and `#57525F`. Dark page `#121116`, text `#F5F3F8` and `#B1ABBA`. Overdue
`#B3001B` and `#FFA195`. Done stays gold in every hue. The add button is ink (paper in dark).

Type: Nunito only, 500 to 900. Titles 38 at 900, section heads 21 at 900, rows 17 at 700, second lines 14.
Panels have a 26 radius, 16 inside and 10 between; checkboxes are 28 with an 11 radius.

What it costs: it needs a color for every category, project and area, chosen or assigned, and someone with
30 categories has more areas than there are hues that read apart. A long Today becomes a stripe of colors,
and the priority, tag and time-of-day colors would have to give way.

## C. Quiet

The closest to what the app was, with the noise taken out. Violet stays, but only on what can be tapped, and
gold is only for progress. Each section is one white list with inset hairlines rather than a box per row,
section heads are sentence case, the views are the iOS segmented control, and the header keeps two icons.

| | Light | Dark |
|---|---|---|
| Page | `#F3F2F5` | `#16121F` |
| List | `#FFFFFF` | `#211B2F` |
| Segmented track, chosen | `#E4E2E8`, `#FFFFFF` | `#2A2338`, `#4A4160` |
| Text | `#17131C`, second `#615B6A` | `#F6F3F8`, second `#ACA4BA` |
| Hairline | `#DEDBE2` | `#372F49` |
| Violet, fill and text | `#6A3FDB`, `#6032D0` | `#9B7BFF`, `#B9A0FF` |
| Empty checkbox | `#8A8496` | `#786798` |
| Progress and done | `#C98500` | `#FFB020` |
| Overdue | `#C70A00` | `#FF8A80` |
| Tab bar | `#FAF9FB` | `#1B1626` |

Type: the system face only. Titles 33 bold, section heads 18 bold, rows 17 regular, second lines 14 or 15.
Lists have a 14 radius and 48pt rows (60 with a second line); checkboxes are 24 with an 8 radius.

What it costs: the least work and the least risk, and also the least character. It would pass for a very
good Apple app rather than for this one.

## What changed after living with A

A's lists had no cards, and that cost what it said it would: on a long day the headings and the tasks looked
alike, and there was nothing to find your place by. Three fixes were mocked over the real Today (heavier
headings, colored headings on cards, and a colored bar down each section) and colored headings were picked,
in December 2026. It is B's idea at a smaller dose: each section is a white card whose top strip is in its
category's color, on a page a shade darker, and the rows stay white. The type and the layouts are
still A's. Seven colors repeat over however many categories there are, so the color narrows down where to
look and the emoji and the name settle it. Today went first and every hub screen with
sections has it now; the rules are in `.claude/rules/ui-design.md`.

The header went next. With color in the sections, a whole field of gold above them competed with all of it,
so in Light it is now gray (`#DDD7E3`) with a gold line under the title. A paler gold, the dark themes' plum
header and a shorter gold one were mocked beside it. The dark themes kept theirs.

The icons came after the header. The Ionicons outlines were thinner and finer than everything around them, so the
places you navigate by (tabs, menu, headers, the add button, widget tiles) got a set drawn from the app icon:
the same thick round line and the same dots. A two-tone set and a plain solid one were mocked beside it. A
category can use one in place of its emoji, in its heading's own color; nobody's emoji changed. Widget tiles
took their area's section color at the same time. The small icons inside rows and editors are still Ionicons.

Then the header again, because it still belonged to the first version while the lists had moved on. A 54pt title
over a gray block with a gold line was the loudest thing on a screen whose sections now had headings and colors
of their own, and it sat on a different left edge from the cards. The title is 34pt and starts where the text on a
card does, Light's field is the page's own gray, and the gold line is under the chosen tab in place of the folder
shape. The sections' strips went from 43pt tall to 34, since on a day of small sections they were as much of the
screen as the tasks. The header alone, with the strips left as they were, was mocked beside it.

## Switching later

A's colors are in `src/theme/index.ts` and its shapes are in the shared components (`ScreenHeader`,
`HubPills`, the tab bar, the task row), so another direction starts in the same places.

- **C from A** is the smaller move: the colors above, the header's tabs swapped for a
  segmented control, and a list surface drawn behind each section.
- **B from A** has the thing it needed first, a hue for every category and project (`src/utils/sectionColor.ts`).
  The panels and tinted pages follow from it.
- Pieces can cross over. B's meal tiles and its tile-grid editor, and C's two-icon header, work in A's
  colors.
