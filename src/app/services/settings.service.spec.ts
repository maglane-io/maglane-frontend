import {of, Subject, throwError} from 'rxjs';
import {SettingsService} from './settings.service';
import {HttpService} from './http.service';
import {UserService} from './authorization/user.service';
import {NotificationService} from './notification-service.service';
import {GlobalSettings} from '../models/GlobalSettings';
import {UserSettings} from '../models/UserSettings';

/** An instance that keeps what is saved, like the real API. */
function instanceSettings(): jasmine.SpyObj<HttpService> {
  let stored: GlobalSettings | undefined;
  const http = jasmine.createSpyObj<HttpService>('HttpService', ['getGlobalSettings', 'saveGlobalSettings']);
  http.getGlobalSettings.and.callFake(() => of(stored!));
  http.saveGlobalSettings.and.callFake(settings => {
    stored = settings;
    return of({message: 'Saved'});
  });
  return http;
}

describe('SettingsService IPGeolocation.io policy', () => {
  let service: SettingsService;
  let http: jasmine.SpyObj<HttpService>;
  const plugin = {enabled: true, api_key: 'saved-key', include_security: true, daily_credit_limit: 30, cache_hours: 24};
  beforeEach(() => {
    spyOn(UserService, 'isLoggedIn').and.returnValue(false);
    spyOn(UserService, 'isAdmin').and.returnValue(false);
    http = instanceSettings();
    service = new SettingsService(http, {role$: of(null)} as unknown as UserService, {} as NotificationService);
    service.saveGlobalSettings({plugins: {ipgeolocation: plugin}}).subscribe();
  });
  it('preserves plugin credentials and budget when saving other global settings', () => {
    service.saveGlobalSettings({plugins: {geolite: {enabled: true}}}).subscribe();
    expect(http.saveGlobalSettings.calls.mostRecent().args[0].plugins.ipgeolocation).toEqual(plugin);
  });
  it('does not advertise a new configuration when persistence fails', () => {
    http.saveGlobalSettings.and.returnValue(throwError(() => new Error('offline')));
    service.saveGlobalSettings({plugins: {ipgeolocation: {enabled: false}}}).subscribe({error: () => {}});
    expect(service.getGlobalSettings()?.plugins.ipgeolocation).toEqual(plugin);
  });
});

describe('SettingsService failure action', () => {
  let service: SettingsService;
  let http: jasmine.SpyObj<HttpService>;

  beforeEach(() => {
    const settings: UserSettings = {
      http_protocol: false,
      https_protocol: true,
      socks4_protocol: false,
      socks5_protocol: false,
      timeout: 7500,
      retries: 2,
      UseHttpsForSocks: true,
      transport_protocol: 'tcp',
      auto_remove_failing_proxies: true,
      auto_remove_failure_threshold: 3,
      failure_action: 'delete',
      judges: [],
      scraping_sources: [],
    };
    spyOn(UserService, 'isLoggedIn').and.returnValue(true);
    spyOn(UserService, 'isAdmin').and.returnValue(false);
    http = jasmine.createSpyObj<HttpService>('HttpService', ['getUserSettings', 'saveUserSettings']);
    http.getUserSettings.and.returnValue(of(settings));
    http.saveUserSettings.and.returnValue(of({message: 'saved'}));
    service = new SettingsService(http, {role$: of('user')} as UserService, {} as NotificationService);
  });

  it('maps the checker form action to the API field', () => {
    service.saveUserSettings({FailureAction: 'pause'}).subscribe();

    expect(http.saveUserSettings).toHaveBeenCalledWith(jasmine.objectContaining({failure_action: 'pause'}));
  });

  for (const preference of ['proxy list', 'source proxies', 'source list']) {
    it(`preserves Delete when saving ${preference} columns`, () => {
      if (preference === 'proxy list') {
        service.saveProxyListColumns(['ip_port', 'country']).subscribe();
      } else if (preference === 'source proxies') {
        service.saveScrapeSourceProxyColumns(['ip_port', 'country']).subscribe();
      } else {
        service.saveScrapeSourceListColumns(['url', 'proxy_count']).subscribe();
      }

      expect(http.saveUserSettings.calls.mostRecent().args[0].failure_action).toBeUndefined();
      expect(service.getUserSettings()?.failure_action).toBe('delete');
    });
  }
  it('keeps the last saved settings when saving fails', () => {
    const saved = service.getUserSettings();
    const response = new Subject<any>();
    http.saveUserSettings.and.returnValue(response);
    service.saveUserSettings({Retries: 0}).subscribe({error: () => {}});
    expect(service.getUserSettings()).toBe(saved);
    response.error(new Error('offline'));
    expect(service.getUserSettings()).toBe(saved);
  });

  it('omits cached checker profiles when saving unrelated preferences', () => {
    const current = service.getUserSettings()!;
    current.checker_settings = {
      defaults: {protocols: ['http', 'https', 'socks4', 'socks5'], transport: 'tcp', timeout: 2000, retries: 0},
      rules: [{tag_id: 9, mode: 'remove', protocols: ['http']}],
    };
    service.saveProxyListColumns(['ip_port']).subscribe();
    expect(http.saveUserSettings.calls.mostRecent().args[0]).toEqual({proxy_list_columns: ['ip_port', 'tags']});
    expect(service.getUserSettings()?.checker_settings).toEqual(current.checker_settings);
  });

  it('sends only judges when saving judges with a stale deleted-tag profile', () => {
    service.getUserSettings()!.checker_settings = {
      defaults: {protocols: ['http'], transport: 'tcp', timeout: 1000, retries: 0},
      rules: [{tag_id: 9, mode: 'remove', protocols: ['http']}],
    };
    service.saveUserSettings({judges: []}).subscribe();
    expect(http.saveUserSettings.calls.mostRecent().args[0]).toEqual({judges: []});
  });

  it('sends checker profiles when explicitly saving them', () => {
    const profiles: UserSettings['checker_settings'] = {defaults: {protocols: ['http'], transport: 'tcp', timeout: 1000, retries: 0}, rules: []};
    service.saveUserSettings({checker_settings: profiles}).subscribe();
    expect(http.saveUserSettings.calls.mostRecent().args[0]).toEqual({checker_settings: profiles});
  });
});

