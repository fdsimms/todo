import AppIntents
import Foundation

// This file — not targets/todo-widget — is where an App Shortcut has to
// live: AppShortcutsProvider and the intent(s) it wraps must be compiled
// into the *main app* target, not an extension, or the app never shows up
// in the Shortcuts/Siri/Action Button picker at all (an extension-hosted
// AppShortcutsProvider is only for that extension's own shortcuts, e.g. a
// notification-content extension). This module's podspec already globs
// every .swift file here into the app target, which is what makes it the
// right home — see modules/todo-widget-bridge/ios/TodoWidgetBridge.podspec.

private let appGroupID = "group.com.fdsimms.dundundun"
// Must match the same literal in TodoWidgetBridgeModule.swift — same target,
// but Swift top-level `private` is file-scoped, not target-scoped, so the
// two copies can't share one declaration. Same convention the rest of this
// module already follows for its App Group filenames.
private let pendingAddTasksFileName = "widget_pending_add_tasks.json"

private func pendingAddTasksFileURL() -> URL? {
    guard let containerURL = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: appGroupID
    ) else {
        return nil
    }
    return containerURL
        .appendingPathComponent("Library/Application Support", isDirectory: true)
        .appendingPathComponent(pendingAddTasksFileName)
}

/// Appends a title to the queue. **The read and the write are one
/// coordinated write** (`coordinatedQueueWrite`, WatchSession.swift), as are
/// the watch's "add" appends (WatchSession's `appendToQueue`) and the app's
/// drain (`drainPendingAddTasks`): each reads the whole file and writes it
/// back or deletes it, so two at once would write over each other's title, or
/// delete one appended between the drain's read and its delete.
private func addPendingTaskTitle(_ title: String) {
    guard let fileURL = pendingAddTasksFileURL() else { return }
    coordinatedQueueWrite(fileURL) { url in
        var titles: [String] = []
        if let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode([String].self, from: data) {
            titles = decoded
        }
        titles.append(title)
        guard let data = try? JSONEncoder().encode(titles) else { return }
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try? data.write(to: url, options: .atomic)
    }
}

