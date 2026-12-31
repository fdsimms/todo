import AppIntents
import Foundation

// "Hey Siri, log a dream in dundundun." (or the Action Button, or Shortcuts)
//
// AddTaskIntent.swift's shape, pointed at the dream log: the words are free
// text, so the phrase cannot carry them (App Shortcut phrases take only
// AppEntity/AppEnum parameters) and Siri asks "What did you dream?" with the
// intent's own requestValueDialog instead.
//
// perform() queues the dream with the moment it was said, then has the app
// write it (processPendingDreams in src/utils/widgetSync.ts) and says so,
// without opening it (`siriCapture`, SiriRequests.swift). The moment travels
// with it so a dream said on waking files under that day however long the app
// takes to get round to it. Nothing here reads the journal, and the app
// navigates nowhere, so the journal's Face ID lock stays closed: this can only
// add.
private enum PendingDreamStore {
    // Must match the same literals in TodoWidgetBridgeModule.swift, which
    // drains the file. File-scoped `private`, so each file keeps its own copy,
    // as the rest of this module does.
    static let appGroupID = "group.com.fdsimms.dundundun"
    static let pendingFileName = "pending_dreams.json"

    // `kind` is carried, never written here: LogJournalIntent.swift shares this
    // file and tags its records "journal". append() re-encodes the whole queue,
    // so a struct that dropped the field would turn a journal entry waiting
    // beside this dream into a dream.
    struct PendingDream: Codable {
        let text: String
        let at: String
        let kind: String?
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

    static func append(_ dream: PendingDream) {
        guard let fileURL = fileURL() else { return }
        // One coordinated write with the app's drain, which can run at any moment
        // now that these are applied as they are asked for (WatchSession.swift).
        coordinatedQueueWrite(fileURL) { url in
            var queued: [PendingDream] = []
            if let data = try? Data(contentsOf: url),
               let decoded = try? JSONDecoder().decode([PendingDream].self, from: data) {
                queued = decoded
            }
            queued.append(dream)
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
struct LogDreamIntent: AppIntent {
    static var title: LocalizedStringResource = "Log a Dream"
    static var description = IntentDescription("Writes down a dream in the person's dream log.")

    // The journal stays behind an unlocked phone, as it does in the app.
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(
        title: "Dream",
        description: "What happened in the dream, in the person's own words",
        requestValueDialog: IntentDialog("What did you dream?")
    )
    var dream: String

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$dream)")
    }

    init() {}

    init(dream: String) {
        self.dream = dream
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let trimmed = dream.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            let say = "Nothing was said, so nothing was added."
            return .result(value: say, dialog: siriDialog(say))
        }
        PendingDreamStore.append(
            PendingDreamStore.PendingDream(
                text: trimmed,
                at: ISO8601DateFormatter().string(from: Date()),
                kind: nil
            )
        )
        let say = await siriCapture("journal", done: "Saved your dream.")
        return .result(value: say, dialog: siriDialog(say))
    }
}
