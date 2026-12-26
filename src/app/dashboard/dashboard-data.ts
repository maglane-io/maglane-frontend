import {AlertsPage} from '../models/Alert';
import {RotatingProxy} from '../models/RotatingProxy';
import {RotatorTraffic} from '../models/RotatorTraffic';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {scrapeStatusTone} from '../models/ScrapeSourceStatus';
import {WorkspaceAllowances} from '../models/Workspace';
import {CountryBreakdownEntry, DashboardView, ProtocolBreakdown, ProxyHistoryEntry, ProxySnapshotEntry, ReputationBreakdown} from '../services/graphql.service';
import {bothKinds, decidedRequests, failedRequests, failedShare, failingTone, failureReasons} from './dashboard-traffic';

const HOUR = 3_600_000;
/** Active proxies are recorded every hour; an older sample than this says nothing about a point. */
const ACTIVE_SAMPLE_MAX_AGE = 2 * HOUR;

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
  /** Paused or archived proxies. Null while the counts it is derived from come from different moments. */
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
    inactive: active === null || view.proxyCount === null || view.proxyCount < active ? null : view.proxyCount - active,
  };
}

export interface PoolPart {
  id: 'alive' | 'dead' | 'unchecked' | 'inactive';
  count: number;
}

/** The parts of the whole pool, or null unless every count is known and they add up. */
export function poolParts({alive, active, dead, unchecked, inactive}: PoolSummary): PoolPart[] | null {
  if (alive === null || dead === null || unchecked === null || inactive === null || alive + dead + unchecked !== active) return null;
  return [
    {id: 'alive', count: alive}, {id: 'dead', count: dead}, {id: 'unchecked', count: unchecked}, {id: 'inactive', count: inactive},
  ];
}

export interface PoolPoint {
  time: number;
  alive: number;
  /** Active proxies at the last hourly sample before this point; null without a recent one. */
  active: number | null;
}

/** Joins the alive samples with the active-proxy samples, which are taken every hour. */
export function buildPoolHistory(alive: readonly ProxySnapshotEntry[], active: readonly ProxyHistoryEntry[]): PoolPoint[] {
  const activeSamples = toSamples(active);
  let index = -1;
  return toSamples(alive).map(sample => {
    while (index + 1 < activeSamples.length && activeSamples[index + 1].time <= sample.time) index++;
    const latest = activeSamples[index];
    return {time: sample.time, alive: sample.count, active: latest && sample.time - latest.time <= ACTIVE_SAMPLE_MAX_AGE ? latest.count : null};
  });
}

function toSamples(entries: readonly {count: number; recordedAt: string}[] | null | undefined): {time: number; count: number}[] {
  return (entries ?? [])
    .map(entry => ({time: Date.parse(entry.recordedAt), count: Number(entry.count)}))
    .filter(sample => Number.isFinite(sample.time) && Number.isFinite(sample.count))
    .sort((a, b) => a.time - b.time);
}

export interface AliveChange {
  difference: number;
  /** The age of the sample it was compared with. */
  hoursAgo: number;
}

/**
 * How the alive count, taken at `countedAt`, differs from the sample closest to `hours` before. Null without
 * a sample from about that time, and for a recorded zero: older backends also recorded zero while checker settings were applied.
 */
export function aliveChange(points: readonly PoolPoint[], alive: number | null, countedAt: number, hours: number): AliveChange | null {
  if (alive === null || !Number.isFinite(countedAt) || !points.length) return null;
  const target = countedAt - hours * HOUR;
  const baseline = points.reduce((best, point) => Math.abs(point.time - target) < Math.abs(best.time - target) ? point : best);
  if (Math.abs(baseline.time - target) > hours * HOUR / 4 || baseline.alive === 0) return null;
  return {difference: alive - baseline.alive, hoursAgo: (countedAt - baseline.time) / HOUR};
}

export interface CountryShare {
  name: string;
  value: number;
  percentage: number;
}

/**
 * Countries by proxy count, or null while the counts are not available. Spellings that differ only in case are one entry,
 * as in the proxy list's filter, and so are the spellings of a missing country.
 */
