import {ComponentFixture, TestBed} from '@angular/core/testing';

import {provideRouter} from '@angular/router';
import {BehaviorSubject, of, throwError} from 'rxjs';

import {PluginGeoliteComponent} from './plugin-geolite.component';
import {SettingsService} from '../../../services/settings.service';
import {NotificationService} from '../../../services/notification-service.service';
import {GlobalSettings} from '../../../models/GlobalSettings';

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
  saveGlobalSettings = jasmine.createSpy('saveGlobalSettings').and.returnValue(of({ message: 'Saved' }));
}

describe('PluginGeoliteComponent', () => {
  let component: PluginGeoliteComponent;
  let fixture: ComponentFixture<PluginGeoliteComponent>;
  let settings: SettingsServiceStub;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PluginGeoliteComponent],
      providers: [
        { provide: SettingsService, useClass: SettingsServiceStub },
        { provide: NotificationService, useValue: { showSuccess: jasmine.createSpy('showSuccess'), showError: jasmine.createSpy('showError') } },
        provideRouter([]),
      ]
    })
    .compileComponents();

    settings = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    fixture = TestBed.createComponent(PluginGeoliteComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const element = () => fixture.nativeElement as HTMLElement;

  async function load(geolite: Partial<GlobalSettings['plugins']['geolite']>): Promise<void> {
    settings.settings$.next({
      ...defaultSettings,
      plugins: { ...defaultSettings.plugins, geolite: { ...defaultSettings.plugins.geolite, ...geolite } },
    });
    await fixture.whenStable();
  }

  async function type(selector: string, value: string): Promise<void> {
    const input = element().querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function click(selector: string): Promise<void> {
    element().querySelector<HTMLElement>(selector)!.click();
    await fixture.whenStable();
  }

  const update_timer = { days: 2, hours: 0, minutes: 0, seconds: 0 };

  it('warns that nothing is downloaded without a key, but lets the user save', async () => {
    expect(element().textContent).toContain('No database is downloaded until you add a key.');
    await click('#geolite-auto-update');
    await click('button[type="submit"]');
    expect(settings.saveGlobalSettings).toHaveBeenCalledTimes(1);
  });

  it('saves the interval as its four parts, with every other field', async () => {
    await load({ api_key: 'made-up', auto_update: true, update_timer, last_updated_at: new Date().toISOString() });
    expect(element().querySelector<HTMLInputElement>('#geolite-interval')?.value).toBe('2');
    await type('#geolite-interval', '5');
    await click('button[type="submit"]');
    expect(settings.saveGlobalSettings).toHaveBeenCalledOnceWith({ plugins: { geolite: {
      enabled: true, api_key: 'made-up', auto_update: true,
      update_timer: { days: 5, hours: 0, minutes: 0, seconds: 0 },
    } } });
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('only shows the switch and the key while off, and saves the hidden schedule unchanged', async () => {
    await load({ enabled: false, api_key: '', auto_update: true, update_timer });
    expect(element().querySelector('#geolite-auto-update')).toBeNull();
    await type('#geolite-api-key', ' made-up ');
    await click('button[type="submit"]');
    expect(settings.saveGlobalSettings).toHaveBeenCalledOnceWith({ plugins: { geolite: {
      enabled: false, api_key: 'made-up', auto_update: true, update_timer,
    } } });
  });

  it('treats a stored interval of zero as the daily update it is, and does not accept a new zero', async () => {
    const last_updated_at = new Date(Date.now() - 3_600_000).toISOString();
    await load({ api_key: 'made-up', auto_update: true, update_timer: timer(), last_updated_at });
    expect(component.databaseStatus()).not.toContain('due now');
    const interval = element().querySelector<HTMLInputElement>('#geolite-interval')!;
    expect(interval.value).toBe('1');
    expect(component.hasUnsavedChanges()).toBeFalse();

    await type('#geolite-interval', '0');
    interval.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(interval.value).toBe('1');
    await click('button[type="submit"]');
    const { update_timer: saved } = settings.saveGlobalSettings.calls.mostRecent().args[0].plugins.geolite;
    expect(saved).toEqual({ days: 0, hours: 1, minutes: 0, seconds: 0 });
  });

  it('asks for the current state when it opens', () => {
    expect(settings.refreshGlobalSettings).toHaveBeenCalledTimes(1);
  });

  it('says why saving failed', async () => {
    settings.saveGlobalSettings.and.returnValue(throwError(() => ({ error: { error: 'Database is read-only' } })));
    await load({ api_key: 'made-up' });
    await click('#geolite-auto-update');
    await click('button[type="submit"]');
    expect(TestBed.inject(NotificationService).showError).toHaveBeenCalledWith('Failed to save GeoLite settings: Database is read-only');
    expect(component.hasUnsavedChanges()).toBeTrue();
  });

  it('flags a database that is out of date and says when the next update is', async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    await load({ api_key: 'made-up', auto_update: false, last_updated_at: ago(9.5) });
    expect(element().querySelector('[role="alert"]')?.textContent).toContain('The database is 9 days old.');

    await load({ api_key: 'made-up', auto_update: true, update_timer, last_updated_at: ago(1) });
    expect(element().querySelector('[role="alert"]')).toBeNull();
    expect(component.databaseStatus()).toMatch(/^Updated .+\. Next update \d.+\.$/);
    await load({ api_key: 'made-up', auto_update: true, update_timer, last_updated_at: ago(3) });
    expect(component.databaseStatus()).toContain('Next update due now.');
  });

  it('discards edits', async () => {
    await load({ api_key: 'made-up', auto_update: true, update_timer });
    await type('#geolite-api-key', 'other');
    await type('#geolite-interval', '9');
    expect(component.hasUnsavedChanges()).toBeTrue();
    await click('app-save-bar button[type="button"]');
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(element().querySelector<HTMLInputElement>('#geolite-api-key')?.value).toBe('made-up');
    expect(element().querySelector<HTMLInputElement>('#geolite-interval')?.value).toBe('2');
  });

  it('keeps edits when other settings arrive, and discards to the newest ones', async () => {
    await load({ api_key: 'made-up', auto_update: true, update_timer });
    await type('#geolite-interval', '9');
    await load({ api_key: 'newer', auto_update: true, update_timer });
    expect(element().querySelector<HTMLInputElement>('#geolite-interval')?.value).toBe('9');
    expect(element().querySelector<HTMLInputElement>('#geolite-api-key')?.value).toBe('made-up');
    expect(component.hasUnsavedChanges()).toBeTrue();

    await click('app-save-bar button[type="button"]');
    expect(element().querySelector<HTMLInputElement>('#geolite-interval')?.value).toBe('2');
    expect(element().querySelector<HTMLInputElement>('#geolite-api-key')?.value).toBe('newer');
  });
});
