import AppIntents
import WidgetKit

/// The configuration each widget is edited with (long-press → Edit Widget).
///
/// **Unverified signatures, flagged the way this repo asks.** `docs/arch`-style
/// verification against Apple's own docs was not possible when this was
/// written — `developer.apple.com` is unreachable from the sandbox this was
/// built in, so `AppIntentConfiguration`, `WidgetConfigurationIntent` and
/// `AppIntentTimelineProvider` are written from the documented iOS 17 shapes
/// rather than from a fetched declaration. `DynamicOptionsProvider.results()`
/// and `AppIntentTimelineProvider`'s three methods were confirmed from
/// secondary sources; the rest is the open risk. Nothing under `targets/` can
/// be compiled or type-checked from the sandbox either, so the first real check
/// on any of this is an EAS build.
///
/// **The options are read from the snapshot, not from the database.** An
/// extension cannot open the app's SQLite file (see `docs/native-targets.md`),
/// so the category and list names a picker offers are whatever the last
/// snapshot carried. That is also why the parameters are plain `String`s rather
/// than `AppEntity`s: what is stored is a name the widget matches against the
/// snapshot at render time, so a category deleted since the widget was
/// configured degrades to "nothing matches" rather than to a dangling entity.

/// The picker's own "don't filter" row.
///
/// Still offered as a row so the picker has an explicit "don't filter" choice,
/// but the parameters are optional (`String?`): an intent conforming to
/// `WidgetConfigurationIntent` must have only optional parameters or the
/// AppIntents metadata export fails the archive. Nil and this row mean the
/// same thing. A category genuinely named this would collide, and the cost is
/// that the widget shows every task, which is what the row says it does.
let allCategoriesOption = "All categories"
/// Likewise for the grocery list picker: follow whichever list the app has
/// open rather than pinning one.
let activeListOption = "Active list"

struct CategoryOptionsProvider: DynamicOptionsProvider {
    func results() async throws -> [String] {
        [allCategoriesOption] + (loadWidgetSnapshot().snapshot?.categories ?? [])
    }
}

struct GroceryListOptionsProvider: DynamicOptionsProvider {
    func results() async throws -> [String] {
        let names = loadWidgetSnapshot().snapshot?.groceries?.lists.map(\.name) ?? []
        return [activeListOption] + names
    }
}

struct TodayWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Today"
    static var description = IntentDescription("Pick which tasks this widget shows.")

    @Parameter(title: "Category", optionsProvider: CategoryOptionsProvider())
    var category: String?

    @Parameter(title: "Pinned only", default: false)
    var pinnedOnly: Bool

    /// One switch per header shortcut, all on by default: a widget placed before
    /// these existed decodes without them and takes the default, so it keeps its
    /// five. Turning all five off removes the shortcut row. A small widget has
    /// no room for shortcuts and shows none whatever these say.
    @Parameter(title: "Groceries shortcut", default: true)
    var showGroceriesShortcut: Bool

    @Parameter(title: "Meal plan shortcut", default: true)
    var showMealPlanShortcut: Bool

    @Parameter(title: "Mood shortcut", default: true)
    var showMoodShortcut: Bool

    @Parameter(title: "Food log shortcut", default: true)
    var showFoodLogShortcut: Bool

    @Parameter(title: "Add event shortcut", default: true)
    var showAddEventShortcut: Bool

    /// Nil means "every category", which is what the sentinel above stands for.
    var categoryFilter: String? {
        guard let category, !category.isEmpty, category != allCategoriesOption else { return nil }
        return category
    }
}

struct GroceryWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Groceries"
    static var description = IntentDescription("Pick which shopping list this widget shows.")

    @Parameter(title: "List", optionsProvider: GroceryListOptionsProvider())
    var list: String?

    /// Nil means "whichever list the app is on", which the snapshot writes first.
    var listFilter: String? {
        guard let list, !list.isEmpty, list != activeListOption else { return nil }
        return list
    }
}

enum KitchenWidgetMode: String, AppEnum {
    case meals
    case useUp
    case both

    static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Show")
    static var caseDisplayRepresentations: [KitchenWidgetMode: DisplayRepresentation] = [
        .meals: "Today’s meals",
        .useUp: "Use up soon",
        .both: "Both",
    ]
}

struct KitchenWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Kitchen"
    static var description = IntentDescription("Today’s meals, and what needs using up.")

    @Parameter(title: "Show", default: .both)
    var mode: KitchenWidgetMode
}


// ==== Links widget ====

