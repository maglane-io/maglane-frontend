import {createChartScene, renderChartSvg} from '@tanstack/charts';
import type {ChartTooltipContentContext} from '@tanstack/charts';
import {ACTIVE_COLOR, ALIVE_COLOR, buildPoolChart, buildTrafficChart, pointsInRange, poolTicks} from './dashboard-charts';
import {PoolPoint} from './dashboard-data';

const HOUR = 3_600_000;
const tooltipContext: ChartTooltipContentContext = {pinned: false, xLabel: '', yLabel: '', formatX: String, formatY: String};
const format = (value: number) => new Intl.NumberFormat('de-DE').format(value);
const noon = new Date(2026, 11, 20, 12).getTime();

describe('pool chart', () => {
  it('keeps the points of the chosen range, counted from the newest', () => {
    const points = [48, 25, 24, 1, 0].map(hours => ({time: noon - hours * HOUR, alive: hours, active: null}));
    expect(pointsInRange(points, 24).map(point => point.alive)).toEqual([24, 1, 0]);
    expect(pointsInRange([], 24)).toEqual([]);
  });

  it('puts ticks on round local hours for a day and on midnights for more', () => {
    const day = poolTicks(noon - 23.5 * HOUR, noon).map(tick => new Date(tick));
    expect(day.map(tick => tick.getHours())).toEqual([16, 20, 0, 4, 8, 12]);
    for (const [days, count, step] of [[3, 3, 1], [7, 7, 1], [30, 8, 4]]) {
      const ticks = poolTicks(noon - days * 24 * HOUR, noon).map(tick => new Date(tick));
      expect(ticks.length).withContext(`${days} days`).toBe(count);
      expect(ticks.every(tick => tick.getHours() === 0 && tick.getMinutes() === 0)).toBeTrue();
      expect(ticks[1].getTime() - ticks[0].getTime()).toBe(step * 24 * HOUR);
    }
  });

  it('breaks the active line where samples are missing', () => {
    const points: PoolPoint[] = [1500, 1500, null, 1400, 1400].map((active, index) => ({time: noon + index * HOUR, alive: 1000, active}));
    const scene = createChartScene(buildPoolChart(points, 'de-DE', format), {width: 600, height: 240});
    const svg = new DOMParser().parseFromString(renderChartSvg(scene, {ariaLabel: 'Pool'}), 'text/html');
    const line = [...svg.querySelectorAll('[stroke-width="1.5"]')].filter(node => node.getAttribute('stroke') === ACTIVE_COLOR);
    expect(scene.points.filter(point => point.markId === 'active').length).toBe(4);
    // Two separate runs, drawn as one path with two starts or as two lines.
    expect(line.map(node => node.getAttribute('d') ?? 'M').join('').match(/M/g)?.length).toBe(2);
  });

  it('breaks both lines and the area where nothing was recorded for too long', () => {
    const points: PoolPoint[] = [0, 10, 20, 60, 70].map(minutes => ({time: noon + minutes * 60_000, alive: 1000, active: 1500}));
    const starts = (maxGap?: number) => {
      const scene = createChartScene(buildPoolChart(points, 'de-DE', format, maxGap), {width: 600, height: 240});
      const svg = new DOMParser().parseFromString(renderChartSvg(scene, {ariaLabel: 'Pool'}), 'text/html');
      return [...svg.querySelectorAll('path')]
        .filter(path => [path.getAttribute('stroke'), path.getAttribute('fill')].some(color => color === ALIVE_COLOR || color === ACTIVE_COLOR))
        .map(path => path.getAttribute('d')?.match(/M/g)?.length ?? 0)
        .reduce((sum, count) => sum + count, 0);
    };
    expect(starts()).toBe(3);
    expect(starts(HOUR / 2)).toBe(6);
  });

  it('keeps a sample between two gaps visible as a dot', () => {
    const points: PoolPoint[] = [0, 10, 20, 90, 160, 170].map(minutes => ({time: noon + minutes * 60_000, alive: minutes, active: null}));
    const scene = createChartScene(buildPoolChart(points, 'de-DE', format, HOUR / 2), {width: 600, height: 240});
    expect(scene.points.filter(point => point.markId === 'isolated').map(point => point.yValue)).toEqual([90]);
  });

  it('draws one line when samples are always further apart', () => {
    const hourly: PoolPoint[] = [0, 1, 2, 3].map(hours => ({time: noon + hours * HOUR, alive: 1000, active: 1500}));
    const scene = createChartScene(buildPoolChart(hourly, 'de-DE', format, HOUR / 2), {width: 600, height: 240});
    const svg = new DOMParser().parseFromString(renderChartSvg(scene, {ariaLabel: 'Pool'}), 'text/html');
    expect(svg.querySelector('[stroke-width="2"]')?.getAttribute('d')?.match(/M/g)?.length).toBe(1);
  });

  it('starts at zero, fits the active count, and names both series in the tooltip', () => {
    const points: PoolPoint[] = [
      {time: noon - HOUR, alive: 1200, active: null},
      {time: noon, alive: 1100, active: 1500},
    ];
    const chart = buildPoolChart(points, 'de-DE', format);
    const scene = createChartScene(chart, {width: 600, height: 240});
    expect(scene.scales['y'].domain[0]).toBe(0);
    expect(scene.scales['y'].domain[1]).toBeGreaterThanOrEqual(1500);
    // Without an active count the grey line simply starts later.
    expect(scene.points.filter(point => point.markId === 'active').length).toBe(1);
    const focused = (alive: number) => [scene.points.find(point => point.markId === 'alive' && point.datum.alive === alive)!];
    if (!('content' in chart.tooltip)) throw new Error('Expected a tooltip with rows');
    expect(chart.tooltip.content!(focused(1100), tooltipContext)).toEqual(jasmine.objectContaining({rows: [
      {label: 'Alive', value: '1.100', color: ALIVE_COLOR}, {label: 'Active', value: '1.500', color: ACTIVE_COLOR},
    ]}));
    expect(chart.tooltip.content!(focused(1200), tooltipContext)).toEqual(jasmine.objectContaining({rows: [
      {label: 'Alive', value: '1.200', color: ALIVE_COLOR},
    ]}));
  });
});

