import {AlertRule, AlertsPage} from '../models/Alert';
import {RotatingProxy} from '../models/RotatingProxy';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {WorkspaceAllowances} from '../models/Workspace';
import {DashboardView} from '../services/graphql.service';
import {
  aliveChangeInDay, anonymityParts, AttentionInput, buildAttentionItems, buildPoolHistory, PoolPoint, protocolCounts, SOURCE_PAGE_SIZE, sourceName,
  summarizeCountries, summarizePool,
} from './dashboard-data';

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

  it('never goes negative when the counts come from different moments', () => {
    expect(summarizePool(view({proxyCount: 9}, {good: 10, neutral: 0, poor: 0, unknown: 0})).inactive).toBe(0);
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

  it('skips samples without a valid time', () => {
    expect(buildPoolHistory([{count: 1, recordedAt: ''}], [])).toEqual([]);
  });
});

describe('aliveChangeInDay', () => {
  const points = (...hoursAgo: number[]): PoolPoint[] =>
    hoursAgo.map(hours => ({time: Date.parse(at('12:00')) - hours * 3_600_000, alive: 100 + hours, active: null}));

  it('compares with the sample from a day before', () => {
    expect(aliveChangeInDay(points(30, 24, 12, 0), 110)).toBe(110 - 124);
  });

  it('stays silent without a sample from about that time', () => {
    expect(aliveChangeInDay(points(12, 0), 110)).toBeNull();
    expect(aliveChangeInDay(points(40, 0), 110)).toBeNull();
    expect(aliveChangeInDay(points(24, 0), null)).toBeNull();
    expect(aliveChangeInDay([], 110)).toBeNull();
  });
});

describe('summarizeCountries', () => {
  it('counts every spelling of a missing country as one', () => {
    expect(summarizeCountries([
      {country: 'Unknown', count: 10}, {country: 'N/A', count: 5}, {country: 'unk', count: 3}, {country: '', count: 2},
      {country: 'Germany', count: 60}, {country: 'France', count: 0},
    ])).toEqual([{name: 'Germany', value: 60, percentage: 75}, {name: 'Unknown', value: 20, percentage: 25}]);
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

describe('anonymityParts', () => {
  it('adds up the levels over all judges', () => {
    const judge = {judgeUrl: '', eliteProxies: 5, anonymousProxies: 2, transparentProxies: 1};
    expect(anonymityParts([judge, judge])?.map(part => part.count)).toEqual([10, 4, 2]);
    expect(anonymityParts(null)).toBeNull();
  });
});

describe('buildAttentionItems', () => {
  const rule = (id: number, changes: Partial<AlertRule> = {}) => ({
    id, name: `Rule ${id}`, metric: 'success_rate', threshold: 90, last_value: 76, active_incident_id: id * 10, breach_since: null, ...changes,
  }) as AlertRule;
  const source = (id: number, status: string) => ({
    id, url: `https://lists.example.net/${id}.txt`, last_scrape_status: status,
  }) as ScrapeSourceInfo;
  const input = (changes: Partial<AttentionInput> = {}): AttentionInput => ({
    pool: {alive: 70, active: 80, dead: 10, unchecked: 0, inactive: 0},
    healthCurrent: true,
    proxyLimit: null,
    alerts: {rules: [], incidents: []} as unknown as AlertsPage,
    rotators: [],
    sources: [],
    allowances: {checks_exhausted: false, scrapes_exhausted: false, period_end: '2027-01-01'} as WorkspaceAllowances,
    format: {count: String, day: iso => iso.slice(5, 10)},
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
      incidents: [{id: 10, opened_at: at('08:00')}],
    } as unknown as AlertsPage}));
    expect(item).toEqual({
      id: 'incident-10', tone: 'bad', title: 'Rule 1', detail: 'Success rate 76%, limit 90%', since: at('08:00'),
      link: '/alerts', queryParams: {section: 'history', incident: 10},
    });
  });

  it('groups incidents past the fourth', () => {
    const rules = [1, 2, 3, 4, 5, 6].map(id => rule(id));
    expect(titles({alerts: {rules, incidents: []} as unknown as AlertsPage}))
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

  it('lists problems before warnings', () => {
    expect(titles({
      proxyLimit: 80,
      sources: [source(1, 'error'), source(2, 'success')],
      allowances: {checks_exhausted: true, scrapes_exhausted: false, scrapes_run_out_at: '2026-12-28', period_end: '2027-01-01'} as WorkspaceAllowances,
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

it('shortens source URLs to host and path', () => {
  expect(sourceName('https://www.example.com/lists/')).toBe('example.com/lists');
  expect(sourceName('http://example.com/a?b=c')).toBe('example.com/a?b=c');
});
