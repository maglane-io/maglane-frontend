import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {BehaviorSubject, of, throwError} from 'rxjs';
import {PluginIPGeolocationComponent} from './plugin-ipgeolocation.component';
import {SettingsService} from '../../../services/settings.service';
import {HttpService} from '../../../services/http.service';
import {NotificationService} from '../../../services/notification-service.service';
import {GlobalSettings} from '../../../models/GlobalSettings';

describe('PluginIPGeolocationComponent', () => {
  let fixture: ComponentFixture<PluginIPGeolocationComponent>;
  let component: PluginIPGeolocationComponent;
  let settings$: BehaviorSubject<GlobalSettings | undefined>;
  let save: jasmine.Spy;
  let status: jasmine.Spy;

  beforeEach(async () => {
    settings$ = new BehaviorSubject<GlobalSettings | undefined>({plugins: {}} as GlobalSettings);
    save = jasmine.createSpy('saveGlobalSettings').and.returnValue(of({message: 'Saved'}));
    status = jasmine.createSpy('getIPGeolocationStatus').and.returnValue(of({used_credits: 0, daily_credit_limit: 300, reset_at: '2026-10-30T00:00:00Z', last_error: ''}));
    await TestBed.configureTestingModule({
      imports: [PluginIPGeolocationComponent],
      providers: [provideRouter([]),
        {provide: SettingsService, useValue: {settings$, saveGlobalSettings: save}},
        {provide: HttpService, useValue: {getIPGeolocationStatus: status}},
        {provide: NotificationService, useValue: {showSuccess: jasmine.createSpy(), showError: jasmine.createSpy()}}
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(PluginIPGeolocationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  it('defaults to disabled and fetches local status once', () => {
    expect(component.form.controls.enabled.value).toBeFalse();
    expect(status).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Network classification needs a paid plan');
  });

  it('requires a key and sufficient whole-number credit limits', () => {
    component.form.patchValue({enabled: true, api_key: ''});
    expect(component.invalid()).toBeTrue();
    component.form.patchValue({api_key: 'key', include_security: true, daily_credit_limit: 2});
    component.onSubmit();
    expect(save).not.toHaveBeenCalled();
    component.form.patchValue({daily_credit_limit: 3.5});
    expect(component.invalid()).toBeTrue();
    component.form.patchValue({daily_credit_limit: 3});
    expect(component.invalid()).toBeFalse();
  });

  it('cannot save before the current global settings have loaded', () => {
    settings$.next(undefined);
    component.form.patchValue({api_key: 'key'}); component.form.markAsDirty(); component.onSubmit();
    expect(save).not.toHaveBeenCalled();
  });

  it('saves plugin policy with trimmed credentials', () => {
    component.form.patchValue({enabled: true, api_key: ' key ', include_security: true, cache_hours: 24, daily_credit_limit: 30});
    component.form.markAsDirty(); component.onSubmit();
    expect(save).toHaveBeenCalledWith({plugins: {ipgeolocation: {enabled: true, api_key: 'key', include_security: true, cache_hours: 24, daily_credit_limit: 30}}});
    expect(component.form.pristine).toBeTrue();
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('preserves unsaved fields when another settings snapshot arrives', () => {
    component.form.patchValue({api_key: 'draft-key'}); component.form.markAsDirty();
    settings$.next({plugins: {ipgeolocation: {api_key: 'saved-key'}}} as GlobalSettings);
    component.refreshStatus();
    expect(component.form.controls.api_key.value).toBe('draft-key');
    expect(component.form.dirty).toBeTrue();
  });

  it('keeps dirty fields after a failed save and reports status failures', () => {
    save.and.returnValue(throwError(() => ({status: 500})));
    component.form.controls.api_key.setValue('key'); component.form.markAsDirty(); component.onSubmit();
    expect(component.form.dirty).toBeTrue(); expect(component.saving()).toBeFalse();
    status.and.returnValue(throwError(() => ({status: 503}))); component.refreshStatus();
    expect(component.statusError()).toContain('Status is unavailable');
  });

  describe('page', () => {
    const element = () => fixture.nativeElement as HTMLElement;
    const load = async (ipgeolocation: object) => {
      settings$.next({plugins: {ipgeolocation}} as GlobalSettings);
      await fixture.whenStable();
    };
    const type = async (selector: string, value: string) => {
      const input = element().querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const click = async (selector: string) => {
      element().querySelector<HTMLElement>(selector)!.click();
      await fixture.whenStable();
    };

    it('hides the options while off but still saves them', async () => {
      await load({enabled: false, api_key: '', include_security: true, daily_credit_limit: 50, cache_hours: 24});
      expect(element().querySelector('#ipgeo-budget')).toBeNull();
      await type('#ipgeo-key', 'made-up');
      await click('button[type="submit"]');
      expect(save).toHaveBeenCalledOnceWith({plugins: {ipgeolocation: {
        enabled: false, api_key: 'made-up', include_security: true, daily_credit_limit: 50, cache_hours: 24
      }}});
    });

    it('takes the user to the missing key, then to a problem in the collapsed section', async () => {
      await click('#ipgeo-enabled');
      await click('button[type="submit"]');
      expect(document.activeElement?.id).toBe('ipgeo-key');
      expect(element().textContent).toContain('Needed to turn the plugin on.');

      await type('#ipgeo-key', 'made-up');
      await type('#ipgeo-cache', '0');
      await click('button[type="submit"]');
      expect(element().querySelector('details')?.open).toBeTrue();
      expect(document.activeElement?.id).toBe('ipgeo-cache');
      expect(save).not.toHaveBeenCalled();
    });

    it('points to the budget when security signals need more', async () => {
      await load({enabled: true, api_key: 'made-up', include_security: true});
      await type('#ipgeo-budget', '2');
      await click('button[type="submit"]');
      expect(document.activeElement?.id).toBe('ipgeo-budget');
      expect(element().textContent).toContain('Security signals need at least 3 credits.');
    });

    it('discards edits', async () => {
      await load({enabled: true, api_key: 'made-up'});
      await type('#ipgeo-budget', '2');
      expect(component.hasUnsavedChanges()).toBeTrue();
      await click('app-save-bar button[type="button"]');
      expect(component.hasUnsavedChanges()).toBeFalse();
      expect(element().querySelector<HTMLInputElement>('#ipgeo-budget')?.value).toBe('300');
    });
  });
});