// Backs the Action Button (and Siri, and the Shortcuts app) via the
// AppShortcut declared below, and is a Siri tool (SiriQuestionIntents.swift).
// Swift has no way to reach the app's SQLite database or the
// recurrence/streak/chain logic that addTask() runs in JS, so the app adds the
// task (SiriRequests.swift) and says so, without coming to the front. No
// navigation, no sheet: the whole point is a task captured without looking at
// the screen. `dundundun://add?title=…` asks first (handleIncomingUrl in
// deepLinks.ts), because any web page can open a link.
//
// A title alone is written to the queue first, then the app is asked to drain
// it (processPendingAddTasks in widgetSync.ts), so it can't be lost. One with a
// project or a day goes to the app directly, because which project was meant
// may have to be asked. If the app never answers that, the title is queued by
// itself and Siri says what was left off.
@AppIntent(.tool)
struct AddTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Add Task"
    static var description = IntentDescription(
        "Adds a task to the person's to-do list in dundundun, or to one of their projects or lists there. Not for groceries."
    )

    @Parameter(
        title: "Task",
        description: "What to do, in the person's own words, without the project or the day",
        requestValueDialog: IntentDialog("What do you want to add?")
    )
    var title: String

    @Parameter(
        title: "Project",
        description: "The name of the project or list to add it to. Leave empty when the person didn't name one."
    )
    var project: String?

    @Parameter(
        title: "When",
        description: "The day to do it, with a time or a repeat if one was said, in plain words, such as \"tomorrow at 3 PM\", \"Friday\", \"January 5\" or \"every Monday\". Leave empty when the person didn't say."
    )
    var when: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$title)") {
            \.$project
            \.$when
        }
    }

    init() {}

    init(title: String) {
        self.title = title
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            let say = "Nothing was said, so nothing was added."
            return .result(value: say, dialog: siriDialog(say))
        }
        guard Self.isSaid(project) || Self.isSaid(when) else {
            addPendingTaskTitle(trimmed)
            let say = await siriCapture("task", done: "Added “\(trimmed)”.")
            return .result(value: say, dialog: siriDialog(say))
        }

        let request = SiriRequest(kind: "addTask", title: trimmed, project: project, when: when)
        let outcome = try await siriAnswer(request) {
            try await $project.requestDisambiguation(among: $0, dialog: $1)
        }
        // Withdrawn before the app took it, so queueing the title can't add it twice.
        if case .notTaken = outcome {
            addPendingTaskTitle(trimmed)
            let left = [Self.isSaid(project) ? "project" : nil, Self.isSaid(when) ? "day" : nil]
                .compactMap { $0 }
                .joined(separator: " or ")
            let say = "dundundun didn’t answer, so “\(trimmed)” is saved without its \(left). It’ll be there the next time you open the app."
            return .result(value: say, dialog: siriDialog(say))
        }
        let say = siriWords(outcome)
        return .result(value: say, dialog: siriDialog(say))
    }

    private static func isSaid(_ text: String?) -> Bool {
        !(text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

// Donates AddTaskIntent to the system so it's selectable directly — no
// Shortcut to build first — from the Shortcuts app, Siri, and (the point of
// this file) iOS 17+'s Action Button "Shortcut" picker. The phrase leaves the
// title unfilled, which is what makes Siri prompt with the intent's own
// requestValueDialog and take the answer by voice — a double-press of the
// Action Button, spoken title, done. It can't interpolate \.$title into the
// phrase to take the title inline instead: App Shortcut phrases only accept
// AppEntity/AppEnum parameters, and title is a free-text String, so Xcode's
// ExtractAppIntentsMetadata archive step rejects it ("AppEntity and AppEnum
// are the only allowed types for title").
//
// The two disposal shortcuts below take the opposite shape, and the contrast is
// the thing to read before adding a third. Each presets its own outcome on
// MarkDisposedIntent (see MarkDisposedIntent.swift) so the phrase spells that
// half out and interpolates only the item — which it *can* interpolate, because
// the item is an AppEntity and this title is not. One sentence, no follow-up
// question. Splitting them this way rather than interpolating the outcome enum
// too is what keeps "used up" and "gone bad" sounding like things people say
// instead of a form being filled in.
struct DundundunShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddTaskIntent(),
            phrases: [
                "Add a task in \(.applicationName)",
            ],
            shortTitle: "Add Task",
            systemImageName: "square.and.pencil"
        )
        AppShortcut(
            intent: MarkDisposedIntent(outcome: .usedUp),
            phrases: [
                "Mark \(\.$item) as used up in \(.applicationName)",
                "I used up \(\.$item) in \(.applicationName)",
            ],
            shortTitle: "Mark Used Up",
            systemImageName: "checkmark.circle"
        )
        AppShortcut(
            intent: MarkDisposedIntent(outcome: .spoiled),
            phrases: [
                "Mark \(\.$item) as gone bad in \(.applicationName)",
            ],
            shortTitle: "Mark Gone Bad",
            systemImageName: "trash"
        )
        // The medication is an AppEntity (LogMedicationIntent.swift), so it can
        // be said inside the sentence, the same way the pantry item is above.
        AppShortcut(
            intent: LogMedicationIntent(),
            phrases: [
                "Log \(\.$medication) in \(.applicationName)",
                "I took \(\.$medication) in \(.applicationName)",
            ],
            shortTitle: "Log a Dose",
            systemImageName: "pills"
        )
        // Free text again, so no parameter in the phrase: Siri asks what the
        // dream was (LogDreamIntent.swift), the same way Add Task asks.
        AppShortcut(
            intent: LogDreamIntent(),
            phrases: [
                "Log a dream in \(.applicationName)",
                "Write down a dream in \(.applicationName)",
            ],
            shortTitle: "Log a Dream",
            systemImageName: "moon.stars"
        )
        // Free text again: Siri asks what was eaten (LogFoodIntent.swift).
        AppShortcut(
            intent: LogFoodIntent(),
            phrases: [
                "Log food in \(.applicationName)",
                "Log a meal in \(.applicationName)",
            ],
            shortTitle: "Log Food",
            systemImageName: "fork.knife"
        )
        // Nothing to fill in: which workout "my workout" is gets worked out in
        // the app (StartWorkoutIntent.swift).
        AppShortcut(
            intent: StartWorkoutIntent(),
            phrases: [
                "Start my workout in \(.applicationName)",
                "Start a workout in \(.applicationName)",
            ],
            shortTitle: "Start Workout",
            systemImageName: "dumbbell.fill"
        )
        // Free text again, so no parameter in the phrase: Siri asks what to
        // write down (LogJournalIntent.swift), the same way the dream does.
        AppShortcut(
            intent: LogJournalIntent(),
            phrases: [
                "Write in my journal in \(.applicationName)",
                "Log a journal entry in \(.applicationName)",
            ],
            shortTitle: "Log a Journal Entry",
            systemImageName: "book"
        )
        // Nothing to fill in: one glass, the size set in the app
        // (ShortcutActionIntents.swift).
        AppShortcut(
            intent: LogWaterIntent(),
            phrases: [
                "Log water in \(.applicationName)",
                "Log a glass of water in \(.applicationName)",
            ],
            shortTitle: "Log Water",
            systemImageName: "drop"
        )
        // Free text again: Siri asks what to add (ShortcutActionIntents.swift).
        //
        // That makes ten, which is as many App Shortcuts as an app may have
        // (the build fails past it). Log Mood, Open Screen and Start a Routine
        // (StartRoutineIntent, whose phrase "Start Push A in dundundun" gave way
        // to the journal's) are Shortcuts app actions with no phrase for that
        // reason; a new phrase here has to replace one.
        AppShortcut(
            intent: AddGroceryItemIntent(),
            phrases: [
                "Add to my grocery list in \(.applicationName)",
                "Add groceries in \(.applicationName)",
            ],
            shortTitle: "Add to Grocery List",
            systemImageName: "cart.badge.plus"
        )
    }
}
