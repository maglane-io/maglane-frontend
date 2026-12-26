import {Injectable} from '@angular/core';
import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {environment} from '../../environments/environment';
import {Observable, throwError} from 'rxjs';
import {map, catchError} from 'rxjs/operators';

export const DASHBOARD_BACKEND_UNAVAILABLE_ERROR = 'dashboard_backend_unavailable';

/** src/index.html requests this ahead of the app. Change both together, or the first load asks twice. */
export const DASHBOARD_QUERY = `#graphql
  query DashboardData {
    viewer {
      dashboardView {
        status
        rebuilding
        checkerSettingsPending
        healthOutdated
        collectedAt
        computedAt
        healthCollectedAt
        info {
          checksThisMonth
          reputationBreakdown {
            good
            neutral
            poor
            unknown
          }
        }
        statusBreakdown {
          alive
          dead
          unchecked
        }
        aliveByProtocol {
          http
          https
          socks4
          socks5
        }
        aliveByCountry {
          country
          count
        }
        proxyCount
      }
      proxyLimit
      proxyHistory(limit: 720) {
        count
        recordedAt
      }
      recentAliveHistory: aliveHistory(days: 2) {
        count
        recordedAt
      }
      aliveHistory(days: 30) {
        count
        recordedAt
      }
    }
  }
`;

/** For backends that do not count alive proxies per country yet: all active ones instead. */
const DASHBOARD_QUERY_WITHOUT_ALIVE_COUNTRIES = DASHBOARD_QUERY
  .replace(/aliveByCountry \{[^}]*\}/, '')
  .replace('checksThisMonth', 'checksThisMonth countryBreakdown { country count }');

// Only the per-judge alive counts, for the Judges settings page.
const JUDGE_RESULTS_QUERY = `#graphql
  query JudgeResults {
    viewer {
      dashboardView {
        info {
          judgeValidProxies {
            judgeUrl
            eliteProxies
            anonymousProxies
            transparentProxies
          }
        }
      }
    }
  }
`;

interface JudgeResultsQueryData {
  viewer: {dashboardView: {info: {judgeValidProxies: JudgeValidProxy[] | null}}};
}

interface GraphQLError {
  message: string;
}

export interface DashboardQueryData {
  viewer: DashboardViewer;
}

export interface DashboardViewer {
  dashboardView: DashboardView;
  proxyLimit: number | null;
  /** Active proxies, one sample an hour for 30 days. */
  proxyHistory: ProxyHistoryEntry[];
  /** Alive proxies of the last two days, one sample every ten minutes. */
  recentAliveHistory: ProxySnapshotEntry[];
  /** Alive proxies of the last 30 days, one sample every two hours. */
  aliveHistory: ProxySnapshotEntry[];
}

/**
 * How current the dashboard snapshot is. FRESH: published in the last 30 s.
 * STALE: older (up to ten minutes), or the last build failed while some part
 * is still valid. PENDING: no valid snapshot yet. FAILED: the last build failed
 * and nothing is valid.
 */
export type DashboardSnapshotStatus = 'FRESH' | 'STALE' | 'PENDING' | 'FAILED';

/**
 * The dashboard served from a shared snapshot. Parts the snapshot has no value
 * for are null, never zero. The check count is read live.
 *
 * The health parts (statusBreakdown, aliveByProtocol and aliveByCountry) are the previous result while healthOutdated:
 * checker settings changed and results under them are not built yet.
 */
export interface DashboardView {
  status: DashboardSnapshotStatus;
  rebuilding: boolean;
  /** The workspace's checker settings changed and are still being applied. */
  checkerSettingsPending: boolean;
  /** The health parts were computed under earlier checker settings. */
  healthOutdated: boolean;
  collectedAt: string | null;
  computedAt: string | null;
  /** When the build that computed the health parts started. */
  healthCollectedAt: string | null;
  info: DashboardViewInfo;
  statusBreakdown: StatusBreakdown | null;
  aliveByProtocol: ProtocolBreakdown | null;
  /** Alive active proxies per country. Absent on an older backend, where `info.countryBreakdown` takes its place. */
  aliveByCountry?: CountryBreakdownEntry[] | null;
  proxyCount: number | null;
}

/** Active proxies by their latest result; each one is in exactly one count. */
export interface StatusBreakdown {
  alive: number;
  dead: number;
  /** No result under the current checker settings yet. */
  unchecked: number;
}

/** Alive active proxies per protocol. A proxy alive on several protocols is in each count. */
export interface ProtocolBreakdown {
  http: number;
  https: number;
  socks4: number;
  socks5: number;
}

export interface DashboardViewInfo {
  checksThisMonth: number;
  reputationBreakdown: ReputationBreakdown | null;
  /** Active proxies per country, only from a backend without `aliveByCountry`. */
  countryBreakdown?: CountryBreakdownEntry[] | null;
}

export interface ReputationBreakdown {
  good: number;
  neutral: number;
  poor: number;
  unknown: number;
}

export interface CountryBreakdownEntry {
  country: string;
  count: number;
}

export interface JudgeValidProxy {
  judgeUrl: string;
  eliteProxies: number;
  anonymousProxies: number;
  transparentProxies: number;
}

export interface ProxyHistoryEntry {
  count: number;
  recordedAt: string;
}

export interface ProxySnapshotEntry {
  count: number;
  recordedAt: string;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLError[];
}

@Injectable({ providedIn: 'root' })
export class GraphqlService {
  private graphqlUrl = `${environment.apiUrl}/graphql`;

  /** The older query once the backend has rejected the current one, until the page is loaded again. */
  private dashboardQuery = DASHBOARD_QUERY;

  constructor(private http: HttpClient) {}

  fetchDashboardData(): Observable<DashboardQueryData> {
    const message = 'Failed to fetch dashboard data';
    return this.query<DashboardQueryData>(this.dashboardQuery, message).pipe(catchError((error: unknown) => {
      const outdatedBackend = error instanceof Error && error.message.includes('Cannot query field "aliveByCountry"');
      if (!outdatedBackend || this.dashboardQuery !== DASHBOARD_QUERY) return throwError(() => error);
      this.dashboardQuery = DASHBOARD_QUERY_WITHOUT_ALIVE_COUNTRIES;
      return this.query<DashboardQueryData>(this.dashboardQuery, message);
    }));
  }

  /** Alive proxies per judge URL from the dashboard snapshot; null when the snapshot has none yet. */
  fetchJudgeValidProxies(): Observable<JudgeValidProxy[] | null> {
    return this.query<JudgeResultsQueryData>(JUDGE_RESULTS_QUERY, 'Failed to fetch judge results')
      .pipe(map(data => data.viewer?.dashboardView?.info?.judgeValidProxies ?? null));
  }

  private query<T>(query: string, fallbackMessage: string): Observable<T> {
    return this.http
      .post<GraphQLResponse<T>>(this.graphqlUrl, {query})
      .pipe(
        map((response) => {
          if (response.errors?.length) {
            const message = response.errors.map((e) => e.message).join('; ');
            throw new Error(message || 'GraphQL query failed');
          }
          if (!response.data) {
            throw new Error('GraphQL query returned no data');
          }
          return response.data;
        }),
        catchError((error) => {
          if (error instanceof HttpErrorResponse && error.status === 0) {
            return throwError(() => new Error(DASHBOARD_BACKEND_UNAVAILABLE_ERROR));
          }

          return throwError(() =>
            error instanceof Error
              ? error
              : new Error(typeof error?.message === 'string' ? error.message : fallbackMessage)
          );
        })
      );
  }
}
