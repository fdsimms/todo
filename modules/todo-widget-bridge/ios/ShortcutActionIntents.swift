import AppIntents
import Foundation

// Log Water, Log Mood, Add to Grocery List and Open Screen: four Shortcuts
// actions that share one queue.
//
// Each is LogFoodIntent.swift's shape: perform() appends a record with the
// moment it was asked, and the app acts on it (processPendingShortcutActions in
// src/utils/widgetSync.ts, parsed by src/utils/shortcutQueue.ts). One file and
// one queue rather than four, because the records are tiny and the app handles
// them in order. The three that log something answer without opening the app
// (`siriCapture`, SiriRequests.swift); Open Screen opens it, and so does Log
// Mood when no mood was given.
//
// All four are Siri tools (SiriQuestionIntents.swift). Only Log Water and Add
// to Grocery List are in DundundunShortcuts too: an app may have at most 10 App
// Shortcuts, and those two make it ten.
//
// Written without a compiler, copying LogFoodIntent.swift and
// MarkDisposedIntent.swift's AppEnum line for line; a build is the first
// check on it.
private enum PendingShortcutActionStore {
    // Must match the same literals in TodoWidgetBridgeModule.swift, which
    // drains the file. File-scoped `private`, so each file keeps its own copy,
    // as the rest of this module does.
    static let appGroupID = "group.com.fdsimms.dundundun"
    static let pendingFileName = "pending_shortcut_actions.json"

    // `kind` is "water", "mood", "grocery" or "open". `value` is the mood
    // level, the item or the screen's route; `count` is the glasses of water.
    struct PendingAction: Codable {
        let kind: String
        let value: String?
        let count: Int?
        let at: String
    }

    static func fileURL() -> URL? {
        guard let containerURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
            return nil
        }
        return containerURL
            .appendingPathComponent("Library/Application Support", isDirectory: true)
            .appendingPathComponent(pendingFileName)
    }

    static func append(kind: String, value: String? = nil, count: Int? = nil) {
        guard let fileURL = fileURL() else { return }
        // One coordinated write with the app's drain, which can run at any moment
        // now that these are applied as they are asked for (WatchSession.swift).
        coordinatedQueueWrite(fileURL) { url in
            var queued: [PendingAction] = []
            if let data = try? Data(contentsOf: url),
               let decoded = try? JSONDecoder().decode([PendingAction].self, from: data) {
                queued = decoded
            }
            queued.append(PendingAction(
                kind: kind,
                value: value,
                count: count,
                at: ISO8601DateFormatter().string(from: Date())
            ))
            guard let data = try? JSONEncoder().encode(queued) else { return }
            try? FileManager.default.createDirectory(
                at: url.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            try? data.write(to: url, options: .atomic)
        }
    }
}

@AppIntent(.tool)
struct LogWaterIntent: AppIntent {
    static var title: LocalizedStringResource = "Log Water"
    static var description = IntentDescription("Records glasses of water the person drank today.")

    // Optional so "log water" alone is one glass, the size set in the app.
    @Parameter(title: "Glasses", description: "How many glasses of water, as a whole number from 1 to 20. Leave empty for one glass.")
    var glasses: Int?

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$glasses) glasses of water")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let count = max(1, min(glasses ?? 1, 20))
        PendingShortcutActionStore.append(kind: "water", count: count)
        let say = await siriCapture("shortcut", done: "Logged your water.")
        return .result(value: say, dialog: siriDialog(say))
    }
}

// The five levels of MOOD_LEVELS in src/utils/moodLog.ts, labelled the same.
enum MoodLevelAppEnum: String, AppEnum {
    case veryLow = "1"
    case low = "2"
    case ok = "3"
    case good = "4"
    case veryGood = "5"

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Mood"

    static var caseDisplayRepresentations: [MoodLevelAppEnum: DisplayRepresentation] = [
        .veryLow: "Very low",
        .low: "Low",
        .ok: "OK",
        .good: "Good",
        .veryGood: "Very good",
    ]
}

@AppIntent(.tool)
struct LogMoodIntent: AppIntent {
    static var title: LocalizedStringResource = "Log Mood"
    static var description = IntentDescription("Records how the person feels right now, from very low to very good. Without a mood, opens the app to pick one.")

