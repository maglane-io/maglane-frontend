import { ComponentFixture, TestBed } from '@angular/core/testing';

import {provideRouter} from '@angular/router';
import {BehaviorSubject, of} from 'rxjs';

import { AdminPluginsComponent } from './admin-plugins.component';
import {SettingsService} from '../../services/settings.service';
import {GlobalSettings, IPGeolocationStatus, SearXNGStatus} from '../../models/GlobalSettings';
import {SEARXNG_DEFAULTS} from './plugin-searxng/plugin-searxng.component';
import {HttpService} from '../../services/http.service';

const timer = () => ({ days: 0, hours: 0, minutes: 0, seconds: 0 });

const defaultSettings: GlobalSettings = {
  protocols: { http: false, https: true, socks4: false, socks5: false },
  checker: {
    dynamic_threads: true,
    threads: 250,
    max_threads: 250,
    save_responses: true,
    retries: 2,
    timeout: 7500,
    monthly_checks_per_workspace: 1500000,
    unlimited_monthly_checks: false,
    judges_threads: 1,
    judges_timeout: 1000,
    judges: [],
    judge_timer: timer(),
    use_https_for_socks: true,
    ip_lookup: '',
    standard_header: [],
    proxy_header: []
  },
  scraper: {
    dynamic_threads: true,
    threads: 1,
    max_threads: 1,
    retries: 1,
    timeout: 1000,
    respect_robots_txt: true,
    monthly_scrapes_per_workspace: 3000,
    unlimited_monthly_scrapes: false,
    scrape_sites: []
  },
  proxy_limits: {
    enabled: false,
    max_per_user: 0,
    exclude_admins: true
  },
  plugins: {
    geolite: {
      enabled: true,
      api_key: '',
      auto_update: false,
      update_timer: timer(),
      last_updated_at: null
    },
    abuseipdb: {
      enabled: false,
      api_key: '',
      max_age_in_days: 30,
      daily_limit: 0,
      daily_remaining: 0,
      daily_reset_at: null,
      last_checked_at: null,
      last_error: ''
    }
  },
  blacklist_timer: timer(),
  blacklist_sources: [],
  website_blacklist: []
};

class SettingsServiceStub {
  settings$ = new BehaviorSubject<GlobalSettings | undefined>(defaultSettings);
  refreshGlobalSettings = jasmine.createSpy('refreshGlobalSettings').and.returnValue(of(undefined));
}

class HttpServiceStub {
  getIPGeolocationStatus = jasmine.createSpy('getIPGeolocationStatus').and.returnValue(
    of<IPGeolocationStatus>({ used_credits: 120, daily_credit_limit: 300, reset_at: '2026-11-25T00:00:00Z', last_error: '' })
  );
  getSearXNGStatus = jasmine.createSpy('getSearXNGStatus').and.returnValue(of<SearXNGStatus>({
    enabled: true, active: true, base_url: 'http://searxng:8080', target_workspace_id: 7,
    interval_minutes: 360, max_active_sources: 100, active_discovered_sources: 12,
    pruned_discovered_sources: 3, in_cooldown_sources: 1, last_status: 'success', last_error: '',
    last_run_at: null, next_run_at: null, last_queries_run: 3, last_candidates_found: 9,
    last_sources_added: 4, last_sources_pruned: 1, total_sources_added: 15, total_sources_pruned: 3
  }));
}

const withPlugins = (plugins: Partial<GlobalSettings['plugins']>): GlobalSettings =>
  ({ ...defaultSettings, plugins: { ...defaultSettings.plugins, ...plugins } });

