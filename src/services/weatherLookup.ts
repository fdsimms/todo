import { isDemoModeActive } from '../utils/demoState';
import { useSettingsStore } from '../store/useSettingsStore';
import type { DeviceLocation } from '../utils/weatherLocation';

/**
 * Today's weather at a location, over the network, once a day.
 *
 * **Open-Meteo, and no key.** The third network call in the app after the
 * user's own Anthropic key and `productLookup.ts`'s barcode sources — but
 * unlike either of those, this one needs no key at all: Open-Meteo's forecast
 * API is free and open, the same "no key, no traffic" shape Open Food Facts
 * plays in the barcode chain, made the *only* source rather than the keyless
 * fallback among paid ones. A weather feature that shipped needing an API key
 * pasted into Settings would be inert for everyone who never does that, the
 * same failure `aiSuggestions.ts` accepts on purpose for a feature that's
 * genuinely Anthropic-specific — nothing about checking the weather is.
 *
 * Everything decidable offline is decided elsewhere: this module only asks
 * the question and hands back a code and a temperature. `weatherCondition.ts`
 * turns that into the conditions a rule can match; this half can't be tested
 * and the other half must be — same split `productLookup.ts` and
 * `scanResolve.ts` make.
 */

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * Shorter than the Anthropic calls' 15s, matching `productLookup.ts`'s own
 * barcode timeout: this runs in the background, unattended, so a slow answer
 * just means no weather task today rather than someone standing around
 * waiting on it.
 */
const REQUEST_TIMEOUT_MS = 8_000;

/**
 * One hour of today's forecast, reduced the way `WeatherSnapshot` reduces the
 * day: a code and a temperature, which is everything `classifyWeather` needs to
 * say which conditions that hour qualifies as.
 */
export interface WeatherHour {
  /** Local hour of the day, 0..23 — Open-Meteo returns local times under `timezone=auto`. */
  hour: number;
  weatherCode: number;
  tempF: number;
  /** Whether the sun is up that hour (`hourly.is_day`); absent reads as daytime. */
  isDay?: boolean;
}

/** Today's reading, reduced to what a rule can be matched against. */
export interface WeatherSnapshot {
  weatherCode: number;
  tempF: number;
  /**
   * Whether the sun was up at the reading (Open-Meteo's `current.is_day`), so
   * the header can say "Clear" rather than "Sunny" after dark. Optional: a
   * snapshot saved before this field existed, or a response without it, reads
   * as daytime.
   */
  isDay?: boolean;
  /** ISO, when this reading was taken. */
  fetchedAt: string;
  /**
   * Today's own high/low, and tomorrow's forecast — null when the daily
   * fields didn't parse, which the current-only fields above never depended
   * on and still don't: a rule matches on `weatherCode`/`tempF` alone, so a
   * forecast that failed to parse costs nothing but its own three fields.
   */
  todayHighF: number | null;
  todayLowF: number | null;
  /**
   * Open-Meteo's own summary code for the whole of today (`daily.weather_code[0]`),
   * distinct from `weatherCode` above which is only the instant the request was
   * made. A rule matches on either — see `checkWeatherTasks` — so rain forecast
   * for this afternoon can be warned about at this morning's first read, rather
   * than only once it's actually falling. Null under the same conditions
   * `todayHighF`/`todayLowF` are.
   */
  todayWeatherCode: number | null;
  /**
   * Today's forecast hour by hour, in local time, or null when the hourly
   * block didn't parse.
   *
   * `todayWeatherCode` above says a rule's condition happens *today*, which is
   * what makes the rule fire; this says *when*, which is what the task can
   * then tell somebody. Degrades to null on its own like the daily fields do,
   * and a task whose window is unknown simply carries the rule's plain title.
   */
  todayHours: WeatherHour[] | null;
  tomorrow: { weatherCode: number; highF: number; lowF: number } | null;
  /**
   * Tomorrow's forecast hour by hour, on the same terms as `todayHours`.
   *
   * What the day-ahead pass points at: a rule considered the evening before
   * needs tomorrow's hours to say "snow from 7am tomorrow" rather than only
   * that tomorrow is snowy. The request already asks for two days, so this
   * costs nothing beyond keeping the second day's hours instead of dropping
   * them.
   */
  tomorrowHours: WeatherHour[] | null;
  /**
   * The whole daily forecast the request returned, today first, about two weeks
   * long. A task waiting for a kind of day reads it (see `weatherWait.ts`).
   * Days that failed to parse are dropped, and null when none parsed, on the
   * same terms as the fields above.
   */
  forecast: ForecastDay[] | null;
  /**
   * Rain (and melted snow) over yesterday and today, in millimetres, which
   * the mood day's "Rain" tag reads (`moodDayContext.ts`). Yesterday's is the model's record of the day just gone;
   * today's is the whole day's forecast, so before evening it is partly a
   * prediction. Null when the response didn't carry a figure, which a reader
   * takes as "don't know", never as dry.
   */
  yesterdayPrecipitationMm: number | null;
  todayPrecipitationMm: number | null;
}

