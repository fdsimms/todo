# Siri

What somebody can say to Siri, how it is answered without opening the app, and what it may not do.
The native rules (which target an intent compiles into, the `.tool` macro, App Shortcuts) are in
`docs/native-targets.md`.

## Rules first

- **An answer comes from the same functions the screens use.** `src/utils/siriRun.ts` reads the
  stores and calls their actions; `src/utils/siriAnswers.ts` is the words and nothing else. "How much
  sodium do I have left?" is `describeAgainstTarget`, "when did I last take ibuprofen?" is
  `limitStatus`.
- **A row is acted on only when every word said is in its name.** A near miss is named back ("The
  closest is …") and nothing changes. Several matches come back as options and Siri asks which.
  `src/utils/siriNames.ts` says why this isn't `fuzzySearch`.
- **Siri never says something happened when it might not have.** Taking a request commits to it: one
  the app never took is withdrawn, so "nothing was changed" is true, and one it took and didn't finish
  in time is answered with "open it to check".
- **Something said is never lost.** A capture (a task title, dose, food, journal entry, grocery) is
  written to its App Group queue before the app is asked to apply it.
- **Nothing here opens a sheet, asks in an alert or navigates**, because nobody is looking at a
  screen. A task that needs the app to finish (`widgetTapNeedsAppReason`: a question on completion, a
  photo) is left alone and Siri says to open it.
- **A locked project doesn't exist to Siri**, even while the app is unlocked. Its tasks are never
  matched, and adding to one is refused without naming it.
- **Health answers need an unlocked phone** (`authenticationPolicy`): doses, nutrition, mood, the
  journal and dreams. Tasks and meals don't, since the widgets show them already.
- **Demo mode answers "nothing changed"** and leaves captures in their queues until it ends.

## The path of one request

1. Siri fills an intent's parameters from their descriptions and runs it. The questions are in
   `SiriQuestionIntents.swift`, changes to a task and gift ideas in `SiriTaskIntents.swift`, cooking,
   sets and shopping in `SiriHandsFullIntents.swift`, and the older ones each in their own file, all in
   `modules/todo-widget-bridge/ios/`.
2. `SiriRequests.swift` holds the request and tells JS. `runSiriWork` (`src/utils/backgroundRefresh.ts`)
   opens the stores if nothing has, closes yesterday's daily targets, and answers.
3. `parseSiriRequests` (`src/utils/siriRequests.ts`) reads it. That file is the list of kinds, and
   `siriSwift.test.ts` checks each against the Swift, which nothing here compiles.
4. The words go back, spoken and as the intent's value, and the widget and the Live Activity are
   written again.

Adding something to say is a kind in `siriRequests.ts`, an answer in `siriRun.ts`, its words in
`siriAnswers.ts`, an intent with `@AppIntent(.tool)`, and an example in `src/utils/siriPhrases.ts`, which
is what Settings lists under "Everything you can say" (`SiriPhrasesSheet.tsx`). `siriPhrases.test.ts`
fails on an intent with no example.

## What was decided

- **Checking off a task with a daily target logs one**, as a tap on it does.
- **"Move laundry to tomorrow at 3" sets the day and the part of the day**, and says that no reminder
  was set. Adding a task with a time does set one, and says so, as quick add does.
- **A task with a project or a day goes straight to the app rather than through the queue**, because
  which project was meant may have to be asked. If the app never answers, the title alone is queued and
  Siri says what was left off.
- **Logging no longer brings the app forward.** Before, each of these opened the app to apply its
  queue. Only starting a workout, opening a screen, and logging a mood without saying which still do.
- **Not offered: deleting, claiming a reward, unlocking blocked apps.** Each is meant to take a look
  at the screen first.
- **Nothing needs the app's name while dundundun is on the screen or has a Live Activity**, which is
  iOS's own rule and why cooking, sets and shopping are the hands-full ones.
