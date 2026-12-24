export type SeasonalLogo =
  | 'santa-hat'
  | 'fireworks'
  | 'fasching'
  | 'valentines'
  | 'spring'
  | 'easter'
  | 'april-fools'
  | 'anniversary'
  | 'witch-hat'
  | 'winter';

interface FixedEvent {
  logo: SeasonalLogo;
  /** First and last day as [month, day], both included. */
  from: readonly [number, number];
  to: readonly [number, number];
}

/** Days relative to Easter Sunday, both included. */
interface EasterEvent {
  logo: SeasonalLogo;
  from: number;
  to: number;
}

/**
 * When each logo is shown, in the viewer's local time. No event lasts longer than four days, so the
 * normal logo stays the rule. The first match wins: single days beat the longer events they fall in.
 */
const SEASONAL_LOGOS: ReadonlyArray<FixedEvent | EasterEvent> = [
  {logo: 'valentines', from: [2, 14], to: [2, 14]},
  {logo: 'april-fools', from: [4, 1], to: [4, 1]},
  // Release of v1.0.0 on 18 October 2025.
  {logo: 'anniversary', from: [10, 18], to: [10, 18]},
  // Carnival Saturday to Shrove Tuesday.
  {logo: 'fasching', from: -50, to: -47},
  // Good Friday to Easter Monday.
  {logo: 'easter', from: -2, to: 1},
  {logo: 'spring', from: [3, 20], to: [3, 23]},
  {logo: 'witch-hat', from: [10, 29], to: [10, 31]},
  // Start of meteorological winter.
  {logo: 'winter', from: [12, 1], to: [12, 4]},
  {logo: 'santa-hat', from: [12, 24], to: [12, 26]},
  {logo: 'fireworks', from: [12, 31], to: [12, 31]},
  {logo: 'fireworks', from: [1, 1], to: [1, 1]},
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The event logo for a date, or null for the normal logo. */
export function seasonalLogo(date: Date): SeasonalLogo | null {
  const year = date.getFullYear();
  // Compare calendar days in UTC, where every day has 24 hours.
  const day = Date.UTC(year, date.getMonth(), date.getDate());
  const easter = easterSunday(year);

  const match = SEASONAL_LOGOS.find(({from, to}) =>
    day >= resolveDay(from, year, easter) && day <= resolveDay(to, year, easter));
  return match?.logo ?? null;
}

function resolveDay(day: number | readonly [number, number], year: number, easter: number): number {
  return typeof day === 'number' ? easter + day * DAY_MS : Date.UTC(year, day[0] - 1, day[1]);
}

/** Gregorian Easter Sunday as a UTC timestamp (Meeus/Jones/Butcher algorithm). */
function easterSunday(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}
