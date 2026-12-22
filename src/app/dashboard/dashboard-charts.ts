import {areaY, defineChart, lineY} from '@tanstack/charts';
import {scaleLinear} from '@tanstack/charts/scales/linear';
import {hlmChartTooltip, HLM_CHART_THEME} from '@spartan-ng/helm/chart';
import type {PoolPoint} from './dashboard-data';

/** The Console skin (src/ui-styles) retunes these through custom properties. */
export const ALIVE_COLOR = 'var(--ui-chart-series, #61b399)';
export const ACTIVE_COLOR = 'var(--ui-text-3, #878787)';

const HOUR = 3_600_000;

export const POOL_RANGES = [
  {id: '24h', label: '24 h', hours: 24},
  {id: '7d', label: '7 d', hours: 7 * 24},
  {id: '30d', label: '30 d', hours: 30 * 24},
] as const;
export type PoolRange = typeof POOL_RANGES[number]['id'];

/** The points of the last `hours`, counted back from the newest one. */
export function pointsInRange(points: readonly PoolPoint[], hours: number): PoolPoint[] {
  const last = points[points.length - 1];
  return last ? points.filter(point => point.time >= last.time - hours * HOUR) : [];
}

/** Round local times inside the range: every four hours for a day, at most eight midnights for longer ranges. */
export function poolTicks(from: number, to: number): number[] {
  const hours = (to - from) / HOUR;
  const stepHours = hours > 36 ? Math.ceil(hours / 24 / 7.5) * 24 : hours > 8 ? 4 : 1;
  const tick = new Date(from);
  const firstHour = Math.min(stepHours, 24);
  tick.setHours(Math.ceil((tick.getHours() + tick.getMinutes() / 60) / firstHour) * firstHour, 0, 0, 0);
  const ticks: number[] = [];
  while (tick.getTime() <= to) {
    if (tick.getTime() >= from) ticks.push(tick.getTime());
    // Calendar arithmetic, so ticks stay on round local hours when the clocks change.
    tick.setHours(tick.getHours() + stepHours);
  }
  return ticks;
}

export function buildPoolChart(points: readonly PoolPoint[], locale: string, format: (value: number) => string) {
  const withActive = points.filter((point): point is PoolPoint & {active: number} => point.active !== null);
  const from = points[0]?.time ?? 0;
  const to = points[points.length - 1]?.time ?? 1;
  const max = Math.max(1, ...points.map(point => Math.max(point.alive, point.active ?? 0)));
  const longRange = to - from > 36 * HOUR;
  const tick = new Intl.DateTimeFormat(locale, longRange ? {day: '2-digit', month: '2-digit'} : {hour: '2-digit', minute: '2-digit'});
  const title = new Intl.DateTimeFormat(locale, {weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  return defineChart({
    marks: [
      areaY(points, {id: 'alive-fill', x: 'time', y: 'alive', fill: ALIVE_COLOR, fillOpacity: 0.14}),
      lineY(withActive, {id: 'active', x: 'time', y: 'active', stroke: ACTIVE_COLOR, strokeWidth: 1.5}),
      lineY(points, {id: 'alive', x: 'time', y: 'alive', stroke: ALIVE_COLOR, strokeWidth: 2}),
    ],
    scales: {
      x: {scale: () => scaleLinear().domain([from, to]), axis: {ticks: {values: poolTicks(from, to), format: value => tick.format(value)}}},
      y: {scale: () => scaleLinear().domain([0, max]), nice: true, grid: true, axis: {ticks: {count: 4, format}}},
    },
    theme: {...HLM_CHART_THEME, grid: 'var(--ui-chart-grid, rgba(148, 163, 184, 0.15))'},
    focus: 'group-x',
    tooltip: hlmChartTooltip<PoolPoint, number, number>({content: focused => {
      const point = focused[0]?.datum;
      if (!point) return {rows: []};
      return {
        title: title.format(point.time),
        rows: [
          {label: 'Alive', value: format(point.alive), color: ALIVE_COLOR},
          ...(point.active === null ? [] : [{label: 'Active', value: format(point.active), color: ACTIVE_COLOR}]),
        ],
      };
    }}),
  });
}
