import {ComponentFixture, TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {BehaviorSubject, of, Subject} from 'rxjs';
import {SettingsService} from '../../services/settings.service';
import {NotificationService} from '../../services/notification-service.service';
import {ConfirmationService} from '../../shared/ui/confirmation.service';
import {SelectComponent} from '../../shared/ui/select.component';
import {AdminCheckerComponent} from './admin-checker.component';

const CHECKER = {
  dynamic_threads: true,
  threads: 250,
  max_threads: 500,
  save_responses: true,
  retries: 2,
  timeout: 7500,
  monthly_checks_per_workspace: 720000,
  unlimited_monthly_checks: false,
  judge_timer: {days: 0, hours: 0, minutes: 30, seconds: 0},
  ip_lookup: 'https://ident.me',
  judges_threads: 3,
  judges_timeout: 5000,
  use_https_for_socks: true,
  judges: [
    {url: 'https://pool.proxyspace.pro/judge.php', regex: 'default'},
    {url: 'http://azenv.net', regex: '"origin":\\s*"[\\d.]+"'},
  ],
  standard_header: ['USER-AGENT', 'HOST'],
  proxy_header: ['HTTP_X_FORWARDED_FOR'],
};

class SettingsServiceStub {
  settings$ = new BehaviorSubject<any>({
    checker: CHECKER,
    protocols: {http: false, https: true, socks4: false, socks5: false},
    blacklist_sources: ['https://example.com/blacklist.txt'],
  });
  saveGlobalSettings = jasmine.createSpy('saveGlobalSettings').and.returnValue(of({message: 'saved'}));
  requeueAllProxies = jasmine.createSpy('requeueAllProxies').and.returnValue(of({message: 'requeued', proxy_count: 4}));
}

describe('AdminCheckerComponent', () => {
  let component: AdminCheckerComponent;
  let fixture: ComponentFixture<AdminCheckerComponent>;
  let element: HTMLElement;
  let settingsService: SettingsServiceStub;
  let notification: jasmine.SpyObj<NotificationService>;

  const saveButton = () => element.querySelector<HTMLButtonElement>('button[type="submit"]');
  const payload = () => settingsService.saveGlobalSettings.calls.mostRecent().args[0];

  async function click(target: HTMLElement | null): Promise<void> {
    target!.click();
    await fixture.whenStable();
  }

  async function type(selector: string, value: string): Promise<void> {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['showError', 'showSuccess']);
    await TestBed.configureTestingModule({
      imports: [AdminCheckerComponent],
      providers: [
        {provide: SettingsService, useClass: SettingsServiceStub},
        {provide: NotificationService, useValue: notification},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminCheckerComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement;
    settingsService = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    await fixture.whenStable();
  });

  it('groups the settings by purpose, with rarely changed host options closed', () => {
    expect(Array.from(element.querySelectorAll('h2'), heading => heading.textContent))
      .toEqual(['Performance', 'Monthly allowance', 'New accounts', 'Judges', 'Host options', 'Maintenance']);
    expect(element.querySelector('details')!.open).toBeFalse();
    expect(element.querySelector('summary p')!.textContent).toBe('Responses saved · Public IP from ident.me');
    expect(element.querySelectorAll('.protocol-choice').length).toBe(4);
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(saveButton()).toBeNull();
  });

  it('shows nothing to edit before the settings arrive', async () => {
    fixture.destroy();
    const loaded = settingsService.settings$.value;
    settingsService.settings$.next(undefined);
    fixture = TestBed.createComponent(AdminCheckerComponent);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('form')).toBeNull();

    settingsService.settings$.next(loaded);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('#timeout').value).toBe('7500');
  });

  it('shows the monthly check allowance in a readable form', async () => {
    expect(component.settingsForm.get('checker_timer')).toBeNull();
    const hint = () => element.querySelector('#monthly-checks-hint')!.textContent;
    expect(hint()).toContain('720,000 checks');
    // 720,000 checks over a 30-day month for 1,000 proxies is one per hour.
    expect(hint()).toContain('every 1 hour');

    await type('#monthly-checks', '1500000');
    expect(hint()).toContain('1,500,000 checks');
    await click(saveButton());
    expect(payload().monthly_checks_per_workspace).toBe(1500000);
  });

  it('hides the monthly figure when the default has no limit', async () => {
    component.setLimitedMonthlyChecks(false);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(element.querySelector('#monthly-checks')).toBeNull();
    expect(element.textContent).toContain('fixed interval they choose');
    await click(saveButton());
    expect(payload().unlimited_monthly_checks).toBeTrue();
    expect(payload().monthly_checks_per_workspace).toBe(720000);
  });

  it('asks for the numbers behind the estimate only while the number of checks is dynamic', async () => {
    const shown = () => Array.from(element.querySelectorAll('[aria-labelledby="performance-heading"] input'), input => [input.id, (input as HTMLInputElement).value]);
    expect(shown()).toEqual([['max_threads', '500'], ['timeout', '7500'], ['retries', '2']]);

    await click(element.querySelector('.mode-switch button:last-child'));

    expect(shown()).toEqual([['threads', '250']]);
    expect(component.settingsForm.dirty).toBeTrue();
  });

  for (const [selector, value, error] of [
    ['#max_threads', '2001', 'Enter a whole number from 1 to 2000.'],
    ['#max_threads', '1.5', 'Enter a whole number from 1 to 2000.'],
    ['#timeout', '', 'Enter a whole number, 1 or more.'],
    ['#retries', '0.5', 'Enter a whole number, 0 or more.'],
    ['#monthly-checks', '1.5', 'Enter a whole number, 1 or more.'],
  ]) {
    it(`refuses "${value}" in ${selector}, which the backend would reject or change`, async () => {
      await type(selector, value);
      expect(Array.from(element.querySelectorAll('.field-error'), message => message.textContent)).toEqual([error]);
      await click(saveButton());
      expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
    });
  }

  it('leaves out an unfinished number that is hidden by the time of the save', async () => {
    await type('#timeout', '1.5');
    await click(element.querySelector('.mode-switch button:last-child'));
    await click(saveButton());
    expect('timeout' in payload()).toBeFalse();
    expect(payload().retries).toBe(2);
    expect(payload().threads).toBe(250);
  });

  it('brings back the stored number once a save has left out an unfinished one', async () => {
    settingsService.saveGlobalSettings.and.callFake(() => {
      settingsService.settings$.next({...settingsService.settings$.value, checker: {...CHECKER, dynamic_threads: false}});
      return of({message: 'saved'});
    });
    await type('#timeout', '1.5');
    await click(element.querySelector('.mode-switch button:last-child'));
    await click(saveButton());
    expect(component.hasUnsavedChanges()).toBeFalse();

    await click(element.querySelector('.mode-switch button:first-child'));
    expect(element.querySelector<HTMLInputElement>('#timeout')!.value).toBe('7500');
    expect(element.querySelector('.field-error')).toBeNull();
  });

  it('calls a new judge wrong only once a save was tried', async () => {
    const errors = () => element.querySelectorAll('.field-error, .save-bar__message.is-invalid').length;
    await click(element.querySelector('.judge-add'));
    expect(errors()).toBe(0);
    await click(saveButton());
    expect(errors()).toBe(2);
    expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
  });

  it('sends every field of the page, and leaves the settings of other pages to the service', async () => {
    await click(element.querySelector('.protocol-choice'));
    await click(saveButton());

    const {ip_lookup, judges_threads, judges_timeout, standard_header, proxy_header, ...checker} = CHECKER;
    expect(payload()).toEqual({
      ...checker,
      iplookup: ip_lookup,
      protocols: {http: true, https: true, socks4: false, socks5: false},
    });
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(saveButton()).toBeNull();
  });

  it('stores the judge refresh interval as days, hours, minutes and seconds', async () => {
    await type('#judge-refresh', '90');
    await click(saveButton());
    expect(payload().judge_timer).toEqual({days: 0, hours: 1, minutes: 30, seconds: 0});

    await type('#judge-refresh', '2');
    const unit = fixture.debugElement.query(By.css('app-duration-input')).query(By.directive(SelectComponent));
    unit.triggerEventHandler('ngModelChange', 86_400);
    await fixture.whenStable();
    await click(saveButton());
    expect(payload().judge_timer).toEqual({days: 2, hours: 0, minutes: 0, seconds: 0});
  });

  it('discards unsaved edits, including judges, back to the loaded settings', async () => {
    const saved = component.settingsForm.getRawValue();
    component.toggleProtocol('socks5');
    component.setDynamicThreads(false);
    await type('#judge-refresh', '5');
    await click(element.querySelector('.judge-remove'));
    await type('#judge-url-0', 'http://other.example');
    expect(component.hasUnsavedChanges()).toBeTrue();
    // The last default judge cannot be removed.
    expect(element.querySelector('.judge-remove')).toBeNull();

    await click(element.querySelector('app-save-bar button'));
    expect(component.settingsForm.getRawValue()).toEqual(saved);
    expect(component.dynamicThreads).toBeTrue();
    expect(component.settingsForm.pristine).toBeTrue();
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(saveButton()).toBeNull();
  });

  it('does not count edits that were undone by hand', async () => {
    component.toggleProtocol('socks5');
    expect(component.hasUnsavedChanges()).toBeTrue();
    component.toggleProtocol('socks5');
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('marks an invalid field and takes the user to it instead of saving', async () => {
    await type('#timeout', '0');
    expect(element.querySelector('.field-error')).not.toBeNull();
    await click(saveButton());
    expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('timeout');
  });

  it('opens the host options when Save finds an error in them', async () => {
    const details = element.querySelector('details')!;
    await type('#iplookup', '');
    expect(details.open).toBeFalse();
    await click(saveButton());
    expect(details.open).toBeTrue();
    expect(document.activeElement?.id).toBe('iplookup');
  });

  it('keeps edits after a failed save', async () => {
    const response = new Subject<any>();
    settingsService.saveGlobalSettings.and.returnValue(response);
    await type('#timeout', '900');
    await click(saveButton());
    expect(element.querySelector('fieldset')!.disabled).toBeTrue();
    spyOn(console, 'error');
    response.error({error: {error: 'Save failed'}});
    await fixture.whenStable();
    expect(notification.showError).toHaveBeenCalledWith('Save failed');
    expect(element.querySelector('fieldset')!.disabled).toBeFalse();
    expect(component.hasUnsavedChanges()).toBeTrue();
    expect(element.querySelector<HTMLInputElement>('#timeout')!.value).toBe('900');
  });

  it('keeps edits when the settings arrive again, even while a failing save runs', async () => {
    const response = new Subject<any>();
    settingsService.saveGlobalSettings.and.returnValue(response);
    const refresh = () => settingsService.settings$.next({...settingsService.settings$.value, checker: {...CHECKER, timeout: 4321}});
    const edited = () => [element.querySelector<HTMLInputElement>('#timeout')!.value, element.querySelector<HTMLInputElement>('#judge-url-0')!.value];
    await type('#timeout', '900');
    await type('#judge-url-0', 'https://edited.example');
    refresh();
    await fixture.whenStable();
    expect(edited()).toEqual(['900', 'https://edited.example']);

    await click(saveButton());
    refresh();
    spyOn(console, 'error');
    response.error({error: {error: 'Save failed'}});
    await fixture.whenStable();
    expect(edited()).toEqual(['900', 'https://edited.example']);
    expect(component.hasUnsavedChanges()).toBeTrue();

    component.discardChanges();
    await fixture.whenStable();
    expect(edited()).toEqual(['4321', 'https://pool.proxyspace.pro/judge.php']);
  });

  it('requeues after confirmation without saving or touching unsaved edits', async () => {
    await type('#timeout', '900');
    const requeue = element.querySelector<HTMLButtonElement>('.maintenance button')!;
    expect(requeue.closest('form')).toBeNull();
    await click(requeue);

    const confirmation = fixture.debugElement.injector.get(ConfirmationService);
    expect(confirmation.request()?.acceptLabel).toBe('Requeue all proxies');
    expect(confirmation.request()?.destructive).toBeFalse();
    expect(confirmation.request()?.message).toContain('unsaved changes on this page are not used');
    expect(settingsService.requeueAllProxies).not.toHaveBeenCalled();

    confirmation.accept();
    await fixture.whenStable();
    expect(settingsService.requeueAllProxies).toHaveBeenCalledTimes(1);
    expect(notification.showSuccess).toHaveBeenCalledWith('requeued (4 proxies)');
    expect(settingsService.saveGlobalSettings).not.toHaveBeenCalled();
    expect(component.hasUnsavedChanges()).toBeTrue();
    expect(requeue.disabled).toBeFalse();
  });
});
