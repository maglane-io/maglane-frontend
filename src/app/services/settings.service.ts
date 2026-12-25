import { Injectable } from '@angular/core';
import { Observable, BehaviorSubject } from 'rxjs';
import { finalize, switchMap, tap } from 'rxjs/operators';
import { GlobalSettings, SearXNGPluginSettings } from '../models/GlobalSettings';
import { HttpService } from './http.service';
import {UserSettings} from '../models/UserSettings';
import {UserService} from './authorization/user.service';
import {NotificationService} from './notification-service.service';
import {normalizeProxyTableColumns} from '../shared/proxy-table/proxy-table-columns';
import {
  normalizeScrapeSourceListColumns
} from '../scraper/scrape-source-list/scrape-source-list-columns';

@Injectable({
  providedIn: 'root'
})
export class SettingsService {
  private settings: GlobalSettings | undefined;
  private userSettings: UserSettings | undefined;
  private settingsSubject = new BehaviorSubject<GlobalSettings | undefined>(undefined);
  public settings$ = this.settingsSubject.asObservable();
  private userSettingsSubject = new BehaviorSubject<UserSettings | undefined>(undefined);
  public userSettings$ = this.userSettingsSubject.asObservable();

  private globalSettingsLoaded = false;
  private globalSettingsLoading = false;
  private userSettingsLoaded = false;
  private userSettingsLoading = false;

  constructor(
    private http: HttpService,
    private userService: UserService,
    private notification: NotificationService
  ) {
    this.loadSettings();

    this.userService.role$
      .subscribe(role => {
        if (UserService.isLoggedIn()) {
          this.loadUserSettings();
        } else {
          this.clearUserSettings();
        }

        if (role === 'admin') {
          this.fetchGlobalSettings();
          return;
        }

        this.globalSettingsLoaded = false;
        this.settings = undefined;
        this.settingsSubject.next(this.settings);
      });
  }

  loadSettings(): void {
    this.loadUserSettings();

    if (UserService.isAdmin()) {
      this.fetchGlobalSettings();
    }

  }

  private fetchGlobalSettings(): void {
    if (this.globalSettingsLoaded || this.globalSettingsLoading) {
      return;
    }

    this.globalSettingsLoading = true;
    this.refreshGlobalSettings().pipe(
      finalize(() => { this.globalSettingsLoading = false; })
    ).subscribe({ error: () => {} });
  }

  refreshGlobalSettings(): Observable<GlobalSettings | undefined> {
    return this.http.getGlobalSettings().pipe(
      tap({
        next: res => {
          this.globalSettingsLoaded = true;
          this.settings = res;
          this.settingsSubject.next(this.settings);
        },
        error: err => {
          if (err.status === 401 || err.status === 403) {
            this.globalSettingsLoaded = false;
            return;
          }
          this.notification.showError("Error while getting global settings " + err.error.message)
        }
      })
    );
  }

  getGlobalSettings(): GlobalSettings | undefined {
    return this.settings;
  }

  getUserSettings(): UserSettings | undefined {
    return this.userSettings;
  }

  requeueAllProxies(): Observable<{message: string; proxy_count: number}> {
    return this.http.requeueAllProxies();
  }

  requeueAllScrapeSources(): Observable<{message: string; source_count: number}> {
    return this.http.requeueAllScrapeSources();
  }

  saveUserSettings(formData: any): Observable<any> {
    const payload = this.buildUserSettingsPayload(formData);
    return this.http.saveUserSettings(payload).pipe(tap(() => {
      // Merge only committed fields into the latest local snapshot.
      if (this.userSettings) {
        this.userSettings = {...this.userSettings, ...payload};
        this.userSettingsSubject.next(this.userSettings);
      }
    }));
  }

  saveProxyListColumns(columns: string[]): Observable<any> {
    return this.saveUserSettings({proxy_list_columns: normalizeProxyTableColumns(columns)});
  }

  saveScrapeSourceProxyColumns(columns: string[]): Observable<any> {
    return this.saveUserSettings({scrape_source_proxy_columns: normalizeProxyTableColumns(columns)});
  }

  saveScrapeSourceListColumns(columns: string[]): Observable<any> {
    return this.saveUserSettings({scrape_source_list_columns: normalizeScrapeSourceListColumns(columns)});
  }