/// Every screen the Links widget can point at. The raw value is the screen's
/// route, the word `dundundun://open?screen=` takes (`resolveScreen` in
/// src/utils/screenLinks.ts), so a tile's destination is its own raw value
/// and nothing here is a second copy of a URL. `src/__tests__/widgetLinks.test.ts`
/// reads this list and fails the build for a route the app can't resolve.
///
/// Declared in the order the widget fills when nothing is picked (`allCases`).
/// The display names are literals, not computed: the AppIntents metadata
/// extraction at archive time reads them statically.
enum LinksWidgetScreen: String, AppEnum {
    case today = "Today"
    case groceries = "Groceries"
    case recipes = "Recipes"
    case mealPlan = "MealPlan"
    case pantry = "Kitchen"
    case foodLog = "FoodLog"
    case projects = "Projects"
    case calendar = "Calendar"
    case search = "Search"
    case people = "People"
    case stacks = "Stacks"
    case templates = "Templates"
    case categories = "Categories"
    case tags = "Tags"
    case logbook = "Logbook"
    case stats = "Stats"
    case archived = "Archived"
    case activity = "UnattendedLog"
    case mood = "Mood"
    case insights = "Insights"
    case journal = "Journal"
    case dreams = "Dreams"
    case notes = "Notes"
    case sleep = "Sleep"
    case weight = "Weight"
    case bloodPressure = "BloodPressure"
    case medications = "Medications"
    case workouts = "Workouts"
    case symptoms = "Symptoms"
    case experiments = "Experiments"
    case reminders = "Reminders"
    case automations = "Automations"
    case rewards = "Rewards"
    case screenTime = "ScreenTime"
    case stuck = "Stuck"
    case backfill = "Backfill"

    static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Screen")
    static var caseDisplayRepresentations: [LinksWidgetScreen: DisplayRepresentation] = [
        .today: "Today",
        .groceries: "Groceries",
        .recipes: "Recipes",
        .mealPlan: "Meal plan",
        .pantry: "Pantry",
        .foodLog: "Food log",
        .projects: "Projects",
        .calendar: "Calendar",
        .search: "Search",
        .people: "People",
        .stacks: "Stacks",
        .templates: "Templates",
        .categories: "Categories",
        .tags: "Tags",
        .logbook: "Logbook",
        .stats: "Stats",
        .archived: "Archived",
        .activity: "Activity",
        .mood: "Mood",
        .insights: "Insights",
        .journal: "Journal",
        .dreams: "Dreams",
        .notes: "Notes",
        .sleep: "Sleep",
        .weight: "Weight",
        .bloodPressure: "Blood pressure",
        .medications: "Medications",
        .workouts: "Workouts",
        .symptoms: "Symptoms",
        .experiments: "Experiments",
        .reminders: "Reminders",
        .automations: "Automations",
        .rewards: "Rewards",
        .screenTime: "Screen time",
        .stuck: "Stuck",
        .backfill: "Backfill",
    ]

    /// The tile's label, the same words as the menu row.
    var label: String {
        switch self {
        case .today: return "Today"
        case .groceries: return "Groceries"
        case .recipes: return "Recipes"
        case .mealPlan: return "Meal plan"
        case .pantry: return "Pantry"
        case .foodLog: return "Food log"
        case .projects: return "Projects"
        case .calendar: return "Calendar"
        case .search: return "Search"
        case .people: return "People"
        case .stacks: return "Stacks"
        case .templates: return "Templates"
        case .categories: return "Categories"
        case .tags: return "Tags"
        case .logbook: return "Logbook"
        case .stats: return "Stats"
        case .archived: return "Archived"
        case .activity: return "Activity"
        case .mood: return "Mood"
        case .insights: return "Insights"
        case .journal: return "Journal"
        case .dreams: return "Dreams"
        case .notes: return "Notes"
        case .sleep: return "Sleep"
        case .weight: return "Weight"
        case .bloodPressure: return "Blood pressure"
        case .medications: return "Medications"
        case .workouts: return "Workouts"
        case .symptoms: return "Symptoms"
        case .experiments: return "Experiments"
        case .reminders: return "Reminders"
        case .automations: return "Automations"
        case .rewards: return "Rewards"
        case .screenTime: return "Screen time"
        case .stuck: return "Stuck"
        case .backfill: return "Backfill"
        }
    }