    // A mood is behind an unlocked phone, as it is in the app.
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    // In the background when a mood was given, in front to pick one when it
    // wasn't. Before iOS 26 an intent can't choose, so there it opens the app
    // either way, as it always has.
    static var openAppWhenRun: Bool = true

    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    @Parameter(title: "Mood", description: "How the person feels. Leave empty when they didn't say.")
    var mood: MoodLevelAppEnum?

    static var parameterSummary: some ParameterSummary {
        Summary("Log mood \(\.$mood)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        guard let mood else {
            // In front first: the queued record opens the mood log on whatever
            // screen the app is showing, so it's no use behind another app.
            if #available(iOS 26.0, *), systemContext.currentMode.canContinueInForeground {
                try await continueInForeground(nil, alwaysConfirm: false)
            }
            PendingShortcutActionStore.append(kind: "mood")
            SiriRequests.shared.tell(SiriRequest(kind: "capture", queue: "shortcut"))
            let say = "Pick a mood in dundundun."
            return .result(value: say, dialog: siriDialog(say))
        }
        PendingShortcutActionStore.append(kind: "mood", value: mood.rawValue)
        let say = await siriCapture("shortcut", done: "Logged your mood.")
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct AddGroceryItemIntent: AppIntent {
    static var title: LocalizedStringResource = "Add to Grocery List"
    static var description = IntentDescription("Adds an item to the person's grocery list.")

    // Free text, so the phrase can't carry it and Siri asks instead, the way
    // AddTaskIntent asks for a title.
    @Parameter(
        title: "Item",
        description: "The item to buy, with an amount if one was said, such as \"2 cans of black beans\"",
        requestValueDialog: IntentDialog("What do you want to add?")
    )
    var item: String

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$item) to the grocery list")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let trimmed = item.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            let say = "Nothing was said, so nothing was added."
            return .result(value: say, dialog: siriDialog(say))
        }
        PendingShortcutActionStore.append(kind: "grocery", value: trimmed)
        let say = await siriCapture("shortcut", done: "Added \(trimmed) to your grocery list.")
        return .result(value: say, dialog: siriDialog(say))
    }
}

// The screens Open Screen offers, by the route the app names them with. The
// app still checks each one is reachable when it lands (a switched-off area
// stays shut), so a case here is an offer, not a promise.
enum AppScreenAppEnum: String, AppEnum {
    case today = "Today"
    case groceries = "Groceries"
    case projects = "Projects"
    case recipes = "Recipes"
    case mealPlan = "MealPlan"
    case foodLog = "FoodLog"
    case calendar = "Calendar"
    case logbook = "Logbook"
    case stats = "Stats"
    case mood = "Mood"
    case medications = "Medications"
    case journal = "Journal"
    case weight = "Weight"
    case sleep = "Sleep"
    case workouts = "Workouts"
    case people = "People"
    case search = "Search"

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Screen"

    static var caseDisplayRepresentations: [AppScreenAppEnum: DisplayRepresentation] = [
        .today: "Today",
        .groceries: "Groceries",
        .projects: "Projects",
        .recipes: "Recipes",
        .mealPlan: "Meal plan",
        .foodLog: "Food log",
        .calendar: "Calendar",
        .logbook: "Logbook",
        .stats: "Stats",
        .mood: "Mood",
        .medications: "Medications",
        .journal: "Journal",
        .weight: "Weight",
        .sleep: "Sleep",
        .workouts: "Workouts",
        .people: "People",
        .search: "Search",
    ]
}

@AppIntent(.tool)
struct OpenScreenIntent: AppIntent {
    static var title: LocalizedStringResource = "Open Screen"
    static var description = IntentDescription("Opens dundundun on one of its screens, such as the calendar, the meal plan or the grocery list.")

    static var openAppWhenRun: Bool = true

    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "Screen", description: "Which screen to open")
    var screen: AppScreenAppEnum

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$screen)")
    }

    init() {}

    func perform() async throws -> some IntentResult {
        PendingShortcutActionStore.append(kind: "open", value: screen.rawValue)
        SiriRequests.shared.tell(SiriRequest(kind: "capture", queue: "shortcut"))
        return .result()
    }
}
