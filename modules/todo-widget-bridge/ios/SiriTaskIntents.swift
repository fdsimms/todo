import AppIntents
import Foundation

// Changing a task by saying its name, and adding a gift idea for somebody.
//
// The name is free text rather than an entity with a query over an index file,
// which is how the pantry and medications are heard: the app matches it itself
// (src/utils/siriNames.ts), against the tasks as they are now rather than a
// list written earlier. When several match, the app sends them back as options
// and the parameter asks which. A near miss is named and never acted on.
//
// `description` on each parameter is what Siri fills it from, so it says what
// the words should look like. See SiriQuestionIntents.swift for what `.tool` is.

@AppIntent(.tool)
struct CheckOffTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Check Off Task"
    static var description = IntentDescription(
        "Marks one of the person's to-do tasks as done. For a task with a daily target, counts one toward it."
    )

    @Parameter(
        title: "Task",
        description: "The name of the task, or enough of it to tell which one, in the person's own words",
        requestValueDialog: IntentDialog("Which task?")
    )
    var task: String

    static var parameterSummary: some ParameterSummary {
        Summary("Check off \(\.$task)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let outcome = try await siriAnswer(SiriRequest(kind: "completeTask", task: task)) {
            try await $task.requestDisambiguation(among: $0, dialog: $1)
        }
        let say = siriWords(outcome)
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct MoveTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Move Task"
    static var description = IntentDescription(
        "Moves one of the person's to-do tasks to another day, with a part of the day if one was said."
    )

    @Parameter(
        title: "Task",
        description: "The name of the task, or enough of it to tell which one, in the person's own words",
        requestValueDialog: IntentDialog("Which task?")
    )
    var task: String

    @Parameter(
        title: "When",
        description: "The day to move it to, in plain words, such as \"tomorrow\", \"Friday\", \"January 5\" or \"tomorrow afternoon\"",
        requestValueDialog: IntentDialog("When do you want to do it?")
    )
    var when: String

    static var parameterSummary: some ParameterSummary {
        Summary("Move \(\.$task) to \(\.$when)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let outcome = try await siriAnswer(SiriRequest(kind: "moveTask", when: when, task: task)) {
            try await $task.requestDisambiguation(among: $0, dialog: $1)
        }
        let say = siriWords(outcome)
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct AddToTargetIntent: AppIntent {
    static var title: LocalizedStringResource = "Add to Target"
    static var description = IntentDescription(
        "Counts progress on a task that has a target to reach, such as drinking 8 glasses of water or reading 3 chapters."
    )

    @Parameter(
        title: "Task",
        description: "The name of the task with the target, or enough of it to tell which one",
        requestValueDialog: IntentDialog("Which target?")
    )
    var task: String

    // The top of the range is SIRI_MAX_UNITS in src/utils/siriRequests.ts.
    @Parameter(
        title: "Amount",
        description: "How many to add, as a whole number from 1 to 20. One unless the person said a number.",
        default: 1,
        inclusiveRange: (1, 20)
    )
    var amount: Int

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$amount) to \(\.$task)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let outcome = try await siriAnswer(SiriRequest(kind: "logUnit", task: task, amount: amount)) {
            try await $task.requestDisambiguation(among: $0, dialog: $1)
        }
        let say = siriWords(outcome)
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct AddGiftIdeaIntent: AppIntent {
    static var title: LocalizedStringResource = "Add Gift Idea"
    static var description = IntentDescription(
        "Writes down a gift idea for one of the people the person keeps notes on in dundundun."
    )

    @Parameter(
        title: "Person",
        description: "Who the gift is for, by name or nickname, such as \"Mom\"",
        requestValueDialog: IntentDialog("Who is it for?")
    )
    var person: String

    @Parameter(
        title: "Gift Idea",
        description: "What the gift could be, in the person's own words",
        requestValueDialog: IntentDialog("What’s the idea?")
    )
    var idea: String

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$idea) as a gift idea for \(\.$person)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let outcome = try await siriAnswer(SiriRequest(kind: "giftIdea", person: person, idea: idea)) {
            try await $person.requestDisambiguation(among: $0, dialog: $1)
        }
        let say = siriWords(outcome)
        return .result(value: say, dialog: siriDialog(say))
    }
}
