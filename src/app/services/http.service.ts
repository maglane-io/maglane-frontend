import { Injectable } from '@angular/core';
import {environment} from '../../environments/environment';
import {HttpClient, HttpParams} from '@angular/common/http';
import {User} from '../models/UserModel';
import {jwtToken} from '../models/JwtToken';
import {ProxyPage} from '../models/ProxyInfo';
import {GlobalSettings} from '../models/GlobalSettings';
import {UserSettings} from '../models/UserSettings';
import {ExportSettings} from '../models/ExportSettings';
import {ScrapeSourceExportSettings} from '../models/ScrapeSourceExportSettings';
import {ScrapeSourceInfo} from '../models/ScrapeSourceInfo';
import {ScrapeSourceDetail} from '../models/ScrapeSourceDetail';
import {ChangePassword} from '../models/ChangePassword';
import {DeleteAccount} from '../models/DeleteAccount';
import {ProxyDetail} from '../models/ProxyDetail';
import {ProxyStatistic, ProxyStatisticsPage, ProxyStatisticsQuery} from '../models/ProxyStatistic';
import {ProxyStatisticResponseDetail} from '../models/ProxyStatisticResponseDetail';
import {ProxyStatisticHours} from '../models/ProxyStatisticHour';
import {RotatorFilters, RotatingProxy, CreateRotatingProxy, RotatingProxyNext, RotatingProxyInstance} from '../models/RotatingProxy';
import {RotatorTraffic, RotatorTrafficHours} from '../models/RotatorTraffic';
import {map} from 'rxjs/operators';
import {DeleteSettings} from '../models/DeleteSettings';
import {ScrapeSourceDeleteSettings} from '../models/ScrapeSourceDeleteSettings';
import {AddProxiesResponse} from '../models/AddProxiesResponse';
import {ProxyListFilters} from '../models/ProxyListFilters';
import {ScrapeSourceListFilters} from '../models/ScrapeSourceListFilters';
import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {ProxyTag, ProxyTagAssignmentResponse, ProxyTagWriteRequest} from '../models/ProxyTag';
import {
  ManagedProxyState,
  Workspace,
  WorkspaceAllowanceUpdateRequest,
  WorkspaceCadenceUpdateRequest,
  WorkspaceCadenceUpdateResponse,
  WorkspaceInvitation,
  WorkspaceInvitationAcceptance,
  WorkspaceInvitationCreateRequest,
  WorkspaceInvitationResponse,
  WorkspaceInvitationWriteRequest,
  WorkspaceMember,
  WorkspaceMemberWriteRequest,
} from '../models/Workspace';

interface ProxyPageOptions {
  rows?: number;
  search?: string;
  filters?: ProxyListFilters;
  includeHealth?: boolean;
  includeReputation?: boolean;
  sortField?: string | null;
  sortOrder?: number | null;
}

@Injectable({
  providedIn: 'root'
})
export class HttpService {
  private apiUrl = environment.apiUrl;

  constructor(private http: HttpClient) { }

  checkLogin() {
    return this.http.get(this.apiUrl + '/checkLogin')
  }

  registerUser(user: User) {
    return this.http.post<jwtToken>(this.apiUrl + '/register', user)
  }

  loginUser(user: User) {
    return this.http.post<jwtToken>(this.apiUrl + '/login', user)
  }

  requestPasswordReset(payload: { email: string }) {
    return this.http.post<{message: string}>(this.apiUrl + '/forgotPassword', payload);
  }

  resetPasswordWithToken(payload: { token: string; newPassword: string }) {
    return this.http.post<{message: string}>(this.apiUrl + '/resetPassword', payload);
  }

  changePassword(changePassword: ChangePassword) {
    return this.http.post<string>(this.apiUrl + '/changePassword', changePassword)
  }

  deleteAccount(payload: DeleteAccount) {
    return this.http.post<string>(this.apiUrl + '/deleteAccount', payload)
  }

  getWorkspaces() {
    return this.http.get<{workspaces: Workspace[]}>(`${this.apiUrl}/workspaces`).pipe(
      map(response => response?.workspaces ?? []),
    );
  }

  createWorkspace(name: string) {
    return this.http.post<Workspace>(`${this.apiUrl}/workspaces`, {name});
  }

  renameWorkspace(workspaceId: number, name: string) {
    return this.http.patch<void>(`${this.apiUrl}/workspaces/${workspaceId}`, {name});
  }

  /** Operator: choose fixed intervals for the selected workspace (0 = automatic). */
  updateWorkspaceCadence(payload: WorkspaceCadenceUpdateRequest) {
    return this.http.put<WorkspaceCadenceUpdateResponse>(`${this.apiUrl}/workspace/cadence`, payload);
  }

