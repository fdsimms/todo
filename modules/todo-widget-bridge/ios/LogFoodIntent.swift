import AppIntents
import Foundation

// "Hey Siri, log food in dundundun." (or the Action Button, or Shortcuts)
//
// LogDreamIntent.swift's shape, pointed at the food log: the words are free
// text, so the phrase cannot carry them (App Shortcut phrases take only
// AppEntity/AppEnum parameters) and Siri asks "What did you eat?" with the
// intent's own requestValueDialog instead.
//
// perform() queues the description with the moment it was said, then has the
// app hand it to the offline meal queue (processPendingFoods in
// src/utils/widgetSync.ts) and says so, without opening it (`siriCapture`,
// SiriRequests.swift). Nothing is logged here or
// by that drain: the queue estimates the meal and a person confirms it on the
// Food log screen, the rule src/utils/estimateQueue.ts states.
private enum PendingFoodStore {
    // Must match the same literals in TodoWidgetBridgeModule.swift, which
    // drains the file. File-scoped `private`, so each file keeps its own copy,
    // as the rest of this module does.
    static let appGroupID = "group.com.fdsimms.dundundun"
    static let pendingFileName = "pending_foods.json"

    struct PendingFood: Codable {
        let text: String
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

    static func append(_ food: PendingFood) {
        guard let fileURL = fileURL() else { return }
        // One coordinated write with the app's drain, which can run at any moment
        // now that these are applied as they are asked for (WatchSession.swift).
        coordinatedQueueWrite(fileURL) { url in
            var queued: [PendingFood] = []
            if let data = try? Data(contentsOf: url),
               let decoded = try? JSONDecoder().decode([PendingFood].self, from: data) {
                queued = decoded
            }
            queued.append(food)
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
struct LogFoodIntent: AppIntent {
    static var title: LocalizedStringResource = "Log Food"
    static var description = IntentDescription("Writes down a meal or snack the person ate, for their food log. Not for water.")

    @Parameter(
        title: "Food",
        description: "What was eaten and how much, in the person's own words, such as \"two eggs and toast\"",
        requestValueDialog: IntentDialog("What did you eat?")
    )
    var food: String

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$food)")
    }

    init() {}

    init(food: String) {
        self.food = food
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let trimmed = food.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            let say = "Nothing was said, so nothing was added."
            return .result(value: say, dialog: siriDialog(say))
        }
        PendingFoodStore.append(
            PendingFoodStore.PendingFood(
                text: trimmed,
                at: ISO8601DateFormatter().string(from: Date())
            )
        )
        let say = await siriCapture("food", done: "Saved. Check it on the Food log screen to finish logging it.")
        return .result(value: say, dialog: siriDialog(say))
    }
}