/**
 * Open-Meteo's `hourly` block reduced to one day's hours, or null if it can't be.
 *
 * `date` is the day to keep, as Open-Meteo's own `YYYY-MM-DD` — the request
 * asks for two days of hours and each caller wants one of them. It comes from
 * `daily.time[]` rather than from the app's clock on purpose: the response is
 * in the location's timezone (`timezone=auto`), which is not necessarily the
 * device's, and the whole block is already read on the assumption that day 0
 * is today and day 1 tomorrow.
 *
 * An hour missing either reading is dropped rather than guessed at, the same
 * refusal the daily block makes, and an empty result reads as null so callers
 * have one "no hourly forecast" answer rather than two.
 */
function parseHoursOn(hourly: unknown, date: string | null): WeatherHour[] | null {
  if (!date) return null;
  const block = hourly as { time?: unknown[]; weather_code?: unknown[]; temperature_2m?: unknown[]; is_day?: unknown[] } | null | undefined;
  const times = block?.time;
  if (!Array.isArray(times)) return null;
  const codes = block?.weather_code;
  const temps = block?.temperature_2m;
  const out: WeatherHour[] = [];
  for (let i = 0; i < times.length; i++) {
    const time = times[i];
    if (typeof time !== 'string' || !time.startsWith(`${date}T`)) continue;
    const weatherCode = codes?.[i];
    const tempF = temps?.[i];
    if (typeof weatherCode !== 'number' || typeof tempF !== 'number') continue;
    const hour = Number(time.slice(11, 13));
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    const dayFlag = block?.is_day?.[i];
    out.push(typeof dayFlag === 'number' ? { hour, weatherCode, tempF, isDay: dayFlag === 1 } : { hour, weatherCode, tempF });
  }
  return out.length > 0 ? out : null;
}

/**
 * The `daily` block as forecast days from `fromIndex` on, dropping any day
 * missing a field. A day's rainfall rides along when the response has it and
 * is left off when it doesn't: a missing figure is not a dry day.
 */
function parseForecastDays(daily: any, fromIndex = 0): ForecastDay[] | null {
  const days: unknown[] = Array.isArray(daily?.time) ? daily.time : [];
  const out: ForecastDay[] = [];
  days.forEach((dayKey, i) => {
    if (i < fromIndex) return;
    const weatherCode = daily?.weather_code?.[i];
    const highF = daily?.temperature_2m_max?.[i];
    const lowF = daily?.temperature_2m_min?.[i];
    if (typeof dayKey !== 'string') return;
    if (typeof weatherCode !== 'number' || typeof highF !== 'number' || typeof lowF !== 'number') return;
    const precipitationMm = daily?.precipitation_sum?.[i];
    out.push(typeof precipitationMm === 'number'
      ? { dayKey, weatherCode, highF, lowF, precipitationMm }
      : { dayKey, weatherCode, highF, lowF });
  });
  return out.length > 0 ? out : null;
}