  /** Admin only: set one workspace's own allowances (0 inherits the instance default). */
  updateWorkspaceAllowances(workspaceId: number, payload: WorkspaceAllowanceUpdateRequest) {
    return this.http.put<WorkspaceAllowanceUpdateRequest & {workspace_id: number}>(
      `${this.apiUrl}/global/workspaces/${workspaceId}/allowances`, payload);
  }

  selectWorkspace(workspaceId: number) {
    return this.http.post<void>(`${this.apiUrl}/workspaces/${workspaceId}/select`, {});
  }

  getWorkspaceMembers(workspaceId: number) {
    return this.http.get<{members: WorkspaceMember[]}>(`${this.apiUrl}/workspaces/${workspaceId}/members`).pipe(
      map(response => response?.members ?? []),
    );
  }

  updateWorkspaceMember(workspaceId: number, userId: number, payload: WorkspaceMemberWriteRequest) {
    return this.http.patch<void>(`${this.apiUrl}/workspaces/${workspaceId}/members/${userId}`, payload);
  }

  removeWorkspaceMember(workspaceId: number, userId: number) {
    return this.http.delete<void>(`${this.apiUrl}/workspaces/${workspaceId}/members/${userId}`);
  }

  getWorkspaceInvitations(workspaceId: number) {
    return this.http.get<{invitations: WorkspaceInvitation[]}>(`${this.apiUrl}/workspaces/${workspaceId}/invitations`).pipe(
      map(response => response?.invitations ?? []),
    );
  }

  createWorkspaceInvitation(workspaceId: number, payload: WorkspaceInvitationCreateRequest) {
    return this.http.post<WorkspaceInvitationResponse>(`${this.apiUrl}/workspaces/${workspaceId}/invitations`, payload);
  }

  updateWorkspaceInvitation(workspaceId: number, invitationId: number, payload: WorkspaceInvitationWriteRequest) {
    return this.http.patch<WorkspaceInvitationResponse>(`${this.apiUrl}/workspaces/${workspaceId}/invitations/${invitationId}`, payload);
  }

  revokeWorkspaceInvitation(workspaceId: number, invitationId: number) {
    return this.http.delete<void>(`${this.apiUrl}/workspaces/${workspaceId}/invitations/${invitationId}`);
  }

  getPendingWorkspaceInvitations() {
    return this.http.get<{invitations: WorkspaceInvitation[]}>(`${this.apiUrl}/invitations`).pipe(
      map(response => response?.invitations ?? []),
    );
  }

  acceptWorkspaceInvitation(invitationId: number) {
    return this.http.post<WorkspaceInvitationAcceptance>(`${this.apiUrl}/invitations/${invitationId}/accept`, {});
  }

  declineWorkspaceInvitation(invitationId: number) {
    return this.http.post<void>(`${this.apiUrl}/invitations/${invitationId}/decline`, {});
  }

  updateManagedProxyLifecycle(proxyId: number, state: ManagedProxyState) {
    return this.http.put<void>(`${this.apiUrl}/proxies/${proxyId}/lifecycle`, {state});
  }

  uploadProxies(formData: FormData, tagIds: readonly number[] = []) {
    let params = new HttpParams();
    tagIds.forEach(tagId => {
      params = params.append('tagId', tagId.toString());
    });
    return this.http.post<AddProxiesResponse>(this.apiUrl + '/addProxies', formData, {params});
  }

  deleteProxies(settings: DeleteSettings) {
    return this.http.request<string>('delete', this.apiUrl + '/proxies', {
      body: settings,
    });
  }


  getProxyPage(pageNumber: number, options?: ProxyPageOptions) {
    const params = this.buildProxyPageParams(options);
    return this.http.get<ProxyPage>(`${this.apiUrl}/getProxyPage/${pageNumber}`, { params });
  }

  getProxyFilterOptions() {
    return this.http.get<ProxyFilterOptions>(`${this.apiUrl}/proxyFilters`);
  }

  getProxyTags() {
    return this.http.get<ProxyTag[]>(`${this.apiUrl}/proxyTags`);
  }

  createProxyTag(payload: ProxyTagWriteRequest) {
    return this.http.post<ProxyTag>(`${this.apiUrl}/proxyTags`, payload);
  }

  updateProxyTag(tagId: number, payload: ProxyTagWriteRequest) {
    return this.http.put<ProxyTag>(`${this.apiUrl}/proxyTags/${tagId}`, payload);
  }

