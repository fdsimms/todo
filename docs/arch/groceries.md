# The grocery list, the shops, and the kitchen

Everything about what lands in the trolley: how the list is filed, which one of
a thing you're after, which shop has what, what the app believes you already
have, and the six adjacent ideas (products, either/or, alternatives,
substitutes, standing swaps, either one) that are easy to conflate. `docs/arch/recipes.md` is the other half; a change that touches
ingredient lines usually needs both.

Moved out of `CLAUDE.md` so it is read when it applies rather than on every
task. The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

## Rules first

The invariants a change in this area most often breaks, one line each, with the code that owns it and
the section below that argues it (§). Read that section before deviating from one. The rest of the
file is reference to read narrowly: `grep -n '^## ' docs/arch/groceries.md` is its table of contents.

- **A new place an aisle name lives is rewritten by `renameAisle` and dropped by `deleteAisle`.** The tombstone (`hiddenAisles`) is derived from what `commitAisleOrder` saves, and new rows file through `placeAisle`. `src/store/useGroceryStore.ts`. (§ Grocery aisles)
- **Nothing deletes a catalog row unasked except `clearList`'s sweep, which spares any row `hasUserFacts` is true for.** A new field recording something the person said goes on `FACT_READERS` (`src/utils/groceryFacts.ts`). (§ A row leaves only when asked)
- **Every add undoes through `undoForAdds`**, built at add time from the ids that existed before it, never through `removeFromListMany`. (§ A row leaves only when asked)
- **`checked`, `sortOrder` and `choiceGroup` belong to the (item, list) entry.** Read them through `itemsOnList` or `entryFor`, write membership only through `writeMembership`, and never truthiness-check a list id: the home list is `null`. `src/utils/groceryLists.ts`. (§ Separate lists)
- **Finishing an away list records nothing** (no purchase count, price, store link, use-by, use-up task or cleared claim), and `away` is derived from the `listId`, never passed as a second flag. `dbFinishGroceryShopping`, `isAwayList`. (§ An away trip records nothing)
- **A home purchase's in-memory patch (`finishShopping`) and its write (`dbFinishGroceryShopping`) always make the same change**, clearing the on-hand, frozen, opened and running-low claims. (§ Opened, and running low)
- **"Do I have it" has one owner, `probablyHaveReason`, and it takes the catalog's boxes.** `products` is a required argument; a reader that means to ignore boxes passes `[]` and says why. There is no inventory table, quantity or check-in gesture. `src/utils/grocerySuggest.ts`. (§ The kitchen)
- **A frozen thing's use-by day is suspended, never cleared or re-dated**, and every countdown, check and use-up task reads it through `liveUseBy` (`src/utils/freshness.ts`), for grocery rows and leftovers alike. (§ The freezer)
- **Every join from a name or a recipe line to a catalog row resolves through `catalogItemForKey` or `itemKeyIndex`**, never a bare `nameKey` match, so other names and plurals land on the same row. (§ Other names)
- **The app never infers a relation.** Substitutes, standing swaps, either-one pairs, varieties, store aisle ranges, ratings and trips are written only from an explicit action, and there is no built-in substitution lexicon. (§ Substitutes)
- **A substitute informs and never buys.** `classifyPlanned` may caption a row whose substitute is on hand but never moves it to `probablyHave`; only a standing swap or an answered either-one pick changes the trolley, resolved at read time in `applyStandingSwap`, one hop, never written onto a recipe. (§ Substitutes; § Standing swaps)
- **A trip is `(tripShopId, tripStartedAt)`, read only through `resolveActiveTrip`, and nothing starts one implicitly.** `src/utils/activeTrip.ts`. (§ The active trip)
- **SQLite foreign keys are off**, so deleting an item, shop or product clears its link rows by hand (substitute links in both directions), and every reader tolerates a dangling pointer. `dbDeleteGroceryItem`, `dbDeleteGroceryShop` in `src/db/database.ts`. (§ Grocery stores)

---

## Grocery aisles — a name is the identity, so deleting one needs a tombstone

An aisle is a *string*, held in six places at once: `aisleOrder` (a settings key), the `aisle`
column on every row, the values of `aisleOverrides` (the remembered filings), the non-food set
(`nonFoodAisles`), and on each store a range (`Shop.aisles`) and a walk of its own
(`Shop.aisleOrder`). **`renameAisle` and `deleteAisle` are the list**: a new place an aisle name
lives is added to both. (A recipe line's `RecipeIngredient.aisle` is a seventh, deliberately left
alone: it is only a hint, clamped by `placeAisle` when the line is added to the list.) Deleting one
moves the rows to `Other`: every row, not just this week's list, since the aisle lives on the catalog row. See the store sections below for the two
store copies.

**`normalizeAisleOrder` re-appends `DEFAULT_AISLES` on every read**, which is the feature (a bigger
default list ships with no migration) and is also why a delete can't just drop the name from the
order — it would be back on the next launch. `hiddenAisles` (`grocery_aisle_hidden`) is the
tombstone that stops it, and it is **derived from the order being saved** by `commitAisleOrder`,
never edited directly: whatever the caller left out is a deletion, so the two can't drift, and
re-adding a deleted built-in by name un-hides it for free. The `used` pass still overrides a
tombstone — a section with no place in the order renders unplaced, which is worse than a
resurrected name, and after a delete nothing carries it anyway.

**`addByName` clamps through `placeAisle`.** Neither the lexicon nor a remembered filing knows what
the user deleted, so without it, deleting Snacks and typing "chips" files the new row under Snacks
and `used` brings the section straight back. For the same reason `deleteAisle` *forgets* the filings
that pointed at the aisle rather than rewriting them to `Other`: rewriting asserts a filing the user
never made, and it would outrank the lexicon for ever after.

`Other` can't be renamed or deleted — it's the floor `aisleForName` returning null lands on.

**An aisle's color is worked out, not stored** (`aisleColorOf` in `sectionColor.ts`). The ones the app
comes with are colored by what they hold and never match the aisle before them; one somebody adds gets
its color from its name, so renaming an aisle can change it. A picked color would have to be stored under
the name and follow `renameAisle` and `deleteAisle`. Other, No recipe, No store on record and the sections
that are only a state (Not at a store, Skipped, In cart) are gray. A store's or a recipe's section takes
its color from its id (`colorFromKey`).

## A row leaves only when asked (`hasUserFacts`)

There is one catalog and it is also the shopping list: `onList` says what's on it right now, and a
row that comes off parks. There is no second axis.

(A "provisional row" flag, `inCatalog`, used to delete a first-typed name when it came off the
list, which meant every feature recording a fact had to remember to promote its row first. The
`in_catalog` column is still in SQLite, written `1` and never read.)

- **The fact is the protection now.** `hasUserFacts` (`src/utils/groceryFacts.ts`) derives the same
  question at the point of use: has anyone put anything on this row — a purchase, a price, a
  pantry claim, a brand, a store link, a substitute, a receipt alias, a typed note or quantity. A
  new feature that hangs something off an item makes that item unsweepable as a side effect of the
  thing it stored, with nothing to keep in step.
- **`clearList` and `catalogPruneCandidates` are its callers**, and `clearList` is the only thing
  left that removes a row unasked. "I'm not
  doing this trip after all" is a statement about the whole list at once, so a row that was never
  anything but a line of it goes with it. Everything else parks.
- **It is deliberately generous.** Keeping a junk row costs a line in a view that already ranks by
  `familiarity` and buries it within weeks; dropping one wrongly destroys a substitute or a price
  history with no undo. Anything arguable counts as a fact. What doesn't: an auto-filed aisle (kept
  in `grocery_aisle_overrides` by `nameKey`, so it outlives the row anyway), a recipe stamp, a
  recipe-owned quantity, and this trolley's own `choiceGroup`.
- **`choiceGroup` lives on the list entry** (`GroceryListEntry`), so it dies with the entry and
  nothing has to clear it. That is why it is exempt above.
- **Undoing an *add* still deletes**, through `undoForAdds`. `addByName` mints or re-lists, and
  only the caller knows which, so every add path snapshots the item ids that existed before it ran
  and hands that set over: a minted row is deleted, a re-listed one parks. Every add path goes through it, `GroceryAddField`'s either/or and `GroceryAISheet`'s recipe apply
  included; a new one reaching for `removeFromListMany` instead will silently leak rows.
- **It spares a minted row that grew a fact *since* the add, and that needs a snapshot, not a
  predicate.** Nothing like `addProduct` or `linkItemShop` registers an undo of its own, so an
  add's action stays armed for minutes, by which time the row may carry the brand you just named.
  Asking `hasUserFacts` at undo time looks like the answer and is not: an add writes facts of its
  own — a parsed "2 gal", a note typed into the add field, a Brand chip — so a row that has only
  ever been added already answers true, and `addByName('2 gal milk')` became un-undoable. So
  `undoForAdds` takes a `factSignature` when the add lands, takes another when the undo runs, and
  deletes only when they match. **Build the undo at add time**, which is why it returns a closure
  rather than being a plain action.
- **`factSignature` and `hasUserFacts` read one table** (`FACT_READERS`), because the two must
  never disagree about what counts. Written separately, the second drifts from the first on the
  next field added and the failure is silent: an undo that deletes a row it should have kept. The
  relation half is a *count* per item, not membership, so a second link landing on a row that
  already had one still registers.
- **`catalogPruneCandidates` asks the same question.** "Never bought" is too weak for an
  unrecoverable delete — it can't see a brand, a store link or a substitute, and a row minted to
  hold one has no purchases by definition.
- **A meal coming off the plan offers to take its shopping off the list, and only offers** (#2912,
  `rowsLeftBehind` in `mealPlanGroceries.ts`, `listRowsLeftBy` in `useMealPlanStore`,
  `takeOffLists` here). Removing or replacing a meal whose ingredients went on the list used to
  leave them there with nothing said, and they got bought on Saturday. The meal plan screen now asks
  after a remove, a replace or a bulk delete, never removes silently: a meal leaving the plan is not
  evidence about whether the person still wants the tortillas, and the list is theirs. What the app
  *does* know is narrow, and the offer is held to it. A row qualifies only if its recipe credit
  (`sourceRecipeId`) is one of the gone meal's recipes, component recipes included, and no uncooked
  night from today on still plans that recipe; it sits in exactly one trolley, unticked (the credit
  is the item's, so a row since added to a second list by hand can't say which one the recipe was
  for); and the recipe still owns its amount (`quantityFromRecipe`, or none), since an amount typed
  by hand is the person taking the row over. A row two recipes wanted already has no credit
  (`mergeOnListRecipeNeed`), so a merged quantity is never offered. Taking the rows off parks them
  like any removal, and `takeOffLists` gives it an undo in the undo bar because the rows leave from a
  screen that isn't showing them. Unplanning a pick inside the recipe picker doesn't ask: that is a
  pick being corrected in the sheet it was made in.

---

## A row two recipes want (`recipeSources`)

`sourceRecipeId` is one credit and goes null when a second recipe wants the row, so the per-recipe
amounts live in `GroceryItem.recipeSources` (`src/utils/recipeSources.ts`). The row says it one of
two ways, picked by `recipeLedgerFor`: amounts that can't be added (`mergeQuantities` would join
them with `MERGE_SEPARATOR`) are drawn one per recipe, each pill with its recipe under it; amounts that add up
keep the one pill and the caption reads "For N recipes", with the names and links in the item
sheet. It is meaningful only while `quantityFromRecipe` is true, which is why it never needs
clearing at the sites that end a shop: they already clear that flag.

## Products (`ItemProduct`) — which bread, under Bread

A `GroceryItem` is the Platonic ideal: Bread is what recipes call for, what the pantry tracks,
what has one `nameKey`, one aisle, one purchase history, one expiry. An **`ItemProduct`** is one
box on the shelf under it: Arnold's whole wheat, Dave's Killer 21 grain, the store brand seeded
sourdough. `GroceryItem.preferredProductId` points at the one you want, or is null, which is the
common "any bread is bread" case.

It is an object rather than a `brand`/`variant` pair of strings on the item, because a pair can
only hold the box you want right now (nowhere to record having tried another, nothing for
`ItemProduct.rating` to hang on, nothing to record at a store). **`ProductSheet`'s suggestion
chips are scoped to the item's own products**, deliberately: brands don't generalise across items
(a catalog-wide list offers "Siggi's" under a loaf of bread), and within one item they repeat.

