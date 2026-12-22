import {AlertsPage} from '../models/Alert';
import {RotatingProxy} from '../models/RotatingProxy';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {scrapeStatusTone} from '../models/ScrapeSourceStatus';
import {WorkspaceAllowances} from '../models/Workspace';
import {CountryBreakdownEntry, DashboardView, JudgeValidProxy, ProtocolBreakdown, ProxyHistoryEntry, ProxySnapshotEntry, ReputationBreakdown} from '../services/graphql.service';

const HOUR = 3_600_000;

/** A part of the page with its own request: undefined while it loads, null when it could not be loaded. */
export type DashboardPart<T> = T | null | undefined;

/** Current pool counts. A count the snapshot does not have yet is null, never zero. */
export interface PoolSummary {
  alive: number | null;
  /** Routes that are checked: not paused and not archived. */
  active: number | null;
  /** Active proxies that failed their last check. */
  dead: number | null;
  /** Active proxies without a result under the current checker settings. */
  unchecked: number | null;
  /** Paused or archived proxies. */
  inactive: number | null;
}

export function summarizePool(view: DashboardView): PoolSummary {
  // The reputation breakdown counts every active proxy once, from the same build as the other counts.
  const reputation = view.info.reputationBreakdown;
  const active = reputation ? reputation.good + reputation.neutral + reputation.poor + reputation.unknown : null;
  const status = view.statusBreakdown;
  return {
    alive: status?.alive ?? null,
    active,
    dead: status?.dead ?? null,
    unchecked: status?.unchecked ?? null,
    inactive: active === null || view.proxyCount === null ? null : Math.max(0, view.proxyCount - active),
  };
}

export interface PoolPoint {
  time: number;
  alive: number;
  /** Active proxies at the last hourly sample before this point; null before the first one. */
  active: number | null;
}

/** Joins the alive samples with the active-proxy samples, which are taken every hour. */
export function buildPoolHistory(alive: readonly ProxySnapshotEntry[], active: readonly ProxyHistoryEntry[]): PoolPoint[] {
  const activeSamples = toSamples(active);
  let index = -1;
  return toSamples(alive).map(sample => {
    while (index + 1 < activeSamples.length && activeSamples[index + 1].time <= sample.time) index++;
    return {time: sample.time, alive: sample.count, active: index < 0 ? null : activeSamples[index].count};
  });
}

function toSamples(entries: readonly {count: number; recordedAt: string}[] | null | undefined): {time: number; count: number}[] {
  return (entries ?? [])
    .map(entry => ({time: Date.parse(entry.recordedAt), count: Number(entry.count)}))
    .filter(sample => Number.isFinite(sample.time) && Number.isFinite(sample.count))
    .sort((a, b) => a.time - b.time);
}

/**
 * How the alive count changed over the 24 hours before the newest point, or null without a
 * sample from about that time: an older one would answer a different question.
 */
export function aliveChangeInDay(points: readonly PoolPoint[], alive: number | null): number | null {
  const last = points[points.length - 1];
  if (!last || alive === null) return null;
  const dayAgo = last.time - 24 * HOUR;
  const baseline = [...points].reverse().find(point => point.time <= dayAgo);
  return baseline && baseline.time >= dayAgo - 6 * HOUR ? alive - baseline.alive : null;
}

export interface CountryShare {
  name: string;
  value: number;
  percentage: number;
}

