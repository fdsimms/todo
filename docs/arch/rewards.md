# Coins and rewards

A light, Habitica-style economy over the tasks you already have. Completing a task earns coins,
marking one missed or logging a slip costs coins, and coins buy rewards you define yourself. Off by
default (`rewardsEnabled`), switched on from the Rewards screen (its own menu row, under Tasks). The rules live in
`src/utils/rewards.ts`, the ledger in `src/store/useRewardStore.ts`, and the four hooks in
`useTaskStore` (`completeTask`, `uncompleteTask`, `logSlip`, `undoSlip`).

## Rules

- **The balance is derived, never stored.** It is the sum of `coin_entries`. Sync is
  last-writer-wins per row, so a stored balance would drop whichever device's coins arrived second;
  one row per event merges by union. It can't be derived from completed tasks either, because
  `completedRetentionDays` purges those. Entries tied to a completion or a miss take a derived id
  (`spawnSeed.coinEarn`/`coinMiss`), so the same occurrence completed on two phones is one row and a
  redo rewrites the row an undo removed.
- **What earns:** a task's effort bucket (`COINS_BY_EFFORT`, read through `estimatedMinutesFor` so a
  chain pays for the live step) scaled by its difficulty (`DIFFICULTY_MULTIPLIER`), plus one coin per `STREAK_BONUS_EVERY` on the streak this completion
  reaches, capped at `STREAK_BONUS_CAP`. Subtasks earn nothing, or splitting a task would be the way
  to earn more. Nor do list items (`listItemFinder`, a packing list or a wish list): checking one off
  is keeping a list, not doing a task.
- **Only a person moves it**, with one carve-out: the rollover collects clean days a person didn't
  collect ("Clean days" below), because it only pays for days the streak already counts. A generated
  task whose reason was satisfied (the goal reached, the water drunk, the meal logged) is ticked for the
  person only when their own action in the app satisfied it, with the line saying why on the row;
  otherwise it stays and reads ready (`Task.generatedReadyAt`, see `generated-tasks.md`) and their tick
  is what pays. `neutral` completions (the overshoot and interval sweeps), the quota
  rollover (which bypasses `completeTask`) and the expiry sweep earn and cost nothing. Losses come
  from `markMissed`, `logSlip` and `keepAndCharge` only. The app never claims a miss on the user's behalf, so it
  doesn't charge for one: a task left undone costs nothing until you say you missed it. **Don't add a
  charge to a sweep**; that is Habitica's daily damage, and it is exactly the claim
  `sweepExpiredTasks` refuses to make.
