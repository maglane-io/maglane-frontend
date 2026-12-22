import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { AdminScraperComponent } from './admin-scraper.component';
import { SettingsService } from '../../services/settings.service';
import { ConfirmationService } from '../../shared/ui/confirmation.service';
import { NotificationService } from '../../services/notification-service.service';
import { GlobalSettings } from '../../models/GlobalSettings';

function makeSettings(overrides?: {
  scraper?: Partial<GlobalSettings['scraper']>;
  proxy_limits?: Partial<GlobalSettings['proxy_limits']>;
  website_blacklist?: string[];
}): GlobalSettings {
  return {
    protocols: { http: true, https: true, socks4: false, socks5: false },
    checker: {} as GlobalSettings['checker'],
    scraper: {
      dynamic_threads: true,
      threads: 250,
      max_threads: 500,
      retries: 2,
      timeout: 7500,
      respect_robots_txt: true,
      scrape_sites: ['https://example.com/proxies.txt'],
      monthly_scrapes_per_workspace: 4320,
      unlimited_monthly_scrapes: false,
      ...overrides?.scraper,
    },
    proxy_limits: {
      enabled: false,
      max_per_user: 0,
      exclude_admins: true,
      ...overrides?.proxy_limits,
    },
    plugins: {} as GlobalSettings['plugins'],
    blacklist_timer: { days: 0, hours: 6, minutes: 0, seconds: 0 },
    blacklist_sources: [],
    website_blacklist: overrides?.website_blacklist ?? [],
  };
}

class SettingsServiceStub {
  settings$ = new BehaviorSubject<GlobalSettings | undefined>(makeSettings());
  saveGlobalSettings = jasmine.createSpy('saveGlobalSettings').and.returnValue(of({ message: 'saved' }));
  requeueAllScrapeSources = jasmine.createSpy('requeueAllScrapeSources').and.returnValue(of({ message: 'requeued', source_count: 12 }));
}

class NotificationServiceStub {
  showError = jasmine.createSpy('showError');
  showSuccess = jasmine.createSpy('showSuccess');
}

