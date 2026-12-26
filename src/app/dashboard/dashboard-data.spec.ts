import {AlertRule, AlertsPage} from '../models/Alert';
import {RotatingProxy} from '../models/RotatingProxy';
import {RotatorTraffic, RotatorTrafficCounts} from '../models/RotatorTraffic';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {WorkspaceAllowances} from '../models/Workspace';
import {DashboardView} from '../services/graphql.service';
import {
  alertCoverage, aliveChange, AttentionInput, attentionNotes, buildAttentionItems, buildPoolHistory, hasCurrentPacing, joinNames, PoolPoint, poolParts,
  protocolCounts, SOURCE_PAGE_SIZE, sourceCoverageNote, sourceName, summarizeCountries, summarizePool,
} from './dashboard-data';
import {sumCounts} from './dashboard-traffic';

const view = (changes: Partial<DashboardView>, reputation: DashboardView['info']['reputationBreakdown'] = null) => ({
  statusBreakdown: null, proxyCount: null, info: {reputationBreakdown: reputation}, ...changes,
}) as DashboardView;
const at = (time: string) => `2026-12-20T${time}:00Z`;

describe('summarizePool', () => {
  it('splits the owned proxies into alive, dead, unchecked and inactive', () => {
    expect(summarizePool(view({statusBreakdown: {alive: 700, dead: 60, unchecked: 40}, proxyCount: 1000}, {good: 600, neutral: 100, poor: 50, unknown: 50})))
      .toEqual({alive: 700, active: 800, dead: 60, unchecked: 40, inactive: 200});
  });

  it('keeps missing counts missing', () => {
    expect(summarizePool(view({proxyCount: 1000}))).toEqual({alive: null, active: null, dead: null, unchecked: null, inactive: null});
  });

  it('has no inactive count when the counts come from different moments', () => {
    expect(summarizePool(view({proxyCount: 9}, {good: 10, neutral: 0, poor: 0, unknown: 0})).inactive).toBeNull();
  });
});

describe('poolParts', () => {
  const pool = {alive: 70, active: 100, dead: 20, unchecked: 10, inactive: 5};

  it('splits the pool only when every count is known and they add up', () => {
    expect(poolParts(pool)?.map(part => [part.id, part.count])).toEqual([['alive', 70], ['dead', 20], ['unchecked', 10], ['inactive', 5]]);
    expect(poolParts({...pool, dead: 19})).toBeNull();
    expect(poolParts({...pool, inactive: null})).toBeNull();
    expect(poolParts({...pool, active: null})).toBeNull();
  });
});

describe('buildPoolHistory', () => {
  it('gives each alive sample the latest active count before it', () => {
    const history = buildPoolHistory(
      [{count: 72, recordedAt: at('11:10')}, {count: 70, recordedAt: at('09:50')}, {count: 71, recordedAt: at('10:20')}],
      [{count: 90, recordedAt: at('11:00')}, {count: 80, recordedAt: at('10:00')}],
    );
    expect(history.map(point => [point.alive, point.active])).toEqual([[70, null], [71, 80], [72, 90]]);
  });

  it('leaves the active count out where the hourly samples are missing', () => {
    const history = buildPoolHistory(
      [{count: 70, recordedAt: at('10:00')}, {count: 71, recordedAt: at('12:00')}, {count: 72, recordedAt: at('12:10')}, {count: 73, recordedAt: at('15:00')}],
      [{count: 80, recordedAt: at('10:00')}, {count: 90, recordedAt: at('15:00')}],
    );
    expect(history.map(point => point.active)).toEqual([80, 80, null, 90]);
  });

  it('skips samples without a valid time', () => {
    expect(buildPoolHistory([{count: 1, recordedAt: ''}], [])).toEqual([]);
  });
});

