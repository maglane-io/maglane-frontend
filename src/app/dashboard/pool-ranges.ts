import type {PoolPoint} from './dashboard-data';

const HOUR = 3_600_000;

export const POOL_RANGES = [
  // Samples are ten minutes apart for the day and two hours apart for the longer ranges.
  {id: '24h', label: '24 h', hours: 24, maxGap: HOUR / 2},
  {id: '7d', label: '7 d', hours: 7 * 24, maxGap: 3 * HOUR},
  {id: '30d', label: '30 d', hours: 30 * 24, maxGap: 3 * HOUR},
] as const;
export type PoolRange = typeof POOL_RANGES[number]['id'];

/** The points of the last `hours`, counted back from the newest one. */
export function pointsInRange(points: readonly PoolPoint[], hours: number): PoolPoint[] {
  const last = points[points.length - 1];
  return last ? points.filter(point => point.time >= last.time - hours * HOUR) : [];
}