export function summarizeCountries(breakdown: readonly CountryBreakdownEntry[] | null): CountryShare[] | null {
  if (!breakdown) return null;
  const countries = new Map<string, {name: string; value: number; largest: number}>();
  for (const entry of breakdown) {
    if (entry.count <= 0) continue;
    const name = countryName(entry.country);
    const known = countries.get(name.toLowerCase());
    if (!known) {
      countries.set(name.toLowerCase(), {name, value: entry.count, largest: entry.count});
      continue;
    }
    known.value += entry.count;
    if (entry.count > known.largest) Object.assign(known, {name, largest: entry.count});
  }
  const total = [...countries.values()].reduce((sum, country) => sum + country.value, 0);
  return [...countries.values()]
    .map(({name, value}) => ({name, value, percentage: value / total * 100}))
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
  filter: Record<string, string>;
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

/**
 * The allowances' usage and forecast belong to the current period. The API sends zeros without `computed_at`
 * until the first figures exist, and a page left open can outlive the period.
 */
export function hasCurrentPacing(allowances: WorkspaceAllowances, now: number): boolean {
  const start = Date.parse(allowances.period_start), end = Date.parse(allowances.period_end);
  const computed = Date.parse(allowances.computed_at ?? '');
  return [now, computed].every(time => time >= start && time < end);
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
  traffic: DashboardPart<RotatorTraffic>;
  sources: DashboardPart<ScrapeSourceInfo[]>;
  allowances: DashboardPart<WorkspaceAllowances>;
  now: number;
  format: {count: (value: number) => string; day: (iso: string) => string; time: (iso: string) => string};
}

const MAX_INCIDENTS = 4;
const MAX_FAILING_ROTATORS = 3;

/** Everything that needs a person, the serious problems first. */
export function buildAttentionItems(input: AttentionInput): AttentionItem[] {
  const items = [
    ...poolItems(input),
    ...incidentItems(input),
    ...deliveryItems(input),
    ...rotatorItems(input),
    ...failingRotatorItems(input),
    ...allowanceItems(input),
    ...sourceItems(input),
  ];
  return [...items.filter(item => item.tone === 'bad'), ...items.filter(item => item.tone === 'warn')];
}

function poolItems({pool, healthCurrent, proxyLimit, format}: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  // Without a failed proxy the first results are still on their way.
  if (healthCurrent && pool.alive === 0 && pool.dead && pool.active) {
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
    const limit = `limit ${format.count(rule.threshold)}${unit}`;
    return {
      id: `incident-${rule.active_incident_id}`, tone: 'bad', title: rule.name,
      detail: rule.last_value === null ? `${metric}: no current reading, ${limit}` : `${metric} ${format.count(rule.last_value)}${unit}, ${limit}`,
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

/** Messages that did not get out, one item per open incident. The API returns the deliveries of its newest incidents only. */
function deliveryItems({alerts}: AttentionInput): AttentionItem[] {
  return (alerts?.rules ?? []).flatMap((rule): AttentionItem[] => {
    if (rule.active_incident_id === null) return [];
    const failed = alerts!.deliveries.filter(delivery => delivery.incident_id === rule.active_incident_id && delivery.status === 'failed');
    if (!failed.length) return [];
    const destinations = [...new Set(failed.map(delivery => delivery.destination_name))].join(', ');
    return [{
      id: `delivery-${rule.active_incident_id}`, tone: 'warn',
      title: failed.length === 1 ? 'Alert message not delivered' : `${failed.length} alert messages not delivered`,
      detail: `${rule.name}, to ${destinations}`,
      link: '/alerts', queryParams: {section: 'history', incident: rule.active_incident_id},
    }];
  });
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

/** Rotating proxies that fail many requests right now. Ones without an alive proxy are listed as that. */
function failingRotatorItems({rotators, traffic, healthCurrent, format}: AttentionInput): AttentionItem[] {
  if (!rotators || !traffic) return [];
  const recent = new Map(traffic.rotators.map(entry => [entry.id, bothKinds(entry.recent)]));
  const failing = rotators.flatMap(rotator => {
    const counts = recent.get(rotator.id);
    const tone = counts && !(healthCurrent && rotator.alive_proxy_count === 0) ? failingTone(counts) : null;
    return counts && tone ? [{rotator, counts, tone, share: failedRequests(counts) / decidedRequests(counts)}] : [];
  }).sort((a, b) => b.share - a.share);
  const items = failing.slice(0, MAX_FAILING_ROTATORS).map(({rotator, counts, tone}): AttentionItem => {
    const [reason] = failureReasons(counts);
    return {
      id: `rotator-failing-${rotator.id}`, tone,
      title: `${rotator.name}: ${failedShare(counts, format.count)} of ${format.count(decidedRequests(counts))} requests failed since ${format.time(traffic.recentFrom)}`,
      detail: `Most common reason: ${reason.label.toLowerCase()}`,
      link: '/rotating',
    };
  });
  const more = failing.slice(MAX_FAILING_ROTATORS);
  if (more.length) {
    items.push({
      id: 'rotators-failing-more', tone: more[0].tone,
      title: `${more.length} more rotating ${more.length === 1 ? 'proxy fails' : 'proxies fail'} many requests`,
      detail: joinNames([...more.slice(0, 5).map(({rotator}) => rotator.name), ...(more.length > 5 ? [`${more.length - 5} more`] : [])]),
      link: '/rotating',
    });
  }
  return items;
}

function allowanceItems({allowances, format, now}: AttentionInput): AttentionItem[] {
  if (!allowances || !hasCurrentPacing(allowances, now)) return [];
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
  const failing = (sources ?? []).filter(hasScrapeIssue);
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

/** The last scrape failed, was blocked or returned no proxies. */
export function hasScrapeIssue(source: ScrapeSourceInfo): boolean {
  return ['bad', 'warn'].includes(scrapeStatusTone(source.last_scrape_status));
}

/** What the loaded page of sources leaves out, or null when it holds all of them. While health is not current the API cannot rank them. */
export function sourceCoverageNote(sources: DashboardPart<ScrapeSourceInfo[]>, healthCurrent: boolean): string | null {
  if ((sources?.length ?? 0) < SOURCE_PAGE_SIZE) return null;
  return `Only the ${healthCurrent ? `${SOURCE_PAGE_SIZE} sources with the most alive proxies` : `first ${SOURCE_PAGE_SIZE} sources`} were checked.`;
}

export interface AlertCoverage {
  /** Alert rules that are switched on. */
  on: number;
  /** Of those, the ones without a reading. */
  withoutData: number;
  /** Of those, the ones past their limit that have not opened an incident yet. */
  pastLimit: number;
}

export function alertCoverage(alerts: DashboardPart<AlertsPage>): AlertCoverage | null {
  if (!alerts) return null;
  const on = alerts.rules.filter(rule => rule.enabled);
  const quiet = on.filter(rule => rule.active_incident_id === null);
  return {
    on: on.length,
    withoutData: quiet.filter(rule => rule.status === 'unknown').length,
    pastLimit: quiet.filter(rule => rule.status !== 'unknown' && rule.breach_since).length,
  };
}

/** "alerts", "alerts and allowances", "alerts, rotating proxies and allowances". */
export function joinNames(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Why the list of problems may be incomplete. */
export function attentionNotes(
  {pool, healthCurrent, sources, allowances, now}: AttentionInput, missing: readonly string[], notRefreshed: readonly string[],
): string[] {
  const refreshed = joinNames(notRefreshed);
  return [
    missing.length ? `Could not check ${joinNames(missing)}.` : null,
    refreshed ? `${refreshed[0].toUpperCase()}${refreshed.slice(1)} could not be refreshed.` : null,
    healthCurrent ? null : 'Current check results are not available yet.',
    healthCurrent && pool.active && pool.unchecked === pool.active ? 'Waiting for the first check results.' : null,
    sourceCoverageNote(sources, healthCurrent),
    allowances && !hasCurrentPacing(allowances, now) ? 'Allowance figures are not available yet.' : null,
  ].filter(note => note !== null);
}

/** A source URL without its scheme, so rows start with the part that tells them apart. */
export function sourceName(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\/(www\.)?/i, '').replace(/\/$/, '');
}