- **"Didn't do it, keep it" charges and leaves the task open** (`keptCharge.ts`, the owner's choice,
  31 December 2026, over charging automatically at day's end or making "Leave it" cost coins). Offered in
  the Morning check-in and the checkbox hold menu, at most once per task per logical day, priced like a
  miss and rising for days in a row. The entry's id is derived from the task and day, so marking that day
  missed afterwards charges nothing more, and unticking the task later leaves it.
- **Undo takes back exactly what the action wrote.** Unticking removes the completion's or miss's
  entry, undoing a slip removes that slip's entry, and an undone claim removes the spend. Unlike the
  penalty block (where `undoSlip` deliberately refunds nothing), none of this can be gamed, because
  each refund is the row the action itself wrote.
- **Food thrown out takes its use-up coin back.** The tick on a "Use up X" task pays before anyone says
  what happened to the food, so `forfeitUseUpCoins` (`generatedTaskSync.ts`) removes that completion's
  entry wherever food is recorded as thrown out: `finishLeftover` (tossed), `markOutOfMany` and
  `recordDisposal` (spoiled), and the MCP replica's equivalents. Undoing the throw-out writes the entry
  back (`restoreEntries`). Undoing it from Activity after an agent did it does not.
- **The balance can go below zero.** Losses are taken in full, and unticking a task whose coins
  were already spent still takes them back. Refusing the undo would overrule a correction, and
  flooring the balance would make a miss free once you were broke.
- **One loss has a floor: a guarded slip's charge** (see "A reward guarding a habit" below) takes
  the balance to zero and stops. That charge is the reward's whole price, often far more than a slip
  costs, so the floor keeps it a price rather than a debt. Every other loss still goes below zero.
- **A reset is an entry, not an edit.** `resetBalance` writes one row with no task and no reward (a
  spend against a positive balance, an earning against a negative one), which is how the history labels
  it "Reset" (`isBalanceReset`). Deleting the ledger instead would, with last-writer-wins per row, let
  another device's older rows sync the coins straight back. Its undo removes only that row.
- **The latest reset is the balance's zero, not an amount taken off it.** `coinBalance` counts only
  entries dated after it, and the reset's own amount is only what the history shows. Read as an offset,
  two devices that each reset 100 coins before syncing merged to two offsets and a balance of -100. The
  cost is that an entry dated before the latest reset (a backdated completion, or another device's row
  that syncs in late) no longer counts, which is what "reset to 0" means.
- **Coins never touch the app shield.** See `penaltyCreditFor`: anything that hands out unblocked
  minutes is a rewards feature wearing the penalty's clothes. A reward is a note to yourself, and
  claiming one unlocks nothing in the app.
- **Blocking apps may earn coins, which is the other direction.** A block offer (`blockOffer`, see
  `generated-tasks.md`) pays a fixed amount, but only for a block that ran its full time and only on
  the person's tick; the same rule as above, that coins never move the shield, still holds.
- **Off means nothing is written.** Every `record*` action and `claimReward` is a no-op while
  `rewardsEnabled` is off. The `takeBack*` actions are not gated, so an entry written while it was on
  still goes when its completion is undone after it was switched off.

## Clean days on a "don't do" habit

A habit you avoid has no completion to pay, so it pays for a clean day instead: the same coins a
completion earns (`coinsForCompletion`, so effort, difficulty and the streak bonus count, and
Trivial pays nothing), at the streak that day reached. Rules in `payCleanDays` (`useTaskStore`) over
`cleanDaysCredited` (`negativeHabits.ts`).

- **Paid when the day enters the streak, never separately.** "Mark today done" (the long press menu)
  collects today now. Any day nobody collected is collected by `rolloverNegativeStreaks`, and a
  habit's own end time passing collects today the same way. So a day pays once whether or not you
  got to it, and forgetting costs nothing.
- **One entry per habit and day** (`spawnSeed.coinClean`), so collecting by hand and the rollover
  finding it later, or two phones doing either, is one row.
- **The app does not decide a day was clean, it credits what the streak already credits.** The
  rollover's "no slip was reported" reading is the same one the streak uses; this pays on it and adds
  no claim of its own. Vacation and paused projects credit nothing, so they pay nothing.
- **Undo takes back exactly that day.** Reopening a counted day removes today's entry. A slip that
  breaks a day already collected removes it too (a spoiled day isn't clean), and undoing that slip
  writes it again with the restored run. Earlier days stay paid.

## Finishing a project

Completing a project pays a bonus of `PROJECT_BONUS_PERCENT` (25%) of the coins its tasks earned
(`projectBonusFor`, `src/utils/rewards.ts`; paid and taken back through `src/utils/projectBonus.ts`).
Every path that completes one goes through it: `completeProject` and the auto-complete branch of
`completeTask` in `useTaskStore`, and `updateProject` in the MCP replica.

- **Coins are the measure of size.** The bonus reads the ledger's `earn` entries that name a task in the
  project, so effort, difficulty and streaks already count, Trivial adds nothing, and a task marked
  missed or done by someone else adds nothing. Adding tasks to inflate it only pays what those tasks pay.
- **It never reads time.** No duration, push count or age enters it, for the reason bounties give: a bonus
  that grew with waiting would pay for waiting. Don't add one.
- **Only what was earned counts.** Completing with the remaining tasks archived pays on the done ones.
- **One row per project** (`spawnSeed.coinProject`), so two phones, or completing again after a reopen,
  write the same row. The row has no task and is never counted as one of the project's own earnings.
- **Reopening takes it back** (`takeBackProjectBonus`, not gated on `rewardsEnabled`), and each undo
  writes back or removes exactly that row. Complete, reopen, complete cannot collect twice.
- **Ongoing projects and lists pay none** (`isOpenEnded`): they have no finish line.
- **The retention window keeps a project's finished one-off tasks** (`projectsKeptFromPurge`,
  `src/utils/retention.ts`) for every project that isn't archived, because the bonus finds a project's
  coins by task id and a purged task's coins would drop out of it. Repeating tasks still purge: their
  tombstones are the ones that pile up, and a habit in a project never finishes it. An archived
  project's rows are exempt from the purge already.

## Paying per tap

A target (`Task.targetCount`) can pay on every tap instead of once at the end (`Task.coinsPerTap`, a switch
under the target in the task editor, shown only while rewards are on). Rules in `coinsForTap`
(`src/utils/rewards.ts`), the two writes in `logQuotaUnit` and `unlogQuotaUnit`.

- **It changes when coins arrive, never how many.** The base coins are split by running total across
  the target, so the taps add up to exactly `baseCoinsFor`. The streak bonus and a bounty are not
  split: they ride the completion.
- **The completion earns the total less what the taps were paid** (`tapCoinsPaid`), so switching the
  setting on or off mid-day, or logging past the target, can't pay twice or lose coins.
- **A tap's entry is keyed by the tap's own row** (`spawnSeed.coinTapRow`, over the tap's
  `quota_changes` id), and undoing the tap removes that entry whether or not the setting is still on.
  It was keyed by occurrence and tap number (`spawnSeed.coinTap`), so two phones each logging the
  second unit while apart wrote one id and one payment was lost at the next sync; `coinTap` is kept
  only to take back a tap paid before taps had rows. Unticking the completion removes only its own
  entry, as before.
- **A short period keeps what its taps paid.** The quota rollover still earns and costs nothing, so
  coins already paid for taps stay: that is the point of paying per tap.
- **It seeds from a template item** (`TemplateItem.coinsPerTap`) and is settable over MCP (`target.coinsPerTap`).
- **Not offered on a rotation or a water-following target**, whose units are logged by paths that don't go through `logQuotaUnit`.

## Difficulty

`Task.difficulty` (Trivial / Easy / Normal / Hard) says how hard a task is to make yourself do, which the time
estimate can't: a two-minute call you dread and an hour of something you enjoy. Hard doubles the
effort bucket's value and Easy halves it, never below 1. **Trivial earns nothing**: no base, no
streak bonus, no bounty. It is the one rating that skips the floor of 1, for the tasks you want in
the list but don't want paid. A miss costs nothing for the same reason (a loss is capped by what the
task would earn), and a trivial task can't hold a bounty (`canPostBounty`, `isBountyLive`). Every place it can be set (the task, template
item and follow-up task editors, quick add's chip, the bulk bar, Backfill) offers it only while
rewards are on, since nothing else reads it.