describe('AdminPluginsComponent', () => {
  let component: AdminPluginsComponent;
  let fixture: ComponentFixture<AdminPluginsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminPluginsComponent],
      providers: [
        { provide: SettingsService, useClass: SettingsServiceStub },
        { provide: HttpService, useClass: HttpServiceStub },
        provideRouter([]),
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdminPluginsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const state = (id: string) => component.rows().find(row => row.id === id)!.state;

  it('links each whole row to the plugin and says what it does and whether it is on', async () => {
    await fixture.whenStable();
    const rows = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('a.plugin'));
    expect(rows.map(row => row.getAttribute('href')))
      .toEqual(['/plugins/geolite', '/plugins/abuseipdb', '/plugins/ipgeolocation', '/plugins/searxng']);
    expect(rows[0].textContent).toContain('GeoLite');
    expect(rows[0].textContent).toContain('Needs license key');
    expect(rows[1].textContent).toContain('Adds abuse reports to the reputation of proxies.');
    expect(rows[1].textContent).toContain('Off');
  });

  it('fetches the current quotas when it opens', () => {
    expect(TestBed.inject(SettingsService).refreshGlobalSettings).toHaveBeenCalledTimes(1);
  });

  it('says nothing about the state before the settings have loaded', () => {
    component.settings.set(undefined);
    expect(component.rows().map(row => row.state)).toEqual([null, null, null, null]);
  });

  it('flags plugins that are on without what they need', () => {
    component.settings.set(withPlugins({
      abuseipdb: { ...defaultSettings.plugins.abuseipdb, enabled: true, api_key: ' ' },
      ipgeolocation: { enabled: true, api_key: '', include_security: false, daily_credit_limit: 300, cache_hours: 168 },
      searxng: { ...SEARXNG_DEFAULTS, enabled: true, base_url: 'http://searxng:8080' },
    }));
    expect(state('geolite')).toEqual({ tone: 'warn', label: 'Needs license key' });
    expect(state('abuseipdb')).toEqual({ tone: 'warn', label: 'Needs API key' });
    expect(state('ipgeolocation')).toEqual({ tone: 'warn', label: 'Needs API key' });
    expect(state('searxng')).toEqual({ tone: 'warn', label: 'Needs setup' });
  });

  it('shows how old the GeoLite database is once configured', () => {
    const lastUpdated = new Date(Date.now() - 2 * 86_400_000 - 3_600_000).toISOString();
    const geolite = { ...defaultSettings.plugins.geolite, api_key: 'license-key' };
    component.settings.set(withPlugins({ geolite: { ...geolite, last_updated_at: lastUpdated } }));
    expect(state('geolite')).toEqual({ tone: 'good', label: 'On', detail: 'Database updated 2 d ago' });

    component.settings.set(withPlugins({ geolite }));
    expect(state('geolite')?.detail).toBe('Waiting for the first download');
  });

  it('shows the AbuseIPDB quota left today and flags an exhausted quota and a failed check', () => {
    const abuseipdb = { ...defaultSettings.plugins.abuseipdb, enabled: true, api_key: 'key', daily_limit: 1000, daily_remaining: 412 };
    component.settings.set(withPlugins({ abuseipdb }));
    expect(state('abuseipdb')).toEqual({ tone: 'good', label: 'On', detail: '412 of 1,000 checks left today' });

    component.settings.set(withPlugins({ abuseipdb: { ...abuseipdb, daily_remaining: 0 } }));
    expect(state('abuseipdb')).toEqual({ tone: 'warn', label: 'Daily limit reached' });

    component.settings.set(withPlugins({ abuseipdb: { ...abuseipdb, last_error: 'HTTP 401' } }));
    expect(state('abuseipdb')).toEqual({ tone: 'bad', label: 'Last check failed' });
  });

  it('reads IPGeolocation.io credits from its status endpoint', () => {
    component.settings.set(withPlugins({ ipgeolocation: {
      enabled: true, api_key: 'key', include_security: false, daily_credit_limit: 300, cache_hours: 168
    } }));
    expect(state('ipgeolocation')).toEqual({ tone: 'good', label: 'On', detail: '180 of 300 credits left today' });

    const status = component.ipgeolocationStatus()!;
    component.ipgeolocationStatus.set({ ...status, used_credits: 300 });
    expect(state('ipgeolocation')).toEqual({ tone: 'warn', label: 'Daily credits used up' });
    component.ipgeolocationStatus.set({ ...status, last_error: 'timeout' });
    expect(state('ipgeolocation')).toEqual({ tone: 'bad', label: 'Last lookup failed' });
  });

  it('shows how SearXNG runs are going', () => {
    component.settings.set(withPlugins({ searxng: {
      ...SEARXNG_DEFAULTS, enabled: true, base_url: 'http://searxng:8080', target_workspace_id: 7
    } }));
    expect(state('searxng')).toEqual({ tone: 'good', label: 'On', detail: 'Waiting for the first run' });

    const current = component.searxngStatus()!;
    const after = (last_status: string) => {
      component.searxngStatus.set({ ...current, last_status, last_error: 'searxng: upstream returned HTTP 502' });
      return state('searxng');
    };
    expect(after('error')).toEqual({ tone: 'bad', label: 'Last run failed' });
    expect(after('partial')).toEqual({ tone: 'warn', label: 'Some searches failed' });
    expect(after('capped')).toEqual({ tone: 'good', label: 'On', detail: 'Source limit reached' });
  });
});