/** How many days before today the request asks for: yesterday, for its rainfall. */
const PAST_DAYS = 1;

/**
 * Where today sits in the `daily` block. The request asks for yesterday too
 * (`past_days`), so today is normally index 1, but it is found by date rather
 * than assumed: `current.time` is the location's own "now", and a response
 * that came back without the past day still lines up. Falls back to 0, the
 * old assumption, when there is no date to go on.
 */
function todayIndexOf(body: any): number {
  const now = body?.current?.time;
  const times: unknown[] = Array.isArray(body?.daily?.time) ? body.daily.time : [];
  if (typeof now !== 'string') return 0;
  const i = times.indexOf(now.slice(0, 10));
  return i >= 0 ? i : 0;
}

/**
 * An Open-Meteo forecast response as a snapshot, or null when it has no
 * current reading. Pure, and exported for the tests: every field is
 * typeof-checked where it's read, and each block degrades on its own.
 */
export function snapshotFromResponse(body: any, fetchedAt: string): WeatherSnapshot | null {
  const weatherCode = body?.current?.weather_code;
  const tempF = body?.current?.temperature_2m;
  if (typeof weatherCode !== 'number' || typeof tempF !== 'number') return null;

  // The forecast is a bonus on top of the reading above — a rule only ever
  // matches on that, so a daily block that's missing or short (Open-Meteo
  // declining `forecast_days`, an older cached response) degrades to no
  // forecast rather than no snapshot.
  const daily = body?.daily;
  const dailyCodes = daily?.weather_code;
  const dailyHighs = daily?.temperature_2m_max;
  const dailyLows = daily?.temperature_2m_min;
  const hasDailyDay = (i: number) =>
    typeof dailyCodes?.[i] === 'number' && typeof dailyHighs?.[i] === 'number' && typeof dailyLows?.[i] === 'number';
  const t = todayIndexOf(body);
  const precipitationAt = (i: number) => (i >= 0 && typeof daily?.precipitation_sum?.[i] === 'number' ? daily.precipitation_sum[i] : null);

  const dayDate = (i: number) => (typeof daily?.time?.[i] === 'string' ? daily.time[i] : null);
  return {
    weatherCode,
    tempF,
    isDay: typeof body?.current?.is_day === 'number' ? body.current.is_day === 1 : undefined,
    fetchedAt,
    todayHighF: hasDailyDay(t) ? dailyHighs[t] : null,
    todayLowF: hasDailyDay(t) ? dailyLows[t] : null,
    todayWeatherCode: hasDailyDay(t) ? dailyCodes[t] : null,
    todayHours: parseHoursOn(body?.hourly, dayDate(t)),
    tomorrow: hasDailyDay(t + 1)
      ? { weatherCode: dailyCodes[t + 1], highF: dailyHighs[t + 1], lowF: dailyLows[t + 1] }
      : null,
    tomorrowHours: parseHoursOn(body?.hourly, dayDate(t + 1)),
    forecast: parseForecastDays(daily, t),
    // Only a day that is really the one before today counts as yesterday.
    yesterdayPrecipitationMm: t > 0 ? precipitationAt(t - 1) : null,
    todayPrecipitationMm: precipitationAt(t),
  };
}

/**
 * Today's weather at `location`, or null for every reason it might not be
 * available — demo mode, no network, a bad response, or a request that timed
 * out. `useWeatherStore.refresh()` treats all of them the same way: try again
 * on the next foreground.
 *
 * **Demo mode asks nothing.** The seed invents a snapshot directly (see
 * `demoSeed.ts`) rather than reading the real network, the same refusal
 * `mealCalendarSync.syncMealEvent` makes for the real calendar.
 */