describe('aliveChange', () => {
  const now = Date.parse(at('12:00'));
  const points = (...hoursAgo: number[]): PoolPoint[] =>
    hoursAgo.map(hours => ({time: now - hours * 3_600_000, alive: 100 + hours, active: null}));

  it('compares with the sample closest to the start of the range and gives its real age', () => {
    expect(aliveChange(points(30, 25, 12, 0), 110, now, 24)).toEqual({difference: 110 - 125, hoursAgo: 25});
    expect(aliveChange(points(170, 25, 0), 110, now, 168)).toEqual({difference: 110 - 270, hoursAgo: 170});
  });

  it('counts back from when the alive count was taken', () => {
    expect(aliveChange(points(30, 24), 110, now - 6 * 3_600_000, 24)).toEqual({difference: 110 - 130, hoursAgo: 24});
  });

  it('stays silent without a sample from about that time', () => {
    expect(aliveChange(points(12, 0), 110, now, 24)).toBeNull();
    expect(aliveChange(points(40, 0), 110, now, 24)).toBeNull();
    expect(aliveChange(points(24, 0), null, now, 24)).toBeNull();
    expect(aliveChange(points(24, 0), 110, NaN, 24)).toBeNull();
    expect(aliveChange([], 110, now, 24)).toBeNull();
  });

  it('does not compare with a zero, which is also recorded while settings are applied', () => {
    expect(aliveChange([{time: now - 24 * 3_600_000, alive: 0, active: null}], 110, now, 24)).toBeNull();
  });
});

describe('summarizeCountries', () => {
  it('counts every spelling of a missing country as one', () => {
    expect(summarizeCountries([
      {country: 'Unknown', count: 10}, {country: 'N/A', count: 5}, {country: 'unk', count: 3}, {country: '', count: 2},
      {country: 'Germany', count: 60}, {country: 'France', count: 0},
    ])).toEqual([{name: 'Germany', value: 60, percentage: 75}, {name: 'Unknown', value: 20, percentage: 25}]);
  });

  it('joins spellings that differ in case under the most common one', () => {
    expect(summarizeCountries([{country: 'germany', count: 5}, {country: 'Germany', count: 60}, {country: 'GERMANY', count: 15}]))
      .toEqual([{name: 'Germany', value: 80, percentage: 100}]);
  });

  it('tells missing counts from no countries', () => {
    expect(summarizeCountries(null)).toBeNull();
    expect(summarizeCountries([])).toEqual([]);
  });
});

describe('protocolCounts', () => {
  const breakdown = {http: 60, https: 45, socks4: 0, socks5: 30};

  it('gives each protocol its share of the alive proxies', () => {
    expect(protocolCounts(breakdown, 60)?.map(({label, count, share}) => [label, count, share]))
      .toEqual([['HTTP', 60, 100], ['HTTPS', 45, 75], ['SOCKS4', 0, 0], ['SOCKS5', 30, 50]]);
  });

  it('has no shares without alive proxies and nothing without counts', () => {
    expect(protocolCounts({http: 0, https: 0, socks4: 0, socks5: 0}, 0)?.map(({share}) => share)).toEqual([0, 0, 0, 0]);
    expect(protocolCounts(null, 60)).toBeNull();
    expect(protocolCounts(breakdown, null)).toBeNull();
  });
});

describe('hasCurrentPacing', () => {
  const allowances = {period_start: '2026-12-01T00:00:00Z', period_end: '2027-01-01T00:00:00Z', computed_at: at('11:00')} as WorkspaceAllowances;
  const now = Date.parse(at('12:00'));

  it('accepts figures computed in the running period only', () => {
    expect(hasCurrentPacing(allowances, now)).toBeTrue();
    expect(hasCurrentPacing({...allowances, computed_at: undefined}, now)).toBeFalse();
    expect(hasCurrentPacing({...allowances, computed_at: '2026-11-30T23:00:00Z'}, now)).toBeFalse();
    expect(hasCurrentPacing(allowances, Date.parse('2027-01-01T00:00:00Z'))).toBeFalse();
  });
});

