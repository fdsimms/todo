import AppIntents
import Foundation

// Questions Siri answers from the app without opening it.
//
// Each is a `.tool` (Siri AI, iOS 27.3): Siri picks one from its title and
// description and fills the parameters from what was said, so those are written
// for something that has never seen the app. On an older iOS they are ordinary
// actions in the Shortcuts app. The words come from src/utils/siriAnswers.ts by
// way of SiriRequests.swift, and are returned as a value too, since Siri may
// word its own answer rather than speak the dialog.
//
// What somebody takes, eats and weighs is asked for behind an unlocked phone
// (`authenticationPolicy`). Tasks and meals are not: they are what the widgets
// already show.

@AppIntent(.tool)
struct NextTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "What’s Next Today"
    static var description = IntentDescription(
        "Says the next task on the person's to-do list for today, and how many are left after it."
    )

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let say = siriWords(await SiriRequests.shared.ask(SiriRequest(kind: "nextTask")))
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct LastDoseIntent: AppIntent {
    static var title: LocalizedStringResource = "Last Dose"
    static var description = IntentDescription(
        "Says when the person last logged taking a medication, how much, and when the next dose is within the limit they set."
    )
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(
        title: "Medication",
        description: "The medication to look up, by the name the person logged it with",
        requestValueDialog: IntentDialog("Which medication?")
    )
    var medication: MedicationEntity

    static var parameterSummary: some ParameterSummary {
        Summary("When did I last take \(\.$medication)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let request = SiriRequest(kind: "lastDose", medicationId: medication.id, name: medication.name)
        let say = siriWords(await SiriRequests.shared.ask(request))
        return .result(value: say, dialog: siriDialog(say))
    }
}

// The raw values are MEAL_SLOTS in src/types/mealPlan.ts.
enum MealSlotAppEnum: String, AppEnum {
    case breakfast
    case lunch
    case dinner
    case snack

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Meal"

    static var caseDisplayRepresentations: [MealSlotAppEnum: DisplayRepresentation] = [
        .breakfast: "Breakfast",
        .lunch: "Lunch",
        .dinner: "Dinner",
        .snack: "Snack",
    ]
}

// The raw values are `SiriDay` in src/utils/siriRequests.ts. A day rather than
// a date: the app's day starts at an hour the person sets, so which date "today"
// is at 1 AM is the app's to say.
enum SiriDayAppEnum: String, AppEnum {
    case today
    case tomorrow

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Day"

    static var caseDisplayRepresentations: [SiriDayAppEnum: DisplayRepresentation] = [
        .today: "Today",
        .tomorrow: "Tomorrow",
    ]
}

@AppIntent(.tool)
struct PlannedMealIntent: AppIntent {
    static var title: LocalizedStringResource = "What’s Planned to Eat"
    static var description = IntentDescription(
        "Says which meals are on the person's meal plan for today or tomorrow, such as what is for dinner."
    )

    @Parameter(title: "Meal", description: "Which meal of the day. Leave empty for every meal planned that day.")
    var slot: MealSlotAppEnum?

    @Parameter(title: "Day", description: "Today or tomorrow", default: .today)
    var day: SiriDayAppEnum

    static var parameterSummary: some ParameterSummary {
        Summary("What’s planned for \(\.$slot) \(\.$day)")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let request = SiriRequest(kind: "meal", slot: slot?.rawValue, day: day.rawValue)
        let say = siriWords(await SiriRequests.shared.ask(request))
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct NutritionTodayIntent: AppIntent {
    static var title: LocalizedStringResource = "Nutrition Today"
    static var description = IntentDescription(
        "Says how much of a nutrient, calories or water the person has logged today, and how much is left before the target or limit they set."
    )
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(
        title: "Nutrient",
        description: "The nutrient to look up, such as sodium, protein, added sugar, calories or water. Leave empty for all of the person's daily limits."
    )
    var nutrient: String?

    static var parameterSummary: some ParameterSummary {
        Summary("How much \(\.$nutrient) today")
    }

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let say = siriWords(await SiriRequests.shared.ask(SiriRequest(kind: "nutrition", nutrient: nutrient)))
        return .result(value: say, dialog: siriDialog(say))
    }
}

@AppIntent(.tool)
struct UseUpFoodIntent: AppIntent {
    static var title: LocalizedStringResource = "Food to Use Up"
    static var description = IntentDescription(
        "Says which food in the person's pantry, fridge and leftovers needs using up soonest."
    )

    init() {}

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let say = siriWords(await SiriRequests.shared.ask(SiriRequest(kind: "useUp")))
        return .result(value: say, dialog: siriDialog(say))
    }
}
