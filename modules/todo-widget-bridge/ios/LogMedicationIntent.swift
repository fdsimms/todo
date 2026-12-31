import AppIntents
import Foundation

// "Hey Siri, log ibuprofen in dundundun."
//
// MarkDisposedIntent.swift's shape, pointed at the medication log: the
// medication is spoken inside the phrase, so it has to be an AppEntity, and its
// query reads an index the app writes into the App Group
// (src/utils/medicationIndex.ts → writeMedicationIndex in
// TodoWidgetBridgeModule.swift), since nothing here can open the app's SQLite.
//
// perform() queues the dose with the moment it was asked for, then has the app
// record it (processPendingDoses in src/utils/widgetSync.ts) and says what was
// recorded, without opening it (`siriCapture`, SiriRequests.swift). The moment
// travels with it because "6 hours apart" is measured from when the dose was
// taken, not from when the app got round to recording it. The app fills in the
// amount from the last dose recorded, the same as the Medications screen's
// quick button. It asks no limit question: the person already asked for the
// dose, and a question after the fact can't un-take it (see
// processPendingDoses).
//
// The Medications widget's button has an intent of its own
// (LogDoseButtonIntent.swift), which opens the app and appends to the same
// queue. This one is a Siri tool and compiles only into the app.
private enum MedicationIndexStore {
    // Must match the same literals in TodoWidgetBridgeModule.swift, which
    // writes the first and drains the second, and the queue's in
    // LogDoseButtonIntent.swift. File-scoped `private`, so each
    // file keeps its own copy, as the rest of this module does.
    static let appGroupID = "group.com.fdsimms.dundundun"
    static let indexFileName = "siri_medication_index.json"
    static let pendingFileName = "pending_doses.json"

    struct Entry: Codable {
        let id: String
        let name: String
    }

    struct PendingDose: Codable {
        let id: String?
        let name: String
        let at: String
    }

    static func fileURL(_ name: String) -> URL? {
        guard let containerURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
            return nil
        }
        return containerURL
            .appendingPathComponent("Library/Application Support", isDirectory: true)
            .appendingPathComponent(name)
    }

    static func entries() -> [Entry] {
        guard let fileURL = fileURL(indexFileName),
              let data = try? Data(contentsOf: fileURL),
              let decoded = try? JSONDecoder().decode([Entry].self, from: data) else {
            return []
        }
        return decoded
    }

    static func append(_ dose: PendingDose) {
        guard let fileURL = fileURL(pendingFileName) else { return }
        // One coordinated write with the app's drain, which can run at any moment
        // now that these are applied as they are asked for (WatchSession.swift).
        coordinatedQueueWrite(fileURL) { url in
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
}

/// Lowercased and trimmed. No plural stripping, unlike the pantry's: a
/// medication name ending in "s" is usually just its name ("Lexapros" is not
/// something anybody says), and the JS side re-resolves the spoken name with
/// the log's own key anyway.
private func medicationSpokenKey(_ raw: String) -> String {
    raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
}

struct MedicationEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Medication"
    static var defaultQuery = MedicationQuery()

    var id: String
    var name: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)")
    }
}

struct MedicationQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [MedicationEntity] {
        let wanted = Set(identifiers)
        return MedicationIndexStore.entries()
            .filter { wanted.contains($0.id) }
            .map { MedicationEntity(id: $0.id, name: $0.name) }
    }

    func suggestedEntities() async throws -> [MedicationEntity] {
        MedicationIndexStore.entries().map { MedicationEntity(id: $0.id, name: $0.name) }
    }

    /// Every match in the best tier that has any, so two plausible matches are
    /// a question Siri asks rather than a choice made silently — the reason
    /// PantryItemQuery does the same.
    func entities(matching string: String) async throws -> [MedicationEntity] {
        let key = medicationSpokenKey(string)
        guard !key.isEmpty else { return [] }
        let entries = MedicationIndexStore.entries()

        let tiers: [(MedicationIndexStore.Entry) -> Bool] = [
            { medicationSpokenKey($0.name) == key },
            { medicationSpokenKey($0.name).hasPrefix(key) },
            { medicationSpokenKey($0.name).contains(key) },
        ]

        for matches in tiers.map({ predicate in entries.filter(predicate) }) where !matches.isEmpty {
            return matches.map { MedicationEntity(id: $0.id, name: $0.name) }
        }
        return []
    }
}

@AppIntent(.tool)
struct LogMedicationIntent: AppIntent {
    static var title: LocalizedStringResource = "Log a Dose"
    static var description = IntentDescription("Records that the person took a dose of a medication they have logged before, in the same amount as last time.")

    // What somebody takes is behind an unlocked phone, writing it included,
    // since the answer repeats it.
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(
        title: "Medication",
        description: "The medication that was taken, by the name the person logged it with",
        requestValueDialog: IntentDialog("Which medication?")
    )
    var medication: MedicationEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$medication)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        MedicationIndexStore.append(
            MedicationIndexStore.PendingDose(
                id: medication.id,
                name: medication.name,
                at: ISO8601DateFormatter().string(from: Date())
            )
        )
        let say = await siriCapture("dose", done: "Logged \(medication.name).")
        return .result(value: say, dialog: siriDialog(say))
    }
}
