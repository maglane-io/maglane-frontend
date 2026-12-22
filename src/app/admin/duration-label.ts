import {Duration, secondsToDuration} from '../shared/duration-input/duration-input.component';

const UNITS: readonly (keyof Duration)[] = ['days', 'hours', 'minutes', 'seconds'];

/** "1 day 6 hours". Empty for a duration of zero. */
export function durationLabel(duration: Duration): string {
  return UNITS
    .filter(unit => Number(duration[unit]) > 0)
    .map(unit => `${duration[unit]} ${duration[unit] === 1 ? unit.slice(0, -1) : unit}`)
    .join(' ');
}

/** The same amount in larger units, such as 168 hours as "7 days". Empty when there is nothing to convert. */
export function inLargerUnits(amount: number, unit: 'minutes' | 'hours'): string {
  if (!Number.isInteger(amount)) {
    return '';
  }
  const duration = secondsToDuration(amount * (unit === 'hours' ? 3600 : 60));
  return duration[unit] === amount ? '' : durationLabel(duration);
}
