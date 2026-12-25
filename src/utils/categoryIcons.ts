import type { BeatIconName } from './beatIcon';
import { searchByKeyword, suggestByKeyword, type KeywordEntry } from './keywordMatch';

/** What marks a category: an emoji or an icon, or neither. Never both. */
export interface CategoryMarkValue {
  emoji: string | null;
  icon: BeatIconName | null;
}

export const NO_MARK: CategoryMarkValue = { emoji: null, icon: null };

/**
 * The app's own icons a category can be marked with in place of an emoji, offered on
 * the picker's Icons tab (`CategoryMarkSheet`).
 *
 * Not every icon the app has: an arrow, a plus or a "more" is a control, and on a
 * category it would read as one. A name here is saved with the category, so
 * renaming or dropping its drawing takes the icon off every category wearing it.
 */
export interface CategoryIconEntry extends KeywordEntry {
  icon: BeatIconName;
}

export interface CategoryIconGroup {
  name: string;
  entries: CategoryIconEntry[];
}

const group = (name: string, entries: Partial<Record<BeatIconName, string>>): CategoryIconGroup => ({
  name,
  entries: (Object.entries(entries) as [BeatIconName, string][]).map(([key, keywords]) => ({ icon: key, keywords })),
});

export const CATEGORY_ICON_GROUPS: CategoryIconGroup[] = [
  group('Home', {
    home: 'home house apartment household',
    broom: 'broom cleaning clean chores chore tidy sweep',
    cart: 'cart groceries grocery shopping errands errand',
    basket: 'basket laundry washing shopping',
    shirt: 'shirt clothes clothing laundry wardrobe outfit',
    bed: 'bed bedroom sleep bedtime night',
    sofa: 'sofa couch living furniture relax lounge',
    trash: 'trash garbage bins recycling declutter',
    wrench: 'wrench repairs repair fix maintenance diy tools',
    key: 'key keys rent landlord lock security',
    leaf: 'leaf garden gardening plants plant nature yard',
    paw: 'paw pets pet dog cat vet animal',
    baby: 'baby kids kid child children parenting family',
    store: 'store shop shops errands market',
  }),
  group('Work', {
    briefcase: 'briefcase work job office business career',
    school: 'school study class classes university college homework learning education',
    pencil: 'pencil writing write drawing journal edit',
    notes: 'notes paperwork documents document writing admin forms',
    clipboard: 'clipboard admin planning tracking checklist inspection',
    monitor: 'monitor computer desk screen coding code tech website',
    phone: 'phone calls call screen apps mobile',
    chat: 'chat messages message replies reply social talk',
    mail: 'mail email letters letter inbox post',
    flask: 'flask science lab research experiment chemistry',
    cookbooks: 'books book reading read library',
    bulb: 'bulb ideas idea thinking lights electricity',
    board: 'board projects project plans kanban',
    calendar: 'calendar events event schedule appointments appointment meetings',
    stats: 'stats statistics biostats numbers data charts tracking metrics analytics',
  }),
  group('Health', {
    heart: 'heart health love wellness relationship',
    activity: 'activity health symptoms pulse vitals',
    barbell: 'barbell gym workout workouts exercise fitness training lifting',
    walk: 'walk walking steps leaving commute running',
    bicycle: 'bicycle bike biking cycling ride',
    racquet: 'racquet tennis sports sport squash badminton',
    pill: 'pill medication medicine meds vitamins supplements pharmacy',
    tooth: 'tooth dentist teeth dental',
    bloodPressure: 'pressure blood doctor medical checkup',
    drop: 'drop water hydration hygiene shower skincare',
    mood: 'mood feelings happy therapy mental',
    thought: 'thought therapy mindfulness meditation reflection thinking',
    moon: 'moon night evening sleep bedtime routine',
    sun: 'sun morning day weather summer routine',
  }),
  group('Food', {
    recipes: 'recipes cooking cook food dinner kitchen meals',
    mealPlan: 'meal plan meals planning menu',
    pot: 'pot cooking soup stew kitchen',
    foodLog: 'food fruit apple snacks nutrition diet eating',
    pizza: 'pizza takeout leftovers lunch',
    bento: 'bento leftovers lunch box packed',
    cup: 'cup coffee tea cafe drinks breakfast',
    can: 'can pantry supplies tins expiring',
    cake: 'cake birthday birthdays baking dessert party',
  }),
  group('Fun', {
    game: 'game games gaming play video',
    joystick: 'joystick arcade retro games gaming play',
    dice: 'dice board games random chance',
    clown: 'clown misc miscellaneous silly funny jokes other',
    film: 'film movies movie watch tv shows cinema',
    music: 'music songs song practice instrument',
    headphones: 'headphones podcasts podcast listening music audio',
    mic: 'mic singing recording voice karaoke',
    palette: 'palette art painting creative hobby hobbies crafts',
    camera: 'camera photos photo photography',
    gift: 'gift gifts presents present christmas holidays',
    globe: 'globe languages language travel world abroad',
    plane: 'plane travel trip trips vacation flights holiday',
    car: 'car driving drive travel errands garage',
  }),
  group('General', {
    star: 'star favorites favorite important special',
    flag: 'flag goals goal priority milestones',
    target: 'target goals goal focus aim habits',
    trophy: 'trophy wins achievements challenge competition',
    coin: 'coin money finance finances savings budget rewards',
    wallet: 'wallet money bills bill finance budget spending pay',
    receipt: 'receipt receipts taxes tax bills expenses paperwork',
    bell: 'bell reminders reminder alerts notifications',
    timer: 'timer time quick focus deadlines',
    alarm: 'alarm wake morning mornings early',
    person: 'person personal self me private',
    people: 'people family friends social team group',
    map: 'map places errands travel outings trips',
    weather: 'weather rain clouds forecast outside',
    flame: 'flame urgent hot streak habits energy',
    bolt: 'bolt energy electricity quick power utilities',
    archived: 'archive storage box someday later moving',
    tags: 'tag tags sales labels deals',
    lock: 'lock security passwords password private',
    sparkles: 'sparkles beauty magic special clean new',
  }),
];

/** Every icon a category can take, flattened: what the picker searches. */
export const CATEGORY_ICONS: CategoryIconEntry[] = CATEGORY_ICON_GROUPS.flatMap(g => g.entries);

/** Whether a category can be marked with this icon: one the picker offers, not any the app has. */
export function isCategoryIcon(value: unknown): value is BeatIconName {
  return CATEGORY_ICONS.some(e => e.icon === value);
}

/** An icon's first keyword, which is how it is read aloud. */
const SPOKEN = new Map(CATEGORY_ICONS.map(e => [e.icon, e.keywords.split(' ')[0]]));

export function categoryIconWord(icon: BeatIconName): string {
  return SPOKEN.get(icon) ?? icon;
}

/** What the button that opens the picker says it holds. */
export function categoryMarkLabel(mark: CategoryMarkValue): string {
  if (mark.emoji) return `Emoji, ${mark.emoji}`;
  if (mark.icon) return `Icon, ${categoryIconWord(mark.icon)}`;
  return 'Emoji or icon, none set';
}

/** Icons matching what was typed in the picker's search field, best first. */
export function searchCategoryIcons(query: string, limit = 60): CategoryIconEntry[] {
  return searchByKeyword(CATEGORY_ICONS, query, limit);
}

/** Icons suggested by a category's name. */
export function suggestCategoryIcons(name: string, limit = 8): CategoryIconEntry[] {
  return suggestByKeyword(CATEGORY_ICONS, name, limit);
}