- **Its own table, not a JSON column on the item.** The call turns on the same question every
  time: does anything outside the row hold this id? Here it does — `preferredProductId` and
  `ItemShopLink.productId` both point at a product. (`Recipe.ingredients` is a blob precisely
  because nothing outside that row holds an ingredient's id.) `grocery_item_products` is shaped
  like `grocery_item_shops` and `grocery_item_subs`, with the same hand-written cascades, since
  FKs are off.
- **`productKey` is unique per item, not per catalog.** Two items may both have a "store brand"
  product and those are two different boxes. It's `groceryNameKey` on each half, so an apostrophe
  becomes a space exactly as it does in an item's or a shop's key — "Arnold's" and "Arnolds" are
  two products, the same way "Trader Joe's" and "Trader Joes" are two shops. A product with
  neither half is the item itself, and `addProduct` refuses it.
- **A rating is three answers, never a 1-to-5 scale.** The question at the shelf is "would I get
  this again". Four stars versus three is not a distinction anyone reproduces a month later;
  "loved it", "it was fine" and "never again" are. `fine` exists because silence cannot carry it:
  without it a product you tried and shrugged at reads the same as one you have never bought. Null
  — no opinion — is the overwhelmingly common state and is not "fine". Nothing infers one, in
  either direction: buying something is not liking it. The reason ("too sweet") is the product's
  existing `note`, not a second field.
- **A rating is asked for only after the person has had the thing** (`ProductRatingOffer`):
  a product marked out of the pantry, "Used it up", or a food log entry made from a product. Never
  from the shopping list or after a trip, which asks about something nobody has tried, and never
  from "Went bad", because spoiled is not disliked. `ratingCandidate` (`groceryProduct.ts`) decides
  whether a question is unambiguous: only an unrated box is asked about, and an item-level finish
  that cannot say which of several boxes was eaten asks nothing, since rating the wrong product is
  worse than not asking.
- **A rating sorts, it never filters.** An `avoid` product stays in the list. Remembering that
  you hated it is the whole point, and hiding it takes the memory away exactly when you're
  standing in front of the shelf about to buy it again.
- **Only the first product named becomes the preference.** A first box on an item with no opinion
  plainly is the answer to "which one?"; a second is a box you're recording. Promoting every new
  one would mean the list you build to compare products re-decides for you as you build it.
  `addByName`'s brand chip is the deliberate exception — typing a brand while adding to the list
  *is* a statement about what you're going shopping for.
- **A scan records a box and never makes it the preference** (`addProduct`'s `promote: false`,
  `addByName`'s `preferBox: false`), on the grocery, pantry and food log scans alike. A barcode
  says what came home, not what you're shopping for, and the preference shows on the list row
  every time the plain item is re-added. Letting a scan fill in a preference nobody had set yet
  meant almost every branded item ended up asking for whatever was scanned first.
- **Look up a barcode is a fourth scan context that only reads** (`BarcodeScanSheet`'s
  `context="lookup"`, mounted as `ScanLookupSheet` on Groceries, Pantry and the food log). Rows
  arrive unchecked (`CONTEXT_COPY.startsChecked`), Close never asks to discard, and Save writes the
  catalog half of `ScanToLogFlow.handleScanApply` and nothing else: no list row, no pantry
  stock, no food entry, no price (so the sheet hides the shelf-price row there rather than offer
  an input the save drops). The nutrition line on each row is `describeScanPanel`, which names
  only figures the source stated.
- **`productStrict` is one flag, and the product picks the granularity.** A product carrying a
  brand and no variant ("any Arnold's") is the brand-level rule; one carrying both is the
  product-level rule its predecessor `brandStrict` couldn't express. Default false, and nothing
  infers it: a preference set as a note to self is not a filter over stores.
- **Per-store claims are keyed by product** (`ItemShopLink.unavailableProductIds`, a JSON map of
  product id → stamp). Its predecessor was a bare `brandUnavailableAt` date that said nothing
  about *which* brand it was about — so switching the item's brand left the claim standing, and
  the shelf caption went on reading "no Dave's Killer at Safeway" off a look you took for
  Arnold's. Keying it to the product fixes that with no rule that has to remember to clear
  anything: switch your preference and the old entry stops matching, switch back and it's intact.
  It also lets one store be missing two of an item's products at once, which a single stamp
  could not say. `ItemShopLink.productId` (what you last got here) is still an **observation** and
  must never filter anything, for exactly the reason its brand-string predecessor couldn't: a
  shelf holds several at once.
- **A merge folds products, it never drops them** (`mergeItems`). The loser's boxes are boxes of
  what is now one item, so they come across the way its purchase count and price run already do,
  deduped by `productKey` with the survivor's row kept and the loser's counters folded in. Its
  rating only fills a silence — two verdicts on one box is a disagreement nothing here can settle.
  **Two rows only fold when nothing distinguishes them.** Same key but different barcodes, or
  different panels (`differentProduct` in `groceryMerge.ts`), are different products that happen
  to share words (three Ben & Jerry's flavors, all brand-only), so the loser is kept and takes the
  name of the item it came from as its variant. Folding them dropped a barcode and a panel
  without a word. Separately, `dbSetItemProduct` writes `item_id`: the re-parenting this relies on
  is an upsert of the same id under the survivor, and without it the loser's cascade delete took
  every moved row with it.
  Pointers at a deduped id (`ItemShopLink.productId`, the claims, a `PriceObservation`) are
  remapped rather than left to dangle: they would only *read* as absent, but a claim quietly
  ceasing to apply because of a rename is the staleness this whole model was built to avoid.
  That includes food log entries and saved meals (`dbRepointItemReferences`' box remap).
- **The item row itself folds by `ITEM_MERGE_RULES`** (`groceryItemWrite.ts`), one rule per field,
  typed so a new `GroceryItem` field fails the build until it has one. The pantry claim
  (`onHandUntil`, `expiresAt`, `frozenAt`, `openedAt`, `runningLowAt`) moves whole from one row.
- **A purchase clears every claim about that store**, not just the one about the box that came
  home. Coming home with something refutes the whole shelf-shaped claim at once, and it's the one
  correction nobody should have to make by hand.

**A barcode names a box, and that is where a scan's memory lives** (`ItemProduct.gtin`). It is the
only globally unique identity in this file — `productKey` right beside it is unique *within* an
item, because two items may each have a "store brand" — so it gets its own partial UNIQUE index and
a release-then-claim write (`dbSetProductGtin`), since pointing a code at a second box has to take
it off the first.

- **It is not on `gtin_lookups`,** and that table's own doc comment is why: it is excluded from
  both sync and backup on the grounds that it records nothing about the user, so a pointer at one
  of their catalog rows kept there would not survive a restore and would never reach a second
  device. What a barcode *denotes* is shared and impersonal; which of your boxes it is, is yours.
- **A second, item-level link is written alongside it**, as a GTIN-keyed `StoreAlias` with an
  empty `shopId` (`gtinAliasText`, prefixed so an all-digits receipt line can't key the same).
  The two are different facts and the item-level one is the durable half: it is what answers for
  a row with no box at all, which is the unfound-barcode case, and it is the code most worth
  remembering since nothing about it will ever improve on its own. `gtinItemFor` reads box first,
  alias second.
- **The link is what stops the box being re-derived, and that was a real bug.** `variantFor`
  subtracts the item's own name from the product name, so a row renamed away from the source's
  wording ("vegan sausage" for "Beyond Plant Based Sausages Cajun") leaves nothing to subtract and
  returns null — minting a brand-only second box beside the real one on every scan. Once a barcode
  names a box, `BarcodeScanSheet` uses that box rather than deriving one.
- **A merge folds it like a rating: the survivor's wins, the loser's fills a silence.** It is the
  one product field `dbSetItemProduct` doesn't carry, so `mergeItems` claims an adopted code
  explicitly — release-then-claim is what makes that safe while the loser's row is still waiting
  for the cascade.
- **Nothing infers one.** Like an alias, a link is only written from a scan session the user
  applied. That includes rows the session *mints*, which is the deliberate difference from the
  label alias beside it: a phrase alias on a minted row would map a name to itself and teach
  nothing, where a barcode link on one teaches everything.

### A box carries its own pantry state, because you can have two at once

`ItemProduct` holds four of the item's pantry columns over again — `onHandUntil`, `expiresAt`,
`frozenAt`, `openedAt` — and that is the answer to the question the one-slot-per-item pantry
couldn't: two brands of vegan ground beef are the same thing to a recipe and are still two
separate packets in the kitchen, one of which may be frozen, open or gone while the other isn't.
Before this, saying anything about one packet said it about both.

This is deliberately *not* the maintained inventory the kitchen section below rules out three
times over, and the restraint that keeps it from becoming one is a single rule:

- **A box only enters the pantry when the user says so.** `productHaveReason` reads those four
  assertions and nothing else. There is no per-box equivalent of `probablyHaveReason`'s purchase
  guess, for two reasons pointing the same way: `ItemProduct.purchaseCount` only bumps for
  whichever box was *preferred* at the till (`dbFinishGroceryShopping`), so a guess built on it
  would vouch for the brand you'd set as your preference and stay silent about the one you
  actually alternate with — the exact case this exists to describe; and it would put a row in the
  pantry for every box anyone had ever named, three loaves of bread included. The item's own
  purchase reading stays the answer to "do I have any of this"; a box says which packet.
- **A box's claim joins the item's, never replaces it, and the Pantry draws one row per item.**
  Replacing was written first and hides data: freezing one packet dropped the item row, and with
  it the *other* packet, which nothing but the item's own purchase reading covers. So
  `pantryEntries` still returns the item's own row plus a row per box, and `kitchenInventory`
  folds them into one (`mergeItemRows`): the item's name, the named boxes in the bright weight
  ahead of the caption ("Oatly Barista"), the soonest use-by day, and every folded row's reason,
  so a frozen or opened box still reads as such. Two rows for one food read as a bug. Where a box is
  the *only* thing answering for the item (no row of the item's own, one box), it stays the one row
  and keeps its box-specific actions. **A frozen portion is not folded**: it is stock in another
  place rather than a product, so it keeps its freezer row (see "Freeze some" below). A folded row
  is an item row, so its ✕ and drops are the item's.
- **A product is named only from something the person said.** `answerPantryReview` takes the box a
  logged food named (`productId`) and, for "Still have it" and "Bought more", marks that box on
  hand alongside the item (`reviewedBoxRow`). The Pantry field on the food log sheet and the scanned
  package sheet are the control: left blank, as for a soda finished at the store, nothing is
  written, so no location or inference decides what is in the kitchen.
- **An item-level "Out of it" outranks every box but a frozen portion.** It's the blunter, later
  statement — "I'm out of vegan ground beef" is about all of them — and keeping it in front is what
  stops the ✕ on an item row reading as a dead control, the same argument that puts it above the
  freezer. The one box it doesn't reach is the portion "Freeze some" writes, and the next section
  says why: a portion isn't a brand you ran out of.
- **`runningLowAt` has no per-box counterpart**, and that asymmetry is the point. It's the one
  pantry assertion that writes `onList`, and being nearly out of one brand while a full packet of
  the other sits beside it is not a reason to buy more.
- **A use-by day falls back to the item's; the other three don't.** A shelf life is a fact about
  the food rather than the brand (`shelfLifeDays` is on the item), so an unopened packet is
  answerable to the day its purchase set until something is said about that packet in particular.
  A thawed box re-stamps through the item's `expiresAtForPurchase`, and an opened one re-dates
  through the item's `expiresAtForOpening`, for the same reason.
- **An aisle stays on the item.** A box files by its own freezer claim and its *item's* aisle, so
  dragging one packet to Frozen leaves its sibling in Bakery while dragging it to Dairy moves both.
  Two brands of one thing are not in two different aisles.
- **A purchase clears the bought box's claims**, alongside the item's and for the same reason: the
  packet you froze is not the packet you carried home. Preferred-only, exactly like the counter —
  a trip that bought an item with no preference says nothing about which box it was.
- **Every "do I have this" read takes the boxes, enforced by the signature.** `products` is a
  required argument of `probablyHaveReason`, `onHandNameKeys`, `pantryEntries`, `classifyPlanned`
  and the readers above them; a reader that means to ignore boxes passes `[]` and says why. Left
  optional, a packet frozen on its own read as "in the freezer" on the Pantry and as missing to
  whichever reader skipped it.
- **`KitchenKind` grew a third value rather than a flag on `grocery`**, because everything
  downstream switches on it: the ✕ writes a different column, a drop resolves to a different
  action, and the row opens the item sheet on its Products field rather than its Pantry one.

**A product is not a substitute, and the line is: same box → product, different thing →
substitute.** A hamburger bun standing in for bread is a different thing you buy, with its own
aisle, its own pantry state and its own recipes calling for it, so it stays an `ItemSubLink`
between two items. Within an item you pick among products; across items you fall back to a
substitute. Recipes are untouched by any of this — `RecipeIngredient.nameKey` bridges to the
*item*, because a recipe calls for bread, not for Arnold's wheat.

**A price run is scoped to the product, and the stamp lives on the observation.** Each
`PriceObservation` carries the `productId` the row preferred when the trip was finished, and
`priceRunForProduct` filters the run at read time — so `typicalPriceFor` and `priceStandingFor`
answer "what does the one I buy cost" instead of "what does bread cost". Three rules hold it up:

- **A stamp, not a third price level.** The runs are already capped blobs on the rows that own
  them, so scoping is a filter rather than a `grocery_product_shops` table with its own cascade
  and its own write path in `dbFinishGroceryShopping`. Nothing outside an observation holds its
  identity, which is the same test that sent `ItemProduct` *to* a table.
- **Below `PRODUCT_RUN_MIN` (2) the whole run answers.** A run filtered to one observation is the
  single-price baseline this whole file exists to reject, wearing a median's clothes — and an
  install upgrading into this has no stamped observations at all, so a run that scoped itself to
  nothing would turn every existing baseline into silence overnight.
- **`lastPricedAmountFor` is deliberately not scoped.** It reads the stored scalar, which is also
  what `setItemPrice` writes when a price is corrected by hand without touching the run; deriving
  it from the filtered run would discard that correction. The *run* is what a product can scope;
  the *last number* is one fact about the row, and the one a user can point at a receipt for.

**The shelf offers the next box when yours isn't there.** A `withoutProduct` marker carries an
`alternativeProduct` — the best thing on record at this store, taken in `productsForItem` order.
Three exclusions: the preferred box (which the caption just refused), anything rated `avoid`, and
anything this store is *also* on record as lacking. **The `avoid` exclusion is the one place a
rating filters rather than sorts**, and the reason is that this is the app recommending rather
than listing: "try the one you told me you hated" is the app not having read its own record. The
caption trades the wanted product's name for the alternative (`Yours isn’t here, try Nancy’s
whole milk`) because the row is one line and naming both cuts off the half that says what to do —
the same trade the `unavailable` branch makes when a substitute joins it. It is deliberately not
that branch's "Not here": the store has the item, just not your box, and collapsing the two
claims would say a shop had nothing when it had the thing and not your version of it.

### Freezing some of a pack — the one box that isn't a brand (#2925)

Buy a family pack of chicken, freeze half, cook the rest this week. Neither half could be written
down. Freezing the item suspended the fresh half's clock and dropped its use-up task; leaving it
unfrozen left the frozen half nowhere to live, and "Out of it" on the fresh half then cleared the
item's `frozenAt` and took the frozen half out of the pantry too. Boxes were the only split, and a
box is a brand: `productKeyFor` returns `''` for a box with neither brand nor variant, so two halves
of one unbranded pack could not be told apart. Leftovers already had the answer (`LeftoverSheet`'s
"Both" writes a fridge container and a freezer one), because a leftover is a container row.

**"Freeze some" writes the item's one portion box** (`freezePortion`, `ItemProduct.isPortion`): an
unnamed box stamped frozen now, with nothing else claimed about it. The item itself is not touched,
so its `frozenAt` stays clear, its clock keeps running and its use-up task stays (`wantsUseUpTask`
only reads the item). The pantry shows two rows for one food: the item in its aisle, counting down,
and "Portion", "In the freezer" and "Frozen Sep 28" under the freezer. It lives in the item sheet's
Pantry field, which the Pantry row already opens straight into, rather than as a second control on
the row: a swipe or a second button there is the check-in gesture this section rules out.

- **A box rather than a second catalog row or a location field.** A box already carries the four
  pantry columns and already joins its item's row rather than replacing it, so everything the
  pantry does for a frozen box it does for a portion for free. A second `GroceryItem` would split
  one food's purchase history and recipes in two (the reason boxes exist at all), and a
  fridge/freezer/shelf field on the item is the location taxonomy the freezer section rules out.
- **One per item, and the key is what enforces it.** Every portion carries `PORTION_PRODUCT_KEY`,
  which `productKeyFor` can never produce (it always joins the halves with a `|`), so the existing
  UNIQUE `(item_id, product_key)` index holds an item to one and `naturalKeyFold` folds two phones'
  portions into one on sync. `isPortion` is the reading side, and every reader tests it through
  `isPortionBox` rather than comparing keys. A second "Freeze some" reuses the row; one already in
  the freezer is left alone so its date isn't restarted.
- **Nothing that treats a box as a brand sees it.** `productsForItem` leaves it out (so the Products
  field, the scan sheet's box picker and the shelf's next-box suggestion never offer it),
  `preferredProductOf` and `setPreferredProduct` refuse it, `updateProduct` won't name it,
  `productForGtin` won't answer with it, `describeForgetLoss` doesn't count it as a saved brand, and
  the food log's recall lists skip it. It never earns a purchase count because only a preferred box
  does. It shows in one place, the pantry, as frozen stock of its item.
- **The item's "Out of it" doesn't reach a frozen portion, and that is the exception to the rule
  above.** "I've used up the chicken" said about the half in the fridge (the item row's ✕, the
  sheet's pill, a cook marking it used) is not a statement about the half in the freezer. So
  `probablyHaveReason` answers `FROZEN_REASON` for an item marked out that still has one
  (`outlivesItemOutOfIt`), `pantryEntries` keeps that portion's row and nothing else of the item's,
  and `markOutOfMany` leaves it untouched. A named box doesn't get this: being out of vegan ground
  beef is being out of the Beyond one too.
- **Only while it's frozen.** Out of the freezer it's more of the item in the fridge again, so the
  item's "Out of it" takes a thawed portion with the rest (`markOutOfMany` deletes it, and undo puts
  it back).
- **It answers for its item last, below the purchase reading.** A named box outranks the purchase
  guess in `probablyHaveReason` because it's a statement against arithmetic. A portion is some of
  the item split off the rest on purpose, so while the rest is on hand the rest is the answer.
  Ranked with the other boxes, a pack bought yesterday with half frozen would read as "in the
  freezer" everywhere the single answer is read, and a meal planned from the half left out would
  get a task to thaw the other half (`mealThawTasks`).
- **Thawing re-dates it and gives it a claim of its own.** `setProductFrozen` restarts it from the
  item's `expiresAtForPurchase`, like any box, and also stamps a "Got it" window
  (`defaultOnHandUntil`). A named box thawed with nothing said about it defers to its item, which
  is right for a packet; a portion is nothing but its own claim and would otherwise leave the pantry
  the moment it left the freezer. The window lapses like any other, so a portion nobody closes out
  doesn't sit there for ever. Its row says "out of the freezer" (`THAWED_PORTION_REASON`) rather
  than "marked as on hand", since nobody tapped "Got it".
- **Used up or marked out, it's deleted rather than marked** (`markProductsOutOf`). A named box is
  worth remembering after the packet is gone (its rating, its barcode, its store claims); a portion
  is nothing but the packet.
- **A purchase leaves it alone.** `finishShopping` clears the preferred box's claims because that
  is the packet that came home, and a portion is never preferred. Buying more chicken is not
  thawing the chicken in the freezer.

## Separate lists (`GroceryList`) — the trolley for a week away

"I'm going on vacation and I don't want to see the shopping I need at home." A `GroceryList` is a
named second trolley — "Airbnb", "Beach house" — and `GroceryItem.listId` says which one a row is
in right now. The reads are in `src/utils/groceryLists.ts`; the writes are `useGroceryStore`'s.

**There is no row for the home list, and that absence is most of the design.** `listId` is `null`
for it, so every row that existed before this shipped is already on it and nothing was backfilled;
the one list that must always exist can't be renamed into nothing or deleted by accident, because
it isn't data. Every function that takes a list takes `string | null`, which is also why none of
them can be written as a truthiness check.

**A list is a scope on the trolley, not a second catalog.** There is still one `GroceryItem` per
thing you buy, with one aisle, one purchase history, one pantry state, one set of substitutes and
one set of products. Only *membership* is per-list, and it lives in `grocery_list_items` — one row
per (item, list), carrying `checked`, `sortOrder` and `choiceGroup`.

**A row can be in two trolleys at once, and that is what the table is for.** The staples you need
in both kitchens are the ordinary case, not an edge one: adding "milk" to the Airbnb list must not
take it off the list at home. A singular `GroceryItem.listId` did exactly that, which is why it
lasted one commit. Three fields had to move with it:

- **`checked`**, or ticking milk off at the shop near the rental would show it as in the cart at
  home, and the next trip there would buy it.
- **`choiceGroup`**, because an either/or is *this* trolley's "apples or pears" — the field's own
  note has always said so.
- **`sortOrder`**, because each list is walked in its own order. This is the one that would merely
  have been untidy shared; it comes along because the other two settle the shape anyway.

- **Every add lands on the active list**, wherever it comes from: the add field, a recipe's
  ingredients, "I'm nearly out of this", the catalog's Add button. That's the one rule the switcher
  rests on, and the alternative — asking which list, per add — is a question nobody wants twelve
  times a trip. `addByName` takes a `listId` option for the single caller that needs to override it
  (below). **Adding a row to a list it is already in is a no-op on the entry**, so the tick and the
  slot in the walk order survive: typing "milk" twice must not un-tick the milk in your cart.
- **`GroceryItem.onList`/`checked`/`sortOrder`/`choiceGroup` are still there, and they mirror the
  *home* entry.** That is what lets every reader written before separate lists keep working and
  keep meaning what it meant: the home list is the original one and these columns have always held
  it. Two functions write them and they are twins — `dbSyncGroceryHomeColumns` in SQLite and
  `withHomeMembership` in memory — both reached only through the store's single `writeMembership`
  path, so they cannot drift. `dbUpdateGroceryItem` leaves them out, so an undo writing back a
  snapshot can't revert a tick made since (`restoredRows` is the in-memory half), and a local write
  that changes them keeps the row's sync stamp: the entry carries the tick to a peer. **Sync is the one path around the store**: it writes a peer's item
  row (carrying the peer's copy of these columns) and a peer's entries straight into the tables, so
  `dbApplySyncChanges` recomputes the mirror for every item it touched before its transaction ends.
  It writes only a row that came out wrong, because any write restamps the row and recomputing every
  applied row would send each one straight back to the peer.
- **`onList` is the one that isn't the home entry's: it is "in any trolley".** A row on the Airbnb
  list must not be swept as unused or asked about as absent. Readers that need one list's answer
  read the entry (`entryFor`, `itemsOnList`); the ones that want the broader question can also ask
  `onListAnywhere`/`listedAnywhere`:
  `hasUserFacts` (behind `clearList`'s sweep), `catalogPruneCandidates`, `pantryCheckTasks`, and
  the Pantry row's "on the list" caption (see `GroceryItem.onList`).
- **`itemsOnList` projects, it does not just filter.** It returns each row with that list's
  `checked`/`sortOrder`/`choiceGroup` written over the item's own, which is what keeps
  `buildGrocerySections`, the drag maths, the share text, the trip planner and the finish sheet
  taking a plain `GroceryItem[]`. A caller that filtered `items` by entry instead would hand every
  one of them the home list's ticks — **so never read `item.checked` off `store.items` to answer a
  question about a list.**
- **`grocery_items.list_id` is dead.** It was the singular column this replaced, and it survives
  only as the input to the one-time migration that filled `grocery_list_items`. Written by nothing
  since, the same treatment `in_catalog` and `task_groups.completed_at` get.
- **A drop decides two things with two different scopes**, and `applyDrop` is where that shows: the
  *aisle* is a fact about the item (dragging bread to Frozen means bread is in Frozen, on every
  list) while the *rank* is this trolley's walk order and belongs to the entry.
- **`activeListId` is a persisted setting, not a column**, like `grocery_group_by` beside it: it
  says what this device is looking at. It persists because a vacation outlasts an app launch, and
  it is repaired at read time against the lists that exist — the same treatment `lastShopId` and
  the active trip get, and for the same reason.
- **It does not sync, while the lists themselves do.** `grocery_lists` is in `SYNC_TRACKED_TABLES`
  and has to be: `grocery_list_items.list_id` syncs, and on a device with no row to resolve it against
  the whole Airbnb trolley would read as the home list. Which list you are *looking at* is
  per-device, so one phone in the rental kitchen doesn't move the other one's screen.
- **Switching lists ends any running trip.** A trip is "I'm standing in this store shopping for
  this trolley", and switching trolleys makes the second half false.
- **Deleting a list drops its entries first**, and that is the one place grocery's usual
  dangling-pointer tolerance does *not* apply. An entry naming a list that no longer exists would
  keep the row in a deleted list's count for ever, and `listId` reads as `null` — the home list — if
  anything resolved it. `dbDeleteGroceryList` owns it. The rows themselves stay in the catalog, and
  a row that is *also* on another list stays on that one: a list going away is a statement about
  one trip, not about the coffee.

### An away trip records nothing

Every list except home is an "away" list (`isAwayList`), and finishing one takes the checked rows
off and stops there: no purchase count, no `lastPurchasedAt`, no use-by day, no price observation,
no `ItemShopLink`, and none of the pantry claims a purchase normally refutes (`onHandUntil`,
`frozenAt`, `openedAt`, `runningLowAt` are all left standing). No supply is restocked and no use-up
task is spawned.

The failure that rules out is concrete: groceries bought for a rented kitchen 400 miles away are
not evidence about yours, and without this a week at the beach leaves the app certain there are
eggs in your fridge, quoting Cape Cod prices for months, and nagging about milk it thinks is
going off.

- **"Home" and "away" is the whole distinction — there is deliberately no per-list switch.** A flag
  would be a second thing to explain and a second state for every purchase path to respect.
- **`dbFinishGroceryShopping` derives `away` from the `listId` it was given** rather than taking a
  second parameter, because the two could then disagree. It runs a shorter `UPDATE` and returns.
- **The home list is `''` in `grocery_list_items`, never NULL; key it through `listKey()`.** The
  table is keyed on the (item, list) pair and SQLite treats NULLs in a key as distinct, so a NULL
  home would let one row join it twice; and `=` is never true against NULL, so a home trip would
  select nothing. `database.test.ts` covers this against real SQLite, because the store's own tests
  mock the db away.
- **The store enforces it in four places**, because the record is assembled in four: the shop it
  resolves, the shelf-life days it computes, the prices it forwards, and the in-memory patch that
  mirrors the db. The patch splits the purchase record into one conditional spread so a column
  added later can't be half-covered.
- **The finish sheet drops the questions rather than discarding the answers.** `away` hides the
  store picker, the "anything they didn't have?" section, the price fields (and the freezer toggle
  on them) and the receipt scan — every one of them asks about what a purchase *leaves behind*.
  What's left is the confirm, which is still worth asking for: it is what empties the trolley.
- **`StartTripPrompt` offers no stores on an away list**, which leaves it as the Finish button
  alone — the shape it already takes for anyone with no stores on file. Every store on record is
  one near home.

### The Reminders mirror is the home list, always

`groceryReminderMirror` is the one reader that deliberately doesn't follow the active list. It is a
two-way sync against a standing Apple Reminders list: a row that stops being `onList` here has its
reminder *deleted* over there, so mirroring whichever list was on screen would empty that Reminders
list the moment you switched to the Airbnb one, and the import half would read the emptiness back
as everything having been ticked off. A vacation list is a week; the mirrored list is a fixture of
the household.

That is also the one caller of `addByName`'s `listId` option: a reminder imported while an away
list is up must land at home, or the mirror's next pass reads it as absent and deletes the reminder
it just came from.

### What is deliberately *not* scoped

Not everything that reads `onList` means "on the list you're looking at", and three cases are left
unscoped on purpose:

- **`catalogPruneCandidates`** asks "is this in any trolley", which is the conservative reading an
  unrecoverable delete wants.
- **`pantryCheckTasks`** won't ask "do you still have X" about a row on any list.
- **`KitchenScreen`'s "on the list" caption**, for the same reason: the row is on a list, and which
  one is not what a pantry row is answering.

## Grocery stores (`Shop`) — which shop has which items

**"Store" is the user-facing word; the code says `Shop`** — `Shop`, `shopId`, `grocery_shops`,
`FinishShoppingSheet`. Same split as Stack/`TaskGroup`, and for a blunter reason: `store` is
already Zustand's word here, and `useGroceryShopStore` sitting next to `useGroceryStore` is a pair
nobody would reliably pick between. Shops live *inside* `useGroceryStore`, like `aisleOrder`.

**`grocery_item_shops` is an aggregate, not a log.** One row per (item, shop) carrying
`purchase_count` / `last_purchased_at`, upserted by `finishShopping`. A row per item per *trip*
was the alternative and grows without bound — the same disease the completed-task retention
window exists to bound, and the reason `GroceryItem` is a forever-row with counters rather than a
tombstone per shop. This table is bounded by (items × stores you actually shop at).

- **`item.purchaseCount >= Σ link.purchaseCount`, and that gap is permanent.** Trips finished
  before this shipped, and any trip finished without naming a store, bump the item and write no
  link. So the item's count is the total and the per-store ones are partial: **never sum links to
  get a total, and never render "6 of 7 trips"**. `describeShops()` owns the wording so no caller
  re-derives it — "Bought 7 times" and "Usually Costco" are true whether or not 6+1 happens to be 7.
- **A store can be told it doesn't have something** (`ItemShopLink.unavailableAt`), and that's the
  only negative in the feature. An *absent* link means "never seen here", which is ignorance; a
  stamped one means the user looked and it wasn't there, which is an answer — so it's a third link
  state, not the absence of one. **A date, not a flag**, and it sits happily on a row that also has
  purchases: a shop that stocked it eleven times and stopped is exactly the case, and zeroing the
  count to say so would destroy the record. Every "where can I get this" read drops a stamped link
  (`shopsForItem`, and so `primaryShopFor`/`exclusiveShopFor`; `itemIdsForShop`, `itemCountsByShop`,
  `planTrip`); only the item sheet's own picker reads it, because that's where it's shown and undone.
  **A purchase clears it automatically** — buying it there refutes the claim, and that's the one
  correction nobody should have to make by hand (`dbFinishGroceryShopping`, mirrored in the store's
  in-memory patch). Taking it back by hand deletes a row that was *only* the claim rather than
  clearing the stamp in place, since a bare `purchaseCount: 0` row is the opposite assertion.
- **It's captured where the trip ends, not in a settings screen.** `FinishShoppingSheet` lists what
  the trip left on the list and asks, once, which of it the store didn't have — the only moment
  anyone knows. Nothing is ticked by default (the usual reason a thing is left is that you didn't
  get to it, so silence has to mean that), the section only exists once a store is named, and
  changing the store clears the ticks rather than refiling them.
- **It's the one thing in `shoppingTrip.ts` allowed to assert an absence**, because it isn't the app
  asserting it. A marked item is dropped from the store's coverage and lands in
  `TripSummary.missing`, which the sheet states flatly where every other line is hedged. It stays
  out of `recordedItems` too: knowing what a shop *lacks* is not knowing its range, so it must
  never read as the app having learned something about the store.
- **A store is only ever credited with what it's been seen with** — a purchase or a hand-assertion,
  never an inference from its aisle (`shoppingTrip.ts`'s header says why the guessed bucket was
  removed: unfalsifiable, and a number nobody can act on). The answer to a coverage that looks too low is the correction flow ("Actually, it has more"), which
  turns a guess into a fact the user owns. Don't reintroduce the guess.
- **A link with `purchaseCount: 0` is an assertion**, not an observation — the user tapped a store
  in the item sheet to say "I can get this here". That's the whole distinction and it needs no
  second flag: `primaryShopFor` refuses to call an assertion "usually" (the app would be inventing
  a habit), while `exclusiveShopFor` counts it (availability is exactly what the tap claimed).
  **The link is its own protection**: removal parks, and the one remaining sweep asks
  `hasUserFacts`, which counts a store link. Saying where you get something is a statement about the item, not about this week's list,
  and the statement's own existence is what keeps its row.
- **Naming a store is optional and `null` is a real answer**, not a skipped step. It's a
  first-class pill in the finish sheet, it's the default until a trip has ever named one, and
  picking it finishes the trip exactly as every trip did before stores existed. A required
  question between a full trolley and a ticked-off list is how this feature would get turned off.
- **Stores got a table where aisles got a settings key**, which is the opposite call to
  `grocery_aisle_order` and follows the same rule categories did: an aisle is a name and a
  position, so a string list holds it; a store is referenced by every link row it owns, so it
  needs an id that survives a rename. Name strings in the links would break every record the
  moment someone fixed a typo.
- **Both cascades are hand-written** (`dbDeleteGroceryItem`, `dbDeleteGroceryShop`). expo-sqlite
  has foreign keys off, so `ON DELETE CASCADE` would silently do nothing — same reason
  `dbBulkDeleteTasks` walks `parent_id` itself. Readers are resolve-or-shrug anyway
  (`shopsForItem` drops a link whose shop is gone), like every other cross-row pointer here.
- **Manage stores in the setup sheet, browse them in the catalog.** The Stores tab of
  `GroceryAislesSheet` edits stores (add, rename, reorder, delete, the aisle range, "Don't
  suggest"); the "what does Costco carry" read is the
  filter chip row in `GroceryCatalogSheet`, because that's the catalog browser and it's open exactly
  when you're deciding what to buy where. **There is still no store chip on the shopping list
  rows** — the row is already dense, and a chip on every row is a column you can't act on. What
  a row can now carry is one quiet caption, and only while a trip is running: see below. The
  other answer is the store lens, a heading per store rather than a chip per row: see "Grouping
  the list by store" below.

### A store can be told which aisles it sells (`Shop.aisles`)

A pharmacy stocks two of your fifteen aisles, and before this the finish sheet asked, every trip,
which of the week's groceries it didn't have. `Shop.aisles` is the answer: a list of aisle names,
or `null` for a store that sells everything, which is every store until somebody says otherwise.

**This is the user asserting a range, never the app inferring one**, and that is the whole reason
it is allowed to exist. It looks at first like `likelyItemIds` coming back in the negative
direction, and it is the opposite: that was the app crediting a store with an aisle it had seen two
items from, and this is a person stating what a shop sells. Same side of the line as
`ItemShopLink.unavailableAt`, which is the feature's other negative and is also the user's own.

- **A positive link outranks it**, which is the rule that makes a roughly-drawn range safe. A
  purchase on record at this store, or a hand-assertion that you can get it here, is a statement
  about *this item* and beats a range drawn round the shop. `isOutOfRange` owns that, and it is
  the same call `finishShopping` makes when a purchase clears `unavailableAt` — settled at read
  time instead, because a range is a standing claim and there is no stamp to clear.
- **Nothing is ever materialised into link rows.** Writing one `unavailableAt` per out-of-range
  item would grow `grocery_item_shops` by (items × aisles), and it would wreck the distinction
  that table is built on: a stamped link means the user looked, on a date. A range has no date
  because nobody looked at anything.
- **It gates what the app asks and asserts, never what the user can do.** Linking the item here by
  hand, ticking it off, scanning this store's receipt: all unchanged. A range is never a reason to
  refuse somebody something.
- **`null` is the unscoped value and an empty list is not a state.** "Sells nothing" is not a thing
  anyone wants to record, so an empty range normalises to `null` in `dbSetShopAisles` and again in
  `setShopAisles`. The sheet carries the half-finished answer ("Only some aisles" chosen, nothing
  ticked yet) in its own local `scopedDrafts`, because the store genuinely still sells everything
  until an aisle is picked.
- **An inclusion list, never an exclusion list.** `normalizeAisleOrder` re-appends `DEFAULT_AISLES`
  on every read, so with exclusions an aisle shipped in a later version would silently join every
  scoped store's range.
- **It is one of the places an aisle name lives** (see the top of this file), so `renameAisle`
  rewrites it and `deleteAisle` drops from it. A delete that empties a range clears it rather than
  repointing it at `Other`: rewriting would assert a range the user never gave, which is exactly
  why `deleteAisle` forgets the remembered filings instead of refiling them.
- **Three readers, and they all had a drop site already.** `FinishShoppingSheet` asks only about
  leftovers the store could plausibly have, and says how many it withheld rather than quietly
  showing three rows of fourteen. `planTrip` files them in `ShopCoverage.outOfRangeItemIds`, which
  `summarizeTrip` folds into `missing` — the consequence for the trip is identical to a stamped
  claim, and both are the user's own words. `tripMarkerFor` returns an `outOfRange` marker, which
  `GroceryScreen` routes into the list's one "Not at <store>" group (after the last section, before the cart): to somebody holding the list
  the two negatives say the same thing, and which one it was is a fact about where the claim came
  from.
- **A substitute rides both negatives, and is filtered by the range.** Standing in a shop that
  hasn't got the thing is the best moment to offer a swap, whichever of the two negatives put the
  row there — so `outOfRange` carries one exactly as `unavailable` always has. `substituteAt` picks
  it, and drops anything the store equally can't sell you: offering a second thing from the same
  missing aisle is the error `alternativeProductAt` already refuses one level down, at the product.
  Nothing changes for an unscoped store, where `isOutOfRange` is false for everything.
- **A purchase from outside the range is offered as a correction, not taken as one.** A purchase
  refutes a range outright, but widening on it silently would let one ice pack decide a pharmacy
  sells Frozen for good. So the finish sheet names the aisles the trip bought from and offers to
  add them, the same shape as the "Actually, it has more" correction flow. It commits straight
  through and isn't part of the sheet's dirty check, because it's an edit to the *store* rather
  than to this trip.
- **What it deliberately doesn't touch**: `itemIdsForShop` and `itemCountsByShop`, which feed the
  catalog's store filter. Those report the record, and a range would have them promise rows the
  filter can't produce. For the same reason `shopsForItem` needs no change at all — every link it
  returns is a positive one, and a positive link already outranks the range.

### Grouping the list by store, and a link per stop (#2938)

A two-stop plan ("Trader Joe's, then the pharmacy") used to be two tasks opening the same long
list. The list now has a third lens beside aisle and recipe (`groceryGroupBy: 'store'`,
`buildGroceryStoreSections` in `groceryShops.ts`), and each stop's task names its store.

- **A row files under habit, then assertion, then nothing.** `storeSectionShopFor` is
  `primaryShopFor` (where you have actually bought it most) falling back to `exclusiveShopFor`
  (the one store it is linked to, a hand tap included). Both already drop a stamped negative and
  a "don't suggest" store. Anything else lands in the last section, "No store on record", which
  says what the app doesn't know rather than anything about a store. An item with two
  hand-asserted stores and no purchases files under neither: picking one would be the app
  inventing a habit, the line `primaryShopFor` already draws.
- **Sections follow the user's own store order, and a running trip's store leads.** Only a trip
  `resolveActiveTrip` still honors, so an abandoned one can't keep reordering the list. Within a
  section the aisle walk is kept (`sectionsInAisleOrder`, the rule the aisle lens and the kitchen
  share), just without the aisle headings, and it is that store's own walk where it has one: see
  the next section.
- **No row drag and no add-button drop zones**, the recipe lens's rule for the recipe lens's
  reason: which store a row is bought at is a fact on record, not a placement a drop could assign.
- **An away list stays grouped by aisle** whatever is picked. Every store on record is one near
  home, so store sections on the rental's list would name the wrong buildings, which is why
  `StartTripPrompt` offers no stores there either. The setting is left alone and the picker's hint
  says so.
- **Row captions are the trip markers they always were, less one repetition.** A `usually` marker
  naming the store the row already sits under is dropped, since "Usually Costco" under a "Costco"
  heading says the heading twice. `only` stays ("Only at CVS" says no other store on record has
  it, which a "CVS" heading doesn't), and so do the negatives, which are about the store you're
  in. There is deliberately no "cheaper at X" caption: every `TripMarkerKind` is backed by
  something the user recorded, and a price comparison would be a different kind of claim.
  It stays in the item sheet.
- **Each stop's task carries `dundundun://groceries?shop=<id>`** (`groceriesLinkUrl`, read back by
  `groceriesUrlShop`). Grouped by store it opens with that section expanded and scrolled into view;
  grouped any other way it opens the list and leaves the lens alone, since a task tap is not a
  request to change a setting. **It never starts a trip**: tapping a task named for a store is
  planning to go there, and nothing infers a trip. The id rather than the name, so a rename between
  planning and tapping still lands. The bare link every older task carries opens the list exactly
  as it did.

### A store can walk its own aisle order (`Shop.aisleOrder`, #2938)

The usual walk (`aisleOrder`) is one order for every store, so starting a trip at a store laid out
differently changed nothing about the rows. `Shop.aisleOrder` is that store's own walk, or `null`
to follow the usual one, which is every store until somebody arranges one.

- **Applied only where the store is known.** The aisle lens follows it while a trip at that store
  is running (only one `resolveActiveTrip` still honors, so an abandoned trip can't keep the list
  in another store's order), and each store's section in the store lens walks that store. The
  store lens's last section ("No store on record") has no store of its own, so it walks the trip's
  store during a trip and the usual order otherwise: those are rows you might pick up where you
  are, and the aisle lens walks them the same way. Everything else keeps the usual order: the
  kitchen, since a pantry is laid out like no shop, and every aisle picker, whose order is a list
  to choose from rather than a walk.
- **Arranged where somebody would reach for it: the Aisles tab, during a trip there.** Standing in
  the store is the one moment anyone knows its layout, and it is the order the list is following
  right then, so that is what a drag in the tab changes. A card above the rows names the store and
  carries "Use the usual order" once it has an order of its own. Nothing else sets one, and there
  is deliberately no per-store editor on the Stores tab: arranging a store you aren't standing in
  is guessing at its layout. With no trip running the tab arranges the usual order and names any
  store that keeps its own, so a reorder that didn't take there isn't a mystery. Rename, delete
  and the non-food flag stay about the aisle itself and apply at every store, which the tab says.
  The drag stays in `GroceryAislesSheet`, which was already `fullScreen` because a drag can't live
  in a page sheet.
- **Read through `shopWalkOrder`, never directly.** The stored list is what was arranged on the
  day, so an aisle added since is missing from it. It sorts where the usual order puts it relative
  to its neighbours: straight after the aisle before it there, or straight before the one after it
  for an aisle the usual order leads with. So it lands beside the aisle it sits beside everywhere
  else rather than off the end of the store. A name the usual order no longer has (a copy from a
  device that hasn't seen a rename yet) is dropped at read, and `Other` always walks last. Adding
  an aisle from the tab during a trip is the one exception: it goes at the bottom of the walk on
  screen, where the field is.
- **An arrangement that walks the same as the usual order is saved as `null`**
  (`shopAisleOrderToSave`). A drag that ends where it began says nothing about the store, and
  keeping a copy would stop it following the next change to the usual order.
- **It is another place an aisle name lives**, so `renameAisle` rewrites it in place and
  `deleteAisle` drops the name, clearing an order left naming nothing. A walk makes no claim about
  what a store sells, so unlike the range there is nothing a delete could wrongly widen.
- **It is about the store, not the device.** A plain column on `grocery_shops` (`aisle_order`), so
  it syncs and is backed up with the rest of the row. Two phones that each added the same store
  fold by `naturalKeyFold`'s default for a plain column: the survivor's walk whole, else the
  other's. A union of two walks would be an order nobody arranged.

## Pins — what this trip is for

`GroceryListEntry.pinned` marks a row as "buying this time". **It lives on the entry, like `checked`,** so a
row can be pinned on one list and not another, and it syncs (the fold rule is `or`). It never hides
anything by itself: the header's Pinned button is screen state (`pinnedOnly` in `GroceryScreen`) that
narrows the sections to pinned rows, and it switches itself off when nothing is pinned. **Finishing a
shop clears the pins on that list** (`dbFinishGroceryShopping` and the matching in-memory patch in
`finishShopping`), so a forgotten pin can't quietly hide next week's list. A shop recorded after the
fact (`onlyIds`) is not that list's trip ending and leaves them alone.

## The active trip — "I'm at this store"

The store used to be captured only at the *end* of a shop, in the finish sheet, which meant the
app never knew where you were while it could still be useful. `src/utils/activeTrip.ts` is the
other half: a trip is a store id plus a start stamp, and while one is running the list says
which rows you don't usually get here.

- **Stored as `(tripShopId, tripStartedAt)`; everything else is derived.** There is no `isActive`
  flag and no timer that ends a trip — the same call `timer.ts` makes about a countdown and
  `isDismissedToday` makes about a dismissal. A flag has to be cleared by something, and that
  something isn't running while the app is closed. The failure this rules out is specific:
  a Saturday-evening trip still marking rows up on Sunday morning.
- **`resolveActiveTrip` is the only sanctioned read** (`activeShop()` on the store). It drops both
  a deleted shop and an aged-out trip, so no caller has to remember to. `TRIP_MAX_MS` is six
  hours — generous enough that a slow shop is never cut off, short enough that an abandoned one
  is gone by morning. Deliberately *not* the logical-day rollover `isDismissedToday` uses: an
  11pm shop is a real thing and a day reset would end it twenty minutes in.
- **Explicit only, and started from the planner.** `ShoppingTripSheet` grows a second verb —
  its header confirm plans a trip (a task, possibly for tomorrow), "Start shopping at X" says
  you're there now. Overloading the one button would set the mode at exactly the wrong moment.
  Offered for a single selection only: you can only stand in one store, and a two-stop plan is
  still a plan. Nothing anywhere infers a trip, including a stop's own task link, which names its
  store only to scroll the store lens to it (see "Grouping the list by store" above).
- **Three terminators, and they're in three different places for a reason.** The banner's Stop
  button and `clearList` end it in the store; finishing ends it in `GroceryScreen.handleFinished`
  rather than inside `finishShopping`, because that early-returns on an empty trolley and finishing
  a shop you bought nothing at still ends the trip. Expiry is handled twice — `initialize` repairs
  at read time (not written back, like the aisle order), and `checkTripExpiry` on screen focus
  and on the app returning to the foreground (`useTripLiveActivitySync`) clears the fields so an expiry that happened while the app was open becomes *visible* rather than
  merely true; a memo whose inputs haven't changed won't re-render itself away.
- **The trip also decides the walk**, when its store has one of its own (`Shop.aisleOrder`, above).
  It is the other thing a running trip changes about the list, and it is read off the same
  `resolveActiveTrip` answer as everything else here.
- **Silence is the default and it's load-bearing** (`tripMarkerFor`). `TripMarkerKind` is the
  whole vocabulary, and each kind is backed by something the user recorded: `unavailable` ("Not at
  Safeway", their own negative claim), `outOfRange` (outside the store's aisle range),
  `withoutProduct` (this store hasn't got the product the item insists on), `only` ("Only at
  Costco", every store on record is one other — a hand assertion counts), and `usually` ("Usually
  Trader Joe's", observed purchases). A row this store has
  any link for says nothing, and **so does a row nothing is known about** — the app not having
  watched you buy tahini anywhere is ignorance, not evidence. Marking those would caption most of
  the list on anyone's first trip, which is how the feature would come to read as noise. Same
  discipline as `shoppingTrip.ts`.
- **A cart nobody has touched for a trip's length is named, never ended for you** (`staleCart`,
  `describeCartAge`, `StartTripPrompt`'s `stale`). A trip expires on its own (`TRIP_MAX_MS`) but a
  checked row never does, and "something is checked" is what the screen reads as shopping, so a
  forgotten cart used to sit there for days. `GroceryListEntry.checkedAt` is when a row was checked;
  once the **newest** check on the list is `TRIP_MAX_MS` old the card above the list says "Your cart
  is from Saturday" with Finish and Put back (uncheck all, one undo). Newest, not oldest, so a
  carrot left from Saturday can't call a shop begun ten minutes ago stale. Nothing finishes or
  unchecks on its own: finishing records purchases and pantry stock, and a wrong guess about what
  was bought corrupts that. A checked row with no `checkedAt` is "age unknown" and never stale; rows
  already checked when the column arrived were stamped once at upgrade (`grocery_checked_at_backfill_done`).
- **The banner is a sibling of the list, not its `ListHeaderComponent`.** A mode indicator that
  scrolls away is one you can't find to turn off, and it's the answer to "why does this row say
  that" at the moment you're looking at the row. The two never render together: the card is for
  deciding where to go, the banner says you've gone. `StartTripPrompt` is the list's header while
  it is only an invitation, and is mounted up beside the banner instead once it carries a Finish
  button — the end of a shop is not something to scroll back to the top for either.
- **The banner is where a trip ends, and Finish outranks Stop on it.** It used to spend its only
  button — accent-filled, the one the eye goes to — on Clear, while finishing was reachable only
  from `bag-check-outline`, fifth in a row of header icons. That ranked the escape hatch above the
  action every trip actually ends in. Finish is the filled button now, full width under the store
  name and sized for a walking thumb; Stop (the old Clear, renamed because "clear" beside "finish"
  reads as *clear the list*, which is a different and real action) is the quiet pill beside it. The
  Finish button appears with the first ticked row and not before — an empty cart has nothing to
  finish, and Stop is the honest way out of one.
- **The header icon is gone, and a cart with no trip behind it is finished from `StartTripPrompt`.**
  The badged `bag-check-outline` was the sixth icon in the Groceries header and the only way to
  finish a shop nobody had started a trip for. A small target behind a non-obvious glyph is the
  wrong home for the action every shop ends in, so the card above the list carries it instead: the
  banner during a trip, `StartTripPrompt` outside one, both drawing the same filled
  `Finish with N in cart` on the same first-ticked-row rule. **This still infers nothing** — a tick is
  not a trip, no store is assumed, and no row gets marked up; the card only stops pretending the
  cart is empty, and keeps offering "Start shopping" above the Finish button for anyone who does
  want the store known. With no suggestable stores on file it is the Finish button alone, which is
  the case that stops the card being gated on having stores at all.
- **`StartTripPrompt` never names a store, and its tap always opens the sheet.** It used to read
  "Start shopping at Safeway" and start that trip in one tap whenever exactly one store was on
  file. On a card sitting there before anything has been said, that sentence reads as the app
  asserting where you are rather than offering somewhere to go, and it is the wrong store the
  moment a household has a second one. Naming a store is a claim, so it waits for the sheet, where
  one is preselected (best coverage, else wherever the last trip ended), named, and changeable
  before Start. Same rule as the row captions above: the card says only what it knows. It costs
  the one-store household a tap, which is the trade.
- **The three kitchen screens without a finish sheet route to the one that has it.** Recipes, Meal
  plan and Pantry pass `resetToGroceries(true)`, which lands on Groceries with a stamped
  `openFinish` param the screen turns into an open sheet — the same handoff `resetToMealPlan`'s
  `focusDay` uses, and the same one `dundundun://groceries?finish=1` goes through.
- **The Live Activity can finish a trip too, and it's a `Link` rather than an intent.** A Live
  Activity button's AppIntent runs in the background only and can't bring the app forward (see
  `TimerLiveActivity.swift`'s own note), which is why the trip activity had no button at all until
  now: finishing is a question — which leftovers didn't the store have, what did each thing cost —
  and can only be answered inside the app. The deep link *is* that question asked from the Lock
  Screen. It carries no count, because the attributes are fixed when the trip starts and nothing
  is ever pushed an update; `GroceryScreen` decides on arrival whether there's anything to finish,
  and lands on the list without a sheet when there isn't. **Its stale date is the trip's expiry**
  (`TripRun.staleAtMs`, `TRIP_MAX_MS` after the start): only the app's own sync ends the activity,
  and that doesn't run while the app is closed, so without one an abandoned trip went on claiming
  "Shopping at X" with a clock past six hours until the next launch (#2937). Past it, the activity
  says the trip ended and keeps its Finish button, since a cart can be finished without a trip.
- **The row caption is its own third text treatment**, borrowing `note`'s colour and
  `alternatives`' weight. A row can carry all three at once (a noted either/or item on record
  elsewhere); at identical styling they run together into a block you can't read while walking.
  It outranks the recipe caption and only that — provenance is the least useful thing at a shelf,
  while a user's note ("the blue cap one") is exactly what you're there for.
- **A price typed on a row during a trip is the trip store's price, and Finish files it there.**
  The row's price tag writes through `setItemPrice`, which deliberately never mints a store link
  (a price is not a claim that the store stocks it), so at a store with no link yet the number
  landed on the item alone. The finish sheet then showed an empty field, and skipping it minted
  the store's link with no price (#2936). So the finish sheet seeds each field with the price
  typed at the shelf this trip (`pricesRecordedSince`), and finishing is what records it against
  the store, with its observation in the run, the same as a price typed at the checkout. The tag
  itself opens holding only the trip store's own price or one typed this trip (`tripPriceFor`),
  never another store's: `lastPriceFor`'s fallback to the item's price is right for a placeholder
  and wrong for a value nobody labelled.
- **The `usually` case can't be seeded into demo mode.** It needs an item bought at two stores
  while you stand in a third, and the demo has two stores anyone would shop at. The seeded trip
  is at Trader Joe's and shows the other two.

**Skip is session-only and keeps the checkbox.** A row in the "Not at <store>" group can be skipped, which moves it to a "Skipped" group for the rest of the trip (`tripSkippedIds` in `useGroceryStore`, cleared when a trip starts or ends, never written to the database or synced). Both groups keep the checkbox because the app's claim is a record of an earlier visit and the shelf may disagree. Skipping hides and checks nothing, so the row is back in its aisle on the next trip. The caption in the group is `describeGroupedUnavailable`: aisle, "Try <other store>" (`TripMarker.elsewhere`, only a store on record), and "or <substitute>".

## Incidental purchases — what came home that wasn't on the list

`src/utils/incidentalPurchases.ts`. The finish sheet used to ask only about what the list had: what a
store didn't stock, and what each bought row cost. Anything picked up on the way, or bought in place
of something missing, had no way in except typing a name that was minted into the catalog and never
bought.

- **Derived from `GroceryListEntry.addedAt`, and nothing is stored.** An incidental is a ticked row
  that joined the trolley at or after the active trip's start (`incidentalIds`). No flag means nothing
  to clear when a trip ends and nothing for sync to carry.
- **No trip, no answer.** With no trip running there is no "when the shop started". The app does not
  fall back to the clock, because a row added three hours ago was most likely planned and calling it
  incidental is a claim with no evidence behind it. The finish sheet still lists what was added from
  the sheet itself in that case (its own `addedHere` state), which is the one thing that is known.
- **An add is a purchase.** `addToCartMany` puts a row on the list already ticked, so it gets a price
  row, the freezer toggle and a purchase record like any other bought row. It commits straight
  through, so cancelling the finish sheet leaves the row in the cart rather than half undoing it.
- **"Add to cart" in the add menu** opens the ordinary add sheet with `intoCart`, which ticks what the
  field adds. It is offered only while shopping (a trip is running, or something is already ticked),
  so it never sits beside "Add an item" on a list nobody is shopping from. A tap on the button is
  always "Add an item" (`tapKey="item"`); the cart add is a hold away, because "something is already
  ticked" outlives any trip and a tap that ticked what you typed put new items in a days-old cart.
- **"Replaced by" offers a narrow set** (`substituteCandidates`): the row's usual substitute, then
  incidentals. The old prompt offered the whole trolley, which meant paper towels for skyr, and a
  later version added same-aisle rows already on the list, which meant oat milk for tofu. A row that
  was planned is not a replacement for another planned row. Don't widen it back; a name outside the
  set is one typed field away, and typing one adds it to the cart and picks it.
- **A pick is about this trip; saving it is its own tick.** The only thing a "What did you get
  instead?" pick writes is a one-way substitute link (`linkItemSub`), and that link is a standing
  fact (it feeds the "or seitan" offer, the pantry hint and the pinned pill next time). They were out
  of tofu, so seitan came home: that is not a universal substitute. So the link is written only when
  the person ticks "Save seitan as a substitute for marinated tofu", which starts off and clears
  when the pick changes (`resolveShoppingSubstitutes`' `rememberedIds`). An already-recorded pair is
  never rewritten, so its note and ratio survive.
- **"Bought before" is `purchaseCount`, not a history of off-list buys** (`incidentalPicks`). The app
  records no such history, and a staple missing from the list this week is exactly what tends to come
  home anyway. The label says what it is.


## The kitchen — the pantry and the fridge, read as one thing

What the app treats as "have it" is one function, `probablyHaveReason` — an explicit
`onHandUntil` assertion if there is one, otherwise a guess from this item's own purchase cadence.
There is no inventory table and there must not be one: a maintained inventory is the feature that
dies in week three, so it's computed first and corrected second ("Got it" / "Out of it" on
`GroceryItemSheet`, and `finishShopping` stamping what a trip bought).

**Four mechanisms answer two questions, and `src/utils/kitchenInventory.ts` is the read above
them** (#1670). `onHandUntil` and `probablyHaveReason` answer "do I have it"; `expiresAt` and
`Leftover.keepUntil` answer "is it dying". Each is individually well-argued and none of them is
reopened — the notes on why an expiry is a date rather than a `perishable` flag, and why a
`Leftover` isn't a `GroceryItem`, still stand. The problem was one level up: a person has one
mental model here, and a bag of spinach going off Thursday and a container of chilli going off
Thursday are the same fact to the cook.

- **`KitchenEntry` is a view model, computed per render, never stored** — the `ContextRow`
  pattern, carrying only what a row draws so no reader treats it as the source. No schema change;
  it's pure derivation, which is why it's a util and not a store.
- **Membership is `pantryEntries` plus every live `Leftover`.** Deliberately *not* "everything
  carrying an `expiresAt`": a purchase window can lapse with the column still set, so reading it as
  membership could keep a bag of spinach in the kitchen long after it's gone. (`markOutOfMany`
  clears `expiresAt` when the user says "Out of it", but that is one path, not the definition.) `probablyHaveReason` stays the single owner of "do
  I have this", and a use-by day is only read off a row it has already vouched for.
- **"Out of it" beats "Always have it", until the next purchase** (`isStapleOnHand`). "Always have it"
  is a standing habit and "Out of it" is what happened today, so a staple used up mid-week has to read
  as gone everywhere: the pantry, a recipe's lines and the list a planned meal builds. Buying it clears
  the mark, and turning "Always have it" on clears one left over from before (`stapleRow`).
- **One freshness ladder, in `src/utils/freshness.ts`.** `describeKeepUntil` and `describeExpiry`
  were word-for-word the same four lines; both are `describeUseBy` now, and `freshnessFor` is the
  one producer of `LeftoverFreshness` (which keeps its name — renaming it is a rename across the
  whole leftovers feature for no behaviour). `needsAttention` draws its line through
  `isUseUpSoon`, so the fridge and the catalog can't drift on where it is. That module imports
  nothing but `dateUtils` on purpose: `leftovers`, `groceryShelfLife` and `kitchenInventory` all
  read *down* into it, and one edge back up makes the three a cycle.
- **It ranks, it doesn't only label.** A screen can show everything; a single row has one line and
  has to pick what to name first. `compareKitchenEntries` sorts on the use-by day itself (which
  *is* the ladder's order — over, due, soon, fresh), then a container ahead of a catalog row
  because a cooked portion spoils harder, then by name. Anything with no day sorts last: an
  undated rice isn't fresher than a dated spinach, it's not in the conversation.
- **"Nothing to report" is a first-class answer.** `useUpEntries` returns `[]` and
  so does `kitchenFacts`, so a one-line consumer renders nothing at all rather than an
  empty row — the silence-by-default discipline `tripMarkerFor` runs on. The wording for such a
  row isn't here: copy is easiest to get right with the row in front of you, so it belongs to
  whatever builds one.
- **The generators still own their own triggers.** `useUpEntries` is the shared "what's dying"
  read for *surfaces*. A grocery's use-up task is a lead time back from the expiry (it's meant to
  arrive days early) and a leftover's fires the moment `needsAttention` turns true; folding those
  into one query would change what a grocery use-up task means.

**`KitchenScreen` is a read plus one write, not a second model.** It renders that inventory, the
fridge first and then the pantry cut into aisles. That's the distinction the aggregate view turns
on: nobody should have to check items in and out, but a set the app has already derived per-item
is worth being able to look at, and until this there was no way to answer "do I have flour" short
of opening items one at a time. Don't grow quantities, per-row expiry editing or a check-in
gesture onto it — that's the inventory again.

- **It's the fourth screen in the Groceries/Recipes/Meal plan hub, not a sheet popped over
  Groceries.** It used to be — reached by stamping a param on a `navigate('Groceries', ...)` call
  that `GroceryScreen` watched for — which meant it never got the hub row's active/selected state,
  and every call site that wanted to open it (a use-up task's link, Today's own kitchen context
  row) had to carry a copy of the sheet rather than just navigating. It's a real `Tab.Screen` now
  (`AppNavigator`'s `KITCHEN_SCREENS`), so `resetToKitchen` (`navigationRef.ts`) and Today's kitchen
  row both do what `resetToMealPlan`/the meal row already did: navigate there, with a
  `focusKitchenEntry`/`focusStamp` pair (`MealPlanScreen`'s `focusDay`/`focusStamp` shape) when a
  link names one row.
- **Displayed as "Pantry", not "Kitchen"** — the pill's label, the screen's own header title, and
  every string a user actually reads (`kitchenFacts`'s "N things in the pantry", the empty
  state, the Settings copy about what turning "Show what needs using up" on does). The route name,
  this screen's own filename, and every symbol in `kitchenInventory.ts` still say `Kitchen`/
  `kitchen*`, the same split `TaskGroup` keeps under the user-facing "Stack": the internal name
  predates the label and still describes what the model actually merges (pantry *and* fridge —
  see above), where "Pantry" alone is a deliberately imperfect fit for a container of leftover
  chili. Don't chase the two into agreement; the display string is what changes when this gets
  renamed again.

- **A catalog row carries the ✕; a container doesn't.** "Out of it" is one bit and the ✕ writes
  exactly it (`markOutOfMany`). Closing a container out is a two-way question ("Eaten" / "Thrown
  out"), and guessing "eaten" would write a fridge-history row the user never chose — so its row
  opens `LeftoverSheet`, which asks properly.
- **`LeftoversCard` still renders the fridge alone.** It opens folded to a line of names and what needs using up, and a
  row says the use-by line only, not the days it has been in the fridge. Its rows drag onto a night of the week, and
  a bag of spinach is not a dinner. What it shares with the kitchen is the ladder, not the list.
- **The Pantry opens `FridgeHistorySheet` too**, from a header action shown on the card's own
  condition (something has been closed out). The Pantry lists the same live containers, so a
  person looking at them had no way to the ones already eaten or thrown out short of switching to
  the meal plan. It is the same sheet and the same row-opens-`LeftoverSheet` hand-off, not a
  second history.

- **The one write is `addToPantry`**, off the field at the top, and it writes the same assertion
  the item sheet's "Got it" pill writes (`defaultOnHandUntil`) on the same catalog row. It exists
  because that correction was *unreachable* for anything with no row yet — an item sheet opens
  from the list or from the catalog, so "I have flour" was unsayable until flour had been bought
  through the app once. One bit, the one the pills already own; the things it deliberately doesn't
  record are how much and until when.
- **It never touches `onList`.** Saying you have something is not a plan to buy it. And it strips a
  typed quantity ("2 lb flour") so the row keys on a name a real purchase can match. It used to
  also promote `inCatalog`, so that the next "Remove from list" wouldn't delete the row and take
  the claim with it; the on-hand claim now protects its own row through `hasUserFacts`, and
  removal never deletes anything anyway.
- **The field both filters and adds**, like `PillGroup`'s: what the search can't find is exactly
  what you're offered the chance to add, and "do I have flour" is the moment you learn you never
  said. It's also the one insert path besides `addByName`, so both go through `newItemRow` and a
  column added later can't reach only one of them.
- **Taking it back still goes through `GroceryItemSheet`'s Pantry pills**, which is why a catalog row here
  opens that sheet with them already unfolded (`initialField`). The sheet is dense, and a
  collapsed "Pantry" field halfway down it was in practice no way to say you're out of something
  at all — the caption promising it was simply wrong. Pre-opening it is the fix; a swipe action on
  the row is the check-in gesture, and stays out.

- **Rows on the list are deliberately in it.** An item can be both recently bought and back on the
  list; dropping it would make an item marked "Got it" vanish from the pantry the moment it was
  added to a list, which reads as the assertion having been forgotten. The row says "on the list"
  instead.
- **The row's caption is `probablyHaveReason`'s own words**, verbatim — the same line a week plan
  and the item sheet already show. A second phrasing here is a second thing to keep true. The one
  exception is "marked as on hand" (`MARKED_ON_HAND_REASON`), which the row leaves off: its "Have
  it" pill already says so, and the line is better spent on the product's name.
- **A purchase is read, never asserted** (#1770). `finishShopping` used to stamp a computed
  `onHandUntil` onto everything it bought, which meant `probablyHaveReason` took its assertion
  branch for any row ever bought and the purchase branch below was unreachable — so the pantry
  could only ever say "marked as on hand", crediting the user with a claim a till had made, and
  the demo could only seed corrections. A trip now writes `null` and nothing else: coming home
  with something refutes an "Out of it" sitting on it, the same correction it already makes to
  `ItemShopLink.unavailableAt`. Both halves seed fine as a result.
  - **The negative is a sentinel, not "in the past".** `OUT_OF_IT_UNTIL` suppresses the purchase
    reading; a *lapsed* "Got it" hands the question back to it. Those were one case while nothing
    but `markOutOfIt` could put a past value there, and stamping windows that expire is what
    silently made them two — legacy rows still carry the shape, and read correctly without a
    migration.
  - **One window, two anchors.** `onHandWindowDays` is how long a purchase of this item is worth
    believing in: its own cadence past `MIN_PURCHASES_FOR_CADENCE`, a flat two weeks before that.
    `defaultOnHandUntil` measures it from the tap, `probablyHaveReason` from the till. Written
    twice, the two disagreed — the reading wanted three purchases before trusting a cadence and
    the assertion was happy with one, so a single purchase on a year-old row asserted on-hand for
    a year.
  - **The cadence is a measured gap, not the row's age.** `purchaseIntervalDays` is a running
    average of the gaps between purchases (`nextPurchaseIntervalDays`), updated by each home trip:
    halfway towards each new gap, a gap under a day ignored, one gap capped at three times the
    average so a month away doesn't double the window. It replaced `(now - createdAt) /
    purchaseCount`, which read a catalog row made long before its first purchase as bought every
    few months, and grew on every day nothing was bought. That formula survives only as the
    fallback for a row whose purchases all predate the column.
  - **The sheet says "Marked on hand", not "Got it until <date>".** The date is when the app stops
    taking your word for it, not when you'll run out; it belongs in the hint, with where it came
    from.
- **`GroceryItemSheet` and `LeftoverSheet` render as plain sibling `Modal`s under the screen**,
  the same way `GroceryScreen` renders its own item sheet — there's no outer `Modal` to nest inside
  of any more now that the kitchen is a screen rather than a sheet, so the nesting `KitchenSheet`
  needed (and `GroceryCatalogSheet` still needs, being itself a `Modal`) doesn't apply here. Correcting a
  row still drops you back into the list you were reading, because the screen underneath was never
  unmounted to begin with.

### The freezer — a paused clock, not a place field

`GroceryItem.frozenAt` and `Leftover.frozenAt` are one ISO instant each, and the whole rule
they drive is `freshness.liveUseBy`: **a frozen thing's use-by day is suspended, never cleared.**

The gap was bug-shaped. `finishShopping` stamps `expiresAt` from the shelf-life lexicon on every
row it buys, and that lexicon is at its shortest exactly where a freezer is most used (chicken 2
days, ground beef 2, salmon 2). Buy a month of meat, freeze it, and the app spawned a fistful of
"Use up" tasks due Monday about food under an inch of ice, which `groceryShelfLife.ts` already
names as the failure that gets a feature turned off. The only escape was `useUpTask: false`, which
is permanent for the item, so silencing this month's frozen chicken silenced next month's fresh
chicken too.

- **One bit that changes behavior, not a location taxonomy.** A fridge/freezer/cupboard picker
  would be data entry that changes nothing for two of its three values, which is the maintained
  inventory this file rules out three times over. Only the freezer earns a field, because only the
  freezer stops a clock.
- **Half a pack in the freezer is a box, not a second bit on the item.** `frozenAt` is one bit
  for the whole row, so "some of it is frozen and the rest isn't" can't be said there without
  stopping the rest's clock too. That is the portion box "Freeze some" writes, under Products above
  (#2925).
- **Suspended, not cleared, because the interesting event is the thaw.** `expiresAt` and
  `keepUntil` sit untouched behind a live `frozenAt` and every countdown reads through
  `liveUseBy` (bound per side as `groceryShelfLife.liveExpiresAt` and `leftovers.liveKeepUntil`).
  Clearing on the way in would leave nothing to restart from; stamping a new day at freeze time
  would assert a thaw date the user hasn't picked, and food sits in a freezer for a month or a
  year.
- **The thaw restarts the clock rather than resuming it.** A grocery item re-stamps `expiresAt`
  through `expiresAtForPurchase` — the same shelf life a purchase gets — so thawed chicken keeps
  two days from today. A container gets back *the whole window it was given*, and its `storedAt`
  moves to now (leaving it would have a portion frozen in July read as "40 days in the fridge" the
  moment it thaws). Not the days that were left: freezing arrests the spoiling the window is
  about, so restarting whole is both truer and the safer way to be wrong.
- **Both halves or neither.** A bag of spinach and a container of chilli going in the freezer are
  one fact to the cook, the same argument #1670 made for merging the freshness ladder. The rule
  therefore lives in `freshness.ts` beside that ladder, and `needsAttention` is the single choke
  point on the fridge side — `attentionLeftovers`, `leftoverTasks.wantsUseUpTask`, `fridgeFacts`
  and the hub pill all ask through it, so a frozen container goes quiet everywhere at once.
- **`freshnessOf` still answers for a frozen container; `liveFreshnessOf` is what a row's colour
  uses.** A history row wants to know what state it was in, and making every colour lookup
  null-check is how one ends up not doing it. But a *live* row tinted from a suspended date is the
  false alarm the feature exists to stop, so the Leftovers section and the meal-plan picker read the
  nullable one and fall back to `textTertiary`.
- **A live date is a precondition of a use-up task, not a `qualifies` argument.**
  `wantsGeneratedTask` lets an explicit `true` outrank the qualifier, which is right for a
  preference ("I do want reminding about this one") and wrong for this: no countdown means there
  is nothing to want reminding about, and `useUpTaskFields` dates its task off `expiresAt!`. So
  `wantsUseUpTask` returns false before consulting the tri-state, and the store's own duplicate
  date guard is gone — one owner. The opt-in isn't lost, just deferred until the thaw.
- **`FREEZER_SECTION` is the feature's visible surface**, leading the aisles right after the
  fridge and holding both kinds. It could have been a flag that quietly stopped a task, but what
  actually gets lost is the food, not the notification — a section is how you find the chicken you
  froze in July. It's also why a frozen grocery row leaves its aisle: nothing in a freezer is
  filed by the aisle it came from, so `buildKitchenSections` now routes on `section` rather than
  on `kind`.
- **And it's a drop target, which is how the bit gets set now.** Long-pressing a Pantry row drags
  it under another heading, and `utils/kitchenReorder.ts` reads the heading it landed under back
  into a write: the freezer for either kind, the fridge for a container, an aisle for a catalog
  row (which is a thaw and a refiling at once). The section was already how you *find* frozen
  food; dragging is how you say it, without the trip into the item sheet a one-bit correction
  didn't earn. Two moves the stream can describe are refused rather than guessed at — a container
  has no aisle, and a catalog row has no place in the fridge, which is the location taxonomy this
  section rules out above.
  - **An empty place still gets a heading while there's something to put in it.** The freezer is
    unreachable by drag until something is already frozen otherwise, and the list can't grow the
    heading once the drag starts: `ReorderableList` cancels an in-flight drag the moment its row
    keys change. So `buildKitchenRows` emits a dashed target under the heading instead, and the
    same for the fridge when every container in it is frozen.
  - **A drop is a filing and never an order.** The kitchen's rows rank by what's about to be
    wasted (`compareKitchenEntries`), so a drag that lands in the section it came from writes
    nothing at all — the one place this differs from the shopping list, where a drop always
    writes a rank as well as an aisle.
- **A frozen container is still live.** `finishedAt` remains the only thing that ends a leftover,
  and a frozen portion stays plannable onto a night of the week — which is most of what anyone
  freezes one for. `isPlannedPastKeepUntil` is false while frozen, closing the hand-wave in its
  own note ("it may be going in the freezer") now that the app can actually be told.
- **`liveExpiresAt` lives in `groceryShelfLife.ts`, not `groceryExpiry.ts`** where it reads like it
  belongs: that file imports `kitchenInventory` for the link helpers, and `kitchenInventory` is one
  of the callers, so the natural home is a cycle. For the same class of reason `FROZEN_REASON` is a
  constant in `types` rather than beside `describeFrozenSince` in `freshness.ts` —
  `grocerySuggest` produces it and is deliberately free of `dateUtils`, which reaches the settings
  store and so `expo-sqlite`.
- **`probablyHaveReason` reads a live `frozenAt` as on hand.** It has to: the purchase window is
  two weeks and a freezer is measured in months, so without it a bag of chicken frozen in July
  would drop out of the pantry in August while sitting in the freezer, and the app would offer to
  add it to the list. The precedence is exact and each step earns its place — an explicit **"Out of
  it" outranks the freezer** (that bit is what the Pantry row's ✕ writes, so the button would read
  as dead on a frozen row otherwise, and "I'm out of it" is the later statement anyway), the
  freezer outranks the purchase reading, and a live "Got it" is read last. The meal plan reads that
  same rung the other way round (`mealThawTasks`, #2926): a meal planned for today or tomorrow that
  is covered only by the freezer gets a task to take it out, since on hand and frozen is on hand a
  day later than it looks.
- **A purchase clears `frozenAt`**, alongside the `onHandUntil` it already cleared, in
  `finishShopping` and its `dbFinishGroceryShopping` mirror. The claim was about the bag you had,
  and the same statement stamps a fresh `expiresAt` — leaving it would suspend that new day the
  instant it landed, so the new bag would read as frozen and never count down.

### Opened, and running low — the other two things a pantry row can say

The freezer above is one of three states added together, and the three are deliberately different
shapes. The freezer *stops* the clock; opening *re-anchors* it; running low doesn't touch the clock
at all and instead reaches into the shopping list. Only the first needed a rule in `freshness.ts`.

**`openedAt` is the third event that re-dates a use-by day**, alongside a purchase and a thaw. For a
sealed thing the purchase is simply the wrong anchor: a jar of salsa bought five weeks ago and
opened on Tuesday keeps a week from Tuesday.

- **It needed a second lexicon, not a second column.** `OPEN_SHELF_LIFE_LEXICON` is a much shorter
  table than `SHELF_LIFE_LEXICON` and holds only jars, tubs, cartons, opened cans and vacuum packs,
  because opening a bag of spinach restarts nothing — it was already exposed to the same air the
  fridge is full of. Produce, meat and bakery are absent on purpose, and `setOpened` leaves their
  day alone. Same whitelist restraint the first table runs on. The fridge-door sauces (pesto, pasta
  sauce, marinara, tomato paste, coconut milk) joined later: each is a jar or can that keeps days
  once opened and months before, so "opened" with no countdown was the waste the table exists to
  catch. Jam and mayonnaise stay out, since opened they keep for weeks to months.
- **It takes the earlier of the two days — unless the old one has already passed, in which case it
  replaces it.** "Only ever bring a deadline forward" is the safer-sounding rule, and it's *nearly*
  right: milk with one day left on its sealed clock doesn't earn a fresh week just because it got
  opened today, so the sealed day wins while it's still ahead of the open lexicon's count. But a
  jar bought five weeks ago carries a day that has long since passed, and the `min` of that and
  "today plus 7" is still the passed day — opening would be inert in exactly the case the feature
  exists for. Past that point it's stale information rather than a real deadline, so opening is
  free to replace it: *new information* about a jar the old guess had written off.
- **The opening is recorded even when it changes nothing**, and the row says "opened 12 Aug" either
  way. Only the date is conditional on the lexicon knowing the name.
- **`shelfLifeDays` is not consulted.** That field means "this one keeps N days once bought", which
  is a claim about the shelf rather than about the open jar.
- It joins the caption's **reason** half rather than the tinted clock half, because opening is
  evidence about the jar and not a state of the countdown. A frozen row drops the clause: naming
  two places for one jar reads as a contradiction.

**A cooking opens what it was made of, and that is the one pantry claim the app makes unasked.**
`useMealPlanStore.setCooked` stamps `openedAt` on every line the post-cook sheet would ask about
(`consumedRows` → `markOpenedMany`), which until then depended on somebody going to each item's own
sheet and toggling it. The line it stops at is the one `CookRecapSheet` guards: *how much* is
left is a question about real-world amounts only the person can answer, so consumption is still
asked. That a packet got opened isn't a guess at all — you can't cook with a sealed jar.

- **It writes over the sheet's own set, so that restraint carries**: only lines the app
  already claims you have, never a staple, never a name with no catalog row. A row that turns out
  to have been *finished* is marked out by the sheet, which outranks anything said here.
- **It is dated to the meal's own day once that day has passed** (`openedAtForCook`), unlike every
  other pantry assertion, which stamps now. The others are statements about the present ("I'm out
  of it"); this one is about when something happened, and a Tuesday dinner ticked off on Thursday
  would otherwise hand the jar two days of shelf life it hasn't got.
- **Single meals only.** `bulkSetCooked` is excluded for the same reason it raises no offer:
  marking last week's five dinners cooked on a Sunday is bookkeeping, and the openings would all be
  dated to the Sunday.
- **Un-cooking doesn't reseal anything**, and neither store can tell an undo from "I haven't cooked
  this after all". The same cooking's other write — what the sheet marked out — isn't retracted
  either. One tap on the item's sheet is the way back.

**`runningLowAt` is the state the "Got it" / "Out of it" pair was missing** — the interesting point
on that scale is in the middle, and it's the one the app had no way to hear about.

- **It couldn't live on `onHandUntil`.** That column is a timestamp with two sentinel readings
  already, and a third would be a third thing for `onHandAssertion` to get wrong.
- **Running low still means you have it**, so `probablyHaveReason` answers for it and a week plan
  still counts it. Some left is exactly what distinguishes it from "Out of it", which still
  outranks it.
- **It lapses, but by being read as lapsed, not by being cleared.** `isRunningLow`
  (`grocerySuggest.ts`) stops counting the stamp after up to two weeks, sooner for an item whose own
  purchase window is shorter. Nearly out is the state closest to being out, so it resolves before a
  whole purchase cycle does, never after. It used to hold until a purchase refuted it, which fails
  for anything bought off the books and, because a low row counts as on hand, hid that item from a
  week plan's shortfalls. A lapsed mark is no longer an answer, so `pantryCheckLapse` asks about it
  (from the mark's own date, with no purchase-history gate), and marking again renews it
  (`runningLowRow`). The supply sweep reads the raw stamp on purpose: a row it flagged and the person
  took off the list by hand must stay off while the supply is still low.
- **It is the one pantry assertion that touches `onList`**, and the exception that proves
  `addToPantry`'s rule: saying you *have* something is not a plan to buy it, and saying you're
  nearly out is nothing but one, **unless "Running low adds to the list" is off** (Settings, Groceries
  & meals; `runningLowAddsToList`, default on). That switch governs a mark made by hand, in the item
  sheet and the add field's offer (the review deck always adds, see below); a supply running low passes `addToList: true`,
  since that is a request to reorder. The item sheet says what the pill will do before it is tapped.
  **In one direction only** — marking adds, clearing leaves the list
  alone. `onList` has several owners and nothing on the row records which of them put it there, so
  a clear that removed it would be guessing with someone else's data. The add is undoable the
  moment it happens, which is the honest answer for a mis-tap.

All three are cleared by a purchase, alongside the `onHandUntil` that already was: the bag you
froze, the jar you opened and the tub you were nearly out of are all the old one.

**A receipt or a barcode read into the Pantry clears them too** (`addManyToPantry`'s `acquired`,
passed by `KitchenScreen`'s two scan paths and nothing else). It isn't a trip, so it still writes
no purchase count and no use-by day for a row that had none, but it is a new packet, and before this it carried
the old one's "in the freezer", "opened" and "running low" straight onto it. Five details:

- **A running-low row comes off the list it was added to.** `setRunningLow` adds to the active
  list (an away list included), stamping the entry's `addedAt` with the same instant as
  `runningLowAt`; an acquired row leaves the home list and any entry carrying that stamp, since the
  thing it was on there to buy has just been bought. An entry on another list with any other
  `addedAt` was put there by hand and stays. The one-direction rule above is about
  un-marking, which says nothing about a purchase.
- **`expiresAt` restarts with the packet.** A frozen day was suspended and an
  opened jar's was set by the opening, so clearing the state and keeping the day would wake a stale
  date on the new packet (a month-old chicken day, overdue on arrival). A plain row's day is the old
  packet's too, so every row that had one gets a fresh day by the rule a finished trip uses
  (`expiresAtForPurchase`), or none when that has nothing to say. A row with no day still gets none.
- **The use-up task is dropped, not reconciled, when no live day is left.** The reason reverses on
  the next trip by itself, and a reconcile's delete would write the item's permanent "never".
  Both sheets' freezer toggles are applied after the clear, so they land on the new packet.
  A plain "Got it" (the typed field, the item sheet's pill) is not a new packet and clears nothing.
- **A receipt read into the Pantry asks about the freezer too** (#2925). The receipt sheet used to
  leave `ReceiptAddDraft.frozen` unset on the reading that a receipt has no shelf to ask about, but
  a big shop is exactly when half of it goes straight in the freezer, and without the toggle each
  row had to be found and dragged afterwards. So its rows carry the barcode sheet's snowflake in
  the Pantry context, turning it on checks the row, and `handleReceiptApply` hands the result to
  `addManyToPantry` as `frozenNames` the way `handleScanApply` does. It stays out of the shopping
  context: that path ends in the finish sheet, which asks for itself (below).
- **So does finishing a trip** (#2925), which is where the other big shop ends. Every row under
  "What did they cost?" carries the same snowflake at its trailing edge, and the sheet hands its
  answer to `finishShopping` as `frozenIds`, which already existed for the barcode sheet's toggle
  and lands after the purchase's own `frozenAt` clear. Three details:
  - **It rides the price rows rather than being a section of its own.** Those rows already are
    the list of what came home, one per item; a second copy of the list would double the longest
    part of the sheet. Every row it sits on is already being bought, so turning it on has nothing
    else to include, unlike the receipt's toggle, which checks its row.
  - **The barcode sheet's flags seed it rather than being added to it.** `GroceryScreen` still
    holds `scanFrozenIds` until the trip ends, but it now opens the finish sheet with those rows
    lit, and what the sheet hands back is what is written. Unioned instead, a scanned row would
    have shown an unlit snowflake and gone in the freezer anyway, with no way to take it back.
  - **It is offered only where finishing records the purchase.** An away trip records nothing and
    already hides the price rows it sits on. Simplified mode hides it with "Pantry and freezer
    tracking", unless a scan this trip already flagged a row, the mode's usual "a feature in use
    stays on show".

### Nothing leaves the pantry, so the one exit worth noticing is offered as a task

Because membership is `probablyHaveReason` recomputed on every read, nothing is ever *removed* from
the pantry — an item leaves by that function starting to return null. Four things cause that and
three of them are the user speaking: "Out of it", a thaw emptying the freezer, a lapsed "Got it".
The fourth is the purchase reading's own window running out, which writes nothing, changes no row,
and is the one state change in the whole kitchen a person cannot see happen.

`src/utils/pantryCheckTasks.ts` offers to ask about exactly that, as the sixth generated task
("Check if you still have X" — see `docs/arch/generated-tasks.md` for the mechanism and the rules).
Three things about it belong here rather than there:

- **`pantryGuessLapsedDays` lives in `grocerySuggest.ts`, beside the reading it shadows.** The
  window arithmetic has one owner; a second copy in the generator would be free to disagree with
  the very function it is meant to be watching, which is the bug `onHandWindowDays` was written to
  end.
- **It is gated harder than the reading is.** `probablyHaveReason` is happy to guess from a flat
  fortnight below `MIN_PURCHASES_FOR_CADENCE`; asking the user about a guess is a different bar, so
  the check refuses anything with fewer than three purchases behind it.
- **Answering it is the existing pair of pills, not the task.** The row's link button opens
  `PantryCheckSheet`, a small card asking "Do you still have X?" whose two buttons call
  `answerPantryReview` (`have` / `out`), so each writes what its pill on `GroceryItemSheet` writes.
  A third, "Out of it, add to list", is `out` plus `addExistingMany(…, { listId: null })`: the home
  list, since a task row isn't the grocery screen and the open list may be an away trip's.
  The row still carries `kitchenLinkUrl` (which `KitchenScreen` resolves to that sheet by id when the
  item isn't in the list, and a checked item never is, by definition); the card just intercepts the
  tap in `TaskItem.handleOpenLink`. Either answer makes the item stop wanting a check, and the card
  runs `checkPantryCheckTasks` so the task clears at once instead of at the next sweep. Ticking the
  task off means "I've dealt with this" and writes nothing to the row — inferring "yes I still have
  it" from a tick is the guess a container's ✕ already refuses to make.

### The review deck — the same question asked in bulk (`pantryReview.ts`)

The check above is a *drip*: three rows at most, gated hard, arriving on Today unasked. It is the
right shape for one or two doubtful items and the wrong shape for eleven, which is a screenful of
near-identical questions about the cupboard. `src/utils/pantryReview.ts` is the other way round —
the user opens it on purpose, standing in front of the cupboard, and is asked about everything at
once, one card at a time. Swipe right for "still have it", left for "out of it", up for "running
low", down for "restocked".

**It is a correction pass, not the inventory this doc rules out.** The note above on `KitchenScreen`
still stands word for word: don't grow quantities, per-row expiry editing or a check-in gesture onto
those rows, and a swipe action on a pantry row stays out. What makes this a different animal is that
it is opened deliberately, it ends, and it writes nothing the two pantry pills could not already
write. "Computed first, corrected second" is the rule; this is the second half, done in one sitting.

- **The deck ends, and that is the whole design.** `MAX_PANTRY_REVIEW_CARDS` (20) bounds a session
  and `PANTRY_CHECK_GRACE_DAYS` bounds what qualifies at all — **imported from `pantryCheckTasks.ts`
  rather than copied**, so the drip and the deck cannot disagree about which items are in doubt, the
  same one-owner discipline `pantryGuessLapsedDays` has. Without the second, the qualifying set on
  the day this ships is most of the catalog, back to the first trip ever recorded. What the cap
  leaves out is named in the finished state rather than swallowed: a pass that quietly covered a
  fifth of the cupboard and said "all done" is lying about what it did.
- **It is ordered by doubt, and that ordering is what the feature is.** Three tiers, worst first:
  `lapsed` (the purchase window has run out, so the app has stopped having an opinion and nothing was
  written when it did), `guessed` (on hand, but only because a purchase says so), `asserted` (the
  user has already said something). A deck that opened on the things the app is surest about would
  spend its first ten swipes confirming what it already believed, which is the treadmill in a nicer
  coat.
- **A right swipe is not a no-op**, which is why `guessed` rows are in the deck rather than filtered
  out: confirming converts a guess with a shelf life into an explicit assertion, and renews the
  window. **A `guessed` row is carded only once `PANTRY_GUESS_DOUBT_FRACTION` (half) of its purchase
  window has gone**, since a purchase from this morning is the strongest evidence the app ever has.
  **A `lapsed` row is not in `pantryEntries` at all** — `probablyHaveReason` has already
  stopped answering for it — so the deck is built from the catalog directly rather than from that
  list, and it is the one population the pantry has no other way to show.
- **Three exclusions, each of which would otherwise be a card with no honest answer.** A staple
  ("always have it" is a standing fact, and the left swipe contradicts it — the line
  `correctableHaveReason` already draws); a row already marked "Out of it" (answered); and a row only
  a *box* vouches for, because the three answers write the item's columns and an item on hand solely
  because one packet is frozen is a claim about that packet. Saying "out of it" at item level there
  would overwrite a box-level fact set deliberately, which is exactly the cascade the per-box actions
  refuse to make.
- **Each answer writes exactly what its own pill writes, and nothing more** (`answerPantryReview`).
  No cascade between the three: a right swipe does not clear a `runningLowAt`, because running low
  still means you have it, and an "Out of it" does not either, because the precedence already shadows
  it and a purchase clears both. Inventing a cascade here would put a second, quieter copy of that
  ladder in the store.
- **An answer stands for a week** (`PANTRY_REVIEW_QUIET_DAYS`, stamped on
  `GroceryItem.pantryReviewedAt`), and that is a *fourth* exclusion rather than a nicety. None of
  the three answers takes the row out of the qualifying set on its own: "Still have it" renews
  `onHandUntil` and "Running low" sets `runningLowAt`, and both of those make the row `asserted`,
  which is a tier the deck cards on purpose. Only "Out of it" leaves, and only by the sentinel. So
  a pass reopened after it finished dealt back the same twenty cards, with the answers the user had
  just given as the reason they qualified. The stamp is written by every answer including the two
  that change nothing else (a row already running low, a row already out of it), because those are
  exactly the ones that had nothing to show for the swipe. Undo restores it with the rest of the
  row snapshot, so a mis-swipe doesn't silence a row for a week.
- **`runningLowAt` is why there are three answers and not two.** It is the middle of the scale the
  "Got it"/"Out of it" pair was missing, and it is the one answer with an outlet — it puts the row on
  the shopping list. That is what gives a review pass something to show for itself rather than being
  pure bookkeeping.
- **"Out of it" and "Running low" both add to the home list, and the way out is a line shown after the
  swipe, never a switch or a setting** (`pantryAnswerAddsToList`). They pass `addToList: true` and ignore
  `runningLowAddsToList`. Flagging something as nearly gone is nearly always a request to buy it, so the
  default is the add. The line under the card (`ListNotice`, in the spot "Edit item" holds) says what happened
  ("Basmati rice added to the list") with a "Take off" button for the exception: it reverts the row and
  answers again with `addToList: false`, so the answer stays and the row leaves the list. It lasts six seconds
  or until the next answer, Skip or Undo, and says "already on the list" with no button when nothing was added.
  Two earlier shapes failed: a pass-wide toggle had to be set before every card that needed it, and a separate
  "Low, add to list" pill was an opt-in made before the swipe that was easy to overlook, with the wrong default
  for the usual case. The finished list's chips add the same way (Undo there drops the row).
- **"Restocked" is the one answer about a different packet.** Everything else asks about the packet the
  card was already holding; this says it has been replaced. So it is "still have it" over the row
  `acquiredRow` leaves (the same clear a receipt or scan does): frozen, opened and running low go,
  the use-by day restarts, and the window is measured on what is left. A running-low row also comes off the **home** list,
  the same scope "running low" joins it at, and the use-up task follows the row. It bumps no
  purchase count and mints no store link, for the reason `addManyToPantry`'s `acquired` doesn't.
  The Describe and scan sheets' pantry control stays three-way: a restock is said at the cupboard.
- **The left swipe raises no disposal question.** A single-row `markOutOfMany` normally asks "Used it
  up" / "Went bad", and that is a good question after one deliberate ✕. Asked eleven times in a row it
  is the "recall five kitchens" a batch already declines (see `CookRecapSheet` and `bulkSetCooked`),
  and a modal per card would stop the pass dead. The bit is still written, so the pantry is correct
  and only the extra record is missed — which is the trade this doc already makes when it says an
  ignored question leaves nothing wrong.
- **Undo is a button in the deck, not shake-to-undo**, and `answerPantryReview` registers no
  `lastAction` at all. A session is a run of small answers; a queue holding eleven of them would let
  a shake take back one eleventh of a pass the user has already closed. `revertPantryAnswer` takes a
  whole row snapshot rather than an answer to invert, because the three answers are not each other's
  opposites — undoing "Running low" means restoring the `onList`/`sortOrder`/`lastAddedAt` it may
  have changed, which only the row as it stood can say.
- **The sheet is `fullScreen` and that is load-bearing, not cosmetic.** The cards run on a
  `PanResponder`, and a `presentationStyle="pageSheet"` modal's own pull-down pan cancels exactly
  those touches — see the drag-and-drop note in `CLAUDE.md` (#1182). The symptom is a card that
  follows the finger and then snaps back. `EditorSheet` and `CategoryOrderSheet` are `fullScreen` for
  the identical reason.
- **The card claims the touch on touch-down, in both phases.** `fullScreen` is only half of what a
  swipe here needs; the deck shipped claiming on the *bubble* phase after
  `interaction.tapMoveThreshold` of movement, alone among the app's pan surfaces, and the card did
  not move at all. Every one that works — the sheet drags, `Fab`, `ReorderableList`,
  `SortableList` — claims on start or in the capture phase. The early claim costs nothing here
  because the card has no tap of its own: the three answers and Undo are buttons below it, and a
  touch that doesn't travel far enough is released as no answer and springs back.
- **The deck is seeded once per open, never derived from the store.** Every answer writes to `items`,
  so a deck recomputed on each render would reorder and resize itself under the finger — the card you
  were about to swipe becoming a different card. Same call `CategoryOrderSheet` makes about its own
  local order.
- **Three gestures, and three buttons that do the same three things.** A swipe-only surface is
  unreachable for anyone not swiping and invisible to anyone who hasn't been told, so the buttons are
  the real control and the gesture is the accelerator. They are also the only place an
  `accessibilityLabel` can live, which a bare pan gesture has nowhere to put.

### How a thing left the pantry (`itemDisposal.ts`)

The fridge has recorded this since leftovers shipped: closing a container out is "Finished it" /
"Threw it out" (`LeftoverOutcome`), read back by `fridgeHistoryFacts`. Marking a catalog row
out of it was one bit, so the same fact about a bag of spinach was thrown away. The asymmetry was
at its most visible in `UseUpResolveSheet`, where completing "Use up spinach" and completing "Use
up leftover chili" open two sheets through one mechanism and only one of them asked what happened.
`GroceryItem.usedUpCount` / `spoiledCount` / `lastSpoiledAt` close it.

- **It is deliberately not a shelf-life estimator, and that's the first thing to not re-open.** The
  obvious reason to want this is to learn how long things really keep, and it's the one thing these
  answers can't support. Both are given when the user *notices* rather than when the food turned:
  the bag found in the drawer on Sunday is recorded at twelve days when it went at five, and a
  "used it up" carries a consumption rate rather than a shelf life. The lag is routinely larger
  than the numbers being estimated (`SHELF_LIFE_LEXICON` runs 2 to 7 days for everything that
  matters), and it biases both readings *later* — which is the direction that gets a use-up task
  arriving after the food is already slime. `groceryShelfLife.ts` keeps its numbers at the cautious
  end on purpose, and a learner fed only late observations would walk them the other way. There is
  also nothing to fit against: the catalog keeps `purchaseCount`, `lastPurchasedAt` and an average
  gap between purchases (`purchaseIntervalDays`), not a per-purchase log.
- **So the payoff is a hand-off, not an adjustment.** `shelfLifeDays` stays the correction, made by
  a person holding the thing; the counts say when it's worth making one. Twice
  (`REPEAT_WASTE_THRESHOLD`) turns the offer into "change how long the app thinks it keeps", which
  opens the sheet on the Use by field. One waste is an accident the app has nothing to add to.
- **The ✕ still writes one bit and the question comes after it.** `markOutOfMany` marks the row out
  on the tap, so the pantry is already correct and the answer is pure extra — which is what lets
  the cheapest correction in the app stay one tap, the trade this doc makes above when it gives a
  catalog row a ✕ and a container a sheet. An ignored question leaves nothing wrong.
- **A caller that already knows passes the outcome and nothing is asked.** `CookRecapSheet`
  passes `'usedUp'`, because the cooking *is* the answer. It's also the one caller reporting
  several rows at once, and a per-row question about a batch is the "recall five kitchens" the
  recap already declines for `bulkSetCooked` — so the offer is raised only when exactly one row
  actually changed.
- **The offer is session-only, like `cookRecap`.** It's about a tap just made, so there's nothing
  for it to mean on the next launch and nothing to persist a dismissal for. A question about a bag
  of spinach thrown out last Tuesday is not one anybody can answer.
- **Only the spoiled side is ever named, and it's always dated.** "Used it up 5 of 5 times" is not
  evidence about anything, and a line congratulating the user on eating their food is the
  editorialising `describeOutcome` refuses when it picks "Thrown out" over "Wasted". Nothing decays
  the counts, so `describeDisposalHistory` renders the age alongside them for `lastPricedAt`'s
  reason: a bare "went bad 3 times" about a habit fixed a year ago is the UI lying.

### Cooking what's about to go off (`useUpRecipes.ts`)

The kitchen knows what's dying and a recipe knows what it's made of, and nothing joined the two. A
"Use up spinach" task tells you the spinach is going, which you can see, and stops exactly where the
useful part starts.

- **The join is `nameKey` and nothing else.** `RecipeIngredient.nameKey` is already "THE bridge to
  the catalog" and `KitchenEntry.matchKey` is a catalog row's own key, so the match is exact — bar
  the singular/plural of that key, which the catalog resolves to one row everywhere (see "Singular
  and plural are one row" above) and so is not a second opinion here. No fuzzy matching beyond
  that: a wrong suggestion costs more than a missing one, and the app already refuses this class of
  guess for a shelf life (`shelfLifeDaysFor`) for the same reason.
- **A recipe's blank takes what it could be filled with** (`RecipeBlank`; `blankFits` in
  `blankPicker.ts`, the same rule the picker offers by). That is not the fuzzy matching refused
  above: a blank names a kind of food on purpose, and an item's kind is the person's filing or a
  guess they can correct. It takes no more than the blank's own limit, most urgent first, so "a
  grain, pick one" uses up one grain however many are going off, while "any vegetables" can clear
  the whole drawer and ranks accordingly.
- **Groceries only.** A leftover's `matchKey` comes from its own free-typed title rather than from
  the catalog, so it would match only by accident — and you reheat last night's chilli, you don't
  cook with it. Planning a container onto a night is `LeftoversCard`'s job.
- **Ranked by how much dying food a recipe clears**, then by how urgent the worst of it is, then by
  name. One dinner that saves the spinach *and* the mushrooms beats two that save one each, which
  is the whole reason to rank rather than list.
- **Deliberately not ranked by how much of the recipe you already have.** That reads as the better
  question and can't be answered honestly: `probablyHaveReason` returning null is ignorance rather
  than absence, so "you have 6 of 8 ingredients" would be a confident number built on a set that
  was never meant to carry one.
- **It reads; it writes nothing.** No task spawned, no meal planned. A generator that writes
  unattended has to earn it with a setting and a per-row opt-out, and a suggestion the user
  taps is not in that category.
- On `KitchenScreen` it's the list's `ListHeaderComponent` rather than fixed above it, so it scrolls
  away with the content it's about, and it's hidden while the find-or-add field has text — that
  field filters the list, and a block ignoring the query would be the one part of the screen not
  answering it. Capped at two.

### The restock list after a meal never starts checked (`restockRows`)

The "Meal eaten" sheet (`CookRecapSheet`) offers the recipe's known catalog items with no record of
you having them. That is absence of a record, not evidence you ran out: someone who doesn't log
purchases gets most of the recipe back, so pre-checked rows turned one tap on "Add to list" into
buying the whole dish again. Rows start unchecked, like the pantry section above them, and nothing
is added until you check some and tap "Add to list". `RecipeToListSheet` still starts every needed
line checked, because there you asked for the shop by name.

## Grocery either/or — two rows you pick between at the shelf

Typing "apples or pears" into the add field offers to put **both on the list under
one `GroceryItem.choiceGroup`**, and ticking either one at the shop takes the others
off (`resolveChoice`). It used to add both plain, on the grounds that a shopping row
has no dish decision to defer — but the loser then sat there looking outstanding, and
`finishShopping` only clears what's checked, so it stayed on the list for ever.

- **The group is an opaque id, where a recipe's is a label.** A recipe renders the
  label as a heading over its options; a grocery list renders no heading at all — each
  row just names its siblings — so a label would be a second thing to keep in step
  with nothing to show for it, and two lines typed alike would silently merge.
- **It resolves on the list, where a recipe's pick doesn't.** `MealPlanEntry.recipeChoices`
  is somewhere to put "mash on Tuesday" without editing the dish; a shopping list has
  nowhere to put "I chose apples". So the tick *is* the choice, and it's a real undo —
  `resolveChoice` snapshots every row first and puts them back exactly, taking the winner's tick
  off with them. The losers park off-list; they used to be *deleted* when never bought, which made
  picking one option a destructive act on the others.
- **Only rows still on the list are live options.** An off-list catalog row that once
  shared a group is history, not something to take away; and since `alternativeCaptions`
  drops a group that's down to one, a resolved pair stops captioning itself with no extra
  bookkeeping. That shared helper (`recipeComponents.ts`) is the same one the recipe
  screen's either/or ingredients use — same rule, and writing it twice is how they'd drift.
- **`setCheckedMany` deliberately doesn't resolve.** A bulk tick is a sweep over rows the
  user selected by hand; deleting rows they *didn't* select out from under it is not what
  that gesture says.
- **Unlinking lives in the item sheet, not on the row** ("Not an either/or", `clearChoice`,
  which takes the label off every member — one remaining option is not a choice). It's a
  correction, not a shopping decision: at the shelf you resolve a choice by ticking one.

## Substitutes (`ItemSubLink`) — one item standing in for another

**The vocabulary rule, so it can't drift: products *of* an item, varieties *of* a name,
either/or on the list, alternatives on the recipe, substitutes on the item — and a substitute
marked "always use this instead" is a standing swap.** Six adjacent terms for six genuinely
different things; settled here rather than left to be re-argued per PR.

First, is it even the same thing you're buying? A different box of it is a **product** (above) —
Arnold's white instead of Arnold's wheat is not a substitution, it's the other one under the same
item. A different *item* that is still the thing a recipe named, more precisely — white onion for
a line saying "onion" — is a **variety** (below), the one vertical relation here. Everything
below the varieties section is about reaching for a genuinely *different thing*.

The one-line test for which of those you're looking at: **does the answer depend on the dish?**
If yes it's a `choiceGroup` — both options intended, equals, decided per cooking in
`MealPlanEntry.recipeChoices`, scoped to that recipe. If no it's a substitute — one
intended and one tolerated, ranked rather than equal, consulted when the first isn't
available, and it applies to every recipe naming the item. Item-level is the whole
reason this is a system rather than a field: "I use margarine for butter" is one fact
that reaches all twelve recipes calling for butter, and `RecipeIngredient.nameKey`
already bridges every ingredient line to the catalog, so it gets there with no new
plumbing through the recipes JSON blob.

- **`grocery_item_subs` is shaped like `grocery_item_shops`** — a fact about a pair of
  rows, one row per pair, bounded by how many swaps you actually name. Both cascades in
  `dbDeleteGroceryItem` are hand-written and cover **both directions**, since FKs are
  off and the deleted row can be either half of a pair; the reads shrug a dangling link
  off anyway (`substitutesFor`), like every other cross-row pointer here.
- **Directional, and symmetry is two rows.** "Milk instead of buttermilk" is not
  "buttermilk instead of milk". A `symmetric` flag would make every reader stop and work
  out which way the row it's holding is facing — the same reason two ingredient rows beat
  one line reading "serrano or jalapeño". `linkItemSub`'s `bothWays` writes the pair, so
  the common symmetric case is one tap and the asymmetric one stays expressible;
  `Substitute.isMutual` reports it rather than storing it.
- **Nothing infers a link, and there is no built-in substitution lexicon.** Same
  discipline as `productStrict` and as the deleted `likelyItemIds` bucket
  (`shoppingTrip.ts`): the user says so, or it isn't recorded. That verdict stands.
- **A substitute is surfaced only where there's a reason to believe it would help** —
  the user asked, the store was marked as not stocking the original, or the original is
  marked "out of it" *and* the substitute is on hand. Never as a general caption, and in
  particular **`probablyHaveReason` returning null is ignorance, not absence**: it's the
  default state of nearly every item, so reading it as "you haven't got this" would
  caption the whole app on nothing. Consequently the recipe ingredient row is silent by
  default — no standing "or margarine" — and you go and ask instead. **The one exception is
  a standing swap**, which the user ticked on this exact pair — see below.
- **The first read is a caption, never a category.** `classifyPlanned` sets
  `ClassifiedIngredient.reason` to `describeSubstitutesOnHand`'s "you have margarine" on a
  **`needToBuy`** row whose linked substitute `probablyHaveReason` answers for — and leaves
  the row exactly where it was. Moving it to `probablyHave` is the tempting version and the
  broken one: those rows arrive **pre-unticked** in both add-to-list sheets, so folding a
  substitute in is how you come home without butter because the app decided margarine
  counted. `reason` has several producers (a linked substitute, a variety-family member on hand
  via `describeFamilyOnHand`), told apart by the row's own category; the wording
  lives in one helper because the shelf (#1567) and the recipe row (#1573) want the same
  sentence.
- **Authoring is the ask, not the field.** Links are hand-authored, and nobody
  hand-authors data for a caption they've never seen, so `SubstituteSheet` is the funnel
  and `GroceryItemSheet`'s field is where you *review* what you already answered.
  Deliberately **not** `RecipeIngredientSheet`, which owns `choiceGroup` — putting
  substitutes there is how the two merge into one confused control.
- **Suggestions are asked for, never fetched on open.** They were, on the
  grounds that opening the sheet was itself the ask — true while the only door
  was the field's "Add substitute". The swap glyph landing here ended it: half
  the opens are now someone reaching for an answer they recorded months ago, and
  each was spending a request on a proposal nobody asked for. "Suggest
  alternatives" is the ask now, in both doors. The key and the feature switch
  still gate the button's existence, so "no key, no traffic" reads the same.
- **The grocery row's swap glyph opens that sheet directly**, and its "already recorded"
  section is why: the alternative is the whole item editor scrolled to one collapsed field,
  in answer to a one-line question asked from a list you're standing in a shop holding. The sheet already knew the item's
  existing links (it filters them out of the picker), so showing them is the whole
  difference between the funnel and an answer.
- **"Use instead" is the one action on those rows, and it's opt-in per host.** It applies
  `swapForSubstitute` to the list row — which until then was reachable only by tapping the
  "Not here, try Margarine" caption, so it needed an active trip at a shop marked as
  not stocking the item, and was simply unavailable to someone who just found the shelf
  empty. It renders only where the host passed `onSwap` (`GroceryScreen`), because the
  same sheet opens from the item sheet and both recipe sheets over items that aren't on a
  list at all. Tapping the row *body* reviews the link instead: two readings of "tap a
  substitute", so two targets, and the item sheet's field — where only one reading is
  possible — keeps its whole-row tap.
- **The expanded field is rows, not a `PillGroup`**, unlike Aisle/Stores/Pantry beside
  it. A pill can only express membership, and a substitute also carries a note and a
  direction — with pills you'd tap each lit one to find out whether it says anything at
  all. A grid was mocked alongside and dropped. The collapsed summary names up to two and
  then falls back to a count (`describeSubstitutes`), because `disclosureValue` renders
  `numberOfLines={1}` and a third name truncates mid-word at 390pt.
- **Scoping is the free-text `note`, not a per-recipe override.** Margarine for butter is
  fine in a pan and wrong in laminated pastry; an override rebuilds `choiceGroup` badly,
  and since nothing auto-applies a substitute, a wrong one is a caption you ignore rather
  than a purchase you regret.
- **One-to-many is permanently out.** "Buttermilk → milk + lemon juice" is two items both
  required, which is a recipe rather than a swap — stated in the sheet's own footer, since
  that's where someone wonders about it.
- **A link may carry a user-typed ratio** (`ItemSubLink.ratioFrom`/`ratioTo`, "1 clove" →
  "1/4 tsp") — a real amount conversion, not the built-in substitution table that stays
  banned. **Both null or both set**; one alone isn't a ratio, and a ratio-less link (the
  common case) shows no ratio anywhere rather than inventing a "1:1" stand-in.
  `itemSubs.substituteQuantity()` applies it — and it composes `recipeScale.scaleQuantity`
  as the arithmetic engine rather than reimplementing exact-rational math: a ratio is
  nothing but a scale factor (how many multiples of `ratioFrom` the line names), so handing
  that factor to `scaleQuantity(ratioTo, factor)` gets unit inflection and the container
  refusals for free. The one seam is `scaleQuantity`'s own factor-of-1 shortcut, which
  reports a no-op — right for its callers, wrong here, since a line naming exactly one
  `ratioFrom` is a real conversion (`ratioTo` verbatim), not "nothing to do"; `substituteQuantity`
  special-cases it. **The line's unit must be the ratio's unit, or the line refuses untouched** —
  a ratio written per clove must not silently apply to a whole bulb, and that refusal is the
  one this feature would be untrustworthy without. **Being the same unit is not the same test as
  being the same word**, though, which is what it originally checked (`unitKey` on the whole tail,
  so only an inflection collapsed): a ratio written per tsp sat out every line a recipe wrote in
  tbsp, and the hint saying so read as "these units aren't comparable" when the truth was "you
  didn't type the same word". A tablespoon *is* three teaspoons, so `unitFactor` (`unitConvert.ts`)
  now converts a line written in a sibling unit into the ratio's own before the multiply.
  **Same dimension and same system only**, which is the whole of the argument: those are the pairs
  whose true ratio is a whole number, so nothing is rounded and the result stays safe to write back
  (`swapForSubstitute` saves it onto the grocery row). Crossing to metric is the case that must
  round — 1 tsp is 4.929 ml — and a rounded amount is display-only and marked `≈` everywhere else
  in this app, with nowhere to put an `≈` on a saved number, so it still refuses. The clove/bulb
  refusal is untouched by any of this for free: a count word is on nobody's conversion table.
  The second chance is gated on both sides being a bare `amount unit`, which is what carries the
  whole-tail rule through it: "3 cloves, minced" and "14 oz can" both trail prose, so a tin's size
  is never read as a weight to convert. **On `bothWays`, the reverse row's ratio
  is the forward one swapped**, not copied: the reverse row describes the *other* item's own
  unit on its own left, or a both-ways garlic↔garlic-powder link would claim a clove
  converts to a further clove.
- **A substitute-covered ingredient counts toward "what can I make", as its own clause,
  never folded into the direct-match number** (`recipeUtils.LikelyInPantryCount.viaSubstitute`,
  `PantryCoverage.viaSubstitute`, #1568). "6 likely in pantry" and "1 with a substitute" on lines of their own, never
  silently "7 likely in pantry" — the same discipline `describeShops` uses for a trailing
  clause it can't sum into the number in front of it, and what keeps a user-authored (hence
  real) link from reading like a guess anyway once it's inside a coverage number nobody can
  take apart. **`countLikelyInPantry` reuses `classifyPlanned`'s own `reason` field** (#1566)
  rather than re-deriving "is a linked substitute on hand" — a `needToBuy` row with a
  non-null `reason` already *is* that answer. (A variety-family `reason` now lands
  there too; whether it should is #2994.) `scoreRecipeAgainstCatalog`'s `coverage`
  fraction is untouched by any of this: a substitute link can only ever exist between two
  rows that are already catalog items (`linkItemSub` requires both), so an ingredient with
  no catalog row at all — the case `coverage`'s existence check is blind to — can never carry
  one either; there's nothing there to credit that isn't already counted. What a substitute
  *can* still fix is `avgRecency`: a catalog row that's stale or never bought contributes a
  neutral 0.5 wash on its own, and a linked substitute genuinely on hand lifts that (capped
  below a fresh direct purchase, so **the fully-stocked recipe still wins**) rather than
  leaving a coverable line reading as no better than an unstocked one.
- **Checking an item off moves no pantry count, and the recipe box relies on it** (#2922). The
  box counts every recipe in one pass (`countLikelyInPantryByRecipe`, which builds the
  catalog-wide lookups once rather than once per recipe) and keeps those counts through any
  catalog change `samePantryCatalog` calls a check-off, rather than recounting a few hundred
  recipes on every tick in the trolley. That holds because a listed row is `alreadyOnList` or
  `inCart` either way and neither is counted. **A change that lets `checked` matter to a count**
  (counting `inCart` as on hand, say) has to change `samePantryCatalog` in the same edit, or the
  box shows the count from before the check until something else changes; its last test pins
  the premise and fails first.

## Standing swaps (`ItemSubLink.standing`) — "always use oat milk for milk"

Someone who never buys dairy milk wants every recipe calling for milk to read, and shop, as
oat milk, without editing twelve recipes. Structurally that is a substitute with auto-apply
on, so it is **one bit on the link and not its own system** — `src/utils/standingSwaps.ts` is
the resolution, `SubstituteSheet`'s "Always use this instead" is the write, and there is no
new table and no settings key.

It is the deliberate exception to the rule above — a substitute informs, it never buys — and
the exception is earned by the mandate: the user named both items and ticked "always", which
is a stronger statement than anything `probablyHaveReason` acts on. Four things keep it
narrow, and none is optional.

- **Read time, on the way out of `flattenRecipeIngredients`** — the same shape
  `ChoiceResolution` uses, and the reason the rule is resolved there rather than at each of
  the eight shopping reads: that gate is already the one they all go through. **Nothing
  persists a swapped name.** The recipe row is untouched, every authoring surface (the
  ingredient sheet, the reorder list, `shareText`) reads the recipe's own words because it
  never passes a swap map, and unticking the bit restores every recipe at once.
- **Recipe view *and* shopping read**, which is the useful answer and the loud one: a cook
  reading the dish needs to know which line they'll be cooking with, and the list has to say
  oat milk or the feature does nothing.
- **Always marked, never silently.** A swapped line renders the substitute's name with
  `describeStandingSwap`'s "instead of milk" directly under it, in the accent tint a scaled
  or converted quantity pill already takes — the `≈` convention, applied to a name instead of
  a number. A ratio'd swap tints the pill too, for the same reason.
- **The recipe stays findable by its own words.** `rankRecipes` passes no swaps (with
  `allOptions`, as it already did), so searching "milk" still finds the dish: a swap changes
  what you buy, not what the recipe says. `recipesUsingIngredient` is raw for the same
  reason.

Three rules the resolver enforces, all pinned by `standingSwaps.test.ts`:

- **One hop, never a chain.** Milk→oat and oat→soy are two rules, each applied to its own
  line; a milk line does not become soy. Chaining means the swap you get depends on a rule
  written about something else.
- **A pair marked standing both ways is dropped entirely.** `linkItemSub` clears the reverse
  bit (and any other standing rule on the same item — one item has one answer), so that state
  is only reachable through a restore; neither direction is a rule anyone meant.
- **A ratio that can't be applied refuses the whole swap.** `substituteQuantity` already
  refuses to convert "1 bulb" through a per-clove ratio; renaming the line anyway would leave
  "1 bulb garlic powder", which is worse than not swapping. The line stays exactly as written.
  A ratio-less link — the common case, and the dietary one — carries the quantity across
  verbatim, which is not an assumed 1:1 but the user having declined to qualify the amount.

- **The wrong-in-one-dish case is `RecipeIngredient.noSwap`, per line** ("this pastry needs
  real butter"). On the recipe, because it's a fact about the dish rather than about one
  cooking, and **deliberately not a `choiceGroup`**: there are no options to pick between, so
  filing it there would mean a group of one — the dead-end state `RecipeIngredientSheet`'s
  Alternatives field exists to make unreachable. Its control appears only when a standing rule
  actually reaches the line (or the line has already opted out), because a toggle explaining a
  rule you haven't written changes nothing.
- **The bit lives on the link; Settings reviews the set.** That's both halves of the question,
  not two homes: `StandingSwapsSheet` (Kitchen → Substitutes) is a read over the
  links, and its one write turns a rule off *without* forgetting the substitute. A rule that
  rewrites what lands in the trolley has to be answerable somewhere that isn't "open every
  grocery item and check".

## Either one (`ItemSubLink.either`) — interchangeable items, picked per cooking

"I use vegan butter and butter almost interchangeably, and I don't want a cooking made with one to log the other's nutrition." That is a fact about a *pair of items*, so it lives on the item and reaches every recipe, and an answer about *which one went in* is a fact about one cooking, so it lives on the meal. Neither of the two things before it does both: a substitute only informs, a standing swap always picks the same side, and `recipeChoices`/`recipeOverrides` are keyed by a recipe line, so one answer would have to be given again for every recipe that names butter.

- **The relation is one bit on both rows of a pair** (`either`, written by `subLinkRows` when `either` is passed, always both ways with the ratio swapped on the reverse). It excludes `standing` on both items and any other pair either item was in: "always this one" and "ask me" are different answers to one question, and a three-way set has no answer to "which pair is this pick for". `SubstituteSheet`'s "Either one" toggle and `update_grocery_item`'s `addSubstitutes[].either` are the two writes.
- **The answer is `MealPlanEntry.itemPicks`** (`{ pair, use }`, keyed by `eitherPairKey`, the same whichever item a line names), carried on `ChoiceResolution.itemPicks` and always set by `entryResolution`. One pick covers every recipe in the meal, components included. It resets when the meal's recipe goes and does not carry on a copy, like the picks and overrides beside it. `FoodLogEntry.itemPicks` keeps the answer a logged dish was measured with, so a re-measure (`refresh_dish_entry`) reads the same lines.
- **Resolved where standing swaps are**, in `applyStandingSwap` on the way out of `flattenRecipeIngredients`, so shopping, cost, nutrition, cook mode and the pantry all follow a pick with no per-reader work. `standingSwapMap` carries either rules in the same map (an always rule outranks one on the same item).
- **Undecided is not a default, and that is the whole point.** A cooking in hand with no answer for a pair reads the line as the recipe wrote it and reports it undecided (`FlatIngredient.either`). `recipeNutritionLines` then returns nothing, the way it already does for an unresolved either/or, and the log prompt (`LogMealPrompt`) asks before it measures: it preselects the item used last time (`lastUsedPick`, derived from cooked meals, never stored) but nothing is answered until the tap. The pantry is never used to guess, because having both is exactly the case where a guess is wrong. A cooking that marks nothing opened for an undecided pair (`cookedConsumption`) does so for the same reason: "opened" starts a shelf-life clock.
- **A read with no cooking in hand is not undecided.** `itemPicks` absent means the recipe page, search and a share see the recipe as written and are unchanged; only a read built from a meal (`entryResolution`) or the log prompt can refuse. Two places list recipes to log without a meal and pass `UNANSWERED` so a dish naming an open pair offers no figure rather than a wrong one: the food log's recipe list and the estimate panel.
- **`noSwap` outranks it** ("this pastry needs real butter"), and a typed replacement on the meal is never rewritten, exactly as for a standing swap. A ratio that cannot be applied to an answered pair counts as undecided, not as the recipe's own item.
- **Pairs only, one hop.** One item has one either-one partner.

Where it is answered: the planned meal's sheet (`MealEntrySheet`'s "Butter or vegan butter" chips, written with `setItemPicks`), the log prompt, and `update_meal`'s `picks`. `set_meal_cooked` over MCP completes the cooking and says which pairs were never answered rather than guessing.

## Naming a new item, and auditing the names already there (`catalogAudit.ts`)

**A new row is never named in capitals.** `newItemRow` is the one factory every path mints a row
through (a scan, a receipt, a typed name, a paste, the pantry, the food log), so `readableItemName`
(`productCase.ts`) is applied there and not at each caller. `lookupGtin` already did it for scans,
which left the receipt `label`, `ensureCatalogItem` and the rest shouting. A short single word
("TUMS", "MSG") is left alone, since it is as likely an acronym as a shout.

**A scan's trailing size is cut from the name** (`TRAILING_SIZE` in `scanResolve.ts`): "-- 6 oz",
"12 fl oz", "(6 ct)". The unit list is closed on purpose, so "Vitamin B 12" keeps its number.

**`auditCatalog` reads names and writes nothing.** A brand in a name is found only from brands the
catalog already holds on a variant (plus the first word of a row's own variants' brands, which is how
"Beyond Sausage…" under "Beyond Meat" is caught); no brand list ships with the app, for the reason
`ItemProduct.brand` gives. A pair is flagged `same_words` when the words match once case, plurals,
filler (fresh, organic) and a few synonyms (mayo/mayonnaise, stock/broth, powder/ground) are set
aside, and `maybe_kind_of` when one name is the other plus words. A pair the person already linked
(`otherNames`, `varietyOfKey`) is never shown again. The MCP `catalog_audit` tool is its reader.

**Two places read it in the app.** The add field says something while a name would make a new row
(`nameHintFor`, `catalogNameHint.ts`): a brand the catalog already keeps ("Beyond Meat brats" offers
"brats" with the brand set as the Brand chip), or a name that is an existing row in other words
("ground ginger" offers "Add as another name"). It is a card inside the field's floating results block,
never in flow, and it only ever offers: "Keep this name" and "Add separately" are one tap. A name that
already finds a row (`catalogItemForKey`: exact, other name, plural) says nothing. **Tidy catalog**
(`TidyCatalogSheet`, Groceries gear menu) lists the findings with Rename, Merge and Leave it. It
writes only through `renameItem` and `mergeItems`, leaves out `maybe_kind_of` (a kind is declared in the
item sheet), and remembers "Leave it" in the synced `catalogAuditDismissed` setting, keyed by the
finding's kind and name keys (`catalogAuditDismissed.ts`) so a renamed row asks again.

## Singular and plural are one row (`groceryPlural.ts`)

`groceryNameKey` does not stem plurals and still doesn't — stemming the *identity* key merges two
shelf items forever, and its own note lists the four places a change to it would have to backfill.
So "serrano pepper" and "serrano peppers" were two rows, each with its own aisle, purchase count
and pantry state, and every recipe line naming one of something wore a "did you mean serrano
peppers?" pill whose only answer was a letter s.

The fix is a *resolve* rather than a key change: `catalogItemForKey(key, items)` takes the exact
row if there is one, else the single existing row a plural apart. Nothing stored moves, so there is
nothing to backfill.

- **It only ever matches keys that already exist.** The plural table generates candidates to look
  up, so a bad stem ("hummus" → "hummu") finds nothing and the name is minted as typed. A wrong
  guess can't invent a row; at worst it lands two names on one row a person can rename.
- **Ambiguity is refused, not ranked.** A catalog holding both "leaf" and "leave" says nothing
  about which one "leaves" meant. Same refusal `uniqueSimilarItem` and the ranked tier both make.
- **Only the last word varies**, so "green beans" never reaches "greens beans", and `-es` is only
  dropped after a sibilant, so "grapes" offers "grape" and never "grap".
- **A row reached through its plural is never renamed.** `addByName`'s "the typed name wins" rule
  is now exact-key only: `nameKey` is derived from `name` and every reader trusts that, so
  renaming Serrano peppers to "serrano pepper" would leave the row keyed for a name it no longer
  carries.
- **Every find-or-insert goes through it** — `addByName`, `addManyFromText`, `addFromPlan`,
  `addToPantry`, `ensureCatalogItem`, `itemByNameKey`. Reading `items.find(i => i.nameKey === key)`
  bare is what mints the near-duplicate, so don't.
- **Every reader that joins a recipe line to a catalog row agrees with it**, or the app would
  say a line is covered on one screen and missing on the next: `ingredientCatalogMatch` reads such
  a line as `linked` (`reason: 'plural'`, riding on `linked` exactly like `variety` below),
  `classifyPlanned` re-files the line under the catalog's own key before classifying — with no
  `swappedFrom`, since this is the same thing spelled the other way rather than a swap —
  `catalogCoverage` counts it as covered, `recipeCost` prices it, `useUpRecipes` offers the recipe
  for the dying row, and the import review's own link icon (`ExtractedIngredientRow`) reports what
  the store will actually do on save. A standing swap agrees too (#2940): `standingSwapMap` indexes
  each rule under its row's plural variants as well as its own key, so "1 egg" shops flax eggs
  when "2 eggs" does. It has to happen there rather than after `classifyPlanned`'s re-file, because
  the swap is resolved first, in `flattenRecipeIngredients`; and it claims a variant only where
  `resolvePluralKey` would resolve it to that row, so a catalog holding both "Egg" and "Eggs"
  keeps the rule on Eggs alone. Plural tolerance in
  `matchWeight` is untouched and still does its own job: that one is autocomplete, where a wrong
  guess costs a keystroke.

## Other names (`GroceryItem.otherNames`) — kombu is dashima

The same thing under another word, which is neither a variety (a *kind* of the generic) nor a
substitute (a *different* thing you'd tolerate). `otherNames` holds the names as typed (JSON in
`other_names`, absent when empty); **the keys are derived at read time** (`itemAliases.ts`), so there
is no second key column to drift. This does not break "the join is `nameKey` and nothing else": the
join still resolves one key to one row, the row just answers to more than one key.

- **Every `nameKey` join goes through `itemKeyIndex` / `catalogItemForKey`**, never a bare
  `new Map(items.map(i => [i.nameKey, i]))`. That is how recipe nutrition, cost, line weights, the
  catalog match badge (`reason: 'alias'`, on `linked`) and every find-or-insert pick it up without
  knowing aliases exist. `classifyPlanned` re-files an aliased line under the item (with `swappedFrom`
  carrying the recipe's own word), ahead of the plural pass.
- **An item's own name always wins**, and **a name two items both claim resolves to neither**, the
  `resolvePluralKey` refusal again. `cleanOtherNames` refuses both when they are typed, with the reason.
- **Nothing is renamed.** A line reached through an alias keeps its words.
- **Merging learns it**: `mergedItemRow` keeps the loser's name as another name of the survivor
  (`ITEM_MERGE_RULES.otherNames: 'names'`), so merging kombu into dashima is how the app is told.
- **Search offers the item for any of its other names.** `rankGrocerySuggestions` scores an item on
  its own name and on the names `aliasIndex` resolves to it (so a contested name or one that is some
  item's own never offers a row), at 0.9 of the same match on the item's own name. `matchedName` says
  which name matched when it was not the item's own, and the add field and the catalog link picker
  show it. The catalog sheet lists every item's other names in its meta line
  (`describeOtherNames`), and a recipe line reached through one says "Counted as <item>".
- Written by `setOtherNamesRow` (shared by `useGroceryStore.setOtherNames` and the MCP replica); the
  field is "Also called" on `GroceryItemSheet`, and `update_grocery_item`'s `alsoCalled` over MCP.

## Varieties (`GroceryItem.varietyOfKey`) — white onion is a kind of onion

Every relation above is *lateral* — a product is a box of one item, either/or and alternatives
pair equals, a substitute is a different thing you'd tolerate. None of them could say that one
catalog item *is* the thing a recipe named, more precisely, so a line saying "onion" read as a
brand-new ingredient while white onion sat in the pantry, and the shortfall generator wrote
"Shop for Tuesday" over an onion in the drawer. `varietyOfKey` is the one vertical relation:
an item declares the generic *name* it's a variety of, and `src/utils/itemVarieties.ts` is the
read side.

- **The generic is a key, not an item id.** The generic side is what recipe lines say
  (`RecipeIngredient.nameKey` is the bridge), and plenty of generics never exist as a row —
  "onion" is only ever a word recipes use. Same precedent as the aisle overrides, keyed by
  `nameKey` and outliving rows. The cost is renames: `renameItem` and `mergeItems` both re-point
  declarations aimed at a key that's changing, and both clear a declaration that would leave a
  row a variety of itself.
- **Asymmetric on purpose, and the asymmetry is the feature.** A specific item satisfies a
  generic ask; a generic never satisfies a specific one. "Onion" is answered by any declared
  variety the app has a reason to believe you have; "red onion" matches only red onion, and the
  rest of the family surfaces as the same "you have white onion" caption a substitute gets —
  informing, never buying.
- **A covered generic line *becomes* the variety's row** (`classifyPlanned`'s re-file pass),
  rather than being captioned in place: the category, the display name, and above all what a
  cook-recap answer or a restock writes to all land on a real catalog row. `swappedFrom` carries
  the recipe's own word, so the row reads "instead of onion" exactly as a standing swap does.
  Only when the line's own key answers nothing — an exact match always wins outright — and only
  for a variety that answers (`coveringVariety` runs classifyPlanned's own ladder across the
  family: on the list, then staple, then the pantry guess). A declared variety nobody has
  changes nothing, and the ask stays an honest needToBuy under the generic name, which is also
  the right thing to put in the trolley.
- **A declared generic answers either spelling** (#2941). `varietyIndex` files each declaration
  under its other spelling as well, so "White onions counts as onions" covers a line saying "1
  onion", which matters because the Variety of field can only suggest the item's own trailing
  words and a plural-named item could otherwise only ever declare a plural generic. It is the
  plural rule above, applied to keys that may have no row: two spellings pair only when each is
  the other's *only* plural among the keys in play (every row and every declared generic), never
  when both are rows the user kept apart, and when both are declared the family is the union.
  Doing it in the index rather than at each reader is what keeps `classifyPlanned`,
  `matchIngredientToCatalog` and `catalogCoverage` from disagreeing about it. `familyOnHand`
  finds the parent row spelled the other way too, and `varietyOfferFor` accepts a catalog name
  ending in the line's other spelling ("onion" turning up White onions).
- **Single hop, never a chain.** Readers ask "which items declare themselves varieties of this
  key" and stop, so a mis-filed pointer can't loop and "vegetable" can't transitively claim
  every onion. A chain just means the middle name answers for the outer one and nothing else.
- **`useUpRecipes` aliases a dying variety onto its generic key** — a recipe calling for
  "onion" counts as using up the white onion that's about to turn. Exact keys on both hops, a
  real dying entry under the generic key wins over the alias, and two dying varieties settle on
  the more urgent. The module's no-fuzzy-matching rule stands: a declaration is user-authored,
  not a guess.
- **`catalogCoverage` credits a variety at *full* weight**, which is the one place the
  difference from a substitute is a number rather than a rule. `SUBSTITUTE_RECENCY_CREDIT`
  discounts a substitute on purpose (#1568: a fully-stocked recipe must outrank one stocked
  only by tolerated stand-ins), and a variety must not be discounted the same way — it *is*
  the thing the line named, so a kitchen stocking white onions would otherwise rank below one
  holding a row called plain "Onion" for the same dish. It resolves the freshest of the family
  rather than `coveringVariety`'s ladder, because this feeds a recency average and wants the
  best evidence the line is coverable tonight, where that one picks what a shopping read files
  a row under. The index is built on the first line that misses, so an install with no
  declarations never allocates it — this runs once per recipe over the whole catalog.
  `countLikelyInPantry` needed nothing: it reads `classifyPlanned`'s rows, which already carry
  the variety's own key by the time it counts them.
- **`ingredientCatalogMatch` reads a declared-covered generic as `linked`** (`reason:
  'variety'`), so the "did you mean White onion?" badge stands down once the relation is
  recorded — renaming the recipe line to the variety is exactly the over-specifying this
  replaces. Identity only: whether anything is on hand is the shopping reads' question.
- **The badge is also where a declaration gets made**, since that's where anyone actually
  notices the gap. `varietyOfferFor` tests the *shape* rather than the match tier — the catalog
  name must end with the line's whole key at a word boundary, the mirror of `longestPrefixItem`
  — and `RecipeIngredientSheet` offers "Is White onion a kind of onion?" beside the rename.
  Only the ranked tier can produce that shape (`shorter` and `prefix` both need the catalog key
  to be the shorter one), so gating on the reason as well would restate the shape in a way that
  could drift from it. Both accepts stay on offer, for the near-duplicates the catalog can't
  settle itself ("Spring onion" for "onion"): only a person can tell a variety from a rename. A
  bare plural ("Onions" for "onion") no longer reaches either — it resolves to one row above this
  and never becomes a suggestion. An item that already declares something is left alone.
- **The ranked tier refuses a tie**, which is what makes the offer above trustworthy: two
  candidates on an identical score mean the sort fell through to name length and the alphabet,
  and a catalog holding White onion and Red onion would otherwise badge one of them for "onion"
  with nothing saying the other exists. `GrocerySuggestion.score` is exposed for exactly this
  one reader. It falls through rather than returning no match, so the tiers below still get
  their turn — same refusal `uniqueSimilarItem` makes, and the same reasoning.
- **A recipe's own wording is the other route to the same offer.** "Neutral oil, such as avocado
  oil" names its own generic/specific pair without any catalog collision to notice — a
  `varietyOfferFor` badge never fires because nothing has been added to the catalog yet.
  `RecipeIngredient.example` (`src/utils/groceryParse.ts`'s `splitExample`, called from
  `makeIngredient` and `normalizeIngredient` so it applies to a typed line, a paste, an AI
  extraction and a JSON-LD scrape alike) pulls "avocado oil" out of the name the same way
  `prep`/`purpose` are pulled out, so the catalog key stays "neutral oil" rather than minting a
  row nothing can shop for twice the same way. `RecipeIngredientSheet` offers the same "is X a
  kind of Y?" declaration from it, `ensureCatalogItem`-ing the example onto a real row first if
  one doesn't exist yet — never auto-declared, same "the user says so" rule as the badge above.
- **Nothing infers a declaration.** The user says so, in the item sheet's Variety of field
  (suggestions are the item's own trailing words plus generics already in use —
  `genericNameSuggestions`). Same discipline as substitutes, and a declaration is a user fact
  (`hasUserFacts`), so it protects its row from the clearList sweep.
- **Standing swaps stay exact-key across varieties.** A swap is a rewrite mandate; firing a
  generic's mandate on a line that named a specific variety would override a specificity the user
  wrote down. Spelling is not specificity, so the singular or plural of the rule's own row does
  reach it (see "Singular and plural are one row" above).

## Deciding at the shelf — an ingredient choice that survives onto the list

"Which pepper" is a question you can only really answer in front of the peppers, and until
`ChoiceResolution.undecided` the add-to-list sheet made you answer it at the kitchen table. Both
halves of the mechanism already existed — a recipe's alternatives (`RecipeIngredient.choiceGroup`)
and the list's own either/or (`GroceryItem.choiceGroup`, resolved destructively by ticking one) —
so this is the wire between them, not a third system.

- **`undecided` names ingredient groups, never component ones.** An ingredient's options are rows,
  and `resolveChoice` can take the losers back off the list with one tick. A component's options are
  two dishes' worth of lines with nothing that could ever un-add the set you didn't cook, so
  `activeComponents` ignores the field and `RecipeToListSheet` only offers the chip on
  `kind === 'ingredient'` groups.
- **A group is keyed by `choiceGroupKey(recipeId, label)`**, because a week can hold two recipes
  that both call their group "Cheese" while posing entirely different questions. Labels alone would
  merge them.
- **The label is translated, not carried.** `addFromPlan` mints one opaque `generateId()` per key
  *per call* — the lifetime of one trolley. Storing "Chili:Pepper" on the rows would put a recipe's
  heading into a list that renders no headings (see `GroceryItem.choiceGroup`), and would silently
  merge two shops of the same recipe weeks apart.
- **A row wanted outright beats a row wanted as an option.** `classifyPlanned` gives a merged row
  no group at all if any contributor has none, so a line something else needs unconditionally
  can't arrive on the list as half a choice.
- **Nothing about it is written back to the recipe**, the same rule the existing picks follow: an
  ad-hoc shop isn't attached to a meal, so there's nothing for "I'll decide later" to be a fact
  about. It lives in sheet state and dies with the sheet.
