import AppIntents
import Foundation

// The Medications widget's button (`Button(intent:)` in
// TodoMedicationWidget.swift): records one medication again, in the amount
// taken last time. It queues the dose and opens the app, which records it
// (processPendingDoses in src/utils/widgetSync.ts), checks the limit you set
// and the supply, and writes a fresh snapshot back to the widget.
//
// Its own intent rather than LogMedicationIntent, which is a Siri tool and
// answers without opening the app: that one leans on files only the app has,
// and this one compiles into the widget as well, for the reason
// CompleteTaskIntent.swift gives. So everything it needs is private to this
// file, the coordinated write included.
private enum DoseButtonQueue {
    // Must match the same literals in LogMedicationIntent.swift, which appends
    // to the same file, and TodoWidgetBridgeModule.swift, which drains it.
    static let appGroupID = "group.com.fdsimms.dundundun"
    static let fileName = "pending_doses.json"

    struct PendingDose: Codable {
        let id: String
        let name: String
        let at: String
    }

    static func append(_ dose: PendingDose) {
        guard let containerURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
            return
        }
        let fileURL = containerURL
            .appendingPathComponent("Library/Application Support", isDirectory: true)
            .appendingPathComponent(fileName)
        coordinatedWrite(fileURL) { url in
            var queued: [PendingDose] = []
            if let data = try? Data(contentsOf: url),
               let decoded = try? JSONDecoder().decode([PendingDose].self, from: data) {
                queued = decoded
            }
            queued.append(dose)
            guard let data = try? JSONEncoder().encode(queued) else { return }
            try? FileManager.default.createDirectory(
                at: url.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            try? data.write(to: url, options: .atomic)
        }
    }

    /// The app's `coordinatedQueueWrite` (WatchSession.swift), which the widget
    /// doesn't compile. See there for why the body still runs without the lock.
    private static func coordinatedWrite(_ url: URL, _ body: (URL) -> Void) {
        var ran = false
        var error: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: [], error: &error) { coordinated in
            ran = true
            body(coordinated)
        }
        if !ran { body(url) }
    }
}

struct LogDoseButtonIntent: AppIntent {
    static var title: LocalizedStringResource = "Log Dose"
    static var isDiscoverable: Bool = false

    // The same pair CompleteTaskIntent carries, for the same reason.
    static var openAppWhenRun: Bool = true

    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "Medication ID")
    var medicationId: String

    @Parameter(title: "Medication Name")
    var name: String

    init() {}

    init(medicationId: String, name: String) {
        self.medicationId = medicationId
        self.name = name
    }

    func perform() async throws -> some IntentResult {
        DoseButtonQueue.append(
            DoseButtonQueue.PendingDose(
                id: medicationId,
                name: name,
                at: ISO8601DateFormatter().string(from: Date())
            )
        )
        return .result()
    }
}
