import {areaY, defineChart, lineY, rect} from '@tanstack/charts';
import {scaleLinear} from '@tanstack/charts/scales/linear';
import {hlmChartTooltip, HLM_CHART_THEME} from '@spartan-ng/helm/chart';
import type {PoolPoint} from './dashboard-data';
import type {TrafficBar} from './dashboard-traffic';
export {POOL_RANGES, pointsInRange, type PoolRange} from './pool-ranges';

/** The Console skin (src/ui-styles) retunes these through custom properties. */
export const ALIVE_COLOR = 'var(--ui-chart-series, #61b399)';
export const ACTIVE_COLOR = 'var(--ui-text-3, #878787)';
export const FAILED_COLOR = 'var(--status-bad, #d9604f)';

const HOUR = 3_600_000;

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

/** A point without counts, which breaks the lines where nothing was recorded for a while. */
type PoolGap = Omit<PoolPoint, 'alive'> & {alive: number | null};

function withGaps(points: readonly PoolPoint[], maxGap: number): PoolGap[] {
  return points.flatMap((point, index): PoolGap[] => {
    const previous = points[index - 1];
    return previous && point.time - previous.time > maxGap
      ? [{time: (previous.time + point.time) / 2, alive: null, active: null}, point]
      : [point];
  });
}

/** `maxGap` is the longest time between two samples that still counts as a continuous line. */
export function buildPoolChart(points: readonly PoolPoint[], locale: string, format: (value: number) => string, maxGap = Infinity) {
  const samples = withGaps(points, maxGap);
  const from = points[0]?.time ?? 0;
  const to = points[points.length - 1]?.time ?? 1;
  const max = Math.max(1, ...points.map(point => Math.max(point.alive, point.active ?? 0)));
  const longRange = to - from > 36 * HOUR;
  const tick = new Intl.DateTimeFormat(locale, longRange ? {day: '2-digit', month: '2-digit'} : {hour: '2-digit', minute: '2-digit'});
  const title = new Intl.DateTimeFormat(locale, {weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  return defineChart({
    marks: [
      areaY(samples, {id: 'alive-fill', x: 'time', y: 'alive', fill: ALIVE_COLOR, fillOpacity: 0.14}),
      // A point without a recent active count breaks this line.
      lineY(samples, {id: 'active', x: 'time', y: 'active', stroke: ACTIVE_COLOR, strokeWidth: 1.5}),
      lineY(samples, {id: 'alive', x: 'time', y: 'alive', stroke: ALIVE_COLOR, strokeWidth: 2}),
    ],
    scales: {
      x: {scale: () => scaleLinear().domain([from, to]), axis: {ticks: {values: poolTicks(from, to), format: value => tick.format(value)}}},
      y: {scale: () => scaleLinear().domain([0, max]), nice: true, grid: true, axis: {ticks: {count: 4, format}}},
    },
    theme: {...HLM_CHART_THEME, grid: 'var(--ui-chart-grid, rgba(148, 163, 184, 0.15))'},
    focus: 'group-x',
    tooltip: hlmChartTooltip<PoolGap, number, number>({content: focused => {
      const point = focused[0]?.datum;
      if (!point || point.alive === null) return {rows: []};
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

/** One bar per step: answered or opened requests at the bottom, failed ones on top. */
export function buildTrafficChart(bars: readonly TrafficBar[], locale: string, format: (value: number) => string) {
  const from = bars[0]?.start ?? 0;
  const to = bars[bars.length - 1]?.end ?? 1;
  const max = Math.max(1, ...bars.map(bar => bar.total));
  const tick = new Intl.DateTimeFormat(locale, to - from > 36 * HOUR ? {day: '2-digit', month: '2-digit'} : {hour: '2-digit', minute: '2-digit'});
  const title = new Intl.DateTimeFormat(locale, {weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  const middle = (bar: TrafficBar) => (bar.start + bar.end) / 2;
  return defineChart({
    marks: [
      rect(bars, {id: 'succeeded', x: middle, x1: 'start', x2: 'end', y1: () => 0, y2: 'succeeded', fill: ALIVE_COLOR, inset: 1}),
      rect(bars, {id: 'failed', x: middle, x1: 'start', x2: 'end', y1: 'succeeded', y2: 'total', fill: FAILED_COLOR, inset: 1}),
    ],
    scales: {
      x: {scale: () => scaleLinear().domain([from, to]), axis: {ticks: {values: poolTicks(from, to), format: value => tick.format(value)}}},
      y: {scale: () => scaleLinear().domain([0, max]), nice: true, grid: true, axis: {ticks: {count: 3, format}}},
    },
    theme: {...HLM_CHART_THEME, grid: 'var(--ui-chart-grid, rgba(148, 163, 184, 0.15))'},
    focus: 'group-x',
    tooltip: hlmChartTooltip<TrafficBar, number, number>({content: focused => {
      const bar = focused[0]?.datum;
      if (!bar) return {rows: []};
      return {
        title: title.formatRange(bar.start, bar.end),
        rows: [
          {label: 'Answered or opened', value: format(bar.succeeded), color: ALIVE_COLOR},
          {label: 'Failed', value: format(bar.failed), color: FAILED_COLOR},
        ],
      };
    }}),
  });
}