/** Countries by proxy count. The spellings of a missing country are one entry. */
export function summarizeCountries(breakdown: readonly CountryBreakdownEntry[] | null): CountryShare[] {
  const counts = new Map<string, number>();
  for (const entry of breakdown ?? []) {
    if (entry.count <= 0) continue;
    const name = countryName(entry.country);
    counts.set(name, (counts.get(name) ?? 0) + entry.count);
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return [...counts]
    .map(([name, value]) => ({name, value, percentage: value / total * 100}))
    .sort((a, b) => b.value - a.value);
}

export function countryName(country: string | null | undefined): string {
  const name = country?.trim() ?? '';
  return ['', 'n/a', 'unknown', 'unk'].includes(name.toLowerCase()) ? 'Unknown' : name;
}

export interface BreakdownPart {
  label: string;
  count: number;
  color: string;
  /** Proxy list filters that show exactly the counted proxies. */
  filter?: Record<string, string>;
}

export function reputationParts(breakdown: ReputationBreakdown | null): BreakdownPart[] | null {
  return breakdown && [
    {label: 'Good', count: breakdown.good, color: 'var(--reputation-good)', filter: {state: 'active', reputation: 'good'}},
    {label: 'Neutral', count: breakdown.neutral, color: 'var(--reputation-neutral)', filter: {state: 'active', reputation: 'neutral'}},
    {label: 'Poor', count: breakdown.poor, color: 'var(--reputation-poor)', filter: {state: 'active', reputation: 'poor'}},
    {label: 'Unknown', count: breakdown.unknown, color: 'var(--reputation-unknown)', filter: {state: 'active', reputation: 'unknown'}},
  ];
}

export interface ProtocolCount {
  protocol: 'http' | 'https' | 'socks4' | 'socks5';
  label: string;
  count: number;
  /** Percentage of the alive proxies. The shares add up to more than 100 when proxies support several protocols. */
  share: number;
}

/** Alive proxies per protocol, or null while the counts are not available. */
export function protocolCounts(breakdown: ProtocolBreakdown | null, alive: number | null): ProtocolCount[] | null {
  if (!breakdown || alive === null) return null;
  return ([['http', 'HTTP'], ['https', 'HTTPS'], ['socks4', 'SOCKS4'], ['socks5', 'SOCKS5']] as const)
    .map(([protocol, label]) => ({
      protocol, label, count: breakdown[protocol], share: alive ? Math.min(100, breakdown[protocol] / alive * 100) : 0,
    }));
}

/** Passed checks per anonymity level over all judges. The levels are ordered, so they share one hue from light to dark. */
export function anonymityParts(judges: readonly JudgeValidProxy[] | null): BreakdownPart[] | null {
  const total = (count: (judge: JudgeValidProxy) => number) => judges!.reduce((sum, judge) => sum + count(judge), 0);
  return judges && [
    {label: 'Elite', count: total(judge => judge.eliteProxies), color: 'var(--theme-primary-200)'},
    {label: 'Anonymous', count: total(judge => judge.anonymousProxies), color: 'var(--theme-primary-400)'},
    {label: 'Transparent', count: total(judge => judge.transparentProxies), color: 'var(--theme-primary-700)'},
  ];
}

/** The most sources one request returns; larger workspaces only have their best sources inspected. */
export const SOURCE_PAGE_SIZE = 100;

export interface AttentionItem {
  id: string;
  tone: 'bad' | 'warn';
  title: string;
  detail: string;
  /** When the problem started, if that is known. */
  since?: string;
  link: string | (string | number)[];
  queryParams?: Record<string, string | number>;
}

export interface AttentionInput {
  pool: PoolSummary;
  /** Health counts are current, so a zero means no alive proxies instead of no results yet. */
  healthCurrent: boolean;
  proxyLimit: number | null;
  alerts: DashboardPart<AlertsPage>;
  rotators: DashboardPart<RotatingProxy[]>;
  sources: DashboardPart<ScrapeSourceInfo[]>;
  allowances: DashboardPart<WorkspaceAllowances>;
  format: {count: (value: number) => string; day: (iso: string) => string};
}

const MAX_INCIDENTS = 4;

/** Everything that needs a person, the serious problems first. */
export function buildAttentionItems(input: AttentionInput): AttentionItem[] {
  const items = [
    ...poolItems(input),
    ...incidentItems(input),
    ...rotatorItems(input),
    ...allowanceItems(input),
    ...sourceItems(input),
  ];
  return [...items.filter(item => item.tone === 'bad'), ...items.filter(item => item.tone === 'warn')];
}

function poolItems({pool, healthCurrent, proxyLimit, format}: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (healthCurrent && pool.alive === 0 && pool.active) {
    items.push({
      id: 'pool-empty', tone: 'bad', title: 'No proxy is alive',
      detail: `${format.count(pool.active)} active ${pool.active === 1 ? 'proxy' : 'proxies'}, none passed a check`,
      link: '/proxies',
    });
  }
  if (proxyLimit !== null && proxyLimit > 0 && pool.active !== null && pool.active >= proxyLimit) {
    items.push({
      id: 'proxy-limit', tone: 'warn', title: 'Proxy limit reached',
      detail: `${format.count(pool.active)} of ${format.count(proxyLimit)} active, new proxies stay paused`,
      link: '/workspace',
    });
  }
  return items;
}

function incidentItems({alerts, format}: AttentionInput): AttentionItem[] {
  const open = (alerts?.rules ?? []).filter(rule => rule.active_incident_id !== null);
  const items = open.slice(0, MAX_INCIDENTS).map((rule): AttentionItem => {
    const incident = alerts?.incidents.find(candidate => candidate.id === rule.active_incident_id);
    const metric = {usable_routes: 'Alive proxies', success_rate: 'Success rate', latency_ms: 'Latency'}[rule.metric];
    const unit = {usable_routes: '', success_rate: '%', latency_ms: ' ms'}[rule.metric];
    const value = rule.last_value ?? incident?.opening_value;
    const limit = `limit ${format.count(rule.threshold)}${unit}`;
    return {
      id: `incident-${rule.active_incident_id}`, tone: 'bad', title: rule.name,
      detail: value === undefined ? `${metric}, ${limit}` : `${metric} ${format.count(value)}${unit}, ${limit}`,
      since: incident?.opened_at ?? rule.breach_since ?? undefined,
      link: '/alerts', queryParams: {section: 'history', incident: rule.active_incident_id!},
    };
  });
  const more = open.length - items.length;
  if (more > 0) {
    items.push({
      id: 'incidents-more', tone: 'bad', title: `${more} more open ${more === 1 ? 'incident' : 'incidents'}`,
      detail: open.slice(MAX_INCIDENTS).map(rule => rule.name).join(', '),
      link: '/alerts', queryParams: {section: 'history'},
    });
  }
  return items;
}

function rotatorItems({rotators, healthCurrent}: AttentionInput): AttentionItem[] {
  const empty = healthCurrent ? (rotators ?? []).filter(rotator => rotator.alive_proxy_count === 0) : [];
  if (!empty.length) return [];
  return [{
    id: 'rotators-empty', tone: 'bad',
    title: empty.length === 1 ? `${empty[0].name} has no alive proxies` : `${empty.length} rotating proxies have no alive proxies`,
    detail: empty.length === 1 ? 'Requests through this rotating proxy fail' : empty.map(rotator => rotator.name).join(', '),
    link: '/rotating',
  }];
}

function allowanceItems({allowances, format}: AttentionInput): AttentionItem[] {
  if (!allowances) return [];
  const reset = format.day(allowances.period_end);
  const kinds = [
    {id: 'checks', label: 'Checks', exhausted: allowances.checks_exhausted, runOut: allowances.checks_run_out_at},
    {id: 'scrapes', label: 'Scrapes', exhausted: allowances.scrapes_exhausted, runOut: allowances.scrapes_run_out_at},
  ];
  return kinds.flatMap(({id, label, exhausted, runOut}): AttentionItem[] => {
    if (exhausted) {
      return [{id: `${id}-exhausted`, tone: 'bad', title: `${label} are used up`, detail: `Paused until the allowance resets on ${reset}`, link: '/workspace'}];
    }
    if (runOut) {
      return [{id: `${id}-run-out`, tone: 'warn', title: `${label} run out around ${format.day(runOut)}`, detail: `The allowance resets on ${reset}`, link: '/workspace'}];
    }
    return [];
  });
}

function sourceItems({sources}: AttentionInput): AttentionItem[] {
  const failing = (sources ?? []).filter(source => ['bad', 'warn'].includes(scrapeStatusTone(source.last_scrape_status)));
  if (!failing.length) return [];
  const reasons = [
    {status: 'error', label: 'failed'},
    {status: 'blocked', label: 'blocked by robots.txt'},
    {status: 'empty', label: 'empty'},
  ].map(({status, label}) => ({label, count: failing.filter(source => source.last_scrape_status === status).length}))
    .filter(reason => reason.count > 0);
  // Past one page there may be more failing sources than the ones inspected.
  const atLeast = (sources?.length ?? 0) >= SOURCE_PAGE_SIZE ? 'At least ' : '';
  if (failing.length === 1 && !atLeast) {
    return [{
      id: 'sources', tone: 'warn', title: '1 scrape source returned no proxies',
      detail: `${sourceName(failing[0].url)}: ${reasons[0].label}`, link: ['/scraper', failing[0].id],
    }];
  }
  return [{
    id: 'sources', tone: 'warn', title: `${atLeast}${failing.length} scrape sources returned no proxies`,
    detail: reasons.map(reason => `${reason.count} ${reason.label}`).join(', '), link: '/scraper',
  }];
}

/** A source URL without its scheme, so rows start with the part that tells them apart. */
export function sourceName(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\/(www\.)?/i, '').replace(/\/$/, '');
}