  deleteProxyTag(tagId: number) {
    return this.http.delete<void>(`${this.apiUrl}/proxyTags/${tagId}`);
  }

  replaceProxyTags(proxyId: number, tagIds: readonly number[]) {
    return this.http.put<ProxyTagAssignmentResponse>(`${this.apiUrl}/proxies/${proxyId}/tags`, {tagIds}).pipe(
      map(response => response?.tags ?? []),
    );
  }

  getProxyDetail(proxyId: number) {
    return this.http.get<ProxyDetail>(`${this.apiUrl}/proxies/${proxyId}`);
  }

  /** One filtered, sorted page of a proxy's check history, with totals and filter options. */
  getProxyStatisticsPage(proxyId: number, query: ProxyStatisticsQuery) {
    let params = new HttpParams()
      .set('page', query.page.toString())
      .set('page_size', query.pageSize.toString())
      .set('sort', query.sort)
      .set('order', query.order);
    if (query.status) params = params.set('status', query.status);
    if (query.protocol) params = params.set('protocol', query.protocol);
    if (query.transport) params = params.set('transport', query.transport);
    if (query.judgeId) params = params.set('judge_id', query.judgeId.toString());
    if (query.settings) params = params.set('settings', query.settings);
    if (query.hours) params = params.set('hours', query.hours.toString());
    return this.http.get<ProxyStatisticsPage>(`${this.apiUrl}/proxies/${proxyId}/statistics`, { params }).pipe(
      map(res => ({
        statistics: res?.statistics ?? [],
        total: res?.total ?? 0,
        page: res?.page ?? query.page,
        page_size: res?.page_size ?? query.pageSize,
        counts: res?.counts ?? {alive: 0, dead: 0},
        options: {protocols: res?.options?.protocols ?? [], judges: res?.options?.judges ?? []},
      } satisfies ProxyStatisticsPage))
    );
  }

  /** Checks grouped into UTC hours for the window of `hours` (1–168) ending now. */
  getProxyStatisticHours(proxyId: number, hours: number) {
    const params = new HttpParams().set('hours', hours.toString());
    return this.http.get<ProxyStatisticHours>(`${this.apiUrl}/proxies/${proxyId}/statistics/hourly`, { params })
      .pipe(map(res => ({since: res?.since ?? '', hours: res?.hours ?? []})));
  }

  getProxyStatisticResponseBody(proxyId: number, statisticId: number) {
    return this.http
      .get<ProxyStatisticResponseDetail>(`${this.apiUrl}/proxies/${proxyId}/statistics/${statisticId}`)
      .pipe(
        map(res => {
          const regex = res?.regex?.trim();
          return {
            response_body: res?.response_body ?? '',
            regex: regex ? regex : null,
          } as ProxyStatisticResponseDetail;
        })
      );
  }

  getRotatingProxies() {
    return this.http
      .get<{rotating_proxies: RotatingProxy[]}>(`${this.apiUrl}/rotatingProxies`)
      .pipe(map(res => res?.rotating_proxies ?? []));
  }

  getRotatorTraffic(hours: RotatorTrafficHours) {
    return this.http.get<RotatorTraffic>(`${this.apiUrl}/rotatingProxies/traffic`, {params: {hours}});
  }

  getRotatingProxyInstances() {
    return this.http
      .get<{instances: RotatingProxyInstance[]}>(`${this.apiUrl}/rotatingProxies/instances`)
      .pipe(map(res => res?.instances ?? []));
  }

  createRotatingProxy(payload: CreateRotatingProxy) {
    return this.http.post<RotatingProxy>(`${this.apiUrl}/rotatingProxies`, payload);
  }

  replaceRotatorFilters(id: number, filters: RotatorFilters) {
    return this.http.put<void>(`${this.apiUrl}/rotatingProxies/${id}/filters`, {filters});
  }

  deleteRotatingProxy(id: number) {
    return this.http.delete<void>(`${this.apiUrl}/rotatingProxies/${id}`);
  }

  getNextRotatingProxy(id: number) {
    return this.http.post<RotatingProxyNext>(`${this.apiUrl}/rotatingProxies/${id}/next`, {});
  }


  saveGlobalSettings(payload: GlobalSettings) {
    return this.http.post(this.apiUrl + "/saveSettings", payload)
  }

  requeueAllProxies() {
    return this.http.post<{message: string; proxy_count: number}>(`${this.apiUrl}/global/proxies/requeue`, {});
  }

  requeueProxy(proxyId: number) {
    return this.http.post<{message: string; proxy_id: number}>(`${this.apiUrl}/global/proxies/${proxyId}/requeue`, {});
  }

