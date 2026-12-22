import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {BehaviorSubject, of, throwError} from 'rxjs';
import {GlobalSettings} from '../../../models/GlobalSettings';
import {NotificationService} from '../../../services/notification-service.service';
import {SettingsService} from '../../../services/settings.service';
import {PluginAbuseIPDBComponent} from './plugin-abuseipdb.component';

const off = {
  enabled: false, api_key: '', max_age_in_days: 90, daily_limit: 0, daily_remaining: 0,
  daily_reset_at: null, last_checked_at: null, last_error: ''
};
const on = {...off, enabled: true, api_key: 'made-up'};

describe('PluginAbuseIPDBComponent', () => {
  let fixture: ComponentFixture<PluginAbuseIPDBComponent>;
  let component: PluginAbuseIPDBComponent;
  let settings$: BehaviorSubject<GlobalSettings | undefined>;
  let save: jasmine.Spy;

  const element = () => fixture.nativeElement as HTMLElement;

  async function load(abuseipdb: object): Promise<void> {
    settings$.next({plugins: {abuseipdb}} as GlobalSettings);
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

  beforeEach(async () => {
    settings$ = new BehaviorSubject<GlobalSettings | undefined>(undefined);
    save = jasmine.createSpy('saveGlobalSettings').and.returnValue(of({message: 'Saved'}));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: SettingsService, useValue: {settings$, saveGlobalSettings: save, refreshGlobalSettings: () => of(undefined)}},
        {provide: NotificationService, useValue: {showSuccess: jasmine.createSpy(), showError: jasmine.createSpy()}}
      ]
    });
    fixture = TestBed.createComponent(PluginAbuseIPDBComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('cannot be edited before the settings have loaded', async () => {
    expect(element().querySelector('fieldset')?.disabled).toBeTrue();
    component.form.markAsDirty();
    component.onSubmit();
    expect(save).not.toHaveBeenCalled();
  });

  it('only shows the switch and the key while off, and still saves the hidden report age', async () => {
    await load(off);
    expect(element().querySelector('details')).toBeNull();
    await type('#abuseipdb-api-key', ' made-up ');
    await click('button[type="submit"]');
    expect(save).toHaveBeenCalledOnceWith({plugins: {abuseipdb: {enabled: false, api_key: 'made-up', max_age_in_days: 90}}});
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('warns about a missing key without blocking Save', async () => {
    await load(off);
    await click('#abuseipdb-enabled');
    expect(element().textContent).toContain('No IP is checked until you add a key.');
    await click('button[type="submit"]');
    expect(save).toHaveBeenCalledOnceWith({plugins: {abuseipdb: {enabled: true, api_key: '', max_age_in_days: 90}}});
  });

  it('shows the checks left today and the last error', async () => {
    await load({...on, daily_limit: 1000, daily_remaining: 412, last_checked_at: '2026-12-21T10:00:00Z', last_error: 'HTTP 429'});
    expect(element().querySelector('app-plugin-usage')?.textContent).toContain('412 of 1,000');
    expect(element().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('41');
    expect(element().querySelector('[role="alert"]')?.textContent).toContain('HTTP 429');

    await load(on);
    expect(element().querySelector('app-plugin-usage')).toBeNull();
    expect(element().textContent).toContain('Known after the first check.');
  });

  it('opens the collapsed section when Save finds a problem inside', async () => {
    await load(on);
    const details = element().querySelector('details')!;
    expect(details.querySelector('summary')?.textContent).toContain('last 90 days');
    await type('#abuseipdb-max-age', '0');
    expect(details.open).toBeFalse();
    expect(details.querySelector('summary')?.textContent).toContain('A value needs fixing');

    await click('button[type="submit"]');
    expect(save).not.toHaveBeenCalled();
    expect(details.open).toBeTrue();
    expect(document.activeElement?.id).toBe('abuseipdb-max-age');
  });

  it('says why saving failed', async () => {
    save.and.returnValue(throwError(() => ({error: {error: 'Database is read-only'}})));
    await load(off);
    await type('#abuseipdb-api-key', 'made-up');
    await click('button[type="submit"]');
    expect(TestBed.inject(NotificationService).showError).toHaveBeenCalledWith('Failed to save AbuseIPDB settings: Database is read-only');
    expect(component.hasUnsavedChanges()).toBeTrue();
  });

  it('discards edits and keeps them when other settings arrive', async () => {
    await load(on);
    await type('#abuseipdb-max-age', '7');
    await load({...on, daily_limit: 1000, daily_remaining: 5});
    expect(component.form.value.max_age_in_days).toBe(7);
    expect(component.hasUnsavedChanges()).toBeTrue();

    await click('app-save-bar button[type="button"]');
    expect(component.form.value.max_age_in_days).toBe(90);
    expect(component.hasUnsavedChanges()).toBeFalse();
  });
});
