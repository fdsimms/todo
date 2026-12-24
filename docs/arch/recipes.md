# Recipes: composition, sections, quantities, scaling, cooking

How a recipe is built out of other recipes, how its ingredient lines are read
and transformed, and how it is cooked. `docs/arch/groceries.md` owns the
catalog these lines resolve against.

Moved out of `CLAUDE.md` so it is read when it applies rather than on every
task. The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

---

## Shared-in pages (`sharedRecipeLinks.ts`) — the iOS share sheet

"dundundun" in another app's share sheet (NYT Cooking, Safari, a food blog) is an iOS **share
extension**, `targets/todo-share/`, built as a second native target — read
`docs/native-targets.md` before touching it or its config plugin.

The round trip is: the extension captures a web address and appends it to a JSON array in the
App Group container, the app drains that on launch and on foreground
(`useSharedRecipeLinks` → `drainSharedLinks` on the widget bridge), and the queue lands in
`useSharedLinkStore`, which puts a `SharedLinkBanner` at the top of Recipes. Tapping Import
opens the ordinary `RecipeCreateSheet` on its link tab with the address already in the field.

- **The extension captures the address and nothing else.** It's a separate process with a hard
  memory cap, no access to the app's SQLite file and no way to reach the API key in the app's
  keychain, so fetching, extracting and writing a recipe row are all things only the app can
  do. It also can't open the app: `NSExtensionContext.open(_:)` isn't available to this
  extension point, which is why the hand-off is a queue rather than a launch.
- **A shared page waits for a tap; it does not import itself.** The import is a page fetch plus,
  with a key, an Anthropic call billed to it, and spending that unasked — for something
  shared in a supermarket aisle three days ago, possibly several at once — is a decision nobody
  made. It also means a failure is reported in the sheet that caused it rather than after the
  fact.
- **The queue is persisted to the `settings` table the moment it's drained.** `drainSharedLinks`
  *deletes* the file it reads, which is the only way a page shared once doesn't queue again on
  every launch — so the store is the sole remaining copy from that instant, and a force-quit
  before the user gets round to the banner would otherwise lose a recipe they explicitly saved.
  That also makes it the one store holding state in memory *and* writing through to `settings`,
  so `useDemoStore` has to `reload()` it on the way in and out; every other store gets that from
  its own `initialize()`.
- **What gets dismissed is the source the recipe ended up with**, not the link the sheet opened
  with (`onCreated(recipeId, sourceUrl)`). The tabs stay live, so someone who opened the banner
  and then pasted a different recipe hasn't dealt with the shared page, and it stays queued.
- **One banner at a time, oldest first.** Addresses are canonicalised through
  `normalizeRecipeUrl` on the way in, so the queue holds exactly what the import would accept
  and a re-share collapses onto the entry already there rather than jumping the line.
- **The banner follows the add button's link import**, so it offers Import only when an import
  can actually run: with a key through `useAiRoute('recipeExtraction')`, and without one while
  Recipe import's own switch is on. Gated on the bare key, a key holder who had turned the feature
  off was offered a sheet that could only say so, and switched off it still goes, since that user
  asked for no recipe import. The queue persists either way, so a page shared while it's off
  turns up importable once it's back on.