  requeueAllScrapeSources() {
    return this.http.post<{message: string; source_count: number}>(`${this.apiUrl}/global/scrapeSources/requeue`, {});
  }

  requeueScrapeSource(sourceId: number) {
    return this.http.post<{message: string; source_id: number}>(`${this.apiUrl}/global/scrapeSources/${sourceId}/requeue`, {});
  }

  getGlobalSettings() {
    return this.http.get<GlobalSettings>(this.apiUrl + '/global/settings');
  }

  getIPGeolocationStatus() {
    return this.http.get<import('../models/GlobalSettings').IPGeolocationStatus>(`${this.apiUrl}/plugins/ipgeolocation/status`);
  }

  getSearXNGStatus() {
    return this.http.get<import('../models/GlobalSettings').SearXNGStatus>(`${this.apiUrl}/plugins/searxng/status`);
  }

  /** Starts a discovery run in the background; poll the status for its outcome. */
  runSearXNG() {
    return this.http.post<{status: string}>(`${this.apiUrl}/plugins/searxng/run`, {});
  }

  getSearXNGWorkspaces() {
    return this.http.get<import('../models/GlobalSettings').SearXNGWorkspace[]>(`${this.apiUrl}/plugins/searxng/workspaces`);
  }

  getUserSettings() {
    return this.http.get<UserSettings>(this.apiUrl + '/user/settings');
  }

  saveUserSettings(payload: Partial<UserSettings>) {
    return this.http.post(this.apiUrl + "/user/settings", payload)
  }

  getUserProfile() {
    return this.http.get<{email: string; role: string}>(this.apiUrl + '/user/profile');
  }

  exportProxies(settings: ExportSettings) {
    return this.http.post(this.apiUrl + '/user/export', settings, {
      responseType: 'text',
    });
  }

  exportScrapeSources(settings: ScrapeSourceExportSettings) {
    return this.http.post(this.apiUrl + '/scrapingSources/export', settings, {
      responseType: 'text',
    });
  }

  updateScrapeSourceSettings(sourceId: number, fetchMode: 'http' | 'browser') {
    return this.http.patch<{fetch_mode: 'http' | 'browser'}>(`${this.apiUrl}/scrapingSources/${sourceId}`, {fetch_mode: fetchMode});
  }

  updateScrapeSourceAutoTags(sourceId: number, tagIds: readonly number[]) {
    return this.http.patch<{auto_tag_ids: number[]}>(`${this.apiUrl}/scrapingSources/${sourceId}`, {auto_tag_ids: tagIds});
  }

  uploadScrapeSources(formData: FormData) {
    return this.http.post<{sourceCount: number}>(this.apiUrl + '/scrapingSources', formData);
  }

  getScrapingSourcesCount(options?: { search?: string; filters?: ScrapeSourceListFilters }) {
    let params = new HttpParams();
    if (options?.search && options.search.trim().length > 0) {
      params = params.set('search', options.search.trim());
    }
    params = this.appendScrapeSourceFilterParams(params, options?.filters);

    return this.http.get<number>(this.apiUrl + '/getScrapingSourcesCount', { params });
  }

  getScrapingSourcePage(pageNumber: number, options?: { rows?: number; search?: string; filters?: ScrapeSourceListFilters; sortField?: string | null; sortOrder?: number | null }) {
    let params = new HttpParams();
    if (options?.rows && options.rows > 0) {
      params = params.set('pageSize', options.rows.toString());
    }
    if (options?.search && options.search.trim().length > 0) {
      params = params.set('search', options.search.trim());
    }
    params = this.appendScrapeSourceFilterParams(params, options?.filters);

    if (options?.sortField && options.sortOrder) {
      params = params.set('sortField', options.sortField);
      params = params.set('sortOrder', options.sortOrder > 0 ? 'asc' : 'desc');
    }

    return this.http.get<ScrapeSourceInfo[]>(this.apiUrl + '/getScrapingSourcesPage/' + pageNumber, { params });
  }

  getScrapeSourceDetail(sourceId: number) {
    return this.http.get<ScrapeSourceDetail>(`${this.apiUrl}/scrapingSources/${sourceId}`);
  }

  getScrapeSourceProxyPage(sourceId: number, options?: ProxyPageOptions & {page?: number}) {
    const page = options?.page && options.page > 0 ? options.page : 1;
    const params = this.buildProxyPageParams(options, new HttpParams().set('page', page.toString()));

    return this.http.get<ProxyPage>(`${this.apiUrl}/scrapingSources/${sourceId}/proxies`, { params });
  }

