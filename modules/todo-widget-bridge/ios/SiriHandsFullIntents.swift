import AppIntents
import Foundation

// The things said with full hands: at the stove, between sets, and in a store.
//
// iOS lets these go without the app's name while dundundun is on the screen or
// has a Live Activity running, which a cook timer, a workout and a shopping
// trip each have, so "next step" is the whole sentence. The app knows which
// dish, which set and which list; nothing here asks. See
// SiriQuestionIntents.swift for what `.tool` is.

// The raw values are `CookMove` in src/utils/siriRequests.ts.
enum CookMoveAppEnum: String, AppEnum {
    case next
    case back
    case again = "repeat"

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Step"

    static var caseDisplayRepresentations: [CookMoveAppEnum: DisplayRepresentation] = [
        .next: "Next step",
        .back: "Previous step",
        .again: "This step again",
    ]
}

@AppIntent(.tool)
struct CookStepIntent: AppIntent {
    static var title: LocalizedStringResource = "Cooking Step"
    static var description = IntentDescription(
        "Reads out a step of the recipe the person is cooking right now, and moves the recipe to it: the next step, the previous one, or the current one again."
    )

    @Parameter(
        title: "Step",
        description: "Which step to read: the next one, the previous one, or the current one again",
        default: .next
    )
    var move: CookMoveAppEnum

    static var parameterSummary: some ParameterSummary {
        Summary("Read \(\.$move)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let say = siriWords(await SiriRequests.shared.ask(SiriRequest(kind: "cookStep", move: move.rawValue)))
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct CookAmountIntent: AppIntent {
    static var title: LocalizedStringResource = "Ingredient Amount"
    static var description = IntentDescription(
        "Says how much of an ingredient goes in the recipe the person is cooking right now."
    )

    @Parameter(
        title: "Ingredient",
        description: "The ingredient to look up, such as flour or olive oil",
        requestValueDialog: IntentDialog("Which ingredient?")
    )
    var ingredient: String

    static var parameterSummary: some ParameterSummary {
        Summary("How much \(\.$ingredient)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let say = siriWords(await SiriRequests.shared.ask(SiriRequest(kind: "cookAmount", ingredient: ingredient)))
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct LogSetIntent: AppIntent {
    static var title: LocalizedStringResource = "Log a Set"
    static var description = IntentDescription(
        "Marks the next set of the workout in progress as done, with the reps and weight the person said, and says what the next set is."
    )

    @Parameter(title: "Reps", description: "How many reps were done. Leave empty to keep the number planned for the set.")
    var reps: Int?

    // No unit asked for: it is the one the person's workouts are kept in.
    @Parameter(
        title: "Weight",
        description: "The weight that was lifted, as a plain number in the unit the person logs workouts in. Leave empty to keep the weight planned for the set."
    )
    var weight: Double?

    static var parameterSummary: some ParameterSummary {
        Summary("Log a set of \(\.$reps) reps at \(\.$weight)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let say = siriWords(await SiriRequests.shared.ask(SiriRequest(kind: "logSet", reps: reps, weight: weight)))
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct GotGroceryIntent: AppIntent {
    static var title: LocalizedStringResource = "Got a Grocery Item"
    static var description = IntentDescription(
        "Checks an item off the person's grocery list because they have picked it up in the store."
    )

    @Parameter(
        title: "Item",
        description: "The item on the grocery list, such as milk",
        requestValueDialog: IntentDialog("What did you get?")
    )
    var item: String

    static var parameterSummary: some ParameterSummary {
        Summary("Check \(\.$item) off the grocery list")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let outcome = try await siriAnswer(SiriRequest(kind: "gotGrocery", item: item)) {
            try await $item.requestDisambiguation(among: $0, dialog: $1)
        }
        let say = siriWords(outcome)
        return .result(value: say, dialog: siriDialog(say))
    }
}
