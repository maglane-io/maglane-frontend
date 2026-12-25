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
    alertsService.load.and.returnValue(of({rules: [{active_incident_id: null}], incidents: []} as unknown as AlertsPage));
    http.getRotatingProxies.and.returnValue(of([]));
    http.getScrapingSourcePage.and.returnValue(of([]));
    const allowances = {
      used_checks: 0, monthly_checks: 1000, check_interval_seconds: 3600, used_scrapes: 5, monthly_scrapes: 100, scrape_interval_seconds: 0,
      period_end: '2027-01-01T00:00:00Z',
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
            countryBreakdown: [{country: 'Germany', count: 80}],
            judgeValidProxies: []
          },
          recentProxyChecks: [],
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
          load: () => of([]), current: signal({allowances} as Workspace), canOperate,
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
      .toEqual(['80', '6', '4', '20']);
    expect(text('app-protocols-card')).toBe('Protocols Alive proxies HTTP 70 100 % HTTPS 35 50 % SOCKS4 0 0 % SOCKS5 14 20 %'.replaceAll(' %', '%'));
    expect(text('app-usage-card')).toContain('250 of 1,000');
    expect(text('app-usage-card')).toContain('Runs every 1 hour');
    expect(text('app-proxies-per-country-card')).toContain('Germany 80 100%');
  });

  it('draws the history only once there are samples, and compares with the day before', async () => {
    expect(fixture.nativeElement.querySelector('app-pool-card app-chart')).toBeNull();
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    dashboardData.viewer.recentAliveHistory = [
      {count: 58, recordedAt: hoursAgo(25)}, {count: 64, recordedAt: hoursAgo(2)}, {count: 70, recordedAt: hoursAgo(0)},
    ];
    refresh();
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-pool-card app-chart')).not.toBeNull();
    expect(text('.pool-now__change')).toBe('12 more than 24 h ago');
  });

  it('draws the longer ranges from the 30-day history', () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    dashboardData.viewer.recentAliveHistory = [{count: 64, recordedAt: daysAgo(0.5)}, {count: 70, recordedAt: daysAgo(0)}];
    dashboardData.viewer.aliveHistory = [
      {count: 20, recordedAt: daysAgo(28)}, {count: 50, recordedAt: daysAgo(6)}, {count: 70, recordedAt: daysAgo(0)},
    ];
    refresh();
    const summary = () => fixture.debugElement.query(By.directive(PoolCardComponent)).componentInstance.chartSummary() as string;
    const choose = (label: string) => {
      const button = [...fixture.nativeElement.querySelectorAll('.pool-ranges button')]
        .find((candidate: HTMLElement) => candidate.textContent?.trim() === label) as HTMLButtonElement;
      button.click();
      fixture.detectChanges();
    };
    expect(summary()).toContain('From 64 to 70');
    choose('7 d');
    expect(summary()).toContain('From 50 to 70');
    choose('30 d');
    expect(summary()).toContain('From 20 to 70');
  });

  it('links counts to the matching proxies', () => {
    const links = [...fixture.nativeElement.querySelectorAll('a[href^="/proxies?"]')].map((link: HTMLElement) => link.getAttribute('href'));
    expect(links).toEqual([
      '/proxies?state=active&status=alive', '/proxies?state=active', '/proxies?state=active&status=dead',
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

  it('lists the rotating proxies in use first, with the address the rotating proxies page shows', () => {
    const rotator = (name: string, port: number, used?: string) => ({
      id: port, name, listen_port: port, listen_address: `203.0.113.9:${port}`, last_rotation_at: used, alive_proxy_count: 4,
    }) as RotatingProxy;
    http.getRotatingProxies.and.returnValue(of([rotator('Unused', 20000), rotator('Crawler', 20001, new Date().toISOString())]));
    refresh();
    expect([...fixture.nativeElement.querySelectorAll('app-rotators-card li')].map((row: HTMLElement) => [
      row.querySelector('.dashboard-list__title')?.textContent, row.querySelector('.dashboard-list__mono')?.textContent,
    ])).toEqual([['Crawler', '127.0.0.1:20001'], ['Unused', '127.0.0.1:20000']]);
  });

  describe('needs attention', () => {
    it('says so when nothing does', () => {
      expect(text('app-attention-card')).toBe('Needs attention Nothing needs attention');
    });

    it('lists the problems of every part', () => {
      http.getRotatingProxies.and.returnValue(of([{id: 1, name: 'Crawler', alive_proxy_count: 0, listen_port: 20000} as RotatingProxy]));
      http.getScrapingSourcePage.and.returnValue(of([{id: 3, url: 'https://example.com/a', last_scrape_status: 'error'} as ScrapeSourceInfo]));
      refresh();
      expect([...fixture.nativeElement.querySelectorAll('.attention-list strong')].map((title: HTMLElement) => title.textContent))
        .toEqual(['Problem: Crawler has no alive proxies', 'Warning: 1 scrape source returned no proxies']);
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

    it('keeps loaded parts when a refresh of them fails', () => {
      http.getRotatingProxies.and.returnValue(of([{id: 1, name: 'Crawler', alive_proxy_count: 4, listen_port: 20000} as RotatingProxy]));
      refresh();
      http.getRotatingProxies.and.returnValue(throwError(() => new Error('down')));
      refresh();
      expect(text('app-rotators-card')).toContain('Crawler');
      expect(text('app-attention-card')).toBe('Needs attention Nothing needs attention');
    });

    it('offers a first alert to people who may create one', () => {
      alertsService.load.and.returnValue(of({rules: [], incidents: []} as unknown as AlertsPage));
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
    view.recentProxyChecks = null;
    view.fastestAliveProxies = null;
    view.info = {checksThisMonth: 34, reputationBreakdown: null, countryBreakdown: null, judgeValidProxies: null};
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

    it('counts the other cards again once the results are current', () => {
      const view = dashboardData.viewer.dashboardView;
      view.checkerSettingsPending = false;
      view.healthOutdated = false;
      http.getRotatingProxies.calls.reset();
      refresh();
      // Once for the refresh itself and once because its results replaced outdated ones.
      expect(http.getRotatingProxies).toHaveBeenCalledTimes(2);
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
