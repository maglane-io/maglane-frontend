import {RotatorTraffic, RotatorTrafficByKind, RotatorTrafficCounts} from '../models/RotatorTraffic';

/** Below this many decided requests a share says little, so counts are shown instead. */
export const MIN_REQUESTS_FOR_SHARE = 20;
/** Shares of failed requests above which a rotating proxy needs attention. */
const FAILING_WARN = 0.1;
const FAILING_BAD = 0.5;

const COUNT_KEYS = [
  'bytes', 'succeeded', 'http4xx', 'http5xx', 'noProxy', 'upstreamFailed', 'timedOut', 'internalFailed', 'cancelled',
  'le100', 'le250', 'le500', 'le1000', 'le2500', 'le5000', 'le10000', 'gt10000',
] as const satisfies readonly (keyof RotatorTrafficCounts)[];

/** The latency bands with their upper bounds in milliseconds. */
const LATENCY_BANDS = [
  ['le100', 100], ['le250', 250], ['le500', 500], ['le1000', 1000], ['le2500', 2500], ['le5000', 5000], ['le10000', 10_000], ['gt10000', Infinity],
] as const satisfies readonly (readonly [keyof RotatorTrafficCounts, number])[];

const FAILURE_REASONS = [
  ['noProxy', 'No eligible proxy'], ['upstreamFailed', 'Connection failed'], ['timedOut', 'Timed out'], ['internalFailed', 'Internal error'],
] as const satisfies readonly (readonly [keyof RotatorTrafficCounts, string])[];

type CountFormat = (value: number) => string;

export function sumCounts(counts: readonly (RotatorTrafficCounts | null)[]): RotatorTrafficCounts {
  const total = Object.fromEntries(COUNT_KEYS.map(key => [key, 0])) as unknown as RotatorTrafficCounts;
  for (const count of counts) {
    if (count) COUNT_KEYS.forEach(key => total[key] += count[key]);
  }
  return total;
}

export function bothKinds({http, tunnel}: RotatorTrafficByKind): RotatorTrafficCounts {
  return sumCounts([http, tunnel]);
}

/** Requests that got neither an answer nor a tunnel. */
export function failedRequests(counts: RotatorTrafficCounts): number {
  return counts.noProxy + counts.upstreamFailed + counts.timedOut + counts.internalFailed;
}

/** Requests with an outcome Maglane can be judged by: all but the ones the client gave up on. */
export function decidedRequests(counts: RotatorTrafficCounts): number {
  return counts.succeeded + failedRequests(counts);
}

export interface FailureReason {
  label: string;
  count: number;
}

/** Why requests failed, the most common reason first. */
export function failureReasons(counts: RotatorTrafficCounts): FailureReason[] {
  return FAILURE_REASONS.map(([key, label]) => ({label, count: counts[key]}))
    .filter(reason => reason.count > 0)
    .sort((a, b) => b.count - a.count);
}

/** The failed part of the decided requests, "3.6%". Rounding never turns a few failures into none or a few successes into none. */
export function failedShare(counts: RotatorTrafficCounts, format: CountFormat): string {
  const failed = failedRequests(counts), decided = decidedRequests(counts);
  const share = decided ? failed / decided * 100 : 0;
  if (failed && share < 0.1) return `under ${format(0.1)}%`;
  if (failed < decided && share > 99.9) return `over ${format(99.9)}%`;
  return `${format(Math.round(share * 10) / 10)}%`;
}

/** "3.6% failed", or "2 failed" while there are too few requests for a share. */
export function failedLabel(counts: RotatorTrafficCounts, format: CountFormat): string {
  const failed = failedRequests(counts);
  if (!failed) return 'none failed';
  return `${decidedRequests(counts) < MIN_REQUESTS_FOR_SHARE ? format(failed) : failedShare(counts, format)} failed`;
}

export function requestsLabel(count: number, format: CountFormat): string {
  return `${format(count)} ${count === 1 ? 'request' : 'requests'}`;
}

/** Decimal units, as providers bill traffic. */
export function formatTraffic(bytes: number, format: CountFormat): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let value = bytes, unit = 0;
  while (value >= 999.95 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${format(value >= 100 ? Math.round(value) : Math.round(value * 10) / 10)} ${units[unit]}`;
}

/** One line about a rotating proxy's requests, or null when nothing was recorded. */
export function trafficLine(counts: RotatorTrafficCounts, format: CountFormat): string | null {
  const decided = decidedRequests(counts);
  if (decided) return `${requestsLabel(decided, format)}, ${failedLabel(counts, format)}`;
  if (counts.cancelled) return `${requestsLabel(counts.cancelled, format)} cancelled by the client`;
  // A tunnel that was opened before the range still carries traffic.
  return counts.bytes ? `${formatTraffic(counts.bytes, format)} through open tunnels` : null;
}

/** How long the answers and tunnels took, as bounds: only bands are recorded. Null with too few of them. */
export function latencySentence(counts: RotatorTrafficCounts, format: CountFormat): string | null {
  if (counts.succeeded < MIN_REQUESTS_FOR_SHARE) return null;
  const boundOf = (share: number) => {
    let sum = 0;
    return LATENCY_BANDS.find(([key]) => (sum += counts[key]) >= counts.succeeded * share)?.[1] ?? Infinity;
  };
  const time = (ms: number) => ms < 1000 ? `${format(ms)} ms` : `${format(ms / 1000)} s`;
  const half = boundOf(0.5), most = boundOf(0.95);
  const of = 'Of the answered requests and opened tunnels, ';
  if (half === Infinity) return `${of}more than half took over 10 s.`;
  if (half === most) return `${of}at least 95% took ${time(most)} or less.`;
  return `${of}at least half took ${time(half)} or less and ${most === Infinity ? 'more than 5% took over 10 s' : `at least 95% took ${time(most)} or less`}.`;
}

export type FailingTone = 'bad' | 'warn' | null;

/** Whether so many of the recent requests failed that somebody should look. Decided by the exact share, never a rounded one. */
export function failingTone(recent: RotatorTrafficCounts): FailingTone {
  const decided = decidedRequests(recent);
  if (decided < MIN_REQUESTS_FOR_SHARE) return null;
  const share = failedRequests(recent) / decided;
  return share > FAILING_BAD ? 'bad' : share > FAILING_WARN ? 'warn' : null;
}

export interface TrafficBar {
  start: number;
  end: number;
  succeeded: number;
  failed: number;
  total: number;
}

/** Every step of the range. The API leaves out the ones without requests. */
export function trafficBars(traffic: RotatorTraffic): TrafficBar[] {
  const from = Date.parse(traffic.from), to = Date.parse(traffic.to), step = traffic.stepSeconds * 1000;
  if (!Number.isFinite(from) || !Number.isFinite(to) || !(step > 0)) return [];
  const known = new Map(traffic.series.map(entry => [Date.parse(entry.start), entry]));
  return Array.from({length: Math.max(0, Math.floor((to - from) / step)) + 1}, (_, index) => {
    const start = from + index * step;
    const {succeeded = 0, failed = 0} = known.get(start) ?? {};
    return {start, end: start + step, succeeded, failed, total: succeeded + failed};
  });
}