describe('traffic chart', () => {
  const bars = [{succeeded: 90, failed: 10}, {succeeded: 0, failed: 0}, {succeeded: 40, failed: 160}]
    .map((bar, index) => ({...bar, total: bar.succeeded + bar.failed, start: noon + index * HOUR, end: noon + (index + 1) * HOUR}));

  it('stacks the failed requests on the others, on one scale that starts at zero', () => {
    const chart = buildTrafficChart(bars, 'de-DE', format);
    const scene = createChartScene(chart, {width: 600, height: 160});
    expect(scene.scales['y'].domain[0]).toBe(0);
    expect(scene.scales['y'].domain[1]).toBeGreaterThanOrEqual(200);
    const at = (mark: string, index: number) => scene.points.find(point => point.markId === mark && point.datumIndex === index)!;
    expect([at('failed', 0).y1Value, at('failed', 0).y2Value]).toEqual([90, 100]);
    expect([at('failed', 2).y1Value, at('failed', 2).y2Value]).toEqual([40, 200]);
  });

  it('names the step and both counts in the tooltip', () => {
    const chart = buildTrafficChart(bars, 'de-DE', format);
    const scene = createChartScene(chart, {width: 600, height: 160});
    const point = scene.points.find(candidate => candidate.markId === 'succeeded' && candidate.datumIndex === 2)!;
    const tooltip = chart.tooltip as {content: (points: unknown[], context: ChartTooltipContentContext) => unknown};
    expect(JSON.stringify(tooltip.content([point], tooltipContext))).toContain('160');
  });
});