export async function fetchWeatherSnapshot(location: DeviceLocation): Promise<WeatherSnapshot | null> {
  if (isDemoModeActive()) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    // Two decimals (about a kilometer) is all a forecast needs of where somebody is.
    // precipitation_sum and one past day feed the mood day's rain tag
    // (moodDayContext.ts): the same request, two more fields.
    const url = `${FORECAST_URL}?latitude=${location.latitude.toFixed(2)}&longitude=${location.longitude.toFixed(2)}` +
      '&current=temperature_2m,weather_code,is_day' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum' +
      '&hourly=weather_code,temperature_2m,is_day' +
      `&past_days=${PAST_DAYS}&forecast_days=14&temperature_unit=fahrenheit&timezone=auto`;
    // Cast for the reason httpSyncTransport.ts gives: mcp/ typechecks this file
    // against Node's AbortSignal, which disagrees with React Native's.
    const response = await fetch(url, { signal: controller.signal as unknown as RequestInit['signal'] });
    if (!response.ok) return null;
    // Untyped on purpose: every field is typeof-checked where it's read, and this
    // is what React Native's own `json()` returns (Node's says `unknown`).
    const body: any = await response.json();
    return snapshotFromResponse(body, new Date().toISOString());
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** One day of a forecast, reduced the way `WeatherSnapshot` reduces today. */
export interface ForecastDay {
  /** The day, as Open-Meteo's own `YYYY-MM-DD`. */
  dayKey: string;
  weatherCode: number;
  lowF: number;
  highF: number;
  /** The day's rain and melted snow in millimetres, when the response carried it. */
  precipitationMm?: number;
}

/**
 * The daily forecast for a place across a span of days, or null for every
 * reason there might not be one.
 *
 * Same endpoint and same terms as `fetchWeatherSnapshot` above — this asks for
 * `daily` where that asks for `current`, and takes coordinates from
 * `geocodePlace` rather than from the device. It answers the one thing packing
 * actually turns on: what the weather will be where you are going.
 *
 * **It carries the destination switch too**, not just the demo refusal. The
 * coordinates only ever reach here via `geocodePlace`, which already checks it,
 * but a second reader that skipped the check would be a second way to make the
 * call — and this is the half that would keep working if the geocode were ever
 * cached.
 *
 * **Open-Meteo only forecasts about a fortnight out**, so a trip further away
 * than that comes back with fewer days than were asked for, or none. That is
 * not an error and is not reported as one: the line simply says less. Nothing
 * here pads, extrapolates or explains the gap.
 */
export async function fetchDestinationForecast(
  location: { latitude: number; longitude: number },
  startDayKey: string,
  endDayKey: string,
): Promise<ForecastDay[] | null> {
  if (isDemoModeActive()) return null;
  if (!useSettingsStore.getState().destinationForecastEnabled) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = `${FORECAST_URL}?latitude=${location.latitude.toFixed(2)}&longitude=${location.longitude.toFixed(2)}` +
      '&daily=weather_code,temperature_2m_min,temperature_2m_max' +
      '&temperature_unit=fahrenheit&timezone=auto' +
      `&start_date=${startDayKey}&end_date=${endDayKey}`;
    const response = await fetch(url, { signal: controller.signal as unknown as RequestInit['signal'] });
    if (!response.ok) return null;
    const daily = ((await response.json()) as any)?.daily;
    const days: unknown[] = daily?.time ?? [];
    const codes: unknown[] = daily?.weather_code ?? [];
    const lows: unknown[] = daily?.temperature_2m_min ?? [];
    const highs: unknown[] = daily?.temperature_2m_max ?? [];
    const out: ForecastDay[] = [];
    for (let i = 0; i < days.length; i++) {
      const dayKey = days[i];
      const weatherCode = codes[i];
      const lowF = lows[i];
      const highF = highs[i];
      // A day missing any of the three is dropped rather than guessed at, the
      // same refusal the snapshot above makes on a malformed `current`.
      if (typeof dayKey !== 'string') continue;
      if (typeof weatherCode !== 'number' || typeof lowF !== 'number' || typeof highF !== 'number') continue;
      out.push({ dayKey, weatherCode, lowF, highF });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
