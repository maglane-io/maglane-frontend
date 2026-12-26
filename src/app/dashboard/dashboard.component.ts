import {HttpErrorResponse} from '@angular/common/http';
import {afterNextRender, ChangeDetectionStrategy, Component, computed, inject, Injector, LOCALE_ID, OnDestroy, OnInit, signal, viewChild, WritableSignal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {interval, Observable, of, Subject, Subscription, throwError, timer} from 'rxjs';
import {catchError, finalize, map, takeUntil} from 'rxjs/operators';
import {AlertsPage} from '../models/Alert';
import {RotatingProxy} from '../models/RotatingProxy';
import {RotatorTraffic, RotatorTrafficHours} from '../models/RotatorTraffic';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {WorkspaceAllowances} from '../models/Workspace';
import {AlertsService} from '../services/alerts.service';
import {DASHBOARD_BACKEND_UNAVAILABLE_ERROR, DashboardQueryData, DashboardView, DashboardViewer, GraphqlService} from '../services/graphql.service';
import {HttpService} from '../services/http.service';
import {RoutePrefetchService} from '../services/route-prefetch.service';
import {WorkspaceService} from '../services/workspace.service';
import {PageLoadErrorComponent} from '../shared/page-load-error/page-load-error.component';
import {formatTimeAgo} from '../shared/time-ago';
import {AttentionCardComponent} from './cards/attention-card/attention-card.component';
import {BreakdownCardComponent} from './cards/breakdown-card/breakdown-card.component';
import {PoolCardComponent} from './cards/pool-card/pool-card.component';
import {ProtocolsCardComponent} from './cards/protocols-card/protocols-card.component';
import {ProxiesPerCountryCardComponent} from './cards/proxies-per-country-card/proxies-per-country-card.component';
import {RotatorsCardComponent} from './cards/rotators-card/rotators-card.component';
import {SourcesCardComponent} from './cards/sources-card/sources-card.component';
import {TrafficCardComponent} from './cards/traffic-card/traffic-card.component';
import {UsageCardComponent} from './cards/usage-card/usage-card.component';
import {
  alertCoverage, AttentionInput, attentionNotes, buildAttentionItems, buildPoolHistory, DashboardPart, protocolCounts, reputationParts,
  SOURCE_PAGE_SIZE, summarizeCountries, summarizePool,
} from './dashboard-data';

type PartName = 'alerts' | 'rotating proxies' | 'scrape sources' | 'allowances' | 'traffic' | 'weekly traffic';
/** The answer of a backend that does not record traffic yet. */
type TrafficPart = DashboardPart<RotatorTraffic | 'unsupported'>;

interface DashboardStatus {
  loading: boolean;
  loaded: boolean;
  error?: string;
  backendUnavailable?: boolean;
}

/**
 * While a snapshot is PENDING or rebuilding the page asks again after a
 * jittered delay, for at most the claim cooldown plus the build deadline.
 */
export const DASHBOARD_REREQUEST_WINDOW_MS = 60_000;
/**
 * While the health cards hold results from earlier checker settings, the page
 * keeps asking, more slowly after the first window, until results under the
 * new settings arrive. Applying settings to a large workspace takes minutes.
 */
export const DASHBOARD_OUTDATED_REREQUEST_WINDOW_MS = 30 * 60_000;
const DASHBOARD_REREQUEST_MIN_DELAY_MS = 2_000;
const DASHBOARD_REREQUEST_JITTER_MS = 2_000;
const DASHBOARD_SLOW_REREQUEST_MIN_DELAY_MS = 10_000;
const DASHBOARD_SLOW_REREQUEST_JITTER_MS = 5_000;
const DASHBOARD_AGE_TICK_MS = 30_000;
const ALLOWANCES_MAX_AGE_MS = 60_000;

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AttentionCardComponent,
    BreakdownCardComponent,
    HlmButton,
    HlmSkeleton,
    PageLoadErrorComponent,
    PoolCardComponent,
    ProtocolsCardComponent,
    ProxiesPerCountryCardComponent,
    RotatorsCardComponent,
    RouterLink,
    SourcesCardComponent,
    TrafficCardComponent,
    UsageCardComponent,
  ],
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit, OnDestroy {
  private readonly graphqlService = inject(GraphqlService);
  private readonly alertsService = inject(AlertsService);
  private readonly http = inject(HttpService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly routePrefetch = inject(RoutePrefetchService);
  private readonly injector = inject(Injector);
  private readonly locale = inject(LOCALE_ID);
  private readonly destroy$ = new Subject<void>();
  private notifiedPrefetch = false;

  readonly dashboardInfo = signal<DashboardStatus>({loading: false, loaded: false});
  readonly refreshing = signal(false);
  /** Advances every 30 s so ages on the page stay current. */
  readonly now = signal(Date.now());
  private readonly viewer = signal<DashboardViewer | null>(null);
  private rerequestSince: number | null = null;
  private rerequest?: Subscription;
  /** The newest request for the snapshot. Starting another one cancels it, so an older response never lands last. */
  private snapshotRequest?: Subscription;
  private readonly partRequests = new Map<PartName, Subscription>();

  // Cards with their own request, so a slow or failing one never holds back the page.
  readonly alerts = signal<DashboardPart<AlertsPage>>(undefined);
  readonly rotators = signal<DashboardPart<RotatingProxy[]>>(undefined);
  readonly sources = signal<DashboardPart<ScrapeSourceInfo[]>>(undefined);
  readonly allowances = signal<DashboardPart<WorkspaceAllowances>>(undefined);
  /** Traffic of the last 24 hours, for every card that mentions requests. */
  private readonly dayTraffic = signal<TrafficPart>(undefined);
  /** Loaded once somebody asks for seven days. */
  private readonly weekTraffic = signal<TrafficPart>(undefined);
  readonly trafficHours = signal<RotatorTrafficHours>(24);
  /** Parts that show earlier data because their last reload failed. */
  private readonly notRefreshed = signal<PartName[]>([]);

  readonly traffic = computed(() => supportedTraffic(this.dayTraffic()));
  readonly shownTraffic = computed(() => supportedTraffic(this.trafficHours() === 24 ? this.dayTraffic() : this.weekTraffic()));
  readonly hasRotators = computed(() => !!this.rotators()?.length);
  /** Without a rotating proxy or on an older backend there is nothing to say about traffic. */
  readonly showsTraffic = computed(() => this.rotators()?.length !== 0 && this.dayTraffic() !== 'unsupported');

  readonly view = computed(() => this.viewer()?.dashboardView ?? null);
  readonly pool = computed(() => {
    const view = this.view();
    return view ? summarizePool(view) : {alive: null, active: null, dead: null, unchecked: null, inactive: null};
  });
  /** Two days in detail, and 30 days with fewer samples. */
  readonly recentHistory = computed(() => {
    const viewer = this.viewer();
    return buildPoolHistory(viewer?.recentAliveHistory ?? [], viewer?.proxyHistory ?? []);
  });
  readonly longHistory = computed(() => {
    const viewer = this.viewer();
    return buildPoolHistory(viewer?.aliveHistory ?? [], viewer?.proxyHistory ?? []);
  });
  readonly protocols = computed(() => protocolCounts(this.view()?.aliveByProtocol ?? null, this.pool().alive));
  readonly proxyLimit = computed(() => this.viewer()?.proxyLimit ?? null);
  /** An older backend only has the active proxies per country. */
  readonly countriesAlive = computed(() => this.view()?.aliveByCountry !== undefined);
  readonly countries = computed(() => {
    const view = this.view();
    return summarizeCountries((this.countriesAlive() ? view?.aliveByCountry : view?.info.countryBreakdown) ?? null);
  });
  readonly reputation = computed(() => reputationParts(this.view()?.info.reputationBreakdown ?? null));
  /** The workspace owns no proxies at all; a missing count is not zero. */
  readonly empty = computed(() => this.view()?.proxyCount === 0);
  readonly canOperate = this.workspaces.canOperate;

  /** The health counts are results from earlier checker settings. */
  readonly healthOutdated = computed(() => this.view()?.healthOutdated ?? false);
  readonly healthCollectedAt = computed(() => this.view()?.healthCollectedAt ?? null);
  /**
   * Alive counts were measured under the current checker settings. Until they are, the other endpoints
   * report every alive count as zero.
   */
  readonly healthCurrent = computed(() => {
    const view = this.view();
    return !!view && isHealthCurrent(view);
  });
  private readonly attentionInput = computed((): AttentionInput => ({
    pool: this.pool(),
    healthCurrent: this.healthCurrent(),
    proxyLimit: this.proxyLimit(),
    alerts: this.alerts(),
    rotators: this.rotators(),
    traffic: this.traffic(),
    sources: this.sources(),
    allowances: this.allowances(),
    now: this.now(),
    format: this.format,
  }));
  readonly attentionItems = computed(() => buildAttentionItems(this.attentionInput()));
  private readonly attentionParts = computed((): {name: PartName; part: unknown}[] => [
    {name: 'alerts', part: this.alerts()},
    {name: 'rotating proxies', part: this.rotators()},
    {name: 'scrape sources', part: this.sources()},
    {name: 'allowances', part: this.allowances()},
    {name: 'traffic', part: this.showsTraffic() ? this.dayTraffic() : 'unsupported'},
  ]);
  readonly attentionLoading = computed(() => this.attentionParts().some(({part}) => part === undefined));
  private readonly attentionMissing = computed(() =>
    this.attentionParts().filter(({part}) => part === null).map(({name}) => name));
  readonly attentionIncomplete = computed(() => this.attentionMissing().length > 0);
  readonly attentionNotes = computed(() => attentionNotes(
    this.attentionInput(), this.attentionMissing(), this.notRefreshed().filter(name => name !== 'weekly traffic')));
  readonly alertCoverage = computed(() => alertCoverage(this.alerts()));
  private readonly attentionCard = viewChild(AttentionCardComponent);
  private readonly rotatorsCard = viewChild(RotatorsCardComponent);
  readonly suggestAlerts = computed(() => this.canOperate() && this.alerts()?.rules.length === 0);

  private readonly numberFormat = new Intl.NumberFormat(this.locale, {maximumFractionDigits: 1});
  private readonly dayFormat = new Intl.DateTimeFormat(this.locale, {day: '2-digit', month: '2-digit'});
  private readonly timeFormat = new Intl.DateTimeFormat(this.locale, {hour: '2-digit', minute: '2-digit'});
  private readonly format = {
    count: (value: number) => this.numberFormat.format(value),
    day: (iso: string) => {
      const at = Date.parse(iso);
      return Number.isNaN(at) ? 'the next period' : this.dayFormat.format(at);
    },
    time: (iso: string) => this.timeFormat.format(Date.parse(iso)),
  };

  /** Short state of the snapshot, or null when it is simply current. */
  readonly snapshotStateLabel = computed(() => {
    const view = this.view();
    if (!view) return null;
    if (view.healthOutdated) return 'Previous results';
    if (view.status === 'PENDING' || view.rebuilding) return 'Updating';
    if (view.status === 'FAILED') return 'Update failed';
    return view.status === 'STALE' ? 'Not current' : null;
  });
  /**
   * "Updated 3 min ago" for the data's build time, or null before any build.
   * While previous health results are shown, their own age: "from 3 min ago".
   */
  readonly snapshotAgeLabel = computed(() => {
    const view = this.view();
    const healthAge = view?.healthOutdated ? formatTimeAgo(view.healthCollectedAt, this.now()) : null;
    if (healthAge) return `from ${healthAge}`;
    const age = formatTimeAgo(view?.collectedAt, this.now());
    return age ? `Updated ${age}` : null;
  });
  /** Why the health results are not current, or null when they are. */
  readonly healthUpdateLabel = computed(() => {
    const view = this.view();
    if (view?.checkerSettingsPending) return 'Applying checker settings';
    return view?.healthOutdated ? 'Building results for the new checker settings' : null;
  });

  ngOnInit(): void {
    this.loadDashboard();
    interval(DASHBOARD_AGE_TICK_MS)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.now.set(Date.now()));
  }

  ngOnDestroy(): void {
    this.rerequest?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  retryDashboardLoad(): void {
    this.loadDashboard();
  }

  showAttention(): void {
    this.attentionCard()?.focusHeading();
  }

  /** Opens the connection details of the rotating proxy at the top of the list. */
  connectToRotator(): void {
    const card = this.rotatorsCard();
    const first = card?.visible()[0];
    if (first) card.connect(first);
  }

  showTraffic(hours: RotatorTrafficHours): void {
    this.trafficHours.set(hours);
    if (hours === 168 && !this.weekTraffic()) this.loadWeekTraffic();
  }

  /** Reloads every card and keeps the current content on screen meanwhile. */
  refresh(): void {
    if (this.refreshing()) {
      return;
    }
    this.refreshing.set(true);
    this.loadAccountParts(true);
    this.requestSnapshot(
      ({viewer}) => {
        this.rerequestSince = null;
        // Their alive counts can only be judged with the snapshot they belong to, so they follow it.
        this.applyDashboardData(viewer, true);
        this.dashboardInfo.set({loading: false, loaded: true});
      },
      error => {
        this.dashboardInfo.update(info => ({...info, ...this.resolveDashboardError(error, 'Failed to refresh the dashboard')}));
        const view = this.view();
        if (view) this.scheduleRerequest(view);
      },
      () => this.refreshing.set(false),
    );
  }

  private loadDashboard(): void {
    this.rerequestSince = null;
    this.dashboardInfo.set({loading: true, loaded: false});
    this.loadAccountParts(false);
    this.loadHealthParts();
    this.requestSnapshot(
      ({viewer}) => {
        this.applyDashboardData(viewer);
        this.dashboardInfo.set({loading: false, loaded: true});
        if (!this.notifiedPrefetch) {
          this.notifiedPrefetch = true;
          afterNextRender(() => this.routePrefetch.notifyPageLoaded('dashboard'), {injector: this.injector});
        }
      },
      error => this.dashboardInfo.set({
        loading: false, loaded: false, ...this.resolveDashboardError(error, 'Failed to load dashboard data'),
      }),
    );
  }

  private requestSnapshot(next: (data: DashboardQueryData) => void, error?: (error: unknown) => void, settled?: () => void): void {
    this.rerequest?.unsubscribe();
    this.snapshotRequest?.unsubscribe();
    this.snapshotRequest = this.graphqlService
      .fetchDashboardData()
      .pipe(takeUntil(this.destroy$), finalize(() => settled?.()))
      .subscribe({next, error: (reason: unknown) => error?.(reason)});
  }

  /** The parts that do not depend on check results. */
  private loadAccountParts(force: boolean): void {
    this.loadPart('alerts', this.alerts, this.alertsService.load());
    this.loadPart('allowances', this.allowances, this.workspaces.load(force, ALLOWANCES_MAX_AGE_MS).pipe(
      map(() => this.workspaces.current()?.allowances ?? null),
    ));
    this.loadPart('traffic', this.dayTraffic, this.requestTraffic(24));
    // The other range is loaded again when it is chosen.
    if (this.trafficHours() === 168) this.loadWeekTraffic();
    else this.weekTraffic.set(undefined);
  }

  private loadWeekTraffic(): void {
    // A failed range can be asked for again.
    this.weekTraffic.update(traffic => traffic ?? undefined);
    this.loadPart('weekly traffic', this.weekTraffic, this.requestTraffic(168));
  }

  private requestTraffic(hours: RotatorTrafficHours): Observable<RotatorTraffic | 'unsupported'> {
    return this.http.getRotatorTraffic(hours).pipe(catchError((error: unknown) =>
      error instanceof HttpErrorResponse && [404, 405].includes(error.status) ? of('unsupported' as const) : throwError(() => error)));
  }

  /** The parts that count alive proxies. */
  private loadHealthParts(): void {
    this.loadPart('rotating proxies', this.rotators, this.http.getRotatingProxies());
    this.loadPart('scrape sources', this.sources, this.http.getScrapingSourcePage(1, {
      rows: SOURCE_PAGE_SIZE, sortField: 'alive_count', sortOrder: -1,
    }));
  }

  /** Replaces the part's earlier request. A failed reload keeps what the card already shows and is named in "Needs attention". */
  private loadPart<T>(name: PartName, part: WritableSignal<DashboardPart<T>>, request: Observable<T | null>): void {
    this.partRequests.get(name)?.unsubscribe();
    const markRefreshed = (refreshed: boolean) =>
      this.notRefreshed.update(names => [...names.filter(other => other !== name), ...(refreshed ? [] : [name])]);
    this.partRequests.set(name, request.pipe(takeUntil(this.destroy$)).subscribe({
      next: value => {
        part.set(value);
        markRefreshed(true);
      },
      error: () => {
        markRefreshed(!part());
        part.update(current => current ?? null);
      },
    }));
  }

  private resolveDashboardError(error: unknown, fallbackMessage: string): {error: string; backendUnavailable: boolean} {
    const backendUnavailable = error instanceof Error && error.message === DASHBOARD_BACKEND_UNAVAILABLE_ERROR;
    if (backendUnavailable) {
      return {error: 'Dashboard data cannot load while the API is unreachable.', backendUnavailable};
    }
    return {error: error instanceof Error && error.message ? error.message : fallbackMessage, backendUnavailable};
  }

  private applyDashboardData(viewer: DashboardViewer | undefined, reloadHealthParts = false): void {
    if (!viewer) {
      return;
    }
    const previous = this.view();
    const turnedCurrent = !!previous && !isHealthCurrent(previous) && isHealthCurrent(viewer.dashboardView);
    if (turnedCurrent) {
      // Their zeros from while the checker settings were being applied must not pass for current counts.
      this.rotators.set(undefined);
      this.sources.set(undefined);
    }
    this.viewer.set(viewer);
    this.now.set(Date.now());
    if (turnedCurrent || reloadHealthParts) {
      this.loadHealthParts();
    }
    this.scheduleRerequest(viewer.dashboardView);
  }

  /**
   * Asks again after a jittered delay while the snapshot is being built or its
   * health results are from earlier checker settings, so the page fills in
   * once a build publishes. Each re-request is an ordinary read; the backend
   * claims a build only when the row is eligible.
   */
  private scheduleRerequest(view: DashboardView): void {
    this.rerequest?.unsubscribe();
    this.rerequest = undefined;
    if (view.status !== 'PENDING' && !view.rebuilding && !view.healthOutdated) {
      this.rerequestSince = null;
      return;
    }
    const now = Date.now();
    this.rerequestSince ??= now;
    const since = this.rerequestSince;
    const windowMs = view.healthOutdated ? DASHBOARD_OUTDATED_REREQUEST_WINDOW_MS : DASHBOARD_REREQUEST_WINDOW_MS;
    const delay = now - since < DASHBOARD_REREQUEST_WINDOW_MS
      ? DASHBOARD_REREQUEST_MIN_DELAY_MS + Math.random() * DASHBOARD_REREQUEST_JITTER_MS
      : DASHBOARD_SLOW_REREQUEST_MIN_DELAY_MS + Math.random() * DASHBOARD_SLOW_REREQUEST_JITTER_MS;
    // Never send a re-request after the window, wherever the delay lands.
    if (now + delay - since > windowMs) {
      return;
    }
    this.rerequest = timer(delay)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        if (Date.now() - since > windowMs) {
          return;
        }
        // A failure keeps the data already shown; the next manual refresh retries.
        this.requestSnapshot(({viewer}) => this.applyDashboardData(viewer));
      });
  }
}

function supportedTraffic(traffic: TrafficPart): DashboardPart<RotatorTraffic> {
  return traffic === 'unsupported' ? null : traffic;
}

function isHealthCurrent(view: DashboardView): boolean {
  return !view.checkerSettingsPending && !view.healthOutdated && view.statusBreakdown !== null;
}
