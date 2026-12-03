import { dbGetSetting, dbSetSetting } from '../db/database';
import { parseWeatherSourceId } from '../utils/weatherTasks';

/**
 * The weather rows this phone wrote, by source id, read and written straight
 * through the settings table the way `blockOfferRuns.ts` is. Device-local (not
 * in the sync allowlist): a weather row answers the forecast for wherever the
 * phone that wrote it is, so only that phone drops or retitles it
 * (`checkWeatherTasks`). A phone elsewhere judging the same rule against its
 * own sky used to delete the other phone's row.
 */
export const WEATHER_WRITTEN_HERE_SETTING = 'weatherTasksWrittenHere';

export function readWeatherWrittenHere(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(dbGetSetting(WEATHER_WRITTEN_HERE_SETTING) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

/** Keeps only rows for today on, so the list prunes itself; writes only on a change. */
export function writeWeatherWrittenHere(ids: ReadonlySet<string>, todayKey: string): void {
  const kept = [...ids].filter(id => {
    const parsed = parseWeatherSourceId(id);
    return !!parsed && parsed.dayKey >= todayKey;
  }).sort();
  const value = JSON.stringify(kept);
  if (dbGetSetting(WEATHER_WRITTEN_HERE_SETTING) !== value) dbSetSetting(WEATHER_WRITTEN_HERE_SETTING, value);
}