    /// The menu row's own icon. `widgetLinks.test.ts` fails when the two part.
    var icon: BeatIcon {
        switch self {
        case .today: return BeatIcon.today
        case .groceries: return BeatIcon.cart
        case .recipes: return BeatIcon.recipes
        case .mealPlan: return BeatIcon.mealPlan
        case .pantry: return BeatIcon.pantry
        case .foodLog: return BeatIcon.foodLog
        case .projects: return BeatIcon.briefcase
        case .calendar: return BeatIcon.calendar
        case .search: return BeatIcon.search
        case .people: return BeatIcon.people
        case .stacks: return BeatIcon.stacks
        case .templates: return BeatIcon.templates
        case .categories: return BeatIcon.categories
        case .tags: return BeatIcon.tags
        case .logbook: return BeatIcon.logbook
        case .stats: return BeatIcon.stats
        case .archived: return BeatIcon.archived
        case .activity: return BeatIcon.activity
        case .mood: return BeatIcon.mood
        case .insights: return BeatIcon.insights
        case .journal: return BeatIcon.journal
        case .dreams: return BeatIcon.thought
        case .notes: return BeatIcon.notes
        case .sleep: return BeatIcon.moon
        case .weight: return BeatIcon.scale
        case .bloodPressure: return BeatIcon.bloodPressure
        case .medications: return BeatIcon.pill
        case .workouts: return BeatIcon.barbell
        case .symptoms: return BeatIcon.activity
        case .experiments: return BeatIcon.flask
        case .reminders: return BeatIcon.alarm
        case .automations: return BeatIcon.sparkles
        case .rewards: return BeatIcon.coin
        case .screenTime: return BeatIcon.lock
        case .stuck: return BeatIcon.tray
        case .backfill: return BeatIcon.bolt
        }
    }

    /// The tile's color, by the part of the app the screen belongs to.
    var area: WidgetSectionColor {
        switch self {
        case .today, .journal, .dreams, .notes, .rewards: return .gold
        case .groceries, .recipes, .mealPlan, .pantry, .foodLog: return .green
        case .projects, .calendar, .reminders, .stuck, .backfill: return .blue
        case .people: return .teal
        case .stacks, .templates, .categories, .tags: return .purple
        case .logbook, .stats, .archived, .activity: return .coral
        case .mood, .insights, .sleep, .weight, .bloodPressure, .medications, .workouts, .symptoms, .experiments: return .rose
        case .search, .automations, .screenTime: return .gray
        }
    }

    /// Weight and Blood pressure open with their recording sheet up (the
    /// owner's choice, over opening the screen alone and over Mood as well,
    /// 30 December 2026). `stay` leaves you on that screen when the sheet
    /// closes, instead of going back to whichever tab the app was left on.
    var url: URL {
        switch self {
        case .weight: return URL(string: "dundundun://weight?log=1&stay=1")!
        case .bloodPressure: return URL(string: "dundundun://bloodpressure?log=1&stay=1")!
        default: return URL(string: "dundundun://open?screen=\(rawValue)")!
        }
    }
}

/// The screens a widget draws: the picked ones in the order picked, each once,
/// or the default set when none are picked, cut to what the widget holds.
/// `skipToday` is for a widget that already shows Today's own list, where a
/// "Today" tile would repeat its header.
func linksWidgetScreens(picked: [LinksWidgetScreen]?, capacity: Int, skipToday: Bool = false) -> [LinksWidgetScreen] {
    let source = (picked ?? []).isEmpty ? LinksWidgetScreen.allCases : (picked ?? [])
    var seen = Set<LinksWidgetScreen>()
    return Array(
        source
            .filter { !(skipToday && $0 == .today) }
            .filter { seen.insert($0).inserted }
            .prefix(capacity)
    )
}

struct LinksWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Links"
    static var description = IntentDescription("Pick the screens this widget opens.")

    /// Nil or empty means the default set, in the order above. The parameter
    /// is optional because a widget configuration intent may only have optional
    /// or defaulted parameters.
    @Parameter(title: "Links")
    var links: [LinksWidgetScreen]?

    @Parameter(title: "Show labels", default: true)
    var showLabels: Bool

    func screens(capacity: Int) -> [LinksWidgetScreen] {
        linksWidgetScreens(picked: links, capacity: capacity)
    }
}

/// The Today and links widget: Today's list beside a grid of links. Its
/// category and pinned switches mean what they mean on the Today widget.
struct TodayLinksWidgetIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Today and links"
    static var description = IntentDescription("Today's tasks, with buttons for the screens you pick.")

    @Parameter(title: "Category", optionsProvider: CategoryOptionsProvider())
    var category: String?

    @Parameter(title: "Pinned only", default: false)
    var pinnedOnly: Bool

    @Parameter(title: "Links")
    var links: [LinksWidgetScreen]?

    @Parameter(title: "Show labels", default: true)
    var showLabels: Bool

    /// Nil means "every category", which is what the sentinel stands for.
    var categoryFilter: String? {
        guard let category, !category.isEmpty, category != allCategoriesOption else { return nil }
        return category
    }

    func screens(capacity: Int) -> [LinksWidgetScreen] {
        linksWidgetScreens(picked: links, capacity: capacity, skipToday: true)
    }
}