  private buildUserSettingsPayload(formData: any): Partial<UserSettings> {
    const fields: Record<string, string[]> = {
      checker_settings: ['checker_settings'],
      http_protocol: ['HTTPProtocol', 'http_protocol'],
      https_protocol: ['HTTPSProtocol', 'https_protocol'],
      socks4_protocol: ['SOCKS4Protocol', 'socks4_protocol'],
      socks5_protocol: ['SOCKS5Protocol', 'socks5_protocol'],
      timeout: ['Timeout', 'timeout'], retries: ['Retries', 'retries'],
      UseHttpsForSocks: ['UseHttpsForSocks', 'use_https_for_socks'],
      transport_protocol: ['TransportProtocol', 'transport_protocol'],
      auto_remove_failing_proxies: ['AutoRemoveFailingProxies', 'auto_remove_failing_proxies'],
      auto_remove_failure_threshold: ['AutoRemoveFailureThreshold', 'auto_remove_failure_threshold'],
      failure_action: ['FailureAction', 'failure_action'],
      judges: ['judges'], scraping_sources: ['scraping_sources'],
      proxy_list_columns: ['proxy_list_columns', 'ProxyListColumns'],
      scrape_source_proxy_columns: ['scrape_source_proxy_columns', 'ScrapeSourceProxyColumns'],
      scrape_source_list_columns: ['scrape_source_list_columns', 'ScrapeSourceListColumns'],
    };
    const payload: Record<string, any> = {};
    for (const [field, aliases] of Object.entries(fields)) {
      const alias = aliases.find(key => formData[key] !== undefined && formData[key] !== null);
      if (alias) { payload[field] = formData[alias]; }
    }
    if (payload['proxy_list_columns']) { payload['proxy_list_columns'] = normalizeProxyTableColumns(payload['proxy_list_columns']); }
    if (payload['scrape_source_proxy_columns']) { payload['scrape_source_proxy_columns'] = normalizeProxyTableColumns(payload['scrape_source_proxy_columns']); }
    if (payload['scrape_source_list_columns']) { payload['scrape_source_list_columns'] = normalizeScrapeSourceListColumns(payload['scrape_source_list_columns']); }
    return payload;
  }

  private loadUserSettings(): void {
    if (!UserService.isLoggedIn() || this.userSettingsLoaded || this.userSettingsLoading) {
      return;
    }

    this.userSettingsLoading = true;
    this.http.getUserSettings().pipe(
      finalize(() => { this.userSettingsLoading = false; })
    ).subscribe({
      next: res => {
        this.userSettingsLoaded = true;
        this.userSettings = res;
        this.userSettingsSubject.next(this.userSettings);
      },
      error: err => {
        if (err.status === 401 || err.status === 403) {
          this.clearUserSettings();
          return;
        }
        this.notification.showError("Error while getting user settings" + err.error?.message);
      }
    });
  }

  private clearUserSettings(): void {
    this.userSettingsLoaded = false;
    this.userSettings = undefined;
    this.userSettingsSubject.next(this.userSettings);
  }

  /**
   * The API replaces the whole configuration, so the form is merged into the latest one. The backend
   * itself updates some values in between, such as the remaining AbuseIPDB quota.
   */
  saveGlobalSettings(formData: any): Observable<any> {
    return this.http.getGlobalSettings().pipe(switchMap(latest => {
      const payload = this.transformGlobalSettings(formData, latest);
      return this.http.saveGlobalSettings(payload).pipe(tap(() => {
        this.settings = payload;
        this.settingsSubject.next(this.settings);
      }));
    }));
  }