  deleteScrapingSource(proxies: number[] | ScrapeSourceDeleteSettings) {
    return this.http.request<string>('delete', this.apiUrl + '/scrapingSources', {
      body: proxies,
    });
  }

  checkScrapeSource(url: string) {
    const params = new HttpParams().set('url', url);
    return this.http.get<{allowed: boolean; robots_found: boolean; error?: string}>(this.apiUrl + '/scrapingSources/check', { params });
  }

  getRespectRobotsSetting() {
    return this.http.get<{respect_robots_txt: boolean}>(this.apiUrl + '/scrapingSources/respectRobots');
  }

  private buildProxyPageParams(options?: ProxyPageOptions, params = new HttpParams()): HttpParams {
    if (options?.rows && options.rows > 0) {
      params = params.set('pageSize', options.rows.toString());
    }

    if (options?.search && options.search.trim().length > 0) {
      params = params.set('search', options.search.trim());
    }

    if (options?.includeHealth !== undefined) {
      params = params.set('includeHealth', options.includeHealth ? 'true' : 'false');
    }

    if (options?.includeReputation !== undefined) {
      params = params.set('includeReputation', options.includeReputation ? 'true' : 'false');
    }

    if (options?.sortField && options.sortOrder && options.sortOrder !== 0) {
      params = params.set('sortField', options.sortField);
      params = params.set('sortOrder', options.sortOrder === 1 ? 'asc' : 'desc');
    }

    return this.appendProxyFilterParams(params, options?.filters);
  }

  private appendProxyFilterParams(params: HttpParams, filters?: ProxyListFilters): HttpParams {
    if (!filters) {
      return params;
    }

    if (filters.states?.length) {
      filters.states.forEach(state => {
        params = params.append('state', state);
      });
    }

    if (filters.status) {
      params = params.set('status', filters.status);
    }

    if (filters.protocols?.length) {
      filters.protocols.forEach(protocol => {
        params = params.append('protocol', protocol);
      });
    }

    if (filters.minHealthOverall && filters.minHealthOverall > 0) {
      params = params.set('minHealthOverall', filters.minHealthOverall.toString());
    }

    if (filters.minHealthHttp && filters.minHealthHttp > 0) {
      params = params.set('minHealthHttp', filters.minHealthHttp.toString());
    }

    if (filters.minHealthHttps && filters.minHealthHttps > 0) {
      params = params.set('minHealthHttps', filters.minHealthHttps.toString());
    }

    if (filters.minHealthSocks4 && filters.minHealthSocks4 > 0) {
      params = params.set('minHealthSocks4', filters.minHealthSocks4.toString());
    }

    if (filters.minHealthSocks5 && filters.minHealthSocks5 > 0) {
      params = params.set('minHealthSocks5', filters.minHealthSocks5.toString());
    }

    if (filters.countries?.length) {
      filters.countries.forEach(country => {
        params = params.append('country', country);
      });
    }

    if (filters.types?.length) {
      filters.types.forEach(type => {
        params = params.append('type', type);
      });
    }

    if (filters.anonymityLevels?.length) {
      filters.anonymityLevels.forEach(level => {
        params = params.append('anonymity', level);
      });
    }

    if (filters.reputationLabels?.length) {
      filters.reputationLabels.forEach(label => {
        params = params.append('reputation', label);
      });
    }

    if (filters.tagIds?.length) {
      filters.tagIds.forEach(tagId => {
        params = params.append('tagId', tagId.toString());
      });
    }

    if (filters.maxTimeout && filters.maxTimeout > 0) {
      params = params.set('maxTimeout', filters.maxTimeout.toString());
    }

    if (filters.maxRetries && filters.maxRetries > 0) {
      params = params.set('maxRetries', filters.maxRetries.toString());
    }

    return params;
  }

  private appendScrapeSourceFilterParams(params: HttpParams, filters?: ScrapeSourceListFilters): HttpParams {
    if (!filters) {
      return params;
    }

    if (filters.protocols?.length) {
      filters.protocols.forEach(protocol => {
        params = params.append('protocol', protocol);
      });
    }

    if (filters.proxyCount && filters.proxyCount > 0) {
      params = params.set('proxyCount', filters.proxyCount.toString());
      params = params.set('proxyCountOperator', filters.proxyCountOperator === '<' ? '<' : '>');
    }

    if (filters.aliveCount && filters.aliveCount > 0) {
      params = params.set('aliveCount', filters.aliveCount.toString());
      params = params.set('aliveCountOperator', filters.aliveCountOperator === '<' ? '<' : '>');
    }

    return params;
  }
}