- **Without a key it offers Import all the same** (#2930). It used to swap Import for "Add API
  key", back when every link import needed the model. A page publishing `schema.org/Recipe` now
  imports with no key at all (`recipePageOffline.ts`, below), which is most recipe sites and so
  most shares; one that doesn't is refused in the sheet with a message naming the key, which is a
  better place to learn it than a banner guessing before the page has been fetched. The
  extension still confirms every share with "Open dundundun to import the recipe", because it's a
  separate process and can't read the keychain to know better.
- **A link imports without a key; a paste and a photo don't** (`recipePageOffline.ts`). Most of a
  recipe page never needed the model: a page that publishes `schema.org/Recipe` states its title,
  method, yield, time and attribution as data, and its ingredient lines are exactly what the
  keyless parser behind "paste ingredients into a recipe" reads (`ingredientsFromText`). So with no
  key (and Recipe import on) the add menu offers "From a link" alone and `RecipeCreateSheet` opens
  on the link field only (`keyless`, `RecipeSourcePicker`'s `linkOnly`), building the same
  `ExtractedRecipe` the model would have returned so the review list is one sheet either way. It
  is honestly worse on the ingredients (no shop-label naming, no sections, no optional or water
  flags) and every row is reviewed before anything is written. It **refuses rather than guesses**:
  a page with no structured recipe, or one listing no ingredients, is refused with a message
  naming the key, because reading a recipe out of stripped page text is the model's job and a
  guess at it here is how a sidebar ends up in the ingredient list (the same reason
  `parseRecipePage` never takes a method from page text). Paste and photo have no such floor and
  stay behind the key. The fetch answers to Recipe import's switch, which is the "its own switch"
  CLAUDE.md asks of a keyless network reach, and `fetchRecipePage` already refuses in demo mode.
- **A link already in the recipe box is recognised before anything is fetched.** `sourceUrl` is
  `normalizeRecipeUrl` of the address, a pure function of what was typed, so `recipeImportedFrom`
  (`recipeUrl.ts`) can answer from the address alone. `RecipeCreateSheet` asks it before the
  page fetch and offers Open it / Import anyway, and asks it again once the page is in hand for
  the card under the name. Both ask the same function so they can't disagree, and Import anyway
  waives the second for that one address: asking first and then refusing to save would spend a
  page fetch and a paid extraction on a recipe that can't be kept.

---

## Composed recipes (`Recipe.components`) — one recipe used inside another

"Steak with mashed potatoes" and "Salmon with mashed potatoes" are two recipes and one shared
mash. A component is a **reference** (`RecipeComponent` = link id + `recipeId` + a captured name),
held in a JSON column like `ingredients`; nothing is copied, so editing the mash reaches every
meal that uses it. The graph walk — flatten, cycle check, reverse lookup — lives in
`src/utils/recipeComponents.ts`, deliberately shaped like the nested-template helpers in
`templateUtils.ts`, since it's the same problem and the app shouldn't grow two answers to it.

- **It's its own list, not a `RecipeIngredient` with a `refRecipeId`.** `TemplateItem` does it the
  other way round, and that works there because a template's items are already a pile of drafts.
  An ingredient isn't: `nameKey` is the bridge to the grocery catalog, and every reader
  (`mergeIngredients`' dedupe, `remapIngredientKeyIn`, `classifyPlanned`, the aisle lexicon) is
  written assuming a line names something you can put in a trolley. A component names a dish.
- **A recipe contributes its lines at most once per flatten** — the one deliberate divergence from
  `expandTemplateItems`, whose visited set is per-branch. Two tasks are two things to do; two
  copies of "1 lb potatoes" are not two purchases, and `mergeQuantities` would silently make it
  "2 lb". A component graph is a set of parts, not a bill of materials with multiplicities.
- **Every shopping read goes through `flattenRecipeIngredients`**, never `recipe.ingredients`:
  `plannedIngredientsForRecipe`, `collectPlannedIngredients`, `countLikelyInPantry`,
  `scoreRecipeAgainstCatalog`, `rankRecipes`' ingredient match, and both "is there anything to
  shop for" gates. Read raw and a dish that's mostly its parts reads as having nothing to buy.
  Prep steps flatten the same way (`flattenRecipePrepTasks`) — offsets are already relative to
  the meal, so a component's step needs no re-anchoring.
- **Each flattened line is attributed to the recipe it's written on**, not to the one the user
  tapped: that's where they'd go to change it, and it's what makes a row wanted by two parts say
  so in `ClassifiedIngredient.sources`. `RecipeToListSheet` falls back to the tapped recipe for a
  row `classifyPlanned` merged across several.
- **`recipeFacts` counts the recipe's own ingredients, plus a "1 component" line.** The
  count has to agree with the list rendered directly beneath it on the detail screen; the component line
  is what stops "3 ingredients" reading as the whole shop. The Recipes list row uses
  `recipeRowFacts` instead, as the pickers do: "Serves 4 in 45 min", then "6 of 13 likely in pantry"
  (the components-inclusive total, so never "7 of 5"). It leaves meal type, yield, substitutes and the
  source to the recipe page, except the source of a recipe that shares its name with another.
- **Deleting a component recipe leaves the links dangling**, resolve-or-shrug like every other
  cross-row pointer here (`MealPlanEntry.recipeId`, `TemplateItem.refTemplateId`). Unfiling them
  would edit recipes the user didn't ask to touch, and a restored backup couldn't put them back.
  The delete confirm names the parents first, same as `TemplateEditor`'s does.
- **Scaling is not part of the component graph** — it rides on top of it. A factor applies to every
  flattened line at once, components included (see Scaling below), so a component still contributes
  the quantities it's written with and the parent's factor multiplies them on the way out. Nothing
  about `servings` is consulted, and nothing is written back onto the recipe.

**A used recipe's nutrition counts the share the parent eats, not the whole batch (`componentShares`,
`componentShares.ts`, `RecipeComponent.amountUsed`).** Flattening lists a part's lines in whole, which is
right for shopping and wrong for "1 tbsp Fishy Seasoning" out of a 3/4 cup batch, or a sauce only served
alongside. The share comes from the link's own **amount used** (set in the sheet a long press on the part
opens, as a number and a unit from a menu (`amountUnitsFor`): a volume or a weight, the part's own count
word, or "of the batch", stored as a bare "1/4" meaning a quarter of it), else from the
parent's own ingredient line naming the part. It is measured against the part's `recipeYield` and only
when the two compare (one dimension, or one counted unit); no amount, no yield, "to taste" or mismatched
units count the whole batch, as before. The row says so, and the sheet asks what the part makes right
under the amount, in the same field with only the units that compare with it (`makesUnitsFor`),
saving it to the part's own `recipeYield` (`amountUsedCounts`): a field the person has to go to another
recipe's page to fix is a field nobody fixes, and a free-text yield could be filled in and still not count. Shares compound down a chain of parts, and only through the links a cooking
keeps (`activeComponents`), so a part both sides of an either/or use is counted at the picked side's share.
Nutrition only, the planned-week total included (`PlannedIngredient.componentShare`): shopping and recipe
cost still read whole parts, and `amountUsed` is shown on the row ("uses 1 tbsp") and settable over MCP
(`update_recipe` components).

**A line can be left out of a recipe's nutrition (`RecipeIngredient.excludeFromNutrition`), and the app only offers it.**
It is per line, not per catalog item, because the same ingredient is eaten in one recipe and removed in another
(kombu in a stock, a bay leaf in a stew). `isUsuallyRemovedBeforeEating` (`removedBeforeEating.ts`) is a closed list
of whole phrases, never a pattern, that makes the nutrition sheet say so on a counted line and offer "Don't count
this"; nothing is excluded until the person taps. It is all or nothing: excluding kombu also drops whatever it gave
the broth. The MCP sets it with `excludeFromNutrition` on `update_recipe`/`create_recipe` lines and
`setIngredientNutrition` in `patch_recipe`, and `get_recipe` shows `notCountedInNutrition`.

**A cooking fat cooked in a pan counts at part of its written amount (`panOil.ts`, `RecipeIngredient.cookedInPan`).**
Two tablespoons of oil to sauté an onion is not two tablespoons eaten: some stays in the pan. A cooking fat's
line counts at `PAN_OIL_SHARE` (75%) of its written amount when it was cooked in a pan, and the recipe's nutrition
sheet and the ingredient row both say so. The share is an estimate with no source behind it, so the line is
labelled and a person can switch it off per line.

- **The field is tri-state, and the guess is never stored.** Absent means nobody answered, and the recipe's own steps
  decide (`stepsCookMethod`: a step that names the oil and also heats, sautés, fries or sears; a sauté anywhere when no
  step names the oil). `true` and `false` are answers the steps no longer overrule, and `false` is kept on purpose
  (it is the answer that beats a guessed `true`). The ingredient sheet writes the field only after the toggle is
  touched, so an untouched line keeps following the steps.
- **A closed list of cooking fats, never a suffix match.** "Tuna in oil" ends in "oil" and "peanut butter" starts with
  a fat. Oils, butter, ghee and sesame oil are on it because each is sometimes used to sauté. Only sometimes: a
  cookie's butter and a finishing drizzle of sesame oil are eaten whole, so the steps decide the default and the same
  75% is a rougher fit for those than for a plain oil.
- **Deep frying has its own, much smaller share (`DEEP_FRY_SHARE`, 10%), and it is the roughest number here.** A pot of
  frying oil is mostly left behind, and what the food takes up scales with the food's weight, which the recipe rarely
  names, so a fraction of the oil poured stands in for it. A step is deep when it says so, names a fryer, or heats the
  oil to frying temperature ("350°F", "2 inches of oil"), because the step naming the oil often never says "deep fry".
  The same `cookedInPan` switch turns it off (the sheet's label reads "Deep fried" then). A deep fry step that doesn't
  name a given oil doesn't make a sautéed olive oil in the same recipe deep.
- **The share is applied after `resolveLine`, never inside it.** The bulk-staple check asks whether the amount
  *written* is large, and a share applied first would tip a 100 g staple oil under its threshold and drop the line as
  negligible. `NutritionLine.share` carries it for display, and `weekNutrition` gets it through
  `PlannedIngredient.nutritionShare`, so a planned week and a single recipe agree.
- **The MCP** shows `cookedInPan` on a `get_recipe` oil line and sets it with `patch_recipe`'s
  `setIngredientNutrition`.

**A component has a position among the ingredients (`RecipeComponent.placement`).** It is a row in
the Ingredients list on the recipe page, dragged like an ingredient, and the position is honored by
every surface that flattens the recipe, because there is one walk (`flattenRecipeIngredients`, over
`ingredientLayout`) rather than a display order and a shopping order.

- **`before` is an anchor, not an index.** It names the ingredient the part sits above, so it
  survives an ingredient being added or moved; null is after the last one, and an id that no longer
  resolves reads the same way. A drag commit rewrites every placeable part's anchor from the merged
  list (`handleMergedReorder`), and the store re-anchors to the next line when it removes one
  (`reanchorComponents`) so deleting the line under a part doesn't send it to the end.
- **`section` comes from the same heading marker an ingredient's does** (`sectionsFromMergedOrder`),
  and a heading a part sits under keeps a declared-empty heading from being redeclared
  (`save()` prunes against both lists).
- **Absent means unplaced**, which reads exactly as before (after the last ingredient, under no
  heading), so no migration. The one exception is a part sharing a choice group with an ingredient:
  unplaced, it is drawn right after that group's last line (`ingredientLayout`), where the page has
  always put it. A part in a choice group is placed like any other. **The components array follows the
  drop** (`placeComponents`), so a group's default (its first option) and its "Choose one" header are
  whichever the list shows first, the same rule dragging an ingredient already follows; the either/or
  sheet is still one long press away in the Components section, which keeps that gesture.
- **Interleaving makes headings ambiguous, which `ingredientHeadings` resolves.** A part placed
  under a root heading opens it above its own name (`parentSection`), and the root's own lines
  coming back after a part name the root again (`resume`) instead of reading as the part's. The root's
  heading is remembered across a part, so a heading the part already sat under isn't reopened.
- **Only ingredients interleave.** Method steps and prep tasks still follow the dish order
  (`cookedDishes`): the app can't know that the mash wants boiling before the steak is seared.

**Alternatives are a label on a flat list**, not a fourth entity — and they exist at *both* levels:
components sharing a `choiceGroup` ("mash *or* roast potatoes", #1252) and ingredients sharing one
("serrano *or* jalapeño", #1117). Exactly one option of a group is cooked and bought. A `Meal`
container above recipes was rejected: a composed recipe already *is* one, and `MealPlanEntry`
already allows two things on one dinner, so ad-hoc pairing needs nothing.

- **The two stay two lists sharing one convention**, never one list. An ingredient names something
  you can put in a trolley (`nameKey` is the catalog bridge); a component names a dish. They share
  one resolver, `resolveGroupWinners` (`recipeComponents.ts`), because the *rule* is genuinely the
  same and writing it twice is how the two would drift. A label can be shared across the two lists
  ("buy rice, or cook this component instead"), and then it resolves as one either/or, ingredients
  tried first when nothing is chosen.
- **Two ingredient rows, never one line reading "serrano or jalapeño".** That spelling mints a
  catalog item literally called "serrano or jalapeño": a row that can never match a real purchase,
  never ranks in the catalog, and gets hand-corrected on the list every single time. Separate rows
  each carry a clean `nameKey`, and choosing between them at add time is what puts exactly one in
  the trolley. This is the entire point of the ingredient half — don't "simplify" it back to a
  parsed `or`.
- **`splitAlternativeNames` (`groceryParse.ts`) notices such a line and *suggests* the split**, in
  the ingredient sheet, applied by `splitIngredientAlternatives`. **The split is verbatim and must
  stay a suggestion**: "chicken or vegetable stock" comes back as `['chicken', 'vegetable stock']`,
  and distributing that trailing noun to fix it is unsafe in exactly the same shape — "butter or
  olive oil" would become "butter oil". Nothing can tell those apart without knowing what the words
  mean, so the parts are shown and the user finishes the job. Same call `splitPrep` makes about
  leading prep words. It matches `or` as a whole word only (so "oregano" is safe), skips quantity
  hedges ("or so", "or more", "or to taste"), and never splits on `/` — that's a fraction far more
  often than a choice.
- **The nudge lives on the ingredient row, the confirm stays in the sheet.** A recipe's ingredient
  row shows a `Split into N…` pill when the parser sees a choice in it (`RecipeDetailScreen`), and
  pressing it only *opens* `RecipeIngredientSheet` — hence the ellipsis. That's deliberate, not a
  missing shortcut: what a person has to check is the parts, which a row can't show without
  truncating them, so there's exactly one place the split is accepted. Suppressed on a row already
  filed under a `choiceGroup`, which is the app asking for something the user has already done.
- **`mergeChoiceGroup` is the undo, and it's a real recombine, not just clearing the label.** The
  Alternatives field's "No alternatives" pill and the per-sibling toggle-off only ever touch one
  row's own `choiceGroup` — that's on purpose (leaving one member shouldn't clear the group for
  whoever else is still in it) but it means neither one actually reverses a split: the sibling
  rows stay behind as separate, permanent lines. `RecipeIngredientSheet`'s "Merge back into one
  line?" offer, mirroring the split offer above it, recombines every member of the *opened* row's
  group back into that one row — named as the members' current names joined with "or", the same
  spelling the split undoes — and removes the rest. It works from whichever member the sheet has
  open, not only the group's default, since there's no reason to require reopening a specific row
  to undo a split made from any of them.

- **The choice is resolved at read time and never written onto the recipe.** `activeComponents`
  picks one option per group, `walk` descends only into that one, and every flatten takes an
  optional `ChoiceResolution`. **Passing none resolves to the defaults**, so an unresolved read
  is a complete dish.
- **A surface that reads one cooking of a recipe must take that cooking's picks.** Every flatten
  and walk here (`flattenRecipeIngredients`, `cookSteps`, `recipeChoiceGroups`, cost, nutrition)
  accepts a resolution, and leaving it off still type-checks and still renders a complete dish: the
  default one. That is how cook mode shipped cooking the first option no matter what the recipe
  screen had picked. So a new surface that shows a specific cooking (a sheet opened from a recipe
  screen or a planned meal) takes `choices` from whoever opened it and passes them through. Only a
  read about the recipe in general (search, the pantry scorer) may use the defaults.
- **The default is the group's first option in list order**, not a `defaultComponentId`: an id
  is a second thing to keep in step with the list and to repair when that option is removed.
  `makeComponentDefault` moves the link to the front of its group — the promotion *is* a reorder.
  One refinement: a caller may pass `ChoiceResolution.onHand` (ingredient `nameKey`s in the
  pantry), and an unresolved group then prefers an on-hand *ingredient* over the first-listed one.
  It never promotes a component, and an explicit pick always wins.
- **A method step can depend on an option (`RecipeStep.onlyWhen`).** It holds option ids (an
  ingredient line or component link that has a `choiceGroup`), and `stepVisible` is the one reader:
  visible when any named option is the pick, always visible when none is named. It reuses the pick
  the meal already stores, so there is no second mechanism. Three rules keep it safe:
  - **An id that names no option is ignored, and a step left with none always shows.** A deleted
    option, or one whose `choiceGroup` was cleared, must not be able to swallow instructions.
  - **Every reader of "the method for one cooking" takes the picks**, same as the shopping reads:
    `cookSteps` filters (and keeps the notes fallback on the *unfiltered* list, so a fully filtered
    method doesn't fall through to notes), and the recipe page's Cook button counts under the picks.
  - **The two surfaces that show every option don't filter.** The recipe page shows every step so
    each can be edited, dimmed with an "Only with X" caption when it isn't the pick; share text sends
    every step with the same "(Only with X.)" tag, because it sends every option's ingredient too.
- **A one-off replacement lives on the meal too (`MealPlanEntry.recipeOverrides`), and is a different
  thing from a pick.** A pick chooses between options the recipe already offers. An override swaps
  one line or one used recipe for a typed ingredient (or leaves it out) for a single cooking, with
  the recipe untouched, so "store-bought fish tonight" never becomes a permanent option the recipe
  has to carry. Rules that keep it honest:
  - **It rides on `ChoiceResolution.overrides` and applies in two places only**: `flattenRecipeIngredients`
    (the replacement takes the slot, and a standing swap is deliberately not run over what the person
    typed) and `activeComponents` (a replaced used recipe drops out, so its steps and prep tasks go with
    it). Everything that shops, prices, tallies or cooks already goes through those two.
  - **A reader builds its resolution from an entry with `entryResolution`, never by hand.** A hand-built
    `{ chosen: entry.recipeChoices }` compiles and silently shops for the line it replaced;
    `noBareEntryResolution.test.ts` fails the build on that form in `src/` and `mcp/src/`. A place that
    carries a bare `choices` list (the cook recap, the log prompt, the RecipeDetail route params) carries
    `overrides` next to it.
  - **It does not copy.** A copied meal or week keeps its picks and starts from the recipe as written;
    "this time" is about this time. It resets when the meal is swapped to another recipe or its recipe
    goes missing, like the picks do.
  - **It is resolve-or-shrug**: a target the recipe no longer has replaces nothing, and an override on the
    non-picked side of an either/or changes nothing.
  - **Two ways to set one, one rule for both.** The planned meal's sheet (`MealEntrySheet`, "Change an
    ingredient" opening `MealOverrideSheet`, over `mealOverrides.ts`) and `update_meal`'s `replacements`
    over MCP both write the whole list through `setRecipeOverrides`/`dbUpdateMealPlanEntry`. The sheet
    offers only what the meal actually cooks (`overrideTargets`, read under the meal's picks), so the
    side of an either/or it did not choose is not listed. The recipe page shows them read-only as a
    "This time" card; nothing on that screen writes them.
- **The pick lives on `MealPlanEntry.recipeChoices`**, because which side you make is a fact about
  a cooking, not about the dish — one recipe, mash on Tuesday and roast on Friday. **One list holds
  both kinds of id** (component links and ingredient lines): every reader asks it the same question,
  and an id says which kind it is by which list holds it. Flat rather than a `{group: id}` map
  because a group can sit on a component several levels down, so a group name alone wouldn't say
  whose group it is. Dangling ids resolve-or-shrug back to the default.
- **`countChoiceAware` is what any "how many" reads**, so `recipeFacts`'s ingredient count and
  `describeComponents` both say one per group rather than one per option.
- **`allOptions` is search-only.** `rankRecipes`' ingredient match passes it so a recipe stays
  findable by an ingredient on the road not taken; nothing that shops or spawns tasks may, and the
  reason is concrete — two sides that share an ingredient each contribute a line, which
  `classifyPlanned` would merge into one doubled quantity. `scoreRecipeAgainstCatalog` and
  `countLikelyInPantry` resolve to the defaults instead, or the coverage denominator inflates with
  lines that will never be bought. (`scoreRecipeAgainstCatalog` passes `onHand`, so its defaults
  prefer what the pantry holds.)
- **A shared recipe keeps a choice as a choice, and names a whole-dish one in the heading.** The
  share text and the ingredient paste take no `ChoiceResolution` (the sender's picks are tonight's,
  not the recipe's), so an ingredient either/or goes out as one line holding every option ("1
  serrano or 2 jalapeños", #2948). A choice between components still sends only the default
  dish's lines, since both in full would read as two dishes to shop for, but the share names the
  others in that dish's heading: "For the Mash (or Rice):". It reads which link brought each dish
  in off `cookedDishes`' `via`, the same walk the flatten takes, rather than a second walk of its
  own. The paste has no headings, so it sends the default's lines alone.
- **The cycle check deliberately ignores choices** (`reachableRecipeIds` walks every option): a loop
  down an unchosen branch is still a loop, and becomes live the moment someone picks that option.
- **An ad-hoc "Add ingredients to list" holds its picks in sheet state and writes nothing** —
  there's no meal for them to be a fact about, and picking the pepper for tonight's shop shouldn't
  edit the recipe. `RecipeToListSheet.initialChoices` seeds them from the entry when the shop is a
  follow-up to cooking one, and from the recipe page's own picks when it is raised there. The week-level `AddMealsToListSheet` deliberately has no chips of its
  own: it aggregates many recipes, and each entry already carries its own answers.

## Blanks (`Recipe.blanks`, `recipeBlanks.ts`) — a recipe filled from the kitchen

A grain bowl or a fridge frittata has no fixed ingredient list: it has a shape ("a grain, a
protein, any vegetables, a sauce") filled from whatever is around. A `RecipeBlank` is one slot of
that shape: a label, a kind of food (`FoodKind`, or null for a blank filled only from its own
suggestions), how many things may fill it, the amount they share, and suggestions offered every
time. "Blank" in the code because "slot" already means breakfast/lunch/dinner everywhere in the meal
planner.

- **Its own list, not an ingredient line**, for the reason components are: `nameKey` is the bridge
  to the catalog, and a line called "vegetables" would mint a catalog row, shop for it and count it
  in the dish's figures. A blank names no food, so until a meal fills it it contributes nothing to
  shopping, cost, nutrition or cook mode. The recipe page's nutrition total says so ("…, plus what
  you pick") rather than presenting the base as the dish.
- **The recipe page shows them in the Ingredients card**, after the recipe's own lines under a
  "From your kitchen" heading, not as a section further down. In a section of their own, a grain
  bowl whose only fixed line is olive oil read as a recipe for olive oil until you scrolled. They
  come after the lines because that's where a meal's fills land everywhere else (the flatten), and
  the heading keeps them from reading as part of the last ingredient section. They are not in the
  drag, since they aren't lines.
- **The fill lives on the meal, as an override aimed at the blank** (`RecipeOverride.fill`, with
  `replacement: null`). The pick is a fact about one cooking, the split `recipeChoices` makes. Riding
  `recipeOverrides` rather than a new entry field was deliberate: about a dozen paths carry a meal's
  overrides by hand (route params, cook mode, add-to-list, the food log prompt, the cook recap,
  leftovers), and a new field would have had to be threaded through every one with nothing to catch
  a miss. `flattenRecipeIngredients` emits a node's fill after the node's own lines, unswapped (the
  person picked them, as with a replacement).
- **Anything that rewrites a meal's override list keeps the fills.** The MCP's `replacements` write
  rebuilt the whole list and would have wiped them; it now keeps every `fill` row. `overrideLines`
  skips a fill because its target is neither an ingredient nor a component, which is what keeps it
  out of the "This time" sentences.
- **The amount is shared evenly, and editable** (`shareOfBlank`, `fillBlank`). "2 cups" across three
  picks is "2/3 cup" each. An amount the scaler can't divide ("a handful") stays whole on one pick
  and is left off several, because writing it against each would claim one per pick.
- **What a blank offers comes from the kitchen first** (`blankPicker.ts`). In order: what the pantry
  vouches for of the blank's kind (most urgent first, via `kitchenInventory`), then the recipe's own
  suggestions, then what's usually bought of the kind. Anything past its use-by is asked about
  rather than offered ("Still have it" / "Gone", written to the pantry straight away through the
  pantry review's own answers). The pantry knows least about fresh produce, which is why the other
  two groups exist: a vegetables blank that offered only what the pantry vouches for would often
  offer nothing. Leftovers never answer a blank: a leftover's name has no kind.
- **Only the kitchen shows at first; the rest is "Suggestions to buy".** The dashed chips (the
  recipe's own options and the usual buys) sit behind a per-blank toggle, closed on each open, except
  what is already picked, which must show or it can't be taken off. Showing food you don't have in a
  list headed by food you do read as the picker not knowing the pantry.
- **A blank can be told never to offer something** (`RecipeBlank.excluded`, `isBlankExcluded`).
  Long-pressing a chip asks, and saves on the recipe the blank sits on, so every meal using it stops
  seeing the name. It is checked inside `blankFits`, so `useUpRecipes` agrees with the picker, and a
  hand-typed pick through Other still shows: an exclusion removes an offer, not a choice. It is
  edited as a comma list in the blank's settings (`BlankEditorSheet`).
- **A past-use-by row asks three things**: "Still have it", "Bought more" (the pantry review's `new`
  answer: the old packet's frozen, opened and running-low claims go and the window restarts) and "Gone".
- **The picker pre-picks, but writes nothing until Done.** What needs using starts picked, up to
  the blank's limit; a pick-one blank otherwise starts on the first thing in the kitchen, and a
  pick-any blank starts empty, since "everything you have" is never the answer.

### Optional lines (`RecipeIngredient.optional`, `optionalCounts`)

An optional line ("crusty bread, for serving") is shopped for and counted only when a meal picks
it. The pick is the line's id in `MealPlanEntry.recipeChoices`, the list the either/or picks
already live in, chosen for the same reason fills ride the overrides: every path that carries a
meal's picks carries this one too. A line in no either/or group names no option, so the choice
readers pass over it there. `optionalCounts` is the one rule, read by the nutrition and cost walks
and by the planned-shopping rows (a picked line loses its `optional` flag, so it starts checked and
counts toward the shortfall task like any needed line).

- **It is not a filter on the flatten.** Cook mode, the recipe page and the shopping sheets still
  show an optional line; only what is bought and counted changes.
- **The recipe page reads as a range** (`describeRecipeNutritionRange`), the low end with no
  optional line and the top with all of them (`ChoiceResolution.withOptional`, which a purchase or
  a meal's own figures must never pass).
- **The food log's "Anything else?" reads with `withOptional`**, since an amount typed there is
  what picks a serving suggestion, and a blank adds nothing.

### Food kinds (`foodKinds.ts`, `GroceryItem.foodKinds`)

What kind of food a catalog item is: a guess from its name that the person can overrule on the item
sheet's Food type row. **The head noun decides** ("oat milk" is milk, "vegan popcorn chicken" is
chicken), a head that names a form rather than a food ("stock", "chips", "powder", "oil") stops the
guess instead of looking past it, and anything unknown is no kind at all: being offered a battery as
a vegetable costs more than missing a rare one. Absent means "go by the name"; an empty list is a
filing ("offer it nowhere") and survives a merge, a sync and a backup like any other answer.

## Where a recipe is from (`Cookbook`, `recipeProvenance.ts`)

Attribution is four fields on the recipe — `author`, `source`, `sourceType`, `sourcePage` — plus,
for a book, a `cookbookId` pointing at a real `Cookbook` row holding the title and author once.

- **The book is a row because a shelf entered a page at a time drifts.** "Nothing Fancy",
  "Nothing Fancy " and "Nothing fancy" are three books to anything that groups by them, and the
  author typed on the first import is missing from the next four. Same fix `Shop` got for store
  names, and the payoff is the same: `renameCookbook` is one edit instead of one per recipe.
- **A linked recipe still carries `source`/`author` as a mirror.** This is the load-bearing
  decision. Every reader of an attribution — `describeAttribution`, the search tier in
  `rankRecipes`, `shareText`, `recipeHasAttribution` — goes on reading plain strings and needs to
  know nothing about cookbooks; the store is the only writer, which is all the drift fix ever
  needed. Resolving a cookbook at each of those call sites was the obvious shape and would have
  put a dozen readers in scope to fix one writer.
- **The mirror is also what survives a delete.** `deleteCookbook` unlinks its recipes and leaves
  their `source`/`author` alone: losing the book must not lose the fact that the recipe came from
  it. Unfile-don't-erase, the same call `deleteGroup` makes for a stack's history — and the
  opposite of `dbDeleteGroceryShop`'s cascade, because a purchase naming a store that's gone is
  unreadable while a recipe naming a book that's gone is just a recipe.
- **Writing an attribution by hand unlinks the book, but only if it changed.** Typing a different
  title is how you say "it isn't that book". `RecipeEditor.save()` fires all five source setters
  on every save whether or not they were touched, so an unconditional unlink would break the link
  the moment anyone opened the editor and pressed Save — `unlinkIfChanged` compares against what's
  stored, which is what tells a deliberate retype from a no-op rewrite.
- **Editing a linked book's title asks, but only when the answer matters.** One text field is
  being made to say two different things — "this book is called something else" and "this recipe
  is from a different book" — and nothing about the typing tells them apart. `cookbookEditIntent`
  narrows it: no link, or nothing actually changed, re-files; a book only this recipe uses is
  renamed silently, since "everywhere" and "just this one" are the same place; and only a book
  other recipes share raises the three-way confirm. A rename that collides with another book on
  the shelf falls back to joining it, which is the only reading of typing a name already up there.
- **`titleKey` is keyed on title *and* author.** "Dinner" is a Melissa Clark book and also a Meera
  Sodha one; a shelf that can hold only one of them is a worse bug than the near-duplicate a
  compound key lets through.
- **The page stays on the recipe, and goes when the recipe changes books.** A book has many pages
  and this recipe is on one of them, which is also why a link to a *different* book clears it
  (`pageAfterCookbookLink`): page 42 of Plenty is not page 42 of Jerusalem, and a moved recipe used
  to keep it, listed at 42 in its new book and credited "Jerusalem, p. 42". "Different" is the same
  test the confirm below asks on (`cookbookLinkEffect`, anything but `'none'`), so the store and
  the confirm can't disagree, and the confirm says the page goes. It lives in the two link actions
  rather than in `mirrorOf`, because a rename or a merge re-mirrors a recipe onto what is still
  its own book. A recipe naming no book keeps its page when one is linked: that is a page read off
  a photo, waiting for its book.
- **A recipe's name is unique per book, not across the box.** Six Seasons and Plenty can each
  have a "Lentil Soup", and they are two recipes. `recipeInBook` (`recipeUtils.ts`) is the rule,
  and `addRecipe` takes the book the recipe is headed for so it can ask it; an import finds or
  creates the book first (`ensureCookbook`) for the same reason. **The database deliberately
  doesn't enforce it.** The unique index on `name_key` was dropped rather than widened to
  `(name_key, cookbook_id)`, because a composite index would let every write that moves a recipe
  between books fail (linking, the unlink a retyped source does, deleting or merging a book), and
  sync's natural-key fold would merge two books' recipes into one and delete the other. So
  recipes don't fold on name any more (`NATURAL_KEYS`), and those moves can leave two same-named
  recipes in one place, which is allowed. The cost is that the same recipe added on two devices
  before they sync arrives twice, which a person can see and delete. A lookup that has only a
  name and no book (a typed meal on the plan, a component a page mentions) goes through
  `recipeByName`, which asks the preferred book first, then takes a sole match, then the bookless
  one, and otherwise returns null rather than picking between two books.
- **A book's page lists its recipes in page order** (`recipesInCookbook`, `cookbookRecipes.ts`),
  since every row already says "Page N" and that is how a cookbook is browsed. Roman front
  matter comes before the body, a page nobody could read as a number after it, and a recipe with
  no page last, each broken by name.
- **"Link a recipe" asks before it rewrites an attribution.** The mirror above means linking is a
  write of `source`/`author`/`sourceType`, and there is no undo for it, so a recipe filed under
  another book (a move) or crediting a different source (a website, another author) is confirmed
  first (`cookbookLinkEffect`). A recipe with no attribution, or one that already names this book,
  links on the tap as before. Each picker row says where the recipe is now, and the picker says
  when its 30-row cap is hiding the rest rather than letting the cap pass for the whole box.

The import side is `sourceFieldsFor`/`sourcePlanFor` (`recipeProvenance.ts`), shared by both
import sheets rather than hand-copied into each, since they are the same sheet twice over.

- **The model is now asked for provenance, where it used to be told to discard it.** The photo
  prompt's "ignore page numbers, running heads and chapter titles" was aimed at keeping junk out
  of the *recipe*, and it did that by throwing away the only thing on the page that says where the
  page is from. It still must never reach the name, ingredients or method; it now goes to the
  source fields instead. Same provenance-not-a-guess standard as the page-number bullet below.
- **Markup beats a model read, per field.** A link import's `siteName`/`author` come from
  `schema.org`/OpenGraph — the publisher saying so in a machine-readable field — and win. But they
  win *field by field*: a site that names the author in markup and not the publication used to
  leave the publication blank purely because the other half arrived first.
- **A fetched page is a website whatever the model thought it was looking at.** We know how we got
  there, and a page reproducing a cookbook extract is still a URL we're about to store.
- **The parser refuses rather than approximates**, because the schema asks and the parser
  canonicalises: a `sourceTitle` that merely repeats the recipe's own name is dropped (a running
  head showing the chapter leaves the dish's name as the most available string on the page), and a
  `sourcePage` that isn't a number, a range or roman numerals is dropped the same way
  `referencePageNumber` drops "opposite".
- **An import links find-or-create rather than writing a title string**, because a book read off a
  photo is overwhelmingly one already on the shelf from the last recipe out of it. A cookbook with
  no title stays a plain classification — a `Cookbook` row with an empty title is one nobody can
  pick.
- **The row also offers the shelf** (`shelfSuggestions`, `CookbookShelfChips`). Find-or-create keys on
  title *and* author, so a right title with an author typed differently filed a second copy of the
  book. A chip fills both fields from the existing book. A book is withheld only when the typed pair
  already resolves to it; a same-title book with another author is the one to offer.

## More than one photo for a page turn (`recipePhoto.ts`, `extractRecipe`)

A cookbook recipe routinely runs onto a second page mid-ingredient-list or mid-method, so a single
photo of "the recipe" is sometimes only half of it. `RecipeSource` (`aiSuggestions.ts`) is
`string | RecipeImage | RecipeImage[]`, and `extractRecipe` sends every array entry as its own
image block, in the order given, asking the model to read them as one continuous recipe rather
than extracting each on its own. A bare `RecipeImage` still works exactly as before — it's
normalized to a one-entry array internally, so nothing about the single-photo path changed.

- **Order is capture order, and there is no reorder gesture.** `photos[0]` is the front page.
  Getting a page out of order means removing it and re-adding it in the right place, not dragging
  a thumbnail — a set of at most 4 photos, built once per import and thrown away the moment the
  sheet closes, doesn't carry its own weight for a drag list.
- **`MAX_RECIPE_PHOTOS` (`recipePhoto.ts`) caps it at 4.** Generous enough for an awkward
  multi-page clipping, but each entry is its own image block, so cost and upload time both scale
  with the count — an unbounded array would let one import become an arbitrarily expensive
  request. `IMAGE_REQUEST_TIMEOUT_MS` grows by `ADDITIONAL_IMAGE_TIMEOUT_MS` per photo past the
  first, since only the upload compounds — the model's own startup and vision prefill happen once
  for the whole request, not once per photo.
- **`useRecipeImportSource`'s `maxPhotos` param is what tells a receipt from a recipe.** Default 1
  keeps the receipt scanner's existing one-document behavior — `pick` replaces rather than
  appends, and there is nothing to remove but the whole photo — while `RecipeExtractSheet`,
  `RecipeCreateSheet` and `GroceryAISheet`'s recipe mode all pass `MAX_RECIPE_PHOTOS`. A receipt
  that's genuinely two pages already has its own answer (fold it flat, see `ReceiptImportSheet`'s
  hint), so it was deliberately left alone rather than given the same array.
- **`RecipeSourcePicker` renders two different photo layouts off that same `maxPhotos`, not two
  components.** At 1 it's the original single big preview; above 1 it's a horizontal strip of
  thumbnails (each numbered and individually removable) with the add buttons relabeled "…another
  photo" and hidden once the cap is reached. Forking the component would have meant keeping two
  copies of the paste/link tabs and the run button in step; the receipt scanner's exact current
  look falls out of `maxPhotos <= 1` for free.
- **The referenced-component import (`useRecipeComponentImports.ts`) gets the same capability, on
  its own bookkeeping.** A photo taken while a reference already shows a read result is *added* to
  it and the combined set is re-read; a photo taken after a failure starts over, since a failed
  read has nothing worth combining with and "try again" should mean exactly that. That distinction
  is carried in a plain ref (`photosRef`/`statesRef`) rather than component state, because nothing
  there needs a render just to remember the last status.

## A recipe's photo on another device (`recipeImageSync.ts`, `pushImages` in `syncEngine.ts`)

A recipe row carries its photo as `image_path`, a `file://` path into the document directory of
the device that took it. Sync moves rows, so for a long time the other device got a path to
nothing, and `<Image>` fails on that with no error: the hero drew its own empty background and
nobody could tell a photo was missing (#2704). Backup already solved the same problem by carrying
the bytes beside the rows (`Backup.images`), and sync now does the same.

- **The bytes ride in payloads of their own, after the rows.** `buildImagePayload` makes a payload
  with no tables and no deletions and an `images` map of base64 keyed by filename. A build from
  before this parses it, finds nothing to apply, and applies nothing, which is why it is an optional
  field rather than a `SYNC_FORMAT` bump. Photos are batched up to `IMAGE_PAYLOAD_BUDGET_CHARS` per
  payload, since the self-hosted store takes 32 MB a request and a phone on cellular pulls each
  payload whole.
- **Each photo goes to a transport once, by filename.** `pickRecipeImage` mints a fresh name per
  photo and never reuses one, so the name is the photo's identity, and the names a transport already
  has sit under a device-local cursor key (`imagesSentKey`, under the `syncCursor:` prefix, which
  neither sync nor backup carries). That is what stops a photo being re-sent every time its recipe
  is edited, and it is also why every photo taken before this existed went on the first sync after
  it, with no separate backfill. A photo that came *from* a transport counts as one it has, so it is
  never echoed back there, and it is still relayed to the other one, the rule rows follow.
- **iCloud keeps each photo as a record of its own, not inside a payload** (`SyncImageStore` in
  `syncEngine.ts`, `listImages`/`putImage`/`getImage` in `todo-cloudkit-bridge`). One `RecipeImage`
  record per photo, named by its filename, with the raw bytes in a `CKAsset`, so nothing is
  base64-inflated and a device fetches only what it needs. Four rules hold it:
  - **It lives in its own zone (`TodoImages`), never in `TodoSync`.** A build from before this fails
    its whole pull on any record in `TodoSync` that has no `payload` asset, so an image record there
    would break sync on every device that hasn't updated. Those devices see no iCloud photos until
    they update; a photo payload from one is still applied.
  - **The store says what it holds, the device doesn't remember what it sent.** `uploadToImageStore`
    lists the zone from a change token (`imagesListedKey`, names only, no asset download) and puts
    only what is missing. The `imagesSentKey` set now means "the store has this". A put of a name
    that exists is a success, since a name is minted once per photo and never reused.
  - **A photo is fetched only when a recipe here points at it** (`downloadFromImageStore`, after the
    rows apply). A recipe a peer deleted leaves a photo nobody downloads.
  - **A photo is deleted from the zone only by a device that saw a recipe use it** (`removeUnreferenced`,
    names kept under `imagesKnownKey`), **once no row here points at it and its file is gone.** A name in
    the zone that no row here uses proves nothing: a peer pushes its rows and then the photo, and this
    device can list in between, so deleting on that evidence would take a peer's photo. The file-gone
    condition keeps a restored backup that dropped rows from deleting photos still on the device. A
    listing also reports names other devices deleted (`removed`), so a device still using one uploads it
    again.
  - Deploy the `RecipeImage` record type and the `TodoImages` zone to Production in the CloudKit
    Dashboard before shipping; the Development schema is created on first save and is not enough.
- **The sync server gets no photos** (`sendsImages: false`, set in `configuredTransports`). Nothing
  on it reads one, the replica's tools least of all, and a store holding every photo is a store
  the replica and every device then page through. iCloud carries them between Apple devices; the
  catch is that a device syncing through the server alone shows a recipe's photo as missing. A
  photo the server hands back (one pushed before this) is still written.
- **A photo push that fails is not a failed sync.** The rows went, and a store that refuses photo
  payloads outright must not stop this device pulling, so `pushImages` failing sets `imageProblem`
  rather than `status: 'failed'`, and the photos go again next time. The settings line names it, and so does Today's sync banner (`SyncProblemBanner`), since a line only Settings shows goes unseen. A missing Production schema is the one cause that won't clear on a retry, and its text says so (`describeImageProblem`).
- **A photo arrives whether or not its row is here yet**, and is never written over a file of the
  same name, which can only be the same photo. A store need not return payloads in push order, and
  a photo refused for arriving early would never be offered again.
- **Applying a peer's delete or replacement removes the old file** (`applyWithRecipeImages`), which
  the local paths already did (`deleteRecipe`, `setRecipeImage`). Only names in use *before* the
  apply are candidates, so a photo just taken here, whose file is written before its row, is never
  one of them, and a name another recipe still points at (a duplicate keeps its original's path)
  stays.
- **A photo that isn't here says so.** `recipeImageOnDevice` is what the recipe hero and the list
  thumbnail check before drawing one: the hero becomes a short "Photo isn't on this device" card
  that still opens the photo menu, and the thumbnail shows a photo glyph instead of an empty square.
  A photo can arrive in a sync that changes no row, so `useSyncStore.recipeImagesVersion` is bumped
  when one does and both screens re-check on it.
- **The rule that a stored path is never trusted is unchanged.** `resolveRecipeImagePath` still
  re-derives the path from the filename against this install's own directory; this is about the
  bytes, not the path.

The file half never throws: a photo that can't be read or written costs that photo, never the sync,
and the MCP replica runs the same adapter (`databaseSyncLocal`) in Node, where expo-file-system is
not there to load at all.

## Component recipes read off a photo (`recipeImportComponents.ts`)

A cookbook page routinely points at another recipe in the same book: "1 cup salsa verde
(page 45)". That is a `Recipe.components` link, and getting it wrong has a concrete cost — the
parent's own "salsa verde" ingredient line and the component's tomatillos both land on the
shopping list, buying a jar of the thing you are about to spend twenty minutes making.
`extractRecipe` returns these as `references` (the model's `referencedRecipes`), and the two
import sheets offer them above the ingredient list.

- **The offer is made during the import, while the book is still open**, not filed away to
  act on later. The app cannot fetch page 45; the only thing that can is the phone already
  held over the book, and it is one page turn away. A stored "you never imported the salsa"
  note is about a book that has gone back on the shelf. Nothing here is persisted: an
  ignored reference leaves no trace, and the ingredient line it was attached to behaves
  exactly as it always did.
- **The whole flow stays inside the sheet that's already open.** The referenced page is read
  into `useRecipeComponentImports` state and nothing is written until the sheet's own
  Create/Add, which lands the parent, the components and the links together. Creating the
  parent first and *then* asking would leave a committed recipe behind a half-finished
  import, so backing out would mean cleaning up.
- **A reference with no locator is dropped, in code and not only in the prompt.** "Serve with
  rice" names a dish and points nowhere; without the gate, the closing line of every method
  becomes a recipe the app pesters you to photograph. `parseExtractedReferences` requires a
  non-empty `reference` — same split `parseExtractedItems` makes between *asking* the model
  for an aisle and *canonicalising* whatever comes back.
- **It is a different field from an ingredient's `component`, and the prompt says so in as
  many words.** That one labels a part of *this* recipe's own list ("For the frosting") and
  lands on `RecipeIngredient.section`; this one names a separate recipe with its own page.
  The two words are one keystroke apart in meaning and the model will otherwise conflate them.
- **Accepting a reference unticks the ingredient line that names it** (`coveredIngredients`,
  matched on `groceryNameKey`), with a note on the row saying why. A row that unticks itself
  with no explanation reads as a bug; a row that stays ticked is the double-buy above.
- **`importableReferences` drops anything `addComponent` would refuse** — the recipe being
  imported into, a component it already has, a link that would be a cycle — using the same
  `wouldCreateRecipeCycle` the store checks with. An offer that ends in a silent no-op is an
  offer not worth making.
- **A component's own page can point at a third recipe, one level deep.** A top-level read asks the model
  for references too (`includeReferences: !isNestedComponentKey(key)`); the ones that survive
  `importableReferences` are offered **in the component's edit sheet**, and its row says it "mentions N other
  recipes". They live in the same flat maps as the top level, under keys namespaced by the component's
  (`nestedComponentKey`), so every hook action works on them unchanged. **Nesting stops there**: a nested read
  asks for no references of its own, and a nested row's own sheet offers none. Accepting one unticks the
  component's ingredient line that names it (the same `coveredIngredients`), and committing creates the
  component first, then the nested recipe, then links each to its parent. **A component that was already in the
  box is left alone, nested references included**, on the same no-overwrite rule as its ingredients. A page that
  points back at the recipe being imported, or at the component itself, is not offered.
- **A created component gets everything a standalone import would**: ingredients, servings,
  time, method and prep tasks. A reference nested under a *nested* recipe is not asked for
  (`includeReferences: false` below one level), since a row that grows its own rows is a flow with no
  bottom. `suggestRecipeGroceries` turns them off for the same reason `includeMethod` is off there:
  nowhere to put the answer.
- **A read component can be corrected before the import is confirmed** (`ImportedComponentEditSheet`,
  `editRead` on the hook). The sheet is the main import's review list in miniature (name, ingredients
  via `ExtractedIngredientRow`, method steps), and Done writes the corrected read back over the hook's
  state with only the ticked lines (`applyComponentDraft`), so `commitTo` needs no tick of its own and
  nothing is written to the box until Create/Add. Servings, prep time, prep tasks and source are
  untouched. **A page added afterwards re-reads every photo, which replaces the edit**, so the row asks
  first when the read is `edited`. A read that came back wrong is escaped from the sheet ("Use a recipe
  from my box instead" links one and drops the read); a row that has been read no longer offers "Find
  in recipe box" itself, because it is already answered.
- **The component import is photo-only.** The main import offers paste and link too, because
  a recipe started from scratch could come from anywhere. A reference has already said where
  it is: page 45 of the book in front of you.
- **A page number is kept, because the source stated it.** `referencePageNumber` pulls "45"
  out of "page 45" and the imported recipe gets `sourceType: 'cookbook'` plus that
  `sourcePage` — the same provenance-not-a-guess argument that lets a link import write the
  site name. A locator that names no page ("opposite") leaves both alone rather than writing
  "opposite" into a field rendered as a page number.
- **And it lands in the parent's own book.** "Page 45" is a page of the book the parent came out
  of, so the component inherits the parent's `cookbookId` (falling back to a title read off its
  own photo, for a parent that was never linked). This used to be unsayable: a component got a
  page number and a type but no title, because nothing read a book's name off a photo — two
  thirds of a citation. See the Cookbook section above.

## Sections (`recipeSections.ts`) — the heading an ingredient sits under

`RecipeIngredient.section` is a label on a flat list, not a nested groups type. A *populated*
heading is still only ever inferred — `RecipeDetailScreen` opens one wherever a row's section
differs from the row before it, so **the order already decides the grouping** for any heading that
has rows. Filing a row into one is nothing but moving it: no separate re-file step, no membership
list to keep in sync with the order.

**A heading with nothing under it yet is the one case that model can't represent on its own**,
which is what `Recipe.emptySections: string[]` is for — headings declared ahead of any ingredient,
independent of the row-label inference above. `addEmptySection`/`removeEmptySection`
(`useRecipeStore`) write it; `useRecipeStore`'s `save()` is the one place that reconciles it against
`ingredients`, pruning any name a real row has come to carry — so a declared heading is redundant
the instant something's actually filed under it, and every mutator that can touch `section` gets
that pruning for free rather than each having to remember to call it. `allSectionsOf` is
`sectionsOf` (labels rows use) plus whatever's still declared-and-empty, in that order — pickers
(`RecipeIngredientSheet`'s Section field, the sticky heading field, "New section"'s own duplicate
check) read this, not `sectionsOf` alone, so a heading created ahead of its ingredients is
choosable before anything's filed under it.

- **Declaring a heading is its own control, "New section" up by the Ingredients label — not folded
  into the add-ingredient flow.** The first pass put a `+` on the sticky heading field itself
  (typing a name there already meant "what new ingredients get filed under"), which made one field
  do two unrelated jobs depending on which tiny icon got tapped, and buried section-creation inside
  a flow it has nothing to do with. "New section" reveals its own one-off field (closes itself if
  left empty, same convention `PillGroup`'s "New …" fields use) and is the only way to mint a
  heading; the sticky field went back to being a picker over headings that already exist, same as
  `RecipeIngredientSheet`'s Section field — it used to be free text, on the theory that a picker
  would be empty exactly when someone first needed it, but that gap is what "New section" now
  fills, so a typo there can no longer mint a heading nothing else can find.
- **An empty heading is a real drop target, not a static caption.** `RecipeDetailScreen` builds one
  *merged* list for its ingredients `SortableList` — every ingredient row plus one marker per
  heading, populated or empty, at the position it renders — so a heading is something a row can be
  dropped next to whether or not it has members yet. Headings don't wire up `drag` themselves (only
  ingredients move by being picked up); a dragged ingredient released next to one joins it.
- **`sectionsFromMergedOrder` is the whole derivation, and it's a five-line walk.** Once a heading
  is an explicit marker at a real position in the list, "which section does this row belong to"
  stops being an inference problem — it's whatever marker precedes it, full stop. This replaced
  `resolveSectionDrop`, a ~40-line heuristic that existed only because a *populated* heading used to
  be nothing but two adjacent rows' labels meeting, which made "which neighbour wins" a genuine
  question (reordering the frosting's cream above its sugar makes cream the first frosting row, so
  the row above it is the cake's — pulling cream into the cake over that would have been wrong).
  With an explicit marker in the list there's nothing left to disagree about, and the reorder
  handler recomputes every row's section fresh on every commit rather than diffing before/after to
  guess which one row moved.
- **`SortableList` grew one additive prop for this: `onHoverChange(index | null)`.** A populated
  heading already signals "you're about to join me" for free, from the rows around it visibly
  opening a gap — an empty heading has no neighbours of its own to move, so it has no such
  feedback unless something says so explicitly. The callback fires from the exact lines that already
  update the internal hover state, mirroring `ReorderableList`'s same-named prop but with the
  payload this list's caller actually needs. Nothing about the drag itself changes for a caller that
  doesn't pass it.
- **Every surface that flattens a composed recipe reads its sections too, through one walk
  (`ingredientHeadings`).** The detail screen infers a heading from adjacent rows' labels; the
  three surfaces that show a *flattened* list (cook mode's ingredient panel, the recipe share
  text, the suggest-meals preview) were each doing half of that — inferring the component's name
  at a recipe boundary and dropping `section` entirely, so a recipe that says Sauce, then For the
  tofu, then For serving read as one undifferentiated run exactly where someone is cooking from
  it. The walk returns both kinds of boundary per line and lets each surface word them (a bare
  caption in the panel, `For the mash:` in a share), because the wording is all they disagreed
  about. **A recipe boundary resets the section walk**: two recipes' section labels are separate
  vocabularies that happen to collide, so a component opening with "Sauce" under a root whose last
  line was also "Sauce" gets its own heading rather than reading as a continuation.
- **The same ingredient under two headings is two rows** (`ingredientDedupeKey`, #2917). The add
  paths (import, paste, the add field) used to drop any line whose catalog key the recipe already
  had, so carnitas with garlic under "For the marinade" and again under "For the sauce" lost the
  sauce's garlic on import, with both rows shown ticked in the review. The dedupe is now keyed on
  the catalog key plus section, prep and purpose, the three fields that say which *use* a line is;
  "flour" and "flour for gideong" are two lines as well. The amount is left out on purpose: a new
  amount under the same heading is as likely a correction as a second use, and the add field names
  the row that blocked it instead of guessing. Two rows sharing a key was already a shape every
  reader handles, because a composed recipe produces it: `classifyPlanned` sums them, cost and
  nutrition are per line, and `stepIngredients` gives a name two lines share no amount.
- **An import review says which rows won't go in, before the tap** (`blockedReviewRows`). With the
  amount out of the key, "3 tbsp olive oil" and "2 tbsp olive oil" under one heading are still one
  line, so the second is dropped on Create. The review shows it unticked with the add field's own
  wording (`alreadyInRecipeNote`) naming the row it repeats, the same way a row a component covers
  is unticked with a note. It walks the ticked rows through the store's own test in the store's
  own order, so what it names is exactly what `mergeIngredients` drops, and unticking the first row
  frees the second. `RecipeExtractSheet` runs it against the recipe's existing rows as well, since
  a line the recipe already has is dropped by the same merge.

**`RecipeStep.section`/`Recipe.emptyStepSections` are the same model, one field over — "For the
sauce", "For the tofu" as headings over the method instead of the ingredient list.** Every helper
above (`sectionsOf`, `allSectionsOf`, `sectionsFromMergedOrder`, `parseEmptySections`) is generic
over `{ id, section }` and is reused verbatim rather than duplicated; `RecipeDetailScreen` builds
its own merged step+heading list (`mergedStepRows`) the same way it does for ingredients, and
`useRecipeStore`'s `addEmptyStepSection`/`removeEmptyStepSection`/`reorderSteps` mirror
`addEmptySection`/`removeEmptySection`/`reorderIngredients` exactly, `save()` reconciling
`emptyStepSections` against `steps` the same way it does `emptySections` against `ingredients`.
Two differences, both because `RecipeStep` predates this field and already follows the
absent-not-null convention `timerSeconds`/`note` use: `section` is `string | undefined` rather
than `RecipeIngredient`'s mandatory `string | null`, so `withStepSection` (`useRecipeStore.ts`)
drops the key entirely on clear rather than writing `null`; and a step's own numbering
(`mergedStepRows`' `number`) is stamped during the merge rather than read off `SortableList`'s
`displayIndex`, since a heading occupies a slot in that list too and "Step 3" has to count steps
only. `cookSteps` (`cookMode.ts`) carries the same one-pass inference into cook mode, resetting at
every dish boundary for the same reason `ingredientHeadings` does.

## Linking an ingredient to an existing item (`CatalogLinkPicker.tsx`)

`RecipeIngredient.nameKey` is always *derived* from `name` (`groceryNameKey`, never written
directly — see `docs/arch/groceries.md`'s "the join is nameKey and nothing else"), so an imported
or hand-typed line that spells a thing slightly differently than the catalog does mints a second,
near-duplicate row instead of resolving to the one you already have. `CatalogLinkPicker` is a
fuzzy search over the catalog (`rankGrocerySuggestions`, the same ranking `GroceryAddField` uses)
that a line can open to fix that.

- **Picking a result renames the line to the catalog item's own name; nothing writes a key.**
  That's the same `commit(item.name)` convergence `GroceryAddField`'s suggestions use — the
  existing derivation takes it from there, so this needed no schema change and no
  `nameKeyOverride` field. Don't add one; it would be a second way to say the same thing and the
  two could disagree.
- **It's the same component in both places it's offered**: the import review row
  (`ExtractedIngredientRow`, behind a link icon that also reports whether the line as typed
  already resolves to something) and the manual editor (`RecipeIngredientSheet`, behind a "Link
  to an existing item" action). One picker, not two, for the same reason the ingredient/section
  pickers elsewhere in this doc are shared rather than duplicated per host.
- **It doesn't replace the "Did you mean" nudge.** That one is a zero-interaction correction
  offered inline; this picker is the explicit tool you reach for when the nudge has nothing, or
  has the wrong thing. What the nudge *is* widened once — see below.

## Which lines resolve, said out loud (`ingredientCatalogMatch.ts`)

`nameKey` is an exact match and nothing else, which is right for a stored pointer every reader
trusts and is why plural tolerance lives in `matchWeight` rather than in `groceryNameKey`, "where
merging two shelf items would be permanent" (a singular and its plural are the one exception, and
they are resolved rather than keyed — see "Singular and plural are one row" in
`docs/arch/groceries.md`). The cost was that nothing ever *said* whether a line
had crossed the bridge: a line one character or one leading word off read exactly like a line
naming something genuinely new, and the only way to find out was to open each one. #2061 was
someone watching "skyr" offer to create itself while a Skyr row sat in the catalog.

This module is the other half — everything the exact join can't say, computed at read time,
offered, never written. Six tiers, strongest evidence first: an exact key (`linked`), its own
singular or plural (`linked` too, `reason: 'plural'` — the catalog resolves that pair to one row
itself, so there is nothing to offer), then `suggestShorterCatalogName`'s confirmed leading-word
trim, a whole-word prefix ("greek yogurt plain" → Greek yogurt), `rankGrocerySuggestions`' own
ranking, and finally a single character's difference.

- **Nothing here writes, and there is still no second key field.** Taking a suggestion renames
  the line to the catalog item's own name and lets the existing derivation follow — the same
  `commit(item.name)` convergence `CatalogLinkPicker` and `GroceryAddField` both use.
- **The one-edit tier refuses ambiguity rather than ranking it.** Beet, beef and beer are all one
  substitution apart and all real, so a tie suggests nothing; names under four characters are
  skipped outright, since at three "ham"/"jam"/"yam" are all within one edit. It is not Damerau —
  a transposition counts as two edits and is declined — because the picker is still there for
  anything this won't guess at.
- **`unknown` is not a defect.** Most ingredients are bought once and never need a row, so the
  review sheet lists them and says so rather than presenting them as work.
- **The badge and the sheet read the same call.** The row's pill is a signpost to
  `RecipeIngredientSheet` (the same "not a second place to accept" rule the split pill follows),
  so a row promising "Skyr?" that opened onto a sheet with nothing to accept would be the worst of
  both. The sheet's own "Did you mean" is this call, not `suggestShorterCatalogName` alone.
- **Only a line with something to act on is badged.** An exact match is the healthy common case
  and an unplaceable line is the other one; marking either would put a glyph on most rows to say
  "nothing to do here". The `N of M in your groceries` count above the list is where a
  well-matched recipe says so, and it doubles as the way into the review sheet so the batch pass
  needs no menu item. A badge is suppressed while a split is offered, the same mutual exclusion
  the split pill and the "or manchego" caption already keep.
- **Only a paste gets the banner.** Adding one line at a time already shows its own answer where
  you are looking; a paste is the case where six rows land at once and nothing says which the app
  could place.

## Quantities (`quantity.ts`) — the one place a quantity string is read

`quantity` is free text everywhere it's stored (`RecipeIngredient.quantity`, `GroceryItem.quantity`,
`ItemShopLink.lastPriceQuantity`) and that hasn't changed — this is **a parse-on-read value type, not
a migration**. What it replaced is six modules that each pulled a leading amount out of the same
strings and each had its own idea of what "unreadable" meant (#1671). `parseQuantity` is now the only
reader; the scaler, the converter, the price comparison, the substitute ratio, `mergeQuantities` and
`parseGroceryInput`'s container gate are transformations over one type.

- **`raw` is what renders whenever `amount` is null**, so "a pinch" behaves exactly as it always did
  and no caller needs a refusal branch of its own.
- **`amount === null` is every refusal, stated once**: no leading number, the `x2` notation, and a
  percentage ("2%", which is part of a product name). That last one is the single behaviour this
  extraction changed — `mergeQuantities` used to read `%` as a unit and sum "2%" + "2%" to "4 %",
  where scaling, converting and comparing all already refused it.
- **`countNotation` deliberately leaves `amount` null.** Scaling is the only reader with a use for
  `x2`; every other one refused it before the type existed and gets that refusal for free.
- **`container` carries both a size and a count**, because the leading number of "14 oz can" is the
  tin's size and of "2 14 oz cans" is how many tins. `sizeText`/`sizeUnit`/`word` are verbatim: the
  two modules allowed to do arithmetic on a quantity both leave a container's size exactly as
  written, so it is carried rather than restated.
- **`rest` is kept alongside `unit`**, and that isn't redundancy: `substituteQuantity` compares the
  *whole* tail so a per-clove ratio can't take "3 cloves, minced", and `SubstituteSheet`'s hint names
  back what the user typed.
- **It is typed through one field, `AmountUnitField` (`amountUnit.ts`), wherever a recipe-side amount
  is asked for**: an ingredient's "How much", a substitute's ratio, a blank's amount and each pick's,
  and a used recipe's Amount used and makes. A number and a unit from the `ChoiceMenuChip` menu, read
  from and written back to the same string, so nothing downstream changed. Free text let an amount be
  typed that the arithmetic couldn't read, with nothing to say so. The menu ends in "Something else",
  which hands back plain text, because "1 14 oz can" and "to taste" are real amounts; a saved amount the
  menu can't read opens there as written rather than being reshaped, and long spellings ("2 tablespoons")
  open on their menu entry. Left as free text on purpose: the grocery quantity (amounts there are mostly
  bare counts and packs, and it is typed fast on the list), the import review's pills (they hold what was
  read off a page, to be corrected), and a nutrition panel's serving size (printed text, "2/3 cup (55g)").
- **A shared parse is not a shared licence.** What each module may *do* with the result is still its
  own rule, written where it lives — scaling never converts, conversion is display-only and marks
  `≈`, `mergeQuantities` still won't collapse units that merely measure alike.

## Scaling (`recipeScale.ts`) — halving and doubling a recipe

**This is the one place in the app that does arithmetic on a `quantity`**, and the only reason it's
allowed to is that it's narrow by construction and always reached through a factor the user picked.
Everything in `mealPlanGroceries.ts`'s header note still holds for every other reader.

The four rules that make it safe. `scaleQuantity` enforces rule 2 itself; rules 1, 3 and 4 (the
leading amount, the refusals, the rationals) live in `quantity.ts`, which `recipeScale` reads
through, so what's left in `recipeScale` is the multiplication and the shapes it renders back:

1. **Only the leading amount is ever touched.** Unit, size clause and container word carry through
   verbatim, apart from pluralising off a closed table.
2. **No unit conversion, ever.** "500 g" doubled is "1000 g", not "1 kg". Scaling multiplies a
   number the user gave, so it has to hand back the same measurement they wrote — "1000 g" is
   unidiomatic, never wrong. Converting is a *different request*, asked separately in Settings and
   answered separately at render time — see Unit conversion below. Nothing in `recipeScale` may
   convert.
3. **A quantity whose amount doesn't parse passes through verbatim and flagged** (`scaled: false`).
   "a pinch" doubled is "a pinch", and the UI says so (`describeUnscaled`) rather than inventing
   "2 pinches". Coverage is ~95% of the quantity strings this app produces; the refusals are the
   feature, not a gap to close by guessing.
4. **Arithmetic is exact rational**, so "1/3 cup" tripled is exactly "1 cup" and halved is
   "1/6 cup" — never "0.99" or "0.17".

- **The sharp one: `14 oz can` doubled must become `2 14 oz cans`, not `28 oz can`.** That string is
  one can of a given size, so its leading number is the *size*, not a count — scaling it changes
  what you buy. Halving it refuses outright, having no expression in that notation. Both container
  shapes are recognised by `parseQuantity` (`Quantity.container`) rather than by each reader, so the
  parser and the scaler can't come to disagree about what a container line is.
- **A scaled string is for reading and shopping; anything summing it measures the line as written and
  multiplies by the factor** (#2918). The notation above is lossy by design: a `14 oz can` at 1.5x is
  left as one can, `1 lb 2 oz` isn't scaled at all, and doubled cans read as a count rather than a
  weight. Cost and nutrition, for one recipe and for a planned week alike, relate the unscaled line
  and multiply after, which is exact wherever scaling works and right where it refuses. A planned
  row carries what they need as `PlannedIngredient.unscaled`, since its own `quantity` is the list's
  text. A counted sized container ("2 14 oz cans") is read as count times size by both
  (`measureLineAmount`), so a recipe written that way relates to a price or a panel by weight.
- **Plural is `> 1`, not `!= 1`** — "1/2 cup", "1 1/2 cups". A unit that isn't in `UNIT_PLURALS`
  passes through uninflected ("2 bulb"), which is the same trade `groceryParse`'s unit whitelist
  makes: slightly wrong grammar in the user's own word beats "2 pinchs".
- **A factor is a fact about a cooking, not about the dish.** `MealPlanEntry.recipeScale` persists it
  per planned meal (doubling Sunday's chili must not double the recipe, or every other meal that uses
  it as a component); the recipe screen and the add-to-list sheets hold it in view/sheet state and
  write nothing. **Never store it on `Recipe`.** `bulkReplaceItem` deliberately keeps the scale while
  resetting `recipeChoices` — a choice group belongs to the recipe that defined it, but "feeding
  eight on Sunday" survives a swap of what's being cooked. What it keeps is the **servings**, not
  the multiplier (`rescaleForRecipe`): 2× a pasta that serves 2 is four servings, which is 1× of a
  soup that serves 4, and carrying the 2× over unchanged made it eight. Where either recipe states no
  servings the factor is kept. A meal that was never scaled names no head count either, so the new
  recipe starts where planning it fresh would: the household size below when one is set, as written
  otherwise. (Before the household size existed this read "the factor is kept" for that case too,
  which is still what happens with it unset.)
- **Planning or cooking from the recipe's page takes the page's setup with it** (`recipeSetupDraft`,
  `cookRecipeNow.ts`): Plan, Made it › Log as cooked, cook mode's Log as cooked and the plan offered
  after a scaled shop all write the scale, picks and replacements on screen to the meal. Without the
  scale a double batch was logged as a single one, and the weight entered in the recap was divided by
  the wrong number. **Only what the person changed is passed**: 1× with nothing picked is how every
  recipe opens, so it is not an answer and leaves the household's scale, or whatever a meal already
  planned for today holds, alone.
- **A household size is where a planned recipe starts, never what it is** (`householdServings`,
  "Usually cooking for", #2910). `planMeal` turns it into the new meal's factor through the recipe's
  own servings (`householdScale`), so a household of four planning a recipe for two gets 2× without
  a trip into the meal's sheet. It is **0, not set, by default**, which keeps "a plan is allowed not
  to have answered how much you're making" the default answer. It stays as written wherever there is
  no head count to divide by (no servings stated) or nothing to change (the household falls inside
  the recipe's stated range), and it is per meal from then on: changing the setting rescales nothing
  already planned, and the meal's own chips and stepper still change it. A per-recipe "last time you
  made this for N" was the other option and was rejected: one party night would silently set the
  size of every later plan of that dish, where a stated household size is one number the person
  chose and can see in Settings.
- **Factor chips are the floor, a servings stepper is layered on where it can be.** `Recipe.servings`
  is nullable and plenty of recipes never had one, so the chips (`RECIPE_SCALE_FACTORS`: ¼× through 3×) are what's always
  available. When a recipe does know its own count, `RecipeScaleChips` also renders a `CountStepper`
  targeting servings directly — the open-ended-number case this app otherwise reaches for a stepper
  over a chip row for (see `CountStepper`'s own doc comment). `recipeScale.factorForServings`/
  `targetServingsFor` are the two-way conversion, capped at the same 99 `RecipeEditor` caps
  `Recipe.servings` at. Both controls write the same `value` factor — picking a chip moves the
  stepper, typing a target usually deselects every chip, since most targets aren't a preset.
- **This reopened `parseQuantityAmount`'s refusal of fractions**, which used to be a documented
  decision. It had to: a halved recipe *produces* "1 1/2 cups", so every merged shopping row would
  have degraded to `mergeQuantities`' rule-5 list. `mergeQuantities` now also compares units by
  identity (`unitKey`) and agrees the summed unit with the total, because scaling generates both
  "1/2 cup" and "2 cups" itself and a raw string comparison would list two measurements of one thing
  side by side. It still never collapses units that merely measure alike — "g" and "kg" stay two
  units, since merging those is rule 2 again.

## What a cooked dish weighs (`Recipe.cookedWeightG`, `mealLog.ts`)

Logging a plate of something you cooked used to have one answer: how many servings of it you
had. That is an estimate about how evenly a dish got divided, dressed as a measurement, and a
dish that never named a servings count could only be logged in fractions of the whole thing.
`Recipe.cookedWeightG` is what the finished dish weighs, and a plate weighed against it is
arithmetic instead: the plate over the dish is the fraction of the dish that was eaten, applied
to figures `recipeNutrition.ts` already produced.

- **The weight is a fact about the dish, not about one cooking.** It lives on the recipe, and a
  scaled cooking converts at the boundary: `asWrittenCookedWeight` divides on the way in and
  `cookedDishGrams` multiplies on the way out, so weighing a doubled batch at 1,450g stores 725.
  Both halves are in `mealLog.ts` next to each other precisely so they can't drift. A per-cooking
  weight on `MealPlanEntry` was the other option and was rejected: it is a second number to keep
  in step for a variation (a batch that reduced further than usual) small next to the servings
  guess this replaces.
- **It is asked for in the cook recap, once, where the scale is.** `CookRecapSheet` gets a
  section, gated the way every other section there is gated on its own subject: no recipe to
  remember it on, a weight already recorded, or a dish whose nutrition rollup declines all mean
  no question. That last one is the load-bearing gate — a weight is only ever a fraction applied
  to figures, so without figures it measures nothing. `RecipeEditor` has the same field for
  anybody who weighed it afterwards, and `RecipeDetailScreen` carries a third copy of it: the
  page's own weight caption is a tappable row rather than only a read-out, so setting or
  correcting it doesn't mean leaving the page for Edit. All three write through the same
  `setCookedWeight`/`clampCookedWeight` pair, and the detail screen's field always reads and
  writes the as-written grams (`recipe.cookedWeightG`), never the scaled figure its own caption
  shows when the scale chips above it aren't at 1×.
- **Nothing else is derived from it.** No calorie density, no "the serving you should have had",
  no weight goal. The rule `docs/arch/health-data.md` sets for the user's own weight holds for
  this one: it scales figures that already existed and stops there. `servingGrams` is the one
  reading beyond the fraction, and it only divides the dish by a servings count the recipe
  already stated, to say what a serving comes to.
- **A plate heavier than the dish is refused rather than logged.** 3200 typed for 320 is a typo,
  and a helping ten times the dish is the write-side failure `docs/arch/health-data.md` describes:
  nothing downstream would ever question it. Same posture as the rest of the nutrition tree —
  refuse rather than approximate.
- **The Backfill screen carries it as a fourth recipe field** (`recipeBackfill.ts`), and it is the
  odd one of the four: a serving count and a cook time are things you know about a recipe, while
  what the finished dish weighs is something you find out with the pan on a scale. It is in the
  pool anyway, because a queue is the only way to fill in the dishes you have already weighed
  once, and "Don't ask again" is one tap for the ones you never will.
- **A container in the fridge gets the same treatment** (`Leftover.weightG`). Weighing a tub on
  the way in is the container's half of this: the tub against the dish's own cooked weight is the
  fraction of the recipe it holds, so finishing it as eaten opens the log offer on that weight
  rather than on "1 serving". It is per container rather than per cooking, because that is what a
  scale can answer (two tubs off one pot are rarely halves), and the sheet asks for it only where
  it would be used: one container at a time, and only one that came off a recipe. Half a takeaway
  has nothing to divide by. The weight rides `PendingMealLog.grams` as the figure the prompt
  **opens on**, never one it writes: a container picked at by somebody else held less than it was
  logged with, and the whole posture of that prompt is to offer.
- **A pot's weight is taken off before the figure is stored, and never stored itself.** Cookware
  (`src/utils/cookware.ts`, `useCookwareStore`, picked through `CookwareWeighIn`) keeps each pot's
  empty weight so a dish can be weighed with the pot on. The four weight fields (cook recap, recipe
  editor, recipe page, leftover container) subtract through `useWeighIn().convert` and write the
  food alone, so `cookedWeightG` and `Leftover.weightG` mean what they always did and nothing
  remembers which pot a dish was weighed in. A reading at or under the pot is refused with the
  reason, never clamped. With cookware saved, leaving the field no longer commits a typed number
  (a reading typed before its pot is picked would save as the dish); Done, submit and closing do.
- **Servings do not go away.** A dish nobody has weighed is logged in servings exactly as before,
  and a weighed dish that also states servings offers both, weight first (`LogMealPrompt`,
  `FoodLogEntrySheet`). What changed for the servings path is that it now records grams too when
  the dish has been weighed, since the dish's weight over its servings count says what one of
  them weighed.
- **The recipe page says what the dish weighs** (`describeCookedWeight`), beside the cost and
  nutrition captions and scaled with the same chips. It carries no "≈": that figure came off a
  scale rather than through a coverage floor. The serving half of the line does say "about",
  because dividing a dish by four assumes four equal plates, which is the assumption weighing a
  plate exists to avoid.

## Unit conversion (`unitConvert.ts`) — showing amounts in the reader's units

The `unitSystem` setting (`asWritten` / `metric` / `us`, default `asWritten`) shows a quantity in
the units the cook thinks in: "1 lb" read as "≈450 g". It is the second module allowed to do
arithmetic on a `quantity`, and it does the one thing scaling's rule 2 forbids — which is the
point. Scaling multiplies a number the user gave and owes them the same measurement back;
converting is the user asking, in Settings, to be shown a *different* measurement of the same
amount, and answering that in the unit they already had answers nothing.

- **Display only, and that's the whole safety argument.** Nothing is written back. Every call site
  renders `convertQuantity(...).text` over a stored string it doesn't touch, which is why the
  **editable fields deliberately don't convert** (`RecipeIngredientSheet`, `GroceryItemSheet`) and
  neither do the previews of text about to be *saved* (`RecipeExtractSheet`, `RecipeCreateSheet`,
  `GroceryAISheet`, `GroceryAddField`'s live token). A field you're about to write has to show what
  will be written. Every read-only display converts (grep `convertQuantity` for the current set:
  the recipe screen's ingredient rows, the add-to-list sheets, `GroceryRow`, cook mode and its
  recap, the share text, and the step-text amounts among them).
- **Converted text is always marked `≈`**, because every conversion here rounds (below). One
  character at every render site, rather than a styling change at each one — and it's what stops a
  converted number reading as the recipe's own words. On `RecipeDetailScreen` a converted pill also
  takes the same tint a scaled one does, since both mean "the app's number, not the recipe's".
- **Scale first, convert second.** The multiplication is exact and the conversion rounds, so
  rounding last is the only order that doesn't compound.
- **A closed table, never a guess** — mass and volume only, keyed by `unitKey` so both inflections
  land on one entry. A count ("3", "x2", "4 cloves"), an unparseable amount ("a pinch") and a unit
  not in the table all pass through verbatim and flagged, exactly as scaling's rule 3 does. **A
  container's size never converts** either ("14 oz can" stays), recognised as the same
  `Quantity.container` the parser and the scaler read: "≈400 g can" is a product nobody sells. `oz`
  is mass and only mass — the parser has no "fl oz", so there is no ambiguous ounce.
- **Rounded to what a person would write**, which is the half that makes it useful and the half that
  makes `≈` mandatory: 1 cup is 240 ml, not 236.59. Metric rounds to a step that widens with
  magnitude; US snaps to a cooking fraction and **refuses to when none is close enough**, saying
  "1.1 lbs" rather than claiming the "1 lb" it isn't. Thirds are a *volume* denominator only — a
  measuring set has a 1/3 cup, and "3 1/3 lbs" is not a number anyone weighs to. The two tolerances
  differ for the same reason (a cup is loose, a scale isn't), and that asymmetry is deliberate: at
  the volume tolerance, 1.5 kg would render "3 1/2 lbs", nearly 90 g out.
- **A merged quantity is converted part by part** (`MERGE_SEPARATOR`, what `mergeQuantities` emits when it
  won't add two measurements together), with one `≈` on the front. Converting only the leading
  measurement would leave the rest of the string as a stray tail.
- **The one same-system case: a cup or tablespoon with no measuring-set fraction steps down a
  level.** Scaling can turn "1 cup" into something like "1/5 cup" (see `recipeScale`'s rule 3 and
  4 — exact rational arithmetic, no guessing), and a fifth is not a fraction any cup or tablespoon
  in a real measuring set is marked with. `stepDownUsVolume` catches this under the `us` system
  setting: below a whole cup (or tablespoon), if the amount's denominator isn't in
  `VOLUME_DENOMINATORS`, it re-expresses the amount one unit down — cup to tablespoon, tablespoon
  to teaspoon — by **exact** multiplication (a cup is exactly 16 tbsp, a tablespoon exactly 3 tsp),
  never `renderUs`'s tolerance-based snap, which exists for an amount that was already approximate
  going in and would misreport an exact 3.2 as "3 1/3". It still gets `≈`, exact or not, because
  it's still the app re-expressing an amount the recipe didn't say. Bounded to under a whole unit
  on purpose — "2.4 cups" stays in cups, since spreading it as "2 cups + 6 2/5 tbsp" is a mixed-unit
  feature this doesn't attempt.

## A line's weight beside its measure (`lineWeight.ts`)

A recipe line written in cups, spoons or pieces shows a weight under its quantity pill on
`RecipeDetailScreen` and in both of `CookModeScreen`'s ingredient lists ("4 tbsp" over "≈57 g")
whenever the ingredient's catalog food can say what that measure weighs. The shared recipe and the
copied ingredients carry it too, in parentheses after the name ("4 tbsp butter (≈57 g),
softened"), so what's sent matches the page; `shareText.ts` takes the lookups as an option
(`weights`) rather than reading a store. Every surface calls `ingredientWeightText` with the scaled
amount *before* unit conversion, since weighing an already-rounded figure compounds the rounding.

- **Only from the food's own portion table**, through `gramsForLine`, the same function the
  nutrition rollup uses. No global density, and every refusal it makes (a chopped cup vs a sliced
  cup with no prep to pick, a bare count against small/medium/large) is a missing caption here. A
  portion the user weighed themselves (`FoodPortion.custom`, the "weigh it" remedy) counts the same
  as a stated one, so weighing a spoonful once puts a weight on every recipe using that food.
- **No caption for a line already written as a weight, or for a range.** `gramsForLine` takes a
  range's low end, which is right for a calorie count and wrong for a caption that reads as the
  whole line's weight.
- **Whole grams, not `roundMetric`'s steps** (`formatScaleWeight`). The steps are for restating a
  recipe's measure the way a chart prints it; this is a number somebody pours to, and a cup they
  weighed at 125 g must not read back as "≈130 g". A `us` reader gets ounces and pounds.
- **Display only.** Nothing is written to the recipe, same posture as unit conversion above.

## Cook mode (`cookMode.ts`) — the method one step at a time

Every other kitchen surface here is built for *preparing* to cook. This is the twenty minutes of
doing it: mise en place first, then one step at a time, full screen, the screen held awake, the
cook timer in reach throughout. It is a **read plus one timer**, no schema change and nothing
written — `cookSteps` derives the method, `CookModeScreen` draws it, and position and the
ingredient panel's fold die with the modal.

- **Mise en place is screen `-1`, not a step.** `CookModeScreen` opens on a full read of
  `flattenRecipeIngredients` — the same list the tray's collapsed panel shows mid-step, just the
  main event instead of folded behind a header — whenever there's anything to gather; a recipe
  with a method but no ingredient lines skips straight to step 1. It isn't step 0 of `cookSteps`,
  because it isn't a step of the method: it doesn't advance `describeStepPosition`'s count or the
  progress bar, and the tray's own ingredient panel hides while it's on screen rather than showing
  the same list twice. Step 1's Back returns to it instead of sitting disabled at the start of the
  method, and it's what the sheet reopens on next time, the same "one sitting" reasoning that resets
  the step position on close.
- **It reads the nodes, not a fourth flatten.** `cookSteps` walks `cookedDishes` — the same
  component walk, the same once-per-recipe rule, the same choice resolution the ingredient and
  prep-task flatteners take. Writing a `flattenRecipeSteps` beside them would be a fourth copy of
  one walk to keep in step.
- **The order is the walk's, root first, and the boundary is *said* rather than guessed.** Nothing
  here knows that the mash wants boiling before the steak is seared, so an interleave would be
  asserting a schedule nobody wrote. A step from a component carries `whole: false` and renders
  under that component's name instead.
- **`notes` is the fallback, per node.** Every recipe predating `Recipe.steps` has its method in
  `notes`, so a cook mode reading only the structured list would be inert for most of the box.
  `stepsFromNotes` splits on blank lines when the blob has any and on newlines when it hasn't (a
  method typed as paragraphs wraps its own lines; one typed per line has no blanks to find), and
  takes a leading "1." off because cook mode numbers the steps itself. **A blob with no line
  breaks is one step** — sentence splitting is the tempting third rule and it's wrong, because
  "add 1.5 cups" and "Mr." are what it does to a real method. One long step is unhelpful; half a
  sentence is misleading. It is display only: nothing is written back, and a bad split is fixed by
  writing real steps. **Once a recipe has steps, its notes are the cook's tips, not the method**, so
  cook mode shows them in a collapsible Notes panel in the tray (`cookNotesPanel`), and the panel
  is withheld while the notes are being read as the steps, or the same text would appear twice.
- **The cook timer is the recipe's own**, through `useRecipeTimer` — the hook that now owns the
  clock, the derivation against it and the four store calls for *both* of a recipe's timers.
  `RecipeDetailScreen` reads through the same hook, so "start it here, log it there" is structural
  rather than a promise; a second stopwatch that merely looked alike would have a cook running two
  and logging one. It takes an undefined recipe so a screen can call it above its own "the row is
  gone" guard — and `CookModeScreen` mounts only while it is up, so its interval stops with it.
  **The prep timer is the same hook**, drawn above the cook row on the mise en place screen and on a
  step only while it is running or paused (`showsPrepRow`), so a cook who never times prep pays no
  footer space. Start cooking pauses a running prep timer before starting the cook one
  (`startCookingPlan`), so the two never count the same minutes.
- **The either/or picks are made here, not before.** Cook mode used to resolve every group to its
  default and ignore the recipe screen's chips, so the only way to cook the jalapeño version was to
  remember to pick it before pressing Cook, and forgetting meant backing out and starting over.
  `CookModeScreen` takes the recipe screen's `choices` through `useCookModeStore` and hands every pick
  back (`onChoicesChange`), one state rather than a copy, so what's picked at the stove is still the pick for the cost,
  nutrition and food-log reads afterwards. Mise en place shows every group above the list it
  changes; the mid-step ingredient panel shows only the ingredient groups, because swapping a
  *component* rewrites the method under the step being read, and that belongs one Back away on the
  mise en place screen. `cookSteps` gets the same resolution, so a component pick changes the steps
  too. Opening a recipe from a planned meal seeds the screen from `MealPlanEntry.recipeChoices`
  (the `choices` route param), and its scale from `recipeScale` (`scale`), whether it was opened
  from the Meal Plan screen or from the meal's own task on Today (whose link names the entry and
  resolves it when tapped, `plannedRecipeParams`); nothing picked on the recipe screen or in cook
  mode is written back to the entry.
- **Quantities are the panel's, never the step's.** The ingredient panel runs the same
  scale-then-convert pipeline the recipe row does (exact multiplication first, rounding conversion
  second), so a halved recipe reads correctly mid-step. Nothing parses an amount back *out* of a
  sentence: what a step says about an ingredient it names comes from that ingredient's own line,
  through the same pipeline — see Ingredient references below.
- **Nothing is ticked off by itself, but finishing offers.** Done on the last step logs nothing —
  logging a cook time is the timer's own ✓, the same call `timer.ts` makes about a countdown. It
  used to close the sheet as well, which left the cook back on the recipe screen with the
  leftovers and pantry questions behind an unlabelled flame in the header. So it now opens an end
  screen (Back returns to the last step) whose primary button is **Log as cooked**, the same
  `cookRecipeNow` the recipe screen runs, with Add to food log beside it where the recipe's
  nutrition is known. Both are offers a person taps, never a write on Done, and both close cook
  mode in the same handler that raises their sheet, so the recap and the food-log prompt (mounted
  in `AppNavigator`) are never siblings of a visible cook mode. On the recipe screen the same two
  verbs sit behind one labelled "Made it" control rather than two glyphs; it is a menu even when
  only one of them applies, because `lastCookedAt` steers suggestions for weeks and a stray tap on
  a header icon shouldn't move it.
- **The oven temperature is a line on mise en place, not a step.** `Recipe.ovenTemp` + `ovenTempUnit`
  (`src/utils/ovenTemp.ts`) is one number for the whole dish, drawn by `CookModeScreen` as a
  "Preheat oven" row in its own card above the ingredients, tickable like them (the same
  `gatheredLines` mark, keyed `oven:<recipeId>`). `ovenSetupsFor` walks `cookedDishes`, so a component with
  its own temperature gets a row named for its dish and one on the road not taken gets none. A recipe
  whose only mise en place is a temperature still opens it. **Stored as written, converted only on
  display** like an amount: `ovenTempFor` follows `unitSystem` and rounds a conversion to the dial's
  own steps (25°F, 10°C), since a cook sets 350 or 180, never 176 or 356. A temperature outside what an
  oven does (`cleanOvenTemp`) is refused, not clamped, and the editor says so while it's typed. A
  recipe that changes the heat mid-bake keeps that in its steps; this exists so the preheat is said
  before step one. **A recipe that preheats late says which step** (`Recipe.ovenTempStepId`, a step
  id so reordering keeps it, cleared by `removeStep`): the mise en place row becomes an "At step N"
  information row with a clock in place of the checkbox, and that step carries a "Preheat oven to
  350°F" chip. `ovenSetupsFor` resolves it against the `cookSteps` being read, so a pointer to a
  deleted or pick-hidden step reads as the start, never as an oven that is never turned on. The
  extractor returns `ovenTempStep` (1-based, only a later step, only against its own `steps`, so it is
  dropped when a page's separately-read steps are in use). Imports fill it (`ovenTemp` on `ExtractedRecipe`, the unit never converted by the
  model) and the page's own schema.org data has no such field, so the offline reader leaves it null.
- **Ingredient lines carry two separate marks, as screen state only.** Mise en place's check means
  "out on the counter" (`gatheredLines`, accent, the line stays at full strength) and the tray's means
  "used" (`checkedLines`, gold, struck through, counted in "N left"). Setting something out is not
  using it, so neither reads the other. Both are keyed by node and line id so a pick that reshuffles
  the list can't move a mark. They write nothing to the recipe, pantry or list; both reset on close
  except while the cook timer runs, the same rule as the step position.
- **Leaving does not cancel a cook; the header's trash button does.** Closing with the X keeps the
  cook timer running, because stepping away mid-cook is the ordinary case. Abandoning one is
  `cancelCook` in `CookModeScreen`: it appears only while the timer has time on it, asks first
  (`recipeTimerResetPrompt`), then resets the recipe's cook timer without logging, clears that recipe's
  step timers and closes.
- **`useKeepAwake` is called from inside the Modal's content** (`ScreenAwake`), not at the top of
  the sheet: the sheet stays mounted with `visible` false, and a lock taken there would hold the
  phone awake for the rest of the session. `expo-keep-awake` was already in the tree as one of
  `expo`'s own dependencies and is autolinked with the rest of them, so declaring it needs no
  config plugin and no fresh build.
- **Cook is the third footer verb on the recipe screen**, beside Plan and Add to list — the one
  that happens *now*, so it leads, and hidden outright when the recipe has neither a method nor
  ingredients rather than offered greyed out. A recipe with ingredients but no steps (one saved
  before steps existed) still opens it, onto the mise en place screen alone: no "Start cooking",
  since there is nothing to start. Its arrival is why the primary shortened to "Add to list": three buttons
  don't fit a 390pt line at the old label.

### Ingredient references (`stepIngredients.ts`) — the amount the step already implies

A method sentence names its ingredients but not their amounts, and the amounts sit in a panel the
cook folded away two steps ago. So a step's own words get a parenthetical after each ingredient it
names: what this cooking's amount comes to, and what a standing swap means you are actually
reaching for. `StepText` draws it in both places a step is read — cook mode's big one-at-a-time
text and the recipe screen's step rows — because the thing worth keeping identical is which half of
the sentence is the app's. It takes the accent colour and nothing else, the mark a scaled or
converted amount already carries on the ingredient row.

The parenthetical also carries the line's weight where the ingredient row has one ("2 1/4 cups,
≈280 g"), read through the same `ingredientWeightText` so the two can't disagree. It follows the
amount's refusals (a bare "1" gets neither) and is still given when the sentence already says the
amount, since the grams are the part it didn't.

Display only, like everything else here: the recipe row is untouched, the step's text is untouched,
and the amounts come from the ingredient lines rather than out of the prose.

The whole module is refusals, because the failure mode is a wrong number beside an ingredient in a
method somebody is following with their hands full.

- **The recipe's own vocabulary, and nothing else.** A step is matched against the lines of the
  recipe it is *written on* — a step of the mash against the mash's list — on the name the recipe
  gave the line, which for a swapped line is `swappedFrom` rather than what it now reads as: the
  method says "milk" because it was written before the swap existed. No lexicon and no stemming:
  nothing outside the recipe's own list can put a word under an amount. `stepNamesIngredient` is
  the one matcher, shared with `cookQuestions`' substitute chip — two opinions about whether a
  sentence names an ingredient would read as one of them having misread it.
- **A line also answers to a shorter form of its own name, through two closed tables.** A method
  rarely repeats a line's full name: the recipe says "2 chicken breasts" and the step says "slice
  the chicken", the recipe says "1 red bell pepper" and the step says "add the pepper". Strict
  matching alone is silent on most of a real method, which is why this exists rather than being
  the refusal it started as. `CUTS` comes off the end (chicken breasts, salmon fillets, pork
  chops) and `MODIFIERS` comes off the front (red, bell, rolled, fresh, unsalted, kosher). `CUTS` also holds "powder", so "the mustard" finds "mustard powder"; a plain line of the same name still outranks it. **Adjectives
  and cuts, never "the last word"** — that is the entire safety argument, since "soy", "olive" and
  "chicken" name what the thing *is*: "soy sauce" never answers to "sauce", so a step reducing a
  pan sauce cannot pick up the soy line's amount. "sweet", "hot", "smoked", "toasted" and
  "roasted" are left out of `MODIFIERS` for the same reason one level down — a sweet potato is not
  a potato. Two more guards: **an alias two lines share is dropped outright** ("olive oil" and
  "sesame oil" both offer "oil", so neither gets it — dropped rather than merged, because it was
  inferred rather than written), and **a line's real name outranks another line's alias**, so
  plain "sugar" belongs to the sugar line rather than to the brown sugar one. The residual is a
  step using a word the recipe never did: "season with salt and pepper" in a recipe whose only
  pepper is a bell one takes that line's amount. Wrong, and cheap.
- **Whole words, longest first, one per ingredient per step.** "brown sugar" beats "sugar" in a
  recipe holding both, and a claimed span is never matched into again, so the "sugar" line can
  still annotate its own standalone mention further along. One per *line* rather than per name it
  answers to, so "sear the chicken breasts, then slice the chicken" is one ingredient mentioned
  twice — and the same identity is what "spent across several steps" below counts on. Repeating it
  on the *next* step isn't repetition, since cook mode shows one step at a time; repeating it
  twice in one sentence is.
- **A name used as a verb takes nothing.** "Butter the dish" is a step about greasing a tin. The
  tell is the word after: an ingredient noun is essentially never followed straight by "the", "a"
  or "an" and a verb taking an object nearly always is, and the one noun reading of that shape is a
  trailing time clause ("serve over the rice the next day") where the name carries its own
  determiner. So a name with a determiner in front of it is a thing whatever follows it.
- **An amount the method spends across several steps says "in total".** A line's amount is what the
  *recipe* calls for, and pinning it unqualified to one of the four steps that use it is a claim
  nobody made. Saying it as the total is honest at every one of them, and it has to be said at
  every one of them because the cook can only see one. This is the load-bearing rule: it is why the
  whole method is read before any one step's parenthetical is written, and why there is no
  per-step version of this function.
- **A name two of one recipe's lines share loses its amount.** Which of the two salts a step means
  is unanswerable, and their sum is not what either line says. The swap survives where both lines
  agree on it, which is the ordinary case since a standing rule is keyed on the catalog item.
- **An amount the sentence already gives is not repeated.** "Add 200 g sugar (200 g)" is what a
  naive version prints. At 2x the same step correctly reads "Add 200 g sugar (400 g)", which is
  precisely the case this exists for, and the check finds nothing because the string genuinely
  differs. The swapped name gets the same treatment, so a step already saying "oat milk" isn't told
  to use oat milk.
- **A bare count of one says nothing.** "half the lemon (1)" tells a cook nothing the singular
  noun didn't, and the spread form is worse: "in total" implies an amount being divided and there
  is no unit for it to be divided into. Every other count says something ("carrots (3)"), and
  anything carrying a unit or a container always does ("asparagus (1 bunch)").
- **A mention with nothing to say still claims its span.** A line carrying neither an amount nor a
  swap produces no parenthetical, but it is matched and skipped rather than dropped from the
  candidate list — otherwise "sugar" would annotate the tail of an amount-less "brown sugar".

### Asking about a step (`cookQuestions.ts`) — the question the method raised

A method sentence is also where the questions come from. "Cook until the edges look dry" raises
"how dry?", "Fold the butter in" raises "what does fold mean?", and until now every cook read
that, picked up the same phone, and typed it into a different app — the same thing step timers
were built to stop. Cook mode asks it in place instead, with the one thing a general chat app
cannot have: the context.

- **The context is the feature, not the model.** `cookQuestionContext` carries the step, the steps
  either side of it, which component it belongs to, and the ingredient list *as this cook is
  working with it* — scaled then converted through the same pipeline the ingredient panel draws,
  with a standing swap named rather than hidden. Someone cooking at 0.5x asking "how long?" is
  asking a different question than the recipe answers, and someone whose milk line is already oat
  milk is owed that fact when the sauce won't thicken.
- **It asks; it never writes.** The answer is screen state, gone with the step — the same call
  cook mode already makes about the position and the panel's fold. Nothing rewrites the step,
  nothing starts a timer off the answer (a parse that *acted* is what `stepTimers.ts`'s `parseStepDurations`/`stepDurationOffers` refuse, and
  a model sentence is a weaker source than the recipe's own), and the recipe gains nothing until
  someone presses Keep.
- **One question, one answer, no transcript.** A scrolling log of turns is the shape this screen
  was built to avoid, and the kept note is what a second cooking actually wants. Moving off the
  step clears the answer *and* a half-typed question, which on the next step would be a question
  about something else.
- **It lives in the step's own scroll view, not a sheet of its own.** A running step timer and the
  Back/Next controls must not leave the screen to make room for a question, which is the same rule
  that put the timer stack in the footer. It also means there's no `pageSheet` swipe to guard
  against, and the question field is why that `ScrollView` now goes through
  `useKeyboardInsetScroll` rather than passing `automaticallyAdjustKeyboardInsets` bare.
- **The suggested questions are derived locally and deliberately dumb.** Two that almost any step
  can raise, plus a substitute question only when the step names something in the ingredient
  list — longest name first, so "brown sugar" wins over "sugar", and whole-word only, so
  "Butterfly the chicken" doesn't offer a substitute for butter. Generating them would cost a
  request to save a request, and a wrong chip costs a chip nobody presses.
- **The answer is capped at four lines, and the ceiling is the note cap itself.**
  `COOK_ANSWER_MAX_CHARS` *is* `RECIPE_STEP_NOTE_MAX_LENGTH` rather than a number of its own, so
  what was read is exactly what Keep can store; two clamps would file a shortened copy of the
  answer someone decided to keep. The prompt asks for two or three sentences and `max_tokens` is
  the backstop — not streaming, deliberately: a stream shows the model's first sentence before its
  last one exists, which for "is this chicken done?" means an answer that qualifies itself has
  already been read. The clamp cuts at a sentence end, then a word boundary, then with an ellipsis.
- **Nothing may *require* an answer, and nothing claims food is safe.** The system prompt has the
  model decline anything that isn't about the step on screen, refuse to invent an instruction the
  recipe doesn't give, and answer a doneness question with the temperature to check for rather
  than with reassurance.
- **`RecipeStep.note` is the one thing that persists, and only on purpose.** It's a plain note
  rather than a field naming where the text came from: by the third cooking, what matters is that
  the answer is there. Stored absent rather than null when cleared, like `timerSeconds`, so a step
  nobody kept one on round-trips byte for byte. A step read out of `notes` has no row to hold one,
  for the same reason its id is synthesized, so Keep isn't offered there. Cook mode shows a kept
  note without being asked (not having to ask again is why it was kept); the recipe screen's step
  row shows it too, and the field it is **typed and edited in** lives in that row's
  open-for-editing block beside the timer length. Keep is the commoner writer, but a note that
  could only ever arrive from an answer would be unwritable without an API key, and it is an
  ordinary note about the step either way. That field commits on blur rather than per keystroke,
  unlike the length stepper next to it, because a press is one discrete value and typed prose is
  not.
- **`cookHelp` takes Sonnet by default** (`aiFeatures.ts` says which others do), for the reason
  `receiptImport` gives: the cost difference per question is a fraction of a cent and the expensive
  failure is a confident wrong answer about whether something is cooked through. It has no
  on-device arm — a free question over a whole ingredient list wants world knowledge and more
  window than the ~4k on-device model has — so no key means no Ask button rather than a button
  that apologises, through the same `useAiRoute` pairing the grocery entry points use.

### Step timers (`stepTimers.ts`) — the time the step already names

A method sentence is where the number lives. "Cook, stirring occasionally, until mostly golden,
7 to 9 minutes" is a recipe telling you exactly what to set a timer for, and until now every
cook read that, picked up the same phone, and typed it into a different app. Cook mode reads it
out of the step and offers it as a chip; a tap starts a countdown that lives in the footer, rings
through a locked phone, and outlives the sheet.

- **It parses to *offer*, never to act.** Nothing starts a timer by itself and nothing is written
  back onto the recipe, which is the entire reason the parse can afford to be dumb about
  ambiguity: a false positive costs a chip nobody presses. A parse that *started* something would
  cost a burnt dinner. Same call `stepsFromNotes` makes about splitting a blob and
  `splitAlternativeNames` makes about "chicken or vegetable stock" — read it, show it, let the
  person finish the job.
- **A range rings at the short end.** "7 to 9 minutes" starts a 7-minute timer, because the alarm
  is a prompt to go and look at the pan rather than a claim that the food is done, and the early
  end is the only one of the two that can't already be too late. `StepDuration.maxSeconds` keeps
  the other end for the caption.
- **Words count as numbers.** The demo box's own steak step says "Sear three minutes a side", and a
  parser reading only digits is inert on a good share of a real recipe box. So are fractions in
  both notations ("1 1/2 hours", "1½"), "half an hour", "an hour and a half", and the abbreviations
  a method actually uses. There is deliberately **no bare `m`/`h`/`s`**: `parseTaskInput` can afford
  those because its "for …" anchor says a duration is coming, and a method sentence has no anchor —
  "5 m" in a recipe is a length more often than a time.
- **A floor and a ceiling, not a cleverer parser.** Under five seconds is refused, which is how
  "add a second layer" and "give it one second" are answered without teaching the parser what "a
  second batch" means. Over twelve hours is refused too: an overnight brine is a real duration and a
  terrible kitchen timer, and it wants a task with a reminder, which the app already has.
- **Lengths are deduplicated, and `Again` is why.** "3 minutes per side, then 3 minutes more" is one
  timer offered twice, and two identical chips read as a parser fault. A rung timer's own **Again**
  is the answer to a duration used twice, along with the second batch and the other side.
- **`RecipeStep.timerSeconds` is the override, and it replaces the parse rather than joining it.**
  It exists for the step whose sentence gives no time ("until the edges look dry") and the one whose
  wording the reading gets wrong; leaving the wrong chip next to the right one would defeat having
  set it. Nothing derived is ever written into it — a parse is a reading of the text and stays one,
  so a step whose wording changes gets a new reading rather than an old answer.
- **`StepTimer` is its own model, in its own settings-backed store, and a workout's rest shares it.**
  `StepTimer` is a union on `kind`: `RecipeStepTimer` (`kind: 'recipe'`, the step timers here) and
  `RestTimer` (`kind: 'rest'`, the rest between two sets, docs/arch/workouts.md). One store
  (`useStepTimerStore`), one clock and one alarm id, two policies: a rest is a plain notification
  that quiet hours suppress, never AlarmKit, and there is one at a time (`startRest` replaces the
  last). A timer stored before `kind` existed has none and reads back as a recipe's
  (`parseStepTimerQueue`), and everything recipe-shaped (`useStepTimers`, `StepTimerRow`,
  `removeForRecipe`) narrows to `kind === 'recipe'` first, so a rest never appears in cook mode's
  stack. A recipe's cook and prep timers
  are two fixed clocks measuring the whole cooking; these are ad hoc and several at once ("7 minutes
  on the tempeh" and "20 on the rice" during one dish), so a field pair can't hold them. It persists
  because the whole point of setting one is walking away: the sheet closes, the app backgrounds, the
  phone locks, and an app that had forgotten a timer it was about to ring would be worse than one
  that never offered. Same banked-segment pair (`startedAt`/`elapsedSeconds`) every other timer here
  stores, so nothing is counted down in state. `pruneStaleStepTimers` bounds the stack at four hours
  past ringing — long enough that someone who left the kitchen still finds out, short enough that
  Thursday isn't holding Tuesday's tempeh.
- **"Every 30 minutes" is a timer that repeats, and each round waits for the cook to start it.** A step that
  says "add 1 cup of water every 30 minutes" is the one phrase where one ring is the wrong timer, so
  `StepDuration.every` marks it (the phrase includes the word) and a tap asks how many times
  (`RepeatTimerSheet`) instead of starting. The number defaults from the step's own other time, the
  2½ hours it is spread across (`defaultRepeatRounds`: needs a time at least twice the interval, else
  3). `RecipeStepTimer.repeatTarget` is that number and is **a target, never a stop**: the count reads
  "6 of 5" when a pot needs another cycle. **A round that rings does not roll into the next.** What
  the interval is for is usually something the cook does ("flip it, then back in the oven"), so the
  next countdown starting by itself would run while the flip hadn't happened. Each round is a plain
  countdown that waits at zero, and the row's Next button (`startNextRound`) starts the following
  one. The round is stored (`RecipeStepTimer.round`, from 2 up) because a wait for a person is not
  something the clock can count; the rings are that round, plus itself once it is `isStepTimerReady`
  (`stepTimerRings`). It has no +1m (`addTime` refuses it), since the length is every round's. Only
  the running round has an alarm, laid down again when the next one starts, which also means it can
  sit in the Live Activity like any other countdown. `cancelStepAlarm` still names every slot, for an
  alarm an earlier build armed ahead.
- **The offer scrolls with the step; the running timer doesn't.** Chips sit under the sentence they
  were read out of, which is what makes it obvious the app didn't invent a number. Once started, the
  timer belongs to the footer: pressing Next must not take a running countdown off screen, and Pause
  has to be reachable without navigating back to the step that started it. The recipe screen shows
  the same rows on its timer card, since closing cook mode mid-timer is the ordinary thing to do.
- **A row is sized for a knuckle and named by the step's own words.** Every control on
  `StepTimerRow` is at least 44pt, with no `hitSlop` reaching into a neighbour, and Cancel sits a
  wider gap from Pause and asks first while the timer still has time left (`stepTimerCancelPrompt`;
  dismissing one that has rung stays one tap, since nothing is lost). The countdown is `font.lg`.
  Two rows labelled "Step 2 of 12" and "Step 5 of 12" made the cook remember which step was the
  rice, so a timer now stores `stepExcerpt` when it starts: the clause of the step holding the
  duration, cut at a word (`stepTimerExcerpt`). It is the recipe's own words, never a summary, and
  it gets a full-width line of its own under the controls, since squeezed beside three 44pt
  buttons it came out as "Simmer the r…". It is stored rather than derived for the reason
  `stepLabel` is: the row reads without the recipe and survives an edit to the step.
- **The recipe's own prep and cook timers are stopwatches, never countdowns.** They exist to record
  how long a cook or a prep took (the figure the logged-time average is built from), so they count
  up from 0:00 whatever `estimatedMinutes`/`prepMinutes` says. They used to count down from it,
  which put "Cook for 20m" and a play button on every recipe with a stated time, including cook
  mode's ingredient screen, before anything had started. The estimate is still shown in the
  expanded summary and compared against a logged time (`offerLongerEstimate`), but nothing in
  `recipeTimer.ts` reads it. Anything that should ring is a step, and steps have their own timers
  (above). The Live Activity is a stopwatch for the same reason (`targetEndMs: null`).
- **The recipe's own prep and cook rows got the same sizes**, since they share the card and the
  cook mode footer with the step rows. `RecipeTimerRow`'s controls are 44pt with no `hitSlop`, its
  clock is `font.lg` with the state after it (`recipeTimerClock`), and Reset asks first while there
  is time on it (`recipeTimerResetPrompt`), because what it throws away is a time that was about to
  be logged, overrun included. Two things differ from the step row on purpose. Reset sits furthest
  from the primary button rather than beyond it, because a recipe timer has an idle state the step
  row lacks: keeping the primary at the trailing edge in every state is what makes Start become
  Pause under the same finger, where the step row's order would move it a slot in the moment a
  cook began. And an idle row says what starting it would do ("Time this cook") at `font.md`, a step
  under the clock, since most recipes are never timed and two idle rows at clock size would shout
  on every one of them.
- **A rung timer sinks to the bottom of the stack rather than jumping to the top.** It's the one row
  that wants dealing with, which argues for the top — but the stack is what a thumb aims at with
  hands full, and a row that jumps as it rings moves Pause out from under a finger already on its
  way down. It turns orange and says "Time's up" instead.
- **It rings through quiet hours and through the silent switch**, which is a deliberate divergence
  from `scheduleTimerAlarm` and `scheduleFocusStepAlarm`. Those suppress inside quiet hours and are
  right to: a task timer may have been left running for hours, and "your break is over" delivered at
  7am is noise. This is minutes long and was started on purpose by someone standing at a stove, so
  it goes out through AlarmKit where that's available (falling back to a notification with a sound
  everywhere else). Someone cooking at 11pm with quiet hours from 10 has not asked the app to let
  dinner burn. A workout's rest goes through the same `scheduleStepAlarm` and is turned off to the opposite
  policy (`scheduleRestAlarm`), so the divergence is per kind, written once.


## The weekly pool (`WeekPoolEntry`, `weekPool.ts`) — meals chosen for a week with no day

"Recipe pool": a section on the meal plan, between the week's navigation and its first day. It opens folded
to its heading and the names in it, so the day's own meals are on the first screen. A meal
chosen for the week and not yet given a night or a meal.

- **A separate table, never a `MealPlanEntry` with a null `date`.** Every reader of an entry takes
  `date` to be a day key: the slot's Today task, the calendar event, the nudges, the shortfall and thaw
  tasks, cooking stats, the purge and the MCP replica. A null would crash some and silently skip the
  rest. A pool meal has none of the things those hang off, so none of them read it.
- **The pool is the week's shopping, cost and nutrition, and nothing else.** The screen totals a week
  through `poolAsEntries`, which dates each stand-in the week's first day so the week's range holds it
  and no day does. It is never written. A day scope passes the plan's entries alone, or the first day's
  cart would count the pool.
- **Placing is one undo step.** `placePoolEntry` runs `planMeal` under `withReplay` (so its own undo
  entry is suppressed), deletes the pool row, and registers one entry that undoes both. Prep tasks are
  offered at placement, not when the meal is chosen, since they need a date.
- **Going the other way refuses what the pool row can't carry.** `sendToPool` returns false for a meal
  already cooked, a leftover night, or one with choices, replacements or picks, rather than dropping an
  answer the person gave.
- **`weekStart` is a day key, not a week number.** Changing the week-start setting leaves old rows on
  the week they were filed under; the purge clears them with the rest.
- **Choosing a recipe for the week answers its Up Next bookmark**, as planning it on a day does.
- Not built: dragging a pool meal onto a day. A row is tapped and `PlanMealSheet` offers the week's
  days and meals.

## Cook mode is a page

Cook mode is `CookModeScreen`, a `presentation: 'card'` route on the root stack (`COOK_MODE_ROUTE`) pushed over `RecipeDetail`, not a `fullScreen` `SheetModal`. The reasoning is the one in `docs/arch/workouts.md`, "Workout mode is a page". What is particular to cooking:

- **The recipe screen still owns the scale, the picks and the replacements**, and cook mode both reads and changes them, so they travel through `useCookModeStore` (`open`, `update`). `useCookModeLink` is the recipe screen's one line: it copies each change back into the screen's own state, so the cost, nutrition and food-log reads see a pick made at the stove, and it clears when the page unmounts so `saveCookSetup` stops writing.
- **The end screen's two offers are requests, not calls.** The post-cook sheet and the food-log prompt belong to the recipe screen, and a sheet can't be presented from a screen another card covers. The page records the request (`requestAfterClose`) and leaves; the recipe screen answers it when the root stack reports the pop finished (`markRequestReady`), with a 1.5 second fallback.
- **The page unmounts on every exit**, so it no longer resets on close. What a running cook timer keeps (the step, and now the checked and set-out ingredient lines) is read back from `cookPosition.ts` when it mounts; with no timer running it opens at the start, as before.
- **CookingBar and the cooking Live Activity still land on the recipe** (`resetToRecipeDetail` with `openCookMode`), which pushes the page once its own push has settled.