  private transformGlobalSettings(formData: any, current: GlobalSettings | undefined): GlobalSettings {

    /* ---------- 1. protocols ---------- */
    const protocols: GlobalSettings['protocols'] = {
      http:   formData?.protocols?.http   ?? current?.protocols?.http   ?? false,
      https:  formData?.protocols?.https  ?? current?.protocols?.https  ?? true,
      socks4: formData?.protocols?.socks4 ?? current?.protocols?.socks4 ?? false,
      socks5: formData?.protocols?.socks5 ?? current?.protocols?.socks5 ?? false
    };

    /* ---------- 2. checker ---------- */
    const checker: GlobalSettings['checker'] = {
      dynamic_threads: formData.dynamic_threads      ?? current?.checker?.dynamic_threads      ?? true,
      threads:         formData.threads              ?? current?.checker?.threads              ?? 250,
      max_threads:     formData.max_threads          ?? current?.checker?.max_threads          ?? current?.checker?.threads ?? 250,
      save_responses:  formData.save_responses       ?? current?.checker?.save_responses       ?? true,
      retries:         formData.retries              ?? current?.checker?.retries              ?? 2,
      timeout:         formData.timeout              ?? current?.checker?.timeout              ?? 7500,

      monthly_checks_per_workspace:
        formData.monthly_checks_per_workspace ?? current?.checker?.monthly_checks_per_workspace ?? 1500000,
      unlimited_monthly_checks:
        formData.unlimited_monthly_checks ?? current?.checker?.unlimited_monthly_checks ?? false,

      judges_threads: formData.judges_threads      ?? current?.checker?.judges_threads      ?? 3,
      judges_timeout: formData.judges_timeout      ?? current?.checker?.judges_timeout      ?? 5000,

      judge_timer: {
        days:    formData?.judge_timer?.days    ?? current?.checker?.judge_timer?.days    ?? 0,
        hours:   formData?.judge_timer?.hours   ?? current?.checker?.judge_timer?.hours   ?? 0,
        minutes: formData?.judge_timer?.minutes ?? current?.checker?.judge_timer?.minutes ?? 30,
        seconds: formData?.judge_timer?.seconds ?? current?.checker?.judge_timer?.seconds ?? 0
      },

      judges:             formData.judges             ?? current?.checker?.judges             ?? [],
      use_https_for_socks:formData.use_https_for_socks?? current?.checker?.use_https_for_socks?? true,
      ip_lookup:          formData.iplookup           ?? current?.checker?.ip_lookup          ?? '',

      standard_header: formData.standard_header ?? current?.checker?.standard_header ?? [],

      proxy_header: formData.proxy_header ?? current?.checker?.proxy_header ?? []
    };

    /* ---------- 3. scraper ---------- */
    const scraperSitesFromForm: string[] | undefined = (() => {
      if (Array.isArray(formData.scrape_sites)) {
        return formData.scrape_sites as string[];
      }

      if (typeof formData.scrape_sites === 'string') {
        return formData.scrape_sites
          .split(/\r?\n/)
          .flatMap((segment: string) =>
            segment
              .split(/,(?=\s*https?:\/\/)/)
              .map((site: string) => site.trim())
              .filter((site: string) => site.length > 0)
          );
      }

      return undefined;
    })();

    const normalizedSites: string[] = (scraperSitesFromForm ?? current?.scraper?.scrape_sites ?? [])
      .map((site: string) => site.trim())
      .filter((site: string) => site.length > 0);

    const scrapeSites: string[] = Array.from(new Set<string>(normalizedSites));

    const scraper: GlobalSettings['scraper'] = {
      dynamic_threads: formData.scraper_dynamic_threads ?? current?.scraper?.dynamic_threads ?? true,
      threads:         formData.scraper_threads         ?? current?.scraper?.threads         ?? 250,
      max_threads:     formData.scraper_max_threads     ?? current?.scraper?.max_threads     ?? current?.scraper?.threads ?? 500,
      retries:         formData.scraper_retries         ?? current?.scraper?.retries         ?? 2,
      timeout:         formData.scraper_timeout         ?? current?.scraper?.timeout         ?? 7500,
      respect_robots_txt: formData.scraper_respect_robots_txt ?? current?.scraper?.respect_robots_txt ?? true,

      monthly_scrapes_per_workspace:
        formData.monthly_scrapes_per_workspace ?? current?.scraper?.monthly_scrapes_per_workspace ?? 3000,
      unlimited_monthly_scrapes:
        formData.unlimited_monthly_scrapes ?? current?.scraper?.unlimited_monthly_scrapes ?? false,

      scrape_sites: scrapeSites
    };

    /* ---------- 4. proxy limits ---------- */
    const proxy_limits: GlobalSettings['proxy_limits'] = {
      enabled:        formData.proxy_limit_enabled        ?? current?.proxy_limits?.enabled        ?? false,
      max_per_user:   formData.proxy_limit_max_per_user   ?? current?.proxy_limits?.max_per_user   ?? 0,
      exclude_admins: formData.proxy_limit_exclude_admins ?? current?.proxy_limits?.exclude_admins ?? true
    };

    /* ---------- 5. blacklist ---------- */
    const blacklist_timer: GlobalSettings['blacklist_timer'] = {
      days:    formData?.blacklist_timer?.days    ?? current?.blacklist_timer?.days    ?? 0,
      hours:   formData?.blacklist_timer?.hours   ?? current?.blacklist_timer?.hours   ?? 6,
      minutes: formData?.blacklist_timer?.minutes ?? current?.blacklist_timer?.minutes ?? 0,
      seconds: formData?.blacklist_timer?.seconds ?? current?.blacklist_timer?.seconds ?? 0
    };

    const rawBlacklistSources =
      formData.blacklist_sources ??
      current?.blacklist_sources ??
      [];

    const blacklistSourceList = (rawBlacklistSources as string[]) ?? [];

    const blacklist_sources: string[] = blacklistSourceList
      .map(source => source.trim())
      .filter(source => source.length > 0);

    const rawWebsiteBlacklist = formData.website_blacklist ?? current?.website_blacklist ?? [];
    const website_blacklist: string[] = Array.from(
      new Set(
        (rawWebsiteBlacklist as string[])
          .map(entry => entry.trim())
          .filter(entry => entry.length > 0)
      )
    );

    /* ---------- 6. plugins ---------- */
    const geoliteForm = formData.plugins?.geolite ?? formData.geolite ?? {};
    const geoliteTimer = geoliteForm.update_timer ?? {};

    const geolite: GlobalSettings['plugins']['geolite'] = {
      enabled: geoliteForm.enabled ?? current?.plugins?.geolite?.enabled ?? false,
      api_key: geoliteForm.api_key ?? current?.plugins?.geolite?.api_key ?? '',
      auto_update: geoliteForm.auto_update ?? current?.plugins?.geolite?.auto_update ?? false,
      update_timer: {
        days: geoliteTimer?.days ?? current?.plugins?.geolite?.update_timer?.days ?? 1,
        hours: geoliteTimer?.hours ?? current?.plugins?.geolite?.update_timer?.hours ?? 0,
        minutes: geoliteTimer?.minutes ?? current?.plugins?.geolite?.update_timer?.minutes ?? 0,
        seconds: geoliteTimer?.seconds ?? current?.plugins?.geolite?.update_timer?.seconds ?? 0
      },
      last_updated_at: geoliteForm.last_updated_at ?? current?.plugins?.geolite?.last_updated_at ?? null
    };
    const abuseIPDBForm = formData.plugins?.abuseipdb ?? formData.abuseipdb ?? {};
    const abuseipdb: GlobalSettings['plugins']['abuseipdb'] = {
      enabled: abuseIPDBForm.enabled ?? current?.plugins?.abuseipdb?.enabled ?? false,
      api_key: abuseIPDBForm.api_key ?? current?.plugins?.abuseipdb?.api_key ?? '',
      max_age_in_days: abuseIPDBForm.max_age_in_days ?? current?.plugins?.abuseipdb?.max_age_in_days ?? 30,
      daily_limit: abuseIPDBForm.daily_limit ?? current?.plugins?.abuseipdb?.daily_limit ?? 0,
      daily_remaining: abuseIPDBForm.daily_remaining ?? current?.plugins?.abuseipdb?.daily_remaining ?? 0,
      daily_reset_at: abuseIPDBForm.daily_reset_at ?? current?.plugins?.abuseipdb?.daily_reset_at ?? null,
      last_checked_at: abuseIPDBForm.last_checked_at ?? current?.plugins?.abuseipdb?.last_checked_at ?? null,
      last_error: abuseIPDBForm.last_error ?? current?.plugins?.abuseipdb?.last_error ?? ''
    };
    const ipgeoForm = formData.plugins?.ipgeolocation ?? {};
    const ipgeolocation: NonNullable<GlobalSettings['plugins']['ipgeolocation']> = {
      enabled: ipgeoForm.enabled ?? current?.plugins?.ipgeolocation?.enabled ?? false,
      api_key: ipgeoForm.api_key ?? current?.plugins?.ipgeolocation?.api_key ?? '',
      include_security: ipgeoForm.include_security ?? current?.plugins?.ipgeolocation?.include_security ?? false,
      daily_credit_limit: ipgeoForm.daily_credit_limit ?? current?.plugins?.ipgeolocation?.daily_credit_limit ?? 300,
      cache_hours: ipgeoForm.cache_hours ?? current?.plugins?.ipgeolocation?.cache_hours ?? 168
    };
    // Sent only when the backend reported it or a page set it, so an older backend never gets
    // invented defaults. Every save repeats the current values, like the other plugins.
    const searxngForm = formData.plugins?.searxng;
    const currentSearxng = current?.plugins?.searxng;
    const searxng = searxngForm || currentSearxng
      ? { ...currentSearxng, ...searxngForm } as SearXNGPluginSettings
      : undefined;
    const plugins: GlobalSettings['plugins'] = { geolite, abuseipdb, ipgeolocation, ...(searxng ? { searxng } : {}) };

    /* ---------- final shape ---------- */
    return {
      protocols, checker, scraper, proxy_limits, plugins, blacklist_sources, blacklist_timer, website_blacklist,
      ...(current?.runtime ? { runtime: current.runtime } : {}),
    };
  }

}