describe('AdminScraperComponent', () => {
  let component: AdminScraperComponent;
  let fixture: ComponentFixture<AdminScraperComponent>;
  let settingsService: SettingsServiceStub;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminScraperComponent],
      providers: [
        { provide: SettingsService, useClass: SettingsServiceStub },
        { provide: NotificationService, useClass: NotificationServiceStub },
      ],
    }).compileComponents();

    settingsService = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    fixture = TestBed.createComponent(AdminScraperComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find(candidate => candidate.textContent?.trim() === label);

  async function type(selector: string, value: string): Promise<void> {
    const input = el().querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  it('loads the monthly scrape allowance and says what it means', () => {
    expect(component.settingsForm.get('scraper_timer')).toBeNull();
    expect(component.settingsForm.get('monthly_scrapes_per_workspace')?.value).toBe(4320);
    // 4,320 scrapes over 30 days for ten sources is one fetch every 100 minutes.
    expect(el().textContent).toMatch(/4,320 scrapes cover ten sources about every\s+1 hour 40 minutes\./);
  });

  it('never promises more than one scrape every 15 minutes', async () => {
    await type('#monthly_scrapes', '9000000');
    expect(component.monthlyScrapesInterval).toBe('15 minutes');
  });

  it('hides the monthly figure when the default has no limit', async () => {
    el().querySelector<HTMLButtonElement>('#monthly-allowance-switch')!.click();
    await fixture.whenStable();
    expect(el().querySelector('#monthly_scrapes')).toBeNull();
    expect(component.settingsForm.valid).toBeTrue();
    expect(component.hasUnsavedChanges()).toBeTrue();
    expect(component.settingsForm.get('unlimited_monthly_scrapes')?.value).toBeTrue();
  });

  it('switches concurrency input between dynamic max threads and fixed threads', async () => {
    expect(el().querySelector('#scraper_max_threads')).not.toBeNull();
    expect(el().querySelector('#scraper_retries')).not.toBeNull();
    expect(el().querySelector('#scraper_threads')).toBeNull();

    button('Fixed')!.click();
    await fixture.whenStable();
    expect(el().querySelector<HTMLInputElement>('#scraper_threads')?.value).toBe('250');
    expect(el().querySelector('#scraper_max_threads')).toBeNull();
    // Retries only feed the dynamic estimate, the timeout also ends a scrape.
    expect(el().querySelector('#scraper_retries')).toBeNull();
    expect(el().querySelector('#scraper_timeout')).not.toBeNull();
  });

  for (const [selector, value, error] of [
    ['#scraper_max_threads', '2001', 'Enter a whole number from 1 to 2000.'],
    ['#scraper_retries', '1.5', 'Enter a whole number from 0 to 100.'],
    ['#scraper_timeout', '1000.5', 'Enter a whole number from 1000 to 60000.'],
    ['#monthly_scrapes', '', 'Enter a whole number, 1 or more.'],
  ]) {
    it(`refuses "${value}" in ${selector}, which the backend would reject or change`, async () => {
      await type(selector, value);
      expect(Array.from(el().querySelectorAll('.field-error'), message => message.textContent)).toEqual([error]);
      button('Save changes')!.click();
      expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
    });
  }

  it('leaves out an unfinished number that is hidden by the time of the save', async () => {
    await type('#scraper_max_threads', '');
    button('Fixed')!.click();
    await fixture.whenStable();
    button('Save changes')!.click();
    const payload = settingsService.saveGlobalSettings.calls.mostRecent().args[0];
    expect('scraper_max_threads' in payload).toBeFalse();
    expect(payload.scraper_threads).toBe(250);
  });

  it('shows proxy cap inline controls only when enabled', async () => {
    expect(el().querySelector('#proxy_limit_max_per_user')).toBeNull();

    component.settingsForm.get('proxy_limit_enabled')?.setValue(true);
    await fixture.whenStable();
    expect(el().querySelector('#proxy_limit_max_per_user')).not.toBeNull();
  });

  it('adds and removes default sources, and discard restores everything', async () => {
    expect(el().querySelectorAll('.entry').length).toBe(1);

    await type('#scrape-site-new', '  https://proxies.example.org/list.txt?type=http  ');
    button('Add source')!.click();
    await fixture.whenStable();
    expect(component.scrapeSites.value).toEqual(['https://example.com/proxies.txt', 'https://proxies.example.org/list.txt?type=http']);

    for (const remove of [1, 0]) {
      el().querySelectorAll<HTMLButtonElement>('.remove-entry')[remove].click();
      await fixture.whenStable();
    }
    expect(el().querySelector('.entries-empty')).not.toBeNull();

    await type('#scrape-site-new', 'https://unsaved.example.com/list.txt');
    await type('#scraper_retries', '9');
    expect(component.hasUnsavedChanges()).toBeTrue();
    button('Discard')!.click();
    await fixture.whenStable();
    expect(component.scrapeSites.value).toEqual(['https://example.com/proxies.txt']);
    expect(el().querySelector<HTMLInputElement>('#scrape-site-new')?.value).toBe('');
    expect(el().querySelector<HTMLInputElement>('#scraper_retries')?.value).toBe('2');
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(button('Save changes')).toBeUndefined();
  });

  it('keeps edits when other settings arrive', async () => {
    await type('#scraper_retries', '9');
    settingsService.settings$.next(makeSettings({ website_blacklist: ['example.com'] }));
    await fixture.whenStable();
    expect(component.settingsForm.get('scraper_retries')?.value).toBe(9);
    expect(el().textContent).toContain('example.com is on the website blacklist');
  });

  it('takes the user to a source with a problem instead of saving', async () => {
    await type('#scrape-site-new', 'ftp://invalid.example/list.txt');
    button('Add source')!.click();
    await fixture.whenStable();
    expect(el().querySelector('#scrape-site-error-1')?.textContent).toBe('Not an http or https URL');

    button('Save changes')!.click();
    expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('scrape-site-1');
  });

  it('saves every field, including the hidden ones, and is pristine again', async () => {
    await type('#scraper_retries', '4');
    button('Save changes')!.click();
    await fixture.whenStable();

    expect(settingsService.saveGlobalSettings).toHaveBeenCalledOnceWith({
      scraper_dynamic_threads: true,
      scraper_threads: 250,
      scraper_max_threads: 500,
      scraper_retries: 4,
      scraper_timeout: 7500,
      scraper_respect_robots_txt: true,
      monthly_scrapes_per_workspace: 4320,
      unlimited_monthly_scrapes: false,
      scrape_sites: ['https://example.com/proxies.txt'],
      proxy_limit_enabled: false,
      proxy_limit_max_per_user: 0,
      proxy_limit_exclude_admins: true,
    });
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(button('Save changes')).toBeUndefined();
  });

  it('requeues sources only after confirmation, apart from the form', async () => {
    button('Requeue all sources')!.click();
    await fixture.whenStable();
    expect(button('Requeue all sources')!.closest('form')).toBeNull();
    expect(settingsService.requeueAllScrapeSources).not.toHaveBeenCalled();
    expect(fixture.debugElement.injector.get(ConfirmationService).request()?.destructive).toBeFalse();

    const dialog = document.querySelector('.cdk-overlay-container')!;
    expect(dialog.textContent).toContain('Every queued source in every workspace gets a new scrape time');
    const confirm = Array.from(dialog.querySelectorAll('button')).find(candidate => candidate.textContent?.includes('Requeue all sources'))!;
    confirm.click();
    await fixture.whenStable();
    expect(settingsService.requeueAllScrapeSources).toHaveBeenCalledTimes(1);
    expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
    expect(component.requeueing()).toBeFalse();
  });
});