- **Null is "never rated" and earns as Normal does**, so every task that predates the column earns
  exactly what it did. It is kept apart from an explicit Normal because Backfill asks about the
  unrated ones, and a rating someone gave is an answer. Every picker but Backfill's leads with "Not
  set", since a segmented control can't be tapped off.
- **There is no new-task default and no title rule for it.** A default would rate every task without
  anyone deciding, which is the null the backfill queue exists to ask about.
- **It carries to the next occurrence** (a `CONTENT_FIELD`), unlike a bounty. A bounty is for the one
  task you've been putting off; a rating is for the kind of task that is always hard.
- **Nothing sets it but the person.** Inferring it from `postponeCount` would pay more for a task that
  waited, which is the rule bounties exist to keep.
- **A miss costs the effort bucket's value or what doing it would earn, whichever is less**
  (`coinsForLoss`). A hard task costing double to miss would raise the stake on trying the tasks the
  rating is meant to get done.
- **Missing the same repeating task again and again costs more each time** (`coinsForMiss`,
  `MISS_STREAK_MULTIPLIERS`): the loss above times 1.5, 2, 2.5, then 3 for the fourth miss in a row and
  after. The run is the `previousOccurrenceId` chain read at the moment of the miss
  (`missStreakBefore`), so it is derived, never stored, and any completion of that task ends it. A
  retention purge that removed old rows shortens a run. `markMissed` calls `coinsForMiss` (the app and
  the MCP replica). Undo is unchanged: it removes the entry the miss wrote.
- **A slip on a "don't do" habit steps up the same way, by days in a row** (`coinsForSlip`,
  `slipStreakBefore`). The habit is one row that keeps only today's slip count, so the run is read off the
  ledger: consecutive earlier days, ending yesterday, with a loss entry on that habit (`dayStartOf` is the
  caller's `dayResetTime`-aware day start). Slips inside the day's allowance write no entry and don't count,
  several slips in one day count once, and every slip on a day costs that day's step. A guarded slip's charge
  is the reward's price and is not scaled. Undoing a slip removes its entry, which can shorten the run. Still only a person's mark: a task left
  undone is not a miss, and no sweep charges for one.
- **Rating everything Hard is not much of a cheat.** Reward prices are suggested from the earning rate,
  which scales with it; what the rating changes is how tasks pay relative to each other.

## Bounties

Extra coins posted on a task you've been putting off (`Task.bountyPushes`, rules under "Bounties" in
`src/utils/rewards.ts`). Posted from the Bounty switch in the task editor, listed and withdrawn on the
Rewards screen.

- **A task is never worth more for having waited.** That is the whole design constraint. A bonus
  that grew with `postponeCount` or drift age would pay you to push once more, so a bounty is worth
  the most when it's posted and loses a step on every push (`bountyCoinsFor`), gone after
  `BOUNTY_PUSHES_TO_EXPIRE`. Don't add anything that pays more for an older or more-pushed task.
- **Pushes count from the post**, as their own column rather than a read of `postponeCount`, so a task
  already pushed a dozen times can be posted on at full value. A pull back to today doesn't restore a
  lost step, or push-then-pull would be free.
- **Withdrawing spends it** (`BOUNTY_WITHDRAWN`), so withdraw-and-repost can't restart the decay.
- **It belongs to the occurrence**, like `postponeCount`: every successor and skip writes it null.
- **Few at once** (`bountyLimit`, 1 by default, up to 5). Bounties on everything would just be a
  higher base rate. An expired bounty frees its slot.
- **With none posted, the Rewards screen offers up to three** (`suggestedBountyTasks`): the Stuck
  screen's drifting tasks, most-moved first, that `canPostBounty` allows. Offered, never posted
  unasked; the Post button goes through `postBounty` like the editor does.