describe('buildAttentionItems', () => {
  const rule = (id: number, changes: Partial<AlertRule> = {}) => ({
    id, name: `Rule ${id}`, metric: 'success_rate', threshold: 90, last_value: 76, active_incident_id: id * 10, breach_since: null, ...changes,
  }) as AlertRule;
  const source = (id: number, status: string) => ({
    id, url: `https://lists.example.net/${id}.txt`, last_scrape_status: status,
  }) as ScrapeSourceInfo;
  const pacing = (changes: Partial<WorkspaceAllowances> = {}) => ({
    checks_exhausted: false, scrapes_exhausted: false, period_start: '2026-12-01', period_end: '2027-01-01', computed_at: at('11:00'), ...changes,
  }) as WorkspaceAllowances;
  const input = (changes: Partial<AttentionInput> = {}): AttentionInput => ({
    pool: {alive: 70, active: 80, dead: 10, unchecked: 0, inactive: 0},
    healthCurrent: true,
    proxyLimit: null,
    alerts: {rules: [], incidents: [], deliveries: []} as unknown as AlertsPage,
    rotators: [],
    traffic: null,
    sources: [],
    allowances: pacing(),
    now: Date.parse(at('12:00')),
    format: {count: String, day: iso => iso.slice(5, 10), time: iso => iso.slice(11, 16)},
    ...changes,
  });
  const titles = (changes: Partial<AttentionInput>) => buildAttentionItems(input(changes)).map(item => item.title);

  it('has nothing to say about a healthy workspace or parts still loading', () => {
    expect(titles({})).toEqual([]);
    expect(titles({alerts: undefined, rotators: undefined, sources: null, allowances: null})).toEqual([]);
  });

  it('describes open incidents and links to them', () => {
    const [item] = buildAttentionItems(input({alerts: {
      rules: [rule(1), rule(2, {active_incident_id: null})],
      incidents: [{id: 10, opened_at: at('08:00')}], deliveries: [],
    } as unknown as AlertsPage}));
    expect(item).toEqual({
      id: 'incident-10', tone: 'bad', title: 'Rule 1', detail: 'Success rate 76%, limit 90%', since: at('08:00'),
      link: '/alerts', queryParams: {section: 'history', incident: 10},
    });
  });

  it('says so when an open incident has no current reading', () => {
    const alerts = {rules: [rule(1, {last_value: null})], incidents: [], deliveries: []} as unknown as AlertsPage;
    expect(buildAttentionItems(input({alerts}))[0].detail).toBe('Success rate: no current reading, limit 90%');
  });

  it('reports failed messages of open incidents once per incident', () => {
    const delivery = (incident: number, status: string, name: string) => ({incident_id: incident, status, destination_name: name});
    const alerts = {
      rules: [rule(1), rule(2), rule(3, {active_incident_id: null})], incidents: [],
      deliveries: [
        delivery(10, 'failed', 'Email'), delivery(10, 'failed', 'Webhook'), delivery(10, 'delivered', 'Chat'), delivery(20, 'failed', 'Email'),
        delivery(30, 'failed', 'Email'),
      ],
    } as unknown as AlertsPage;
    expect(buildAttentionItems(input({alerts})).filter(item => item.tone === 'warn').map(item => [item.title, item.detail])).toEqual([
      ['2 alert messages not delivered', 'Rule 1, to Email, Webhook'], ['Alert message not delivered', 'Rule 2, to Email'],
    ]);
  });

  it('ignores allowance figures that are missing or from another period', () => {
    expect(titles({allowances: pacing({checks_exhausted: true, computed_at: undefined})})).toEqual([]);
    expect(titles({allowances: pacing({checks_exhausted: true}), now: Date.parse('2027-01-02')})).toEqual([]);
  });

  it('does not call a pool dead before any check has failed', () => {
    expect(titles({pool: {alive: 0, active: 80, dead: 0, unchecked: 80, inactive: 0}})).toEqual([]);
  });

  it('groups incidents past the fourth', () => {
    const rules = [1, 2, 3, 4, 5, 6].map(id => rule(id));
    expect(titles({alerts: {rules, incidents: [], deliveries: []} as unknown as AlertsPage}))
      .toEqual(['Rule 1', 'Rule 2', 'Rule 3', 'Rule 4', '2 more open incidents']);
  });

  it('reports zero alive proxies only while the counts are current', () => {
    const empty = {
      pool: {alive: 0, active: 80, dead: 80, unchecked: 0, inactive: 0},
      rotators: [{name: 'Crawler', alive_proxy_count: 0}, {name: 'Checkout', alive_proxy_count: 3}] as RotatingProxy[],
    };
    expect(titles(empty)).toEqual(['No proxy is alive', 'Crawler has no alive proxies']);
    expect(titles({...empty, healthCurrent: false})).toEqual([]);
  });

  describe('about failing requests', () => {
    const traffic = (...recent: [id: number, counts: Partial<RotatorTrafficCounts>][]) => ({
      recentFrom: at('11:45'),
      rotators: recent.map(([id, counts]) => ({id, range: {http: null, tunnel: null}, recent: {http: {...sumCounts([]), ...counts}, tunnel: null}})),
    }) as unknown as RotatorTraffic;
    const rotator = (id: number, alive = 5) => ({id, name: `Proxy ${id}`, alive_proxy_count: alive}) as RotatingProxy;

    it('names the share, the start and the main reason', () => {
      const items = buildAttentionItems(input({
        rotators: [rotator(1)], traffic: traffic([1, {succeeded: 744, upstreamFailed: 400, timedOut: 56}]),
      }));
      expect(items).toEqual([{
        id: 'rotator-failing-1', tone: 'warn', title: 'Proxy 1: 38% of 1200 requests failed since 11:45',
        detail: 'Most common reason: connection failed', link: '/rotating',
      }]);
    });

    it('starts above 10% and turns into a problem above 50%, by the exact share', () => {
      const tone = (succeeded: number, timedOut: number, more: Partial<RotatorTrafficCounts> = {}) =>
        buildAttentionItems(input({rotators: [rotator(1)], traffic: traffic([1, {succeeded, timedOut, ...more}])}))[0]?.tone;
      expect(tone(900, 100)).toBeUndefined();
      expect(tone(89_999, 10_001)).toBe('warn');
      expect(tone(50, 50)).toBe('warn');
      expect(tone(49_999, 50_001)).toBe('bad');
      expect(tone(0, 19)).toBeUndefined();
      expect(tone(0, 20)).toBe('bad');
      // Requests the client gave up on neither count as failed nor towards the 20.
      expect(tone(5, 14, {cancelled: 500})).toBeUndefined();
    });

    it('does not repeat one without alive proxies, unless that count is not current', () => {
      const failing = {rotators: [rotator(1, 0)], traffic: traffic([1, {noProxy: 100}])};
      expect(titles(failing)).toEqual(['Proxy 1 has no alive proxies']);
      expect(titles({...failing, healthCurrent: false})).toEqual(['Proxy 1: 100% of 100 requests failed since 11:45']);
    });

    it('lists the three worst and groups the rest', () => {
      const failed = [30, 90, 60, 20, 40];
      expect(titles({
        rotators: failed.map((_, index) => rotator(index)),
        traffic: traffic(...failed.map((count, index) => [index, {succeeded: 100 - count, timedOut: count}] as [number, object])),
      })).toEqual([
        'Proxy 1: 90% of 100 requests failed since 11:45', 'Proxy 2: 60% of 100 requests failed since 11:45',
        'Proxy 4: 40% of 100 requests failed since 11:45', '2 more rotating proxies fail many requests',
      ]);
    });

    it('ignores traffic of a rotating proxy that is no longer listed', () => {
      expect(titles({rotators: [], traffic: traffic([1, {timedOut: 100}])})).toEqual([]);
      expect(titles({rotators: undefined, traffic: traffic([1, {timedOut: 100}])})).toEqual([]);
    });
  });

  it('lists problems before warnings', () => {
    expect(titles({
      proxyLimit: 80,
      sources: [source(1, 'error'), source(2, 'success')],
      allowances: pacing({checks_exhausted: true, scrapes_run_out_at: '2026-12-28'}),
    })).toEqual(['Checks are used up', 'Proxy limit reached', 'Scrapes run out around 12-28', '1 scrape source returned no proxies']);
  });

  it('groups failing sources by reason and links a single one directly', () => {
    const grouped = buildAttentionItems(input({sources: [source(1, 'error'), source(2, 'blocked'), source(3, 'empty'), source(4, 'error')]}))[0];
    expect(grouped.title).toBe('4 scrape sources returned no proxies');
    expect(grouped.detail).toBe('2 failed, 1 blocked by robots.txt, 1 empty');
    const single = buildAttentionItems(input({sources: [source(7, 'empty')]}))[0];
    expect(single.detail).toBe('lists.example.net/7.txt: empty');
    expect(single.link).toEqual(['/scraper', 7]);
  });

  it('says "at least" when the workspace has more sources than were loaded', () => {
    const sources = Array.from({length: SOURCE_PAGE_SIZE}, (_, index) => source(index, index < 2 ? 'error' : 'success'));
    expect(titles({sources})).toEqual(['At least 2 scrape sources returned no proxies']);
  });
});