describe('SettingsService SearXNG policy', () => {
  let service: SettingsService;
  let http: jasmine.SpyObj<HttpService>;
  beforeEach(() => {
    spyOn(UserService, 'isLoggedIn').and.returnValue(false);
    spyOn(UserService, 'isAdmin').and.returnValue(false);
    http = instanceSettings();
    service = new SettingsService(http, {role$: of(null)} as unknown as UserService, {} as NotificationService);
  });

  it('omits SearXNG when neither the backend nor a page has set it', () => {
    service.saveGlobalSettings({plugins: {geolite: {enabled: true}}}).subscribe();
    expect('searxng' in http.saveGlobalSettings.calls.mostRecent().args[0].plugins).toBeFalse();
  });

  it('keeps the saved SearXNG settings when saving other global settings', () => {
    const searxng = {enabled: true, base_url: 'http://searxng:8080', target_workspace_id: 7, queries: ['proxy list'], auto_tag_ids: [3]};
    service.saveGlobalSettings({plugins: {searxng}}).subscribe();
    service.saveGlobalSettings({plugins: {geolite: {enabled: true}}}).subscribe();
    expect(http.saveGlobalSettings.calls.mostRecent().args[0].plugins.searxng).toEqual(jasmine.objectContaining(searxng));
  });
});

describe('SettingsService values without a page', () => {
  it('builds on the latest settings, because the backend changes some of them itself', () => {
    spyOn(UserService, 'isLoggedIn').and.returnValue(false);
    spyOn(UserService, 'isAdmin').and.returnValue(false);
    const http = instanceSettings();
    const service = new SettingsService(http, {role$: of(null)} as unknown as UserService, {} as NotificationService);
    service.saveGlobalSettings({plugins: {abuseipdb: {enabled: true, daily_remaining: 900}}}).subscribe();
    const latest = http.saveGlobalSettings.calls.mostRecent().args[0];
    http.getGlobalSettings.and.returnValue(of({...latest, plugins: {...latest.plugins, abuseipdb: {...latest.plugins.abuseipdb, daily_remaining: 12}}}));

    service.saveGlobalSettings({retries: 1}).subscribe();
    const saved = http.saveGlobalSettings.calls.mostRecent().args[0];
    expect(saved.checker.retries).toBe(1);
    expect(saved.plugins.abuseipdb).toEqual(jasmine.objectContaining({enabled: true, daily_remaining: 12}));
  });

  it('saves nothing when the latest settings cannot be read', () => {
    spyOn(UserService, 'isLoggedIn').and.returnValue(false);
    spyOn(UserService, 'isAdmin').and.returnValue(false);
    const http = instanceSettings();
    http.getGlobalSettings.and.returnValue(throwError(() => new Error('offline')));
    const service = new SettingsService(http, {role$: of(null)} as unknown as UserService, {} as NotificationService);
    const failed = jasmine.createSpy('failed');
    service.saveGlobalSettings({retries: 1}).subscribe({error: failed});
    expect(failed).toHaveBeenCalled();
    expect(http.saveGlobalSettings).not.toHaveBeenCalled();
  });

  it('sends the runtime settings back when saving other global settings', () => {
    const runtime = {proxy_geo_refresh_timer: {days: 0, hours: 6, minutes: 0, seconds: 0}};
    spyOn(UserService, 'isLoggedIn').and.returnValue(true);
    spyOn(UserService, 'isAdmin').and.returnValue(true);
    const http = jasmine.createSpyObj<HttpService>('HttpService', ['getGlobalSettings', 'getUserSettings', 'saveGlobalSettings']);
    http.getGlobalSettings.and.returnValue(of({runtime} as GlobalSettings));
    http.getUserSettings.and.returnValue(of({} as UserSettings));
    http.saveGlobalSettings.and.returnValue(of({message: 'Saved'}));
    const service = new SettingsService(http, {role$: of('admin')} as unknown as UserService, {} as NotificationService);

    // Twice, because a save also becomes the base of the next one.
    service.saveGlobalSettings({retries: 1}).subscribe();
    service.saveGlobalSettings({retries: 2}).subscribe();
    expect(http.saveGlobalSettings.calls.mostRecent().args[0].runtime).toEqual(runtime);
  });

  it('fetches user and global settings only once during startup', () => {
    spyOn(UserService, 'isLoggedIn').and.returnValue(true);
    spyOn(UserService, 'isAdmin').and.returnValue(true);
    const http = jasmine.createSpyObj<HttpService>('HttpService', ['getGlobalSettings', 'getUserSettings']);
    http.getGlobalSettings.and.returnValue(of({} as GlobalSettings));
    http.getUserSettings.and.returnValue(of({} as UserSettings));

    new SettingsService(http, {role$: of('admin')} as unknown as UserService, {} as NotificationService);

    expect(http.getUserSettings).toHaveBeenCalledTimes(1);
    expect(http.getGlobalSettings).toHaveBeenCalledTimes(1);
  });
});