- **A miss costs the base value only.** The bounty rides on the completion's own entry, so the undo
  takes it back with no extra bookkeeping.

## Pricing a reward

A typed number is a guess, and a wrong guess is how this kind of system goes stale: too cheap and a
reward stops meaning anything, too dear and it's never reached. So the add/edit form prices a reward
in **time**: pick how often you want it (`REWARD_FREQUENCIES`) and the cost is `earnRatePerDay` times
that, rounded by `suggestRewardCost`. A stepper and unit track under the presets take any whole number
of days, weeks or months (the project nudge cadence's `CadenceUnit`s, a month being 30 days); like a
preset it only fills the cost field and stores nothing. Each reward then shows `describeRewardPace` ("about every 6
days at your current pace").

- **The rate comes from completed tasks, not the ledger**, run through the same coin rules, so it
  works the day rewards are switched on. It divides by the history actually there, so a short
  retention window or a new install isn't read as a slow month, and refuses to answer under
  `MIN_EARN_HISTORY_DAYS`.
- **A suggestion fills the field; a price never changes on its own.** A cost that moved after you'd
  saved toward it would be the goalposts moving. The pace line is what moves, so drift is visible and
  repricing is your call.
- **No AI.** What a reward is "worth" is your earning rate and how often you want it; the first is
  computable and only you know the second.

- **Ideas are offered, never inserted.** `REWARD_IDEAS` is a starter list shown while you have no
  rewards and behind an Ideas button after. Rewards the app wrote unasked would be clutter for anyone
  with their own, and two devices each seeding one list would sync into duplicates. An idea carries a
  frequency, not a price, so it's priced by the same rule; until there's a week of history that rule
  uses `DEFAULT_EARN_RATE_PER_DAY`, which prices ideas only and never describes a pace.

## Pricing in dollars

A reward that costs real money can carry a dollar price (`Reward.priceMinor`, minor units). The
exchange rate is `coinsPerDollar`: the coins earned in a week (`earnRatePerDay` times 7) divided by
the **weekly reward budget** the person types (`rewardWeeklyBudgetMinor`). Both halves are theirs,
so the rate is never a number the app invented, and there is no rate until both exist.

- **`cost` stays the one coin figure.** Claiming, sorting, the goal, the pace line and the MCP
  replica all keep reading `cost`. A dollar-priced reward has its `cost` rewritten from the price by
  `repriceDollarRewards` when the rate moves, so nothing downstream needed to learn about dollars.
- **This is the one place a saved cost moves on its own**, and it was asked for: a dollar price
  should follow what you earn. A reward priced in coins is never touched, which keeps "a price
  never changes on its own" true for everything else in this file.
- **The reward you're saving for is never repriced.** `repriceDollarRewards` skips
  `rewardGoalId`, because a goal that moved while you saved toward it is the goalposts moving. It
  catches up at the current rate on the first repricing after it stops being the goal (another
  goal chosen, or the goal cleared).
- **Repricing runs from the Rewards screen** (an effect on the rate), so a phone that hasn't opened
  it lately, or the MCP replica, can claim at the last repriced cost.
- **A typed price replaces the coin field** in the form rather than sitting beside it, so there is
  never a second answer to the same question. A price that can't be converted (no budget yet) blocks
  saving and says why, instead of quietly saving the coin field's value.

## Sales tax on a dollar price

A dollar-priced reward can be marked taxable (`Reward.taxable`, the "Add sales tax" switch under the
price). The rate is one typed setting (`rewardSalesTaxPercent`, beside the weekly budget under
Exchange rate). The coins are then the price plus tax at the exchange rate (`priceWithTax` in
`src/utils/rewards.ts`), through the same `repriceDollarRewards` as the rest.

- **The rate is the person's, never looked up.** Working it out from a location would need a
  lookup the app doesn't otherwise make, and tax rules vary by item. Nothing is taxed unless a
  reward is marked and a rate is typed.
- **No rate means no tax, not an error.** The switch only shows while a rate is set, and a taxable
  reward with the rate cleared is priced as typed from the next repricing.
- **Tax belongs to the dollar price.** Dropping the price (or typing coins) clears `taxable`.
- **The saved-for reward is still skipped on repricing**, so editing the rate doesn't move its
  goal either; it catches up once it stops being the goal.
- **The price shown is the price with tax**, since that is what claiming it costs in dollars.

## A reward's details

- **Link and note** are plain optional fields. The link takes the same values as `Task.linkUrl` (a
  `KNOWN_LINK_APPS` scheme or a URL) and opens the way a task row's does, with no `canOpenURL`.
  Opening is its own tap: you might claim now and order later.
- **One-time is read off the ledger.** A one-time reward with a spend naming it is claimed
  (`rewardIsOpen`), so undoing the claim brings it back with nothing else to reset. `claimReward`
  refuses a second claim for a device that hadn't synced the first.
- **"Saving for" is one setting** (`rewardGoalId`), not a flag per reward, because saving for
  something means choosing it over the rest. A goal pointing at a claimed or deleted reward is ignored.
  How much of what you earn goes to it is "Savings for the goal" below.
- **A wish list item can be a reward** (`Reward.taskId`), from the one list chosen on the screen
  (`rewardListProjectId`). The item stays the source: `rewardDisplay` shows its title, notes and
  link, so editing it edits the reward. Claiming checks the item off with `{ neutral: true }`, or
  checking off the thing you just spent coins on would also earn coins; the undo takes both back.
  Checking it off by hand (you bought it without coins) retires the reward. Always one-time.

## Limiting claims

A repeatable reward can be limited to one claim every N days, weeks or months (`Reward.claimEveryDays`,
stored in days, a month being 30 as in the nudge cadence). "A dessert, once a week." Rules in
`src/utils/rewards.ts` under "A claim limit".

- **Waiting is read off the ledger**, like one-time (`claimWaitDays`): the newest spend naming the
  reward, counted in logical days. Undoing the claim removes the spend and frees it, with nothing to
  reset. There is no "available on" date stored.
- **Enforced in `claimReward`**, not only by the dimmed button, so a second device, the MCP replica
  and a claim made before a sync all hit the same refusal. The button stays tappable and says why.
- **It doesn't touch the balance or the price.** A limit is not a cost; don't turn it into one.
- **A one-time or wish list reward takes none** (`cleanClaimLimit`); turning one one-time drops it.
- **A slip on a guarded habit inside the limit is a real slip**, charged like one the balance can't
  cover (`planGuardedSlip`): the claim it would have made is refused, so it can't be the way out.

## Savings for the goal

Saving for something big made every small claim a visible setback: one pool, one bar. Choosing a
goal now sets a share of every coin earned aside for it (`GoalPlanSheet`, rules in
`src/utils/rewardSavings.ts`), and every other reward is paid from what's left.

- **Still one currency and one ledger.** Each entry records, when it is written, how much of it went
  into or came out of savings (`CoinEntry.saved`). Savings are the sum of those since the plan's
  `since`; spending money is the balance less savings. Nothing is a stored running total, so the
  ledger still merges by union. Don't add a second coin kind: an older build reads an unknown kind
  as a spend.
- **The split is written once.** Changing the share changes what future entries put aside and
  rewrites nothing, or moving the date would make savings jump. An entry put back by an undo keeps
  the split it had.
- **The share is the person's answer.** The sheet works it out from a date and the earning rate
  (`shareForDate`), or they set it directly. Falling behind moves the date shown
  (`describeGoalPace`); the share never rises on its own.
- **Small rewards never take savings unasked.** `claimReward` refuses one spending money can't cover
  unless `useSavings` is passed, and the screen's "Use savings?" alert says how far it sets the goal
  back. The goal itself uses savings first. A guarded slip may use savings, because its own prompt
  already asks and says so (`fromSavings`).
- **Losses come from both, by the share**, never more than is saved (`savedForLoss`).
- **The plan is one synced setting** (`rewardGoalPlan`, JSON), so its share and start can't arrive
  apart, and it applies only while it names `rewardGoalId` and the goal is still open. Choosing
  another goal, or stopping, drops it and returns savings to spending money; no coins move.
- **A reset zeroes savings too**, deposit included, as it zeroes the balance.
- **A goal with no plan reads off the whole balance**, as before, so a goal set by an older build or
  a bare `set_reward_goal` still works.

## Unlocks

A treat opened by doing a share of the day's work rather than bought ("Switch, once 60% of today's
work is done"). Rules in `src/utils/rewardUnlocks.ts`, rows in `reward_unlocks`
(`useUnlockStore`), drawn by `UnlocksSection` on the Rewards screen. A locked unlock that blocks apps
is also drawn, read only, on the Screen Time page (`LockedUnlockCards`, from `lockedUnlockProgressNow`,
which takes its list from the shield's own `lockedUnlockBlocks`). Both screens share `UnlockProgress.tsx`
for the name, subtitle and progress, so a new line about a locked unlock goes there.

- **It never moves coins.** No ledger entry, no price, so it can't touch savings. Don't add a cost.
- **The percentage can be explained task by task.** "See what counts" on a locked card opens
  `UnlockWorkSheet` over `unlockWorkBreakdown`: what is still to do, what has counted, and what is left
  out with the reason. Which tasks are left out is decided by `leftOutReason`, the same function
  `workCoinsToday` uses, so a new leave-out rule goes there and both follow. Its two totals equal
  `workCoinsToday`'s `open` and `earned` (a test holds them to it).
- **Today's work is counted in coins**: earned today over earned plus what today's open tasks would
  still pay, **without the streak bonus** on either side (`CoinEntry.streakBonus` is taken off what was earned,
  and the open tasks are counted at base plus bounty), since a bonus rewards consistency and isn't work, and a
  long streak would otherwise fill the share early. Entries from before the field count whole. Coins already weigh hard against easy and pay nothing for trivial tasks. A share, so a
  light day asks for less; a day with nothing on it is open. Deferring tasks lowers the bar, which
  is accepted: someone gaming it would play anyway.
- **A target task is left out of the count** (`workCoinsToday`, `isQuotaTask`): neither the coins it
  has still to pay nor the coins it earned. "Drink 15 cups" is paced across the day, so counting what
  was left at 3pm held the unlock shut for work that wasn't late. Name it as a required task to make an
  unlock wait for it.
- **A leave-out list names places a clock can't** (`RewardUnlock.ignoreList`, `isIgnoredByList`): tasks
  in a listed category, stack or project count as neither owed nor earned, for an evening stack or a
  hobby category. It hides nothing and changes no coins. Categories are stored by name, so
  `useTaskStore.renameCategory` (and the MCP replica's) rewrites the lists that name one; stacks and
  projects are ids. **Adding to it is a loosening** (`unlockLooseningsOf`), so while the unlock is
  locked an added place counts from tomorrow, in the form and over MCP.
- **Required tasks count on the days they're due**, matched by family (`occurrenceFamilyKey`) so a
  repeating task's later rows match. The Rewards screen moves each requirement to its family's newest
  row (`repointRequirements`), so the retention window purging the row it was set on doesn't lose it.
- **Once play starts it stays open for the day**; before then it follows the work, so unticking can
  close it again.
- **Play time is a daily allowance** on the row (`playDay`, `playUsedMs`, `playExtraMs`,
  `playStartedAt`), synced, with one notification per unlock (`schedulePlayTimeUp`) that every play
  write reschedules. It enforces nothing on a console; it is a timer. While a stretch runs it is
  also on the Lock Screen, as a `play` run on the generic timer Live Activity (`playRun` in
  `liveActivity.ts`, behind the same `timerLiveActivity` setting), whose Done stops it
  (`play:` in `deepLinks.ts`). The store re-settles its notice from the rows on every load, so a
  timer started on another device or by the MCP server still rings here.
- **Editing a locked unlock can't open it today.** While its status is `locked`, an edit that makes it
  easier to open (a lower share, a dropped requirement, weekend or vacation opening switched on, a
  cutoff set or moved earlier, more places left out, an unlinked habit; `unlockLooseningsOf`) is saved,
  but only as `RewardUnlock.pendingChange`, which starts counting on the next logical day. Everything
  else in the same edit counts now, and a list that is both added to and taken from is split
  (`planUnlockEdit`). Without the hold, "edit it" was the way past the lock; refusing the edit instead
  made the person wait until it opened to say what should count tomorrow, which is when they'd forgotten.
  A held change is applied by reading, never by a write at midnight: `settleUnlock` is run when the store
  loads and on a new day (`settlePending`, from the foreground catch-up) and in the MCP replica's reads
  (`settledUnlocks`), so every device settles the same row the same way. Anything that edits an unlock
  starts from `withPendingChange` (what was last asked for), the form included, and a category rename
  follows into the held list (`renameCategoryInUnlock`). Dropping the app-block group is still refused,
  since `block_group_id` is device-local and a held change would sync. Once it is open, edits are free,
  which leaves loosening it while open as the one way round; the lock only ever bound the day it was set
  against. A delete is refused while it is locked.
- **A required task of a locked unlock can't be deleted either.** Deleting it would drop the requirement
  the same way, so `deleteTask` refuses while the unlock is locked (`lockedUnlockNeeding`), and the MCP
  replica does the same. Internal tidy-up passes (generated-task sync, the expiry sweep) pass
  `ignoreUnlockLock` and aren't held by it. The refusal is said out loud, never silent (`explainLockedDelete`).
- **Weekends and vacation can open it all day**, per unlock.
- **A cutoff time (`ignoreAfter`) leaves late tasks out of the count**, per unlock. A task whose window
  starts at or after it (`isAfterCutoff`, reading `windowBoundsFor` so a sun anchor resolves) is neither
  coins owed nor coins earned for that unlock, so a bedtime routine doesn't hold the share down all
  day. An earning whose task has been purged still counts, since there is no window left to read. Only
  the window's start is read, not `timeSegments`. Setting or moving it earlier is a loosening (held for tomorrow while locked).
- **The code is shown only while it's open**, and the MCP server neither returns nor writes it, so
  asking Claude isn't a way round the lock. Everything else about an unlock it can read and change
  (`create_unlock`, `update_unlock`, `delete_unlock`, `set_unlock_play`).
- **A locked unlock can block a group of apps** (`blockGroupId`, iOS only), for a console's phone
  companion app that would otherwise be a way round the lock. It is a shield reason (`unlock` in
  `shieldReasons`) held for exactly as long as `statusOfUnlock` says `locked`, so open, a free
  weekend or vacation day and a running timer all lift it. `lockedUnlockBlocks` (`unlockShield.ts`)
  is the rule; it reads no coins of its own. This is work unblocking apps, the direction "coins never
  touch the app shield" leaves open, and nothing is bought. Like a gate it is an "other reason" the
  monitor extension must not lift when a penalty or schedule ends. Changing or dropping the group is a
  loosening that is refused while locked (`unlockLooseningsOf`), so the lock can't be edited away. A key tag or the emergency button
  ends it for the rest of the logical day (`ShieldReleases.unlockDays`), logged like any other release.
  Which apps are in a group is the phone's, so the MCP server only reads `blocksAppsWhileLocked`.
  Anything else that acts on whether an unlock is locked reads `statusOfUnlock`, never its own copy of
  the share, weekend or vacation checks, or it will disagree with the Rewards screen about when it opens.
- **A linked habit** (`guardsTaskId`) is an "Avoid this" habit for doing it while locked. A slip on
  it while the unlock is open asks first (`openUnlockLinkedTo` in `slipConfirm`). A habit has one
  link: a reward that guards it or one unlock, and each picker leaves out the others'.
- **A PC game can wait on an unlock too, through the server** (`GET /pc/status`, `mcp/src/pcStatus.ts`,
  the script in `pc/`). The phone can't reach a Windows PC, but the MCP server is already a sync peer,
  so it answers "is this unlock open?" with `statusOfUnlock` and a script on the PC closes the game
  while it isn't. It has its own token (`PC_STATUS_TOKEN`) that buys one yes or no, never the code, the
  share or a task, and the phone makes no new network call. Anything other than a clear "open" is
  locked (a wrong name, a bad token), except an unreachable server, where the last "open" holds until
  `validUntil`, the start of the next logical day. Don't add a second copy of the open rule to the script.

## The grid and a tile's glyph

The Rewards screen draws open rewards as a two-column grid of tiles, not a list of cards. A tile shows
only what you choose by: the glyph, the name, the price, and why it can't be claimed now. Tapping one
opens a sheet with everything else (pace, last claim, note, link, Save for, Edit, Claim), so a new
per-reward fact goes in the sheet, not on the tile.

- **`Reward.glyph` is chosen, never guessed.** One emoji typed or picked in the form; null draws a gift
  icon. A word list mapping "coffee" to an emoji was rejected because a wrong guess can't be corrected
  from the screen. A wish list reward takes one too, set in the same form; the item still supplies the title, notes and link.
- **Resting rewards go last** (`splitRewardsByWait`), and ones the balance can't cover yet keep their
  place. Neither tile is dimmed (a faded tile read as disabled); only its Claim pill is, and the tile's
  own text ("Back in 3 days") or progress bar says why. A reward in either state still opens its sheet,
  which explains itself when Claim is tapped.
- **The add, edit and price-a-wish-list-item form is one page sheet** (`RewardForm` in `RewardsScreen`), never drawn in the page's flow: it runs several screens long, and inline it pushed the rest of the screen down and, when editing, took a grid row from its tile. It stages everything until Add/Save, so Cancel and the swipe-down both go through `handleCancel`'s discard check. The habit picker it raises is rendered inside the sheet, not beside it.

## A reward guarding a habit

A reward can name an "Avoid this" habit it is the honest way to have (`Reward.guardsTaskId`): "No
dessert unless claimed" for "A dessert". Rules in `src/utils/rewardGuard.ts`, read by the slip's
confirmation (`slipConfirm.ts`), `useTaskStore.logSlip` and the MCP replica through one function
(`useRewardStore.slipGuardFor`), so what the prompt offers and what the tap does can't disagree.

- **Claiming touches nothing on the habit.** You claim, then have it. The habit is only for having
  it without claiming.
- **A slip the balance covers is the claim.** It spends the reward's cost and records no slip, so
  the streak stands; the undo is the claim's. Paying after is the same outcome as paying first; what
  this exists to stop is never paying. With no slip there is no slip penalty either, so a covered
  slip on a habit that blocks apps on a slip blocks nothing. That is deliberate and not a breach of
  "coins never touch the app shield": the claim is the honest way to have the thing, the same as
  claiming first, and the block is for a slip. `logSlip` returns before `chargePenaltyShield` for
  this reason.
- **A slip it doesn't cover is a real slip, charged the reward's price down to zero.** The streak
  breaks and the charge replaces the habit's own slip cost. The charge is keyed by habit, day and
  which slip of the day it was (`guardChargeSeed`), because a charge floored to nothing writes no
  entry, and "the newest loss on this habit" would then undo an earlier slip's charge.
- **The tap always asks first**, since either answer moves real coins. A slip inside the habit's own
  allowance is free and asks nothing, as before.
- **Only a repeatable, coin reward can guard.** A one-time reward would leave the habit charging a
  price nobody can claim once it was gone, and a wish list item is bought once. Turning a reward
  one-time drops its habit. One habit has one guarding reward; the picker leaves out the rest.
- **Both ends name the link.** The reward's card says which habit pays for it, and the habit's row
  carries a "Linked to A dessert" chip, so the shield's tap is never a surprise.

## Offering rewards

Coins pile up when the Rewards screen is the only place a reward is seen: nobody opens it to think
of a treat. So three places bring the rewards to where the person already is. All three only
offer; a claim is still the person's tap, through `claimRewardFromApp`
(`src/utils/claimRewardFromApp.ts`), the same claim, savings question and undo the Rewards screen
gives. The rules are pure, in `src/utils/rewardSurfacing.ts`.

- **Treat yourself, at the top of Today** (`TreatYourselfCard`). Once half of today's work is done
  (`TREAT_CARD_SHARE`, the share an unlock reads through `workCoinsToday`, so the two can't
  disagree), up to two repeatable rewards the coins pay for now, each with Claim. Which two rotates
  by the day (`treatCardRewards`), so the same pair isn't the only one ever seen. Gone for the day
  once anything is claimed or "Not today" is tapped (`showTreatCard`). "Not today" is a
  device-local setting (`treatCardHiddenDay`), not a synced one: putting it away on one phone
  needn't hide it on another. One-time and wish list rewards are left out, since a card that turns
  up every afternoon is for things had again and again.
- **The coin pill opens a list, not the screen** (`QuickClaimSheet`). Every reward the coins pay for
  now, with Claim, then the ones waiting out their claim limit, dimmed with when they're back
  (`quickClaimRewards`). "Open Rewards" is the old destination, one tap further.
- **Logging a food a reward names asks about it** (`FoodRewardPrompt`, mounted at the root beside
  `LogMealPrompt`). A reward's `foodWords` ("brownie", "ice cream") are matched as whole words or
  phrases in the logged food's name, plural or not (`foodWordMatches`), so "pie" never asks about
  "Pierogi". Every way of logging goes through `useFoodLogStore.addEntry`, which names the food in
  `justLogged` for this, and only an entry logged with an undo (a person's own log) and outside
  demo mode counts. A reward resting under its limit, or one the coins don't cover, is said rather
  than offered (`foodClaimOffer`). One-time and wish list rewards have no words
  (`cleanFoodWords`), and a word asks about one reward only: the form and the MCP refuse a word
  another reward has, plural or not, with the reward's name (`foodWordsListProblem`), since the
  first reward would always win. The words are set in the reward's form ("Ask when I log food") or
  through the MCP's `create_reward`/`update_reward`.

## Where it shows

- **The coin is the feature's icon, not the trophy.** `CoinIcon` (`src/components/CoinIcon.tsx`) is
  drawn, because Ionicons has no coin. (The menu and a widget tile use the app's own `beat-coin`.) Filled gold (`colors.warning`
  with `onWarning` marks) where a coin is the point (the balance, an empty state, a reward's cost, a
  history row), outlined where it sits beside Ionicons (the menu row, the toast, a bounty's chip). A
  screen named by an icon string uses `COIN_ICON` (`src/constants/coinIcon.ts`, a separate file so
  `navHubs.ts` can name it without importing a component) and draws it through `NamedIcon`.

- **Celebrations are two moments, both on the Rewards screen.** A burst of coins (`CoinBurst`, path in
  `src/utils/coinBurst.ts`) on claiming a reward, and a larger one with a success haptic when a rise
  in the balance crosses the goal's price. Only the crossing counts, so opening the screen above the
  price or choosing a goal you can already afford fires nothing. Nothing celebrates a completion
  elsewhere (that is `CoinToast`'s quiet pill), and Reduce Motion skips the burst and the hop.
- **The Rewards screen** (menu row under Tasks): the balance with the goal's progress, the rule
  spelled out, the rewards (add, edit in place, claim, open the link, set as goal, delete), the
  chosen list's items, starter ideas and the history.
- **`CoinToast`**, mounted at the navigator root beside `UndoBar`: a "+3 coins" pill after a
  completion, red for a loss. It is driven by `lastChange`, which the store sets only for an entry
  dated within the last minute, so a backdated one (the morning check-in, a widget tap drained
  later, the demo seed) never announces itself on whatever screen comes next. A miss is the one
  exception: it is dated to the day it belongs to but always comes from a tap, so `recordMiss` is
  judged by `tappedAt`.
- **The MCP replica** earns through the same store and rules when it completes a task
  (`mcp/src/replica.ts`), keyed by the completed row like everything else. It can also manage
  rewards, claim, post bounties, mark a miss and log a slip, but only because the person asked
  Claude to ("Only a person moves it" above stays true: the app's own passes still never charge).
  See "Rewards" in `docs/arch/mcp-server.md`.