describe('what the list of problems may leave out', () => {
  const now = Date.parse(at('12:00'));
  const input = {
    pool: {alive: 0, active: 80, dead: 0, unchecked: 80, inactive: 0}, healthCurrent: true, sources: [], allowances: undefined, now,
  } as unknown as AttentionInput;

  it('names the parts it could not check or refresh and the results it waits for', () => {
    expect(attentionNotes(input, ['alerts'], ['rotating proxies', 'allowances'])).toEqual([
      'Could not check alerts.', 'Rotating proxies and allowances could not be refreshed.', 'Waiting for the first check results.',
    ]);
    expect(attentionNotes({...input, healthCurrent: false}, [], [])).toEqual(['Current check results are not available yet.']);
  });

  it('mentions the inspected sources only when there may be more', () => {
    const sources = Array.from({length: SOURCE_PAGE_SIZE}, (_, id) => ({id}) as ScrapeSourceInfo);
    expect(sourceCoverageNote(sources.slice(1), true)).toBeNull();
    expect(sourceCoverageNote(sources, true)).toBe('Only the 100 sources with the most alive proxies were checked.');
    expect(sourceCoverageNote(sources, false)).toBe('Only the first 100 sources were checked.');
  });

  it('counts the alert rules that are on, without data and past their limit', () => {
    const rule = {enabled: true, active_incident_id: null, status: 'ok', breach_since: null};
    const alerts = {rules: [
      rule, {...rule, status: 'unknown'}, {...rule, status: 'pending', breach_since: at('11:00')},
      {...rule, active_incident_id: 4, breach_since: at('11:00')}, {...rule, enabled: false, status: 'unknown'},
    ]} as unknown as AlertsPage;
    expect(alertCoverage(alerts)).toEqual({on: 4, withoutData: 1, pastLimit: 1});
    expect(alertCoverage(null)).toBeNull();
  });

  it('joins names as a sentence does', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(joinNames)).toEqual(['', 'a', 'a and b', 'a, b and c']);
  });
});

it('shortens source URLs to host and path', () => {
  expect(sourceName('https://www.example.com/lists/')).toBe('example.com/lists');
  expect(sourceName('http://example.com/a?b=c')).toBe('example.com/a?b=c');
});
