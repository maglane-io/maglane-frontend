import { ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import {Component, signal} from '@angular/core';
import {By} from '@angular/platform-browser';
import {provideRouter} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';

import {
  DASHBOARD_OUTDATED_REREQUEST_WINDOW_MS,
  DASHBOARD_REREQUEST_WINDOW_MS,
  DashboardComponent
} from './dashboard.component';
import {PoolCardComponent} from './cards/pool-card/pool-card.component';
import {RotatorsCardComponent} from './cards/rotators-card/rotators-card.component';
import {AlertsPage} from '../models/Alert';
import {RotatingProxy} from '../models/RotatingProxy';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {Workspace, WorkspaceAllowances} from '../models/Workspace';
import {AlertsService} from '../services/alerts.service';
import { DashboardQueryData, GraphqlService } from '../services/graphql.service';
import {HttpService} from '../services/http.service';
import {WorkspaceService} from '../services/workspace.service';

@Component({template: '<h1>Other page</h1>'})
class OtherPageComponent {}

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;
  let graphqlService: jasmine.SpyObj<GraphqlService>;
  let alertsService: jasmine.SpyObj<AlertsService>;
  let http: jasmine.SpyObj<HttpService>;
  let dashboardData: DashboardQueryData;
  let allowances: WorkspaceAllowances;
  const canOperate = signal(true);

  /** The text of an element with one space between the texts of its parts. */
  const text = (selector: string): string => {
    const element = fixture.nativeElement.querySelector(selector) as HTMLElement | null;
    if (!element) return '';
    const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (nodes.nextNode()) parts.push(nodes.currentNode.textContent!.replace(/\s+/g, ' ').trim());
    return parts.filter(Boolean).join(' ');
  };
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const button = (label: string) => [...fixture.nativeElement.querySelectorAll('button')]
    .find((candidate: HTMLElement) => candidate.textContent?.trim() === label) as HTMLButtonElement;
  const press = (label: string) => {
    button(label).click();
    fixture.detectChanges();
  };
  const status = () => text('.dashboard-context__status');
  const refresh = () => {
    component.refresh();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    canOperate.set(true);
    graphqlService = jasmine.createSpyObj<GraphqlService>('GraphqlService', ['fetchDashboardData']);
    alertsService = jasmine.createSpyObj<AlertsService>('AlertsService', ['load']);
    http = jasmine.createSpyObj<HttpService>('HttpService', ['getRotatingProxies', 'getScrapingSourcePage']);
    alertsService.load.and.returnValue(of({rules: [{active_incident_id: null, enabled: true}], incidents: [], deliveries: []} as unknown as AlertsPage));
    http.getRotatingProxies.and.returnValue(of([]));
    http.getScrapingSourcePage.and.returnValue(of([]));
    allowances = {
      used_checks: 0, monthly_checks: 1000, checks_per_cycle: 80, check_interval_seconds: 3600,
      used_scrapes: 5, monthly_scrapes: 100, scrapes_per_cycle: 0, scrape_interval_seconds: 900,
      period_start: hoursAgo(48), period_end: hoursAgo(-48), computed_at: hoursAgo(0),
    } as WorkspaceAllowances;
    dashboardData = {
      viewer: {
        dashboardView: {
          status: 'FRESH',
          rebuilding: false,
          checkerSettingsPending: false,
          healthOutdated: false,
          collectedAt: new Date().toISOString(),
          computedAt: new Date().toISOString(),
          healthCollectedAt: new Date().toISOString(),
          info: {
            checksThisMonth: 250,
            reputationBreakdown: {good: 60, neutral: 10, poor: 5, unknown: 5},
            countryBreakdown: [{country: 'Germany', count: 80}]
          },
          fastestAliveProxies: [],
          statusBreakdown: {alive: 70, dead: 6, unchecked: 4},
          aliveByProtocol: {http: 70, https: 35, socks4: 0, socks5: 14},
          proxyCount: 100
        },
        proxyLimit: null,
        proxyHistory: [],
        recentAliveHistory: [],
        aliveHistory: []
      }
    };
    // A fresh copy per request, like a real response.
    graphqlService.fetchDashboardData.and.callFake(() => of(structuredClone(dashboardData)));

    await TestBed.configureTestingModule({
      animationsEnabled: true,
      deferBlockBehavior: DeferBlockBehavior.Manual,
      imports: [DashboardComponent],
      providers: [
        {provide: GraphqlService, useValue: graphqlService},
        {provide: AlertsService, useValue: alertsService},
        {provide: HttpService, useValue: http},
        {provide: WorkspaceService, useValue: {
          // A new object each time, as after a real request.
          load: () => of([]), current: (() => ({allowances: {...allowances}}) as Workspace) as WorkspaceService['current'], canOperate,
        } satisfies Partial<WorkspaceService>},
        provideRouter([
          {path: 'dashboard', component: DashboardComponent},
          {path: 'other', component: OtherPageComponent},
        ]),
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows how much of the pool works', () => {
    expect(text('.pool-now__value')).toBe('70');
    expect(text('.pool-now__context')).toBe('87.5% of 80 active');
    expect([...fixture.nativeElement.querySelectorAll('.pool-facts dd')].map((cell: HTMLElement) => cell.textContent?.trim()))
      .toEqual(['70', '6', '4', '20']);
    expect(fixture.nativeElement.querySelectorAll('.pool-bar span').length).toBe(4);
    expect(text('app-protocols-card')).toBe('Protocols Alive proxies HTTP 70 100 % HTTPS 35 50 % SOCKS4 0 0 % SOCKS5 14 20 %'.replaceAll(' %', '%'));
    expect(text('app-usage-card')).toContain('250 of 1,000');
    expect(text('app-usage-card')).toContain('Runs every 1 hour Lasts until the reset');
    expect(text('app-usage-card')).toContain('No scrapes scheduled');
    expect(text('app-proxies-per-country-card')).toContain('Germany 80 100%');
  });

  it('draws the history only once there are samples, and compares with the start of the chosen range', async () => {
    expect(fixture.nativeElement.querySelector('app-pool-card app-chart')).toBeNull();
    dashboardData.viewer.recentAliveHistory = [
      {count: 58, recordedAt: hoursAgo(25)}, {count: 64, recordedAt: hoursAgo(2)}, {count: 70, recordedAt: hoursAgo(0)},
    ];
    dashboardData.viewer.aliveHistory = [
      {count: 90, recordedAt: hoursAgo(29 * 24)}, {count: 70, recordedAt: hoursAgo(7 * 24)}, {count: 70, recordedAt: hoursAgo(0)},
    ];
    refresh();
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-pool-card app-chart')).not.toBeNull();
    expect(text('.pool-now__change')).toBe('12 more than 25 h ago');
    press('7 d');
    expect(text('.pool-now__change')).toBe('Same as 7 d ago');
    press('30 d');
    expect(text('.pool-now__change')).toBe('20 fewer than 29 d ago');
  });

  it('draws the longer ranges from the 30-day history', () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    dashboardData.viewer.recentAliveHistory = [{count: 64, recordedAt: daysAgo(0.5)}, {count: 70, recordedAt: daysAgo(0)}];
    dashboardData.viewer.aliveHistory = [
      {count: 20, recordedAt: daysAgo(28)}, {count: 50, recordedAt: daysAgo(6)}, {count: 70, recordedAt: daysAgo(0)},
    ];
    refresh();
    const summary = () => fixture.debugElement.query(By.directive(PoolCardComponent)).componentInstance.chartSummary() as string;
    expect(summary()).toContain('From 64 to 70');
    press('7 d');
    expect(summary()).toContain('From 50 to 70');
    press('30 d');
    expect(summary()).toContain('From 20 to 70');
  });

  it('links counts to the matching proxies', () => {
    const links = [...fixture.nativeElement.querySelectorAll('a[href^="/proxies?"]')].map((link: HTMLElement) => link.getAttribute('href'));
    expect(links).toEqual([
      '/proxies?state=active&status=alive', '/proxies?state=active',
      '/proxies?state=active&status=alive', '/proxies?state=active&status=dead',
      '/proxies?state=paused&state=archived',
      '/proxies?state=active&protocol=http', '/proxies?state=active&protocol=https',
      '/proxies?state=active&protocol=socks4', '/proxies?state=active&protocol=socks5',
      '/proxies?state=active&reputation=good', '/proxies?state=active&reputation=neutral',
      '/proxies?state=active&reputation=poor', '/proxies?state=active&reputation=unknown',
      '/proxies?state=active&country=Germany',
    ]);
  });

  it('gives an empty workspace a way to start', () => {
    dashboardData.viewer.dashboardView.proxyCount = 0;
    refresh();
    expect(text('.dashboard-start')).toContain('Add proxies');
    expect(fixture.nativeElement.querySelector('app-pool-card, app-fastest-card')).toBeNull();
    canOperate.set(false);
    fixture.detectChanges();
    expect(text('.dashboard-start')).toBe('No proxies yet Nobody has added proxies to this workspace.');
  });

  it('lists rotating proxies without alive proxies first, then the ones in use, with the address their page shows', () => {
    const rotator = (name: string, port: number, alive: number, used?: string) => ({
      id: port, name, protocol: 'http', listen_port: port, listen_address: `203.0.113.9:${port}`, last_rotation_at: used, alive_proxy_count: alive,
    }) as RotatingProxy;
    http.getRotatingProxies.and.returnValue(of([
      rotator('Unused', 20000, 4), rotator('Crawler', 20001, 4, new Date().toISOString()), rotator('Empty', 20002, 0),
    ]));
    refresh();
    expect([...fixture.nativeElement.querySelectorAll('app-rotators-card li')].map((row: HTMLElement) => [
      row.querySelector('.dashboard-list__title')?.textContent, row.querySelector('.rotator-row__protocol')?.textContent,
      row.querySelector('.dashboard-list__mono')?.textContent,
    ])).toEqual([['Empty', 'HTTP', '127.0.0.1:20002'], ['Crawler', 'HTTP', '127.0.0.1:20001'], ['Unused', 'HTTP', '127.0.0.1:20000']]);
  });

  it('loads the connection details of a rotating proxy when asked', async () => {
    http.getRotatingProxies.and.returnValue(of([{id: 1, name: 'Crawler', alive_proxy_count: 4, protocol: 'http', listen_port: 20000} as RotatingProxy]));
    refresh();
    const sheet = () => fixture.nativeElement.querySelector('app-rotator-connection-sheet');
    expect(sheet()).toBeNull();
    press('Connect');
    const card = fixture.debugElement.query(By.directive(RotatorsCardComponent)).componentInstance as RotatorsCardComponent;
    expect(card.connecting()?.name).toBe('Crawler');
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    fixture.detectChanges();
    expect(sheet()).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Crawler');
  });

  it('switches the scrape sources to the ones with issues, and back once there are none', () => {
    const good = {id: 1, url: 'https://example.com/good', last_scrape_status: 'success', alive_count: 5, proxy_count: 20} as ScrapeSourceInfo;
    const bad = {id: 2, url: 'https://example.com/bad', last_scrape_status: 'error', last_scrape_error: 'HTTP 503', alive_count: 0, proxy_count: 0} as ScrapeSourceInfo;
    const names = () => [...fixture.nativeElement.querySelectorAll('app-sources-card .dashboard-list__title')].map((link: HTMLElement) => link.textContent);
    http.getScrapingSourcePage.and.returnValue(of([good, bad]));
    refresh();
    expect(names()).toEqual(['example.com/good', 'example.com/bad']);
    expect(text('app-sources-card')).toContain('5 alive 25% of 20');
    press('Issues (1)');
    expect(names()).toEqual(['example.com/bad']);
    expect(text('app-sources-card')).toContain('HTTP 503');
    http.getScrapingSourcePage.and.returnValue(of([good]));
    refresh();
    expect(names()).toEqual(['example.com/good']);
    expect(button('Most alive')).toBeUndefined();
  });

  describe('usage', () => {
    it('warns when the allowance runs out before the reset', () => {
      Object.assign(allowances, {checks_run_out_at: '2026-12-28T12:00:00Z'});
      refresh();
      expect(text('app-usage-card')).toMatch(/Runs out around \d+\/\d+/);
      expect(fixture.nativeElement.querySelector('.usage__fill--warn')).not.toBeNull();
    });

    it('shows only the live count while the figures are missing or from another month', () => {
      for (const change of [{computed_at: undefined}, {computed_at: hoursAgo(0), period_end: hoursAgo(1)}]) {
        Object.assign(allowances, change);
        refresh();
        expect(text('app-usage-card')).toContain('Checks 250 this month Allowance figures are not available yet.');
        expect(text('app-usage-card')).not.toContain('of 1,000');
      }
      expect(text('app-usage-card')).not.toContain('Resets');
      expect(text('app-attention-card')).toContain('No problems found in the data available Allowance figures are not available yet.');
    });

    it('links to the schedule only for people who may change it', () => {
      expect(text('app-usage-card')).toContain('Change schedule');
      canOperate.set(false);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-usage-card a').getAttribute('href')).toBe('/workspace');
    });
  });

  describe('needs attention', () => {
    it('says so when nothing does, and what is watched', () => {
      expect(text('app-attention-card')).toBe('Needs attention No problems found 1 alert rule on');
      expect(fixture.nativeElement.querySelector('.dashboard-context__attention')).toBeNull();
    });

    it('does not claim all clear for alert rules without data or past their limit', () => {
      alertsService.load.and.returnValue(of({rules: [
        {active_incident_id: null, enabled: true, status: 'unknown'}, {active_incident_id: null, enabled: true, status: 'pending', breach_since: hoursAgo(1)},
        {active_incident_id: null, enabled: false, status: 'disabled'},
      ], incidents: [], deliveries: []} as unknown as AlertsPage));
      refresh();
      expect(text('app-attention-card'))
        .toBe('Needs attention No problems found in the data available 2 alert rules on, 1 without data, 1 past its limit');
    });

    it('lists the problems of every part, and jumps to them from the header', () => {
      http.getRotatingProxies.and.returnValue(of([{id: 1, name: 'Crawler', alive_proxy_count: 0, listen_port: 20000} as RotatingProxy]));
      http.getScrapingSourcePage.and.returnValue(of([{id: 3, url: 'https://example.com/a', last_scrape_status: 'error'} as ScrapeSourceInfo]));
      refresh();
      expect([...fixture.nativeElement.querySelectorAll('.attention-list strong')].map((title: HTMLElement) => title.textContent))
        .toEqual(['Problem: Crawler has no alive proxies', 'Warning: 1 scrape source returned no proxies']);
      document.body.append(fixture.nativeElement);
      press('2 need attention');
      expect(document.activeElement?.id).toBe('dashboard-attention-title');
    });

    it('shows four problems at first and the rest on request', () => {
      const rules = [1, 2, 3, 4].map(id => ({name: `Rule ${id}`, metric: 'usable_routes', threshold: 5, last_value: 1, active_incident_id: id, enabled: true}));
      alertsService.load.and.returnValue(of({rules, incidents: [], deliveries: []} as unknown as AlertsPage));
      http.getRotatingProxies.and.returnValue(of([{id: 1, name: 'Crawler', alive_proxy_count: 0, listen_port: 20000} as RotatingProxy]));
      refresh();
      expect(fixture.nativeElement.querySelectorAll('.attention-list li').length).toBe(4);
      press('Show 1 more');
      expect(fixture.nativeElement.querySelectorAll('.attention-list li').length).toBe(5);
    });

    it('never claims all clear for a part it could not load', () => {
      fixture.destroy();
      alertsService.load.and.returnValue(throwError(() => new Error('down')));
      http.getRotatingProxies.and.returnValue(throwError(() => new Error('down')));
      fixture = TestBed.createComponent(DashboardComponent);
      fixture.detectChanges();
      expect(text('app-attention-card')).toBe('Needs attention Could not check alerts and rotating proxies.');
      expect(text('app-rotators-card')).toContain('Rotating proxies could not be loaded.');
      expect(text('.pool-now__value')).toBe('70');
    });

    it('ignores the late response of a part that was asked for again', () => {
      const [first, second] = [new Subject<RotatingProxy[]>(), new Subject<RotatingProxy[]>()];
      http.getRotatingProxies.and.returnValues(first, second);
      refresh();
      refresh();
      second.next([{id: 1, name: 'New', alive_proxy_count: 4, listen_port: 20000} as RotatingProxy]);
      first.next([{id: 1, name: 'Old', alive_proxy_count: 4, listen_port: 20000} as RotatingProxy]);
      fixture.detectChanges();
      expect(text('app-rotators-card')).toContain('New');
      expect(text('app-rotators-card')).not.toContain('Old');
    });

    it('keeps loaded parts when a refresh of them fails, and says so until it works again', () => {
      http.getRotatingProxies.and.returnValue(of([{id: 1, name: 'Crawler', alive_proxy_count: 4, listen_port: 20000} as RotatingProxy]));
      refresh();
      http.getRotatingProxies.and.returnValue(throwError(() => new Error('down')));
      refresh();
      expect(text('app-rotators-card')).toContain('Crawler');
      expect(text('app-attention-card'))
        .toBe('Needs attention No problems found in the data available Rotating proxies could not be refreshed. 1 alert rule on');
      http.getRotatingProxies.and.returnValue(of([]));
      refresh();
      expect(text('app-attention-card')).toBe('Needs attention No problems found 1 alert rule on');
    });

    it('offers a first alert to people who may create one', () => {
      alertsService.load.and.returnValue(of({rules: [], incidents: [], deliveries: []} as unknown as AlertsPage));
      refresh();
      expect(text('app-attention-card')).toContain('Set up an alert');
      canOperate.set(false);
      fixture.detectChanges();
      expect(text('app-attention-card')).not.toContain('Set up an alert');
    });
  });

  it('swaps the skeleton for content when dashboard data arrives', async () => {
    fixture.destroy();
    const request = new Subject<DashboardQueryData>();
    graphqlService.fetchDashboardData.and.returnValue(request);
    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    const stage: HTMLElement = fixture.nativeElement.querySelector('.loading-stage');
    const skeleton: HTMLElement = fixture.nativeElement.querySelector('.dashboard-skeleton');
    expect(skeleton).not.toBeNull();

    request.next(dashboardData);
    request.complete();
    fixture.detectChanges();
    await fixture.whenStable();

    const content: HTMLElement = fixture.nativeElement.querySelector('.loading-stage__content');
    expect(fixture.nativeElement.querySelector('.loading-stage')).toBe(stage);
    expect(content.querySelector('app-pool-card')).not.toBeNull();
    expect(content.style.transform).toBe('');
    expect(getComputedStyle(skeleton).position).toBe('absolute');
    expect(skeleton.classList).toContain('loading-stage__leave');
    expect(content.classList).toContain('loading-stage__enter');

    await Promise.all([...content.getAnimations(), ...skeleton.getAnimations()].map(animation => animation.finished));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(fixture.nativeElement.querySelector('.dashboard-skeleton')).toBeNull();
  });

  it('keeps the settled content visible during a refresh', async () => {
    await fixture.whenStable();
    const stage = fixture.nativeElement.querySelector('.loading-stage');
    const content: HTMLElement = fixture.nativeElement.querySelector('.loading-stage__content');
    await Promise.all(content.getAnimations().map(animation => animation.finished));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    const request = new Subject<DashboardQueryData>();
    graphqlService.fetchDashboardData.and.returnValue(request);
    refresh();
    expect(fixture.nativeElement.querySelector('.dashboard-context button').disabled).toBeTrue();
    request.next(dashboardData);
    request.complete();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.loading-stage')).toBe(stage);
    expect(fixture.nativeElement.querySelector('.loading-stage__content')).toBe(content);
    expect(content.getAnimations()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.dashboard-skeleton')).toBeNull();
  });

  it('clears the loading page when navigating away', async () => {
    fixture.destroy();
    const request = new Subject<DashboardQueryData>();
    graphqlService.fetchDashboardData.and.returnValue(request);
    const harness = await RouterTestingHarness.create('/dashboard');
    const host: HTMLElement = harness.fixture.nativeElement;
    const header: HTMLElement = host.querySelector('.dashboard-context')!;
    expect(header).not.toBeNull();
    expect(host.querySelector('.dashboard-skeleton')).not.toBeNull();

    await harness.navigateByUrl('/other', OtherPageComponent);

    expect(host.querySelector('.dashboard-context')).toBeNull();
    expect(host.querySelector('.dashboard-skeleton')).toBeNull();
    expect(host.textContent).toContain('Other page');
    expect(request.observed).toBeFalse();
  });

  it('keeps one dashboard header through errors and retries', () => {
    const header = fixture.nativeElement.querySelector('.dashboard-context');
    component.dashboardInfo.set({loading: false, loaded: false, error: 'Connection failed', backendUnavailable: true});
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.dashboard-context')).toBe(header);
    expect(fixture.nativeElement.querySelectorAll('h1').length).toBe(1);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Backend unavailable');

    const retry = spyOn(component, 'retryDashboardLoad');
    fixture.nativeElement.querySelector('app-page-load-error button').click();
    expect(retry).toHaveBeenCalledTimes(1);

    component.dashboardInfo.set({loading: true, loaded: false});
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.dashboard-context')).toBe(header);
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows absent snapshot parts as a dash, never as zero', () => {
    const view = dashboardData.viewer.dashboardView;
    view.status = 'PENDING';
    view.rebuilding = true;
    view.collectedAt = null;
    view.computedAt = null;
    view.statusBreakdown = null;
    view.aliveByProtocol = null;
    view.proxyCount = null;
    view.fastestAliveProxies = null;
    view.info = {checksThisMonth: 34, reputationBreakdown: null, countryBreakdown: null};
    refresh();

    expect(text('.pool-now__value')).toBe('—');
    expect([...fixture.nativeElement.querySelectorAll('.pool-facts dd')].map((cell: HTMLElement) => cell.textContent?.trim()))
      .toEqual(['—', '—', '—', '—']);
    expect(text('app-protocols-card')).toBe('Protocols Not available yet.');
    expect(text('app-breakdown-card')).toBe('Reputation Not available yet.');
    expect(text('app-fastest-card')).toContain('Results are not available yet.');
    expect(status()).toBe('Updating');
    // The live check count is shown even before a snapshot exists.
    expect(text('app-usage-card')).toContain('34 of 1,000');
  });

  it('never shows an earlier alive sample as the current count', () => {
    const view = dashboardData.viewer.dashboardView;
    view.checkerSettingsPending = true;
    view.statusBreakdown = null;
    view.aliveByProtocol = null;
    view.healthCollectedAt = null;
    dashboardData.viewer.recentAliveHistory = [
      {count: 700, recordedAt: '2026-10-16T10:00:00Z'}, {count: 800, recordedAt: '2026-10-16T11:00:00Z'},
    ];
    refresh();
    expect(text('.pool-now__value')).toBe('—');
  });

  describe('while checker settings apply', () => {
    const aliveValue = () => text('.pool-now__value');

    beforeEach(() => {
      const view = dashboardData.viewer.dashboardView;
      view.checkerSettingsPending = true;
      view.healthOutdated = true;
      view.statusBreakdown = {alive: 640, dead: 0, unchecked: 0};
      view.healthCollectedAt = new Date(Date.now() - 12 * 60_000).toISOString();
      refresh();
    });

    it('shows the previous results at once, labeled with their age', () => {
      expect(aliveValue()).toBe('640');
      expect(status()).toContain('Previous results');
      expect(status()).toContain('from 12 min ago');
      expect(status()).toContain('Applying checker settings');
    });

    it('shows the new results once they are current', () => {
      const view = dashboardData.viewer.dashboardView;
      view.checkerSettingsPending = false;
      view.healthOutdated = false;
      view.statusBreakdown = {alive: 512, dead: 0, unchecked: 0};
      view.healthCollectedAt = new Date().toISOString();
      refresh();
      expect(aliveValue()).toBe('512');
      expect(status()).not.toContain('Applying checker settings');
    });

    it('never passes masked zeros off as empty rotating proxies', () => {
      const rotator = (alive: number) => of([{id: 1, name: 'Crawler', alive_proxy_count: alive, listen_port: 20000} as RotatingProxy]);
      http.getRotatingProxies.and.returnValue(rotator(0));
      refresh();
      expect(text('app-rotators-card')).toContain('Crawler');
      expect(text('app-rotators-card')).not.toContain('0 alive');
      expect(text('app-attention-card')).not.toContain('Crawler');
      expect(text('app-attention-card')).toContain('Current check results are not available yet.');

      const pending = new Subject<RotatingProxy[]>();
      http.getRotatingProxies.and.returnValue(pending);
      const view = dashboardData.viewer.dashboardView;
      view.checkerSettingsPending = false;
      view.healthOutdated = false;
      refresh();
      expect(text('app-rotators-card')).not.toContain('Crawler');
      expect(text('app-attention-card')).not.toContain('Crawler');
      pending.next([{id: 1, name: 'Crawler', alive_proxy_count: 4, listen_port: 20000} as RotatingProxy]);
      fixture.detectChanges();
      expect(text('app-rotators-card')).toContain('4 alive');
    });

    it('counts the other cards again once the results are current', () => {
      const view = dashboardData.viewer.dashboardView;
      view.checkerSettingsPending = false;
      view.healthOutdated = false;
      http.getRotatingProxies.calls.reset();
      refresh();
      // They load after the snapshot they are judged by, so once is enough.
      expect(http.getRotatingProxies).toHaveBeenCalledTimes(1);
    });
  });

  it('labels stale and failed snapshots with their age', () => {
    const view = dashboardData.viewer.dashboardView;
    view.status = 'STALE';
    view.collectedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    refresh();
    expect(status()).toContain('Not current');
    expect(status()).toContain('Updated 5 min ago');

    view.status = 'FAILED';
    view.collectedAt = null;
    refresh();
    expect(status()).toContain('Update failed');

    view.status = 'FRESH';
    view.checkerSettingsPending = true;
    view.collectedAt = new Date().toISOString();
    view.healthCollectedAt = null;
    refresh();
    expect(status()).toContain('Updated just now');
    expect(status()).toContain('Applying checker settings');
  });

  describe('re-requests', () => {
    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date('2026-11-15T12:00:00Z'));
    });
    afterEach(() => jasmine.clock().uninstall());

    it('asks again for a pending snapshot until a build publishes', () => {
      dashboardData.viewer.dashboardView.status = 'PENDING';
      component.refresh();
      const afterRefresh = graphqlService.fetchDashboardData.calls.count();

      jasmine.clock().tick(4_001);
      expect(graphqlService.fetchDashboardData.calls.count()).toBe(afterRefresh + 1);

      dashboardData.viewer.dashboardView.status = 'FRESH';
      jasmine.clock().tick(4_001);
      expect(graphqlService.fetchDashboardData.calls.count()).toBe(afterRefresh + 2);
      jasmine.clock().tick(30_000);
      expect(graphqlService.fetchDashboardData.calls.count()).toBe(afterRefresh + 2);
    });

    it('drops an open re-request when the page is refreshed', () => {
      const responseWith = (alive: number) => {
        const data = structuredClone(dashboardData);
        data.viewer.dashboardView.statusBreakdown = {alive, dead: 6, unchecked: 4};
        return data;
      };
      dashboardData.viewer.dashboardView.rebuilding = true;
      component.refresh();
      const reRequest = new Subject<DashboardQueryData>();
      graphqlService.fetchDashboardData.and.returnValue(reRequest);
      jasmine.clock().tick(4_001);
      expect(reRequest.observed).toBeTrue();

      graphqlService.fetchDashboardData.and.returnValue(of(responseWith(75)));
      refresh();
      expect(reRequest.observed).toBeFalse();
      reRequest.next(responseWith(10));
      fixture.detectChanges();
      expect(text('.pool-now__value')).toBe('75');
    });

    it('stops after the re-request window', () => {
      dashboardData.viewer.dashboardView.rebuilding = true;
      component.refresh();
      const afterRefresh = graphqlService.fetchDashboardData.calls.count();

      for (let elapsed = 0; elapsed < DASHBOARD_REREQUEST_WINDOW_MS + 5_000; elapsed += 1_000) {
        jasmine.clock().tick(1_000);
      }
      const settled = graphqlService.fetchDashboardData.calls.count();
      expect(settled).toBeGreaterThan(afterRefresh);
      expect(settled - afterRefresh).toBeLessThanOrEqual(DASHBOARD_REREQUEST_WINDOW_MS / 2_000);
      jasmine.clock().tick(60_000);
      expect(graphqlService.fetchDashboardData.calls.count()).toBe(settled);
    });

    it('keeps asking, more slowly, while the health results are outdated', () => {
      const view = dashboardData.viewer.dashboardView;
      view.checkerSettingsPending = true;
      view.healthOutdated = true;
      component.refresh();
      const afterRefresh = graphqlService.fetchDashboardData.calls.count();

      for (let elapsed = 0; elapsed < DASHBOARD_REREQUEST_WINDOW_MS; elapsed += 1_000) {
        jasmine.clock().tick(1_000);
      }
      const firstWindow = graphqlService.fetchDashboardData.calls.count() - afterRefresh;
      expect(firstWindow).toBeGreaterThanOrEqual(DASHBOARD_REREQUEST_WINDOW_MS / 4_000);

      // After the first window: at most one request per 10 s, but not none.
      const beforeSlow = graphqlService.fetchDashboardData.calls.count();
      for (let elapsed = 0; elapsed < 5 * 60_000; elapsed += 1_000) {
        jasmine.clock().tick(1_000);
      }
      const slow = graphqlService.fetchDashboardData.calls.count() - beforeSlow;
      expect(slow).toBeGreaterThanOrEqual(5 * 60_000 / 15_000 - 1);
      expect(slow).toBeLessThanOrEqual(5 * 60_000 / 10_000 + 1);

      // Results under the new settings stop the re-requests.
      view.checkerSettingsPending = false;
      view.healthOutdated = false;
      jasmine.clock().tick(15_001);
      const settled = graphqlService.fetchDashboardData.calls.count();
      jasmine.clock().tick(60_000);
      expect(graphqlService.fetchDashboardData.calls.count()).toBe(settled);
    });

    it('stops after the outdated window', () => {
      const view = dashboardData.viewer.dashboardView;
      view.healthOutdated = true;
      component.refresh();
      for (let elapsed = 0; elapsed < DASHBOARD_OUTDATED_REREQUEST_WINDOW_MS + 20_000; elapsed += 5_000) {
        jasmine.clock().tick(5_000);
      }
      const settled = graphqlService.fetchDashboardData.calls.count();
      jasmine.clock().tick(10 * 60_000);
      expect(graphqlService.fetchDashboardData.calls.count()).toBe(settled);
    });
  });
});
