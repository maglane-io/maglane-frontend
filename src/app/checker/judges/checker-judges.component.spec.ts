import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideZonelessChangeDetection} from '@angular/core';

import {BehaviorSubject, Observable, of, Subject} from 'rxjs';
import {CheckerJudgesComponent} from './checker-judges.component';
import {judgeRegexError, judgeUrlError} from './judge-validation';
import {UserSettings} from '../../models/UserSettings';
import {SettingsService} from '../../services/settings.service';
import {WorkspaceService} from '../../services/workspace.service';
import {NotificationService} from '../../services/notification-service.service';
import {GraphqlService, JudgeValidProxy} from '../../services/graphql.service';

class SettingsServiceStub {
  private settings: UserSettings | undefined = {
    http_protocol: true,
    https_protocol: true,
    socks4_protocol: false,
    socks5_protocol: false,
    timeout: 7500,
    retries: 2,
    UseHttpsForSocks: true,
    transport_protocol: 'tcp',
    auto_remove_failing_proxies: false,
    auto_remove_failure_threshold: 3,
    failure_action: 'pause',
    judges: [{ url: 'https://example.com', regex: 'default' }],
    scraping_sources: []
  };
  private readonly settingsSubject = new BehaviorSubject(this.settings);
  userSettings$ = this.settingsSubject.asObservable();

  getUserSettings(): UserSettings | undefined {
    return this.settings;
  }

  setUserSettings(settings: UserSettings | undefined): void {
    this.settings = settings;
    this.settingsSubject.next(settings);
  }

  saveUserSettings(_: any) {
    return of({ message: 'saved' });
  }
}

class GraphqlServiceStub {
  rows: JudgeValidProxy[] | null = [];
  fetchJudgeValidProxies(): Observable<JudgeValidProxy[] | null> {
    return of(this.rows);
  }
}

describe('CheckerJudgesComponent', () => {
  let component: CheckerJudgesComponent;
  let fixture: ComponentFixture<CheckerJudgesComponent>;
  let host: HTMLElement;

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(CheckerJudgesComponent);
    component = fixture.componentInstance;
    host = fixture.nativeElement;
    await fixture.whenStable();
  }

  async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    await fixture.whenStable();
  }

  function settingsStub(): SettingsServiceStub {
    return TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
  }

  const texts = (selector: string) => Array.from(host.querySelectorAll(selector), el => el.textContent!.trim());
  const urls = () => Array.from(host.querySelectorAll<HTMLInputElement>('.judge-url'), input => input.value);
  const saveButton = () => host.querySelector<HTMLButtonElement>('button[type="submit"]');

  async function click(selector: string): Promise<void> {
    host.querySelector<HTMLButtonElement>(selector)!.click();
    await fixture.whenStable();
  }

  afterEach(() => sessionStorage.clear());

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CheckerJudgesComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: SettingsService, useClass: SettingsServiceStub },
        { provide: GraphqlService, useClass: GraphqlServiceStub },
        { provide: WorkspaceService, useValue: {canOperate: () => true, current: () => ({role: 'viewer'})} },
        { provide: NotificationService, useValue: {showSuccess: jasmine.createSpy('showSuccess'), showError: jasmine.createSpy('showError')} },
      ]
    }).compileComponents();
  });

  it('should create', async () => {
    await render();
    expect(component).toBeTruthy();
    expect(component.judgesForm.length).toBe(1);
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(saveButton()).toBeNull();
  });

  it('renders judges arriving after the initial page load without navigation', async () => {
    const settings = settingsStub();
    const loadedSettings = {
      ...settings.getUserSettings()!,
      judges: [
        {url: 'https://example.com/first-judge', regex: 'default'},
        {url: 'https://example.com/second-judge', regex: 'custom'},
      ],
    };
    settings.setUserSettings(undefined);
    await render();
    expect(host.querySelector('.judges-loading')!.textContent).toContain('Loading judges');

    settings.setUserSettings(loadedSettings);
    await fixture.whenStable();

    expect(urls()).toEqual(['https://example.com/first-judge', 'https://example.com/second-judge']);
    expect(texts('app-select')).toEqual(['Header check', 'Regex']);
    expect(host.querySelector('#judge-regex-0')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('#judge-regex-1')!.value).toBe('custom');
    expect(saveButton()).toBeNull();
  });

  it('saves edited judges without allowing the browser to reload the page', async () => {
    await render();
    const save = spyOn(TestBed.inject(SettingsService), 'saveUserSettings').and.callThrough();
    await type(host.querySelector<HTMLInputElement>('#judge-url-0')!, 'https://example.com/new-judge');
    expect(component.hasUnsavedChanges()).toBeTrue();

    let preventedByAngular = false;
    host.querySelector('form')!.addEventListener('submit', event => {
      preventedByAngular = event.defaultPrevented;
      // Keep the test runner on the page even if the regression returns.
      event.preventDefault();
    });
    saveButton()!.click();

    expect(preventedByAngular).toBeTrue();
    expect(save).toHaveBeenCalledOnceWith({judges: [{url: 'https://example.com/new-judge', regex: 'default'}]});
    expect(TestBed.inject(NotificationService).showSuccess).toHaveBeenCalledWith('saved');
  });

  it('shows which protocols have no judge', async () => {
    await render();
    expect(texts('.judge-gap')).toEqual(['HTTP is not checked, because no judge starts with http://.']);

    const settings = settingsStub();
    settings.setUserSettings({
      ...settings.getUserSettings()!,
      socks5_protocol: true,
      judges: [{url: 'http://azenv.net', regex: 'default'}],
    });
    await fixture.whenStable();
    expect(texts('.judge-gap')).toEqual(['HTTPS and SOCKS5 are not checked, because no judge starts with https://.']);

    settings.setUserSettings({
      ...settings.getUserSettings()!,
      judges: [{url: 'http://azenv.net', regex: 'default'}, {url: 'https://example.com', regex: 'default'}],
    });
    await fixture.whenStable();
    expect(texts('.judge-gap')).toEqual([]);
  });

  it('blocks saving a pattern the checker cannot compile', async () => {
    await render();
    const save = spyOn(TestBed.inject(SettingsService), 'saveUserSettings').and.callThrough();
    component.judgesForm.at(0).patchValue({mode: 'regex'});
    component.judgesForm.markAsDirty();
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();

    const pattern = host.querySelector<HTMLInputElement>('#judge-regex-0')!;
    await type(pattern, '"ip"(?=\\d)');
    expect(host.querySelector('.field-error')!.textContent).toContain('does not support lookahead');
    expect(host.querySelector('.save-bar__message.is-invalid')).not.toBeNull();

    saveButton()!.click();
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(pattern);
  });

  it('calls a new judge wrong only after its field was left or a save was tried', async () => {
    await render();
    const save = spyOn(TestBed.inject(SettingsService), 'saveUserSettings').and.callThrough();
    const errors = () => host.querySelectorAll('.field-error, .save-bar__message.is-invalid').length;
    await click('.judge-add');
    expect(saveButton()).not.toBeNull();
    expect(errors()).toBe(0);

    await click('button[type="submit"]');
    await new Promise(resolve => setTimeout(resolve));
    expect(save).not.toHaveBeenCalled();
    expect(errors()).toBe(2);
    expect(document.activeElement?.id).toBe('judge-url-1');

    await click('app-save-bar button');
    await click('.judge-add');
    expect(errors()).toBe(0);
    host.querySelector('#judge-url-1')!.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(errors()).toBe(2);
  });

  it('refuses a judge that is listed twice, which the backend would drop', async () => {
    await render();
    const save = spyOn(TestBed.inject(SettingsService), 'saveUserSettings').and.callThrough();
    const [first] = urls();
    await click('.judge-add');
    const added = host.querySelector<HTMLInputElement>('#judge-url-1')!;
    await type(added, ` ${first}`);
    expect(texts('.judge-item .field-error')).toEqual(['Listed twice.']);
    expect(added.getAttribute('aria-invalid')).toBe('true');
    host.querySelector<HTMLInputElement>('#judge-url-0')!.focus();
    await click('button[type="submit"]');
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(added);

    await type(host.querySelector<HTMLInputElement>('#judge-url-0')!, 'https://other.example');
    expect(texts('.judge-item .field-error')).toEqual([]);
    await click('button[type="submit"]');
    expect(save).toHaveBeenCalled();
  });

  it('does not count an edit that was undone by hand', async () => {
    await render();
    const field = host.querySelector<HTMLInputElement>('#judge-url-0')!;
    const {value} = field;
    await type(field, `${value}x`);
    expect(saveButton()).not.toBeNull();
    await type(field, value);
    expect(saveButton()).toBeNull();
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('shows alive proxies per judge and flags a judge that finds none', async () => {
    const graphql = TestBed.inject(GraphqlService) as unknown as GraphqlServiceStub;
    graphql.rows = [{judgeUrl: 'https://example.com', eliteProxies: 1200, anonymousProxies: 30, transparentProxies: 4}];
    const settings = settingsStub();
    settings.setUserSettings({
      ...settings.getUserSettings()!,
      judges: [{url: 'https://example.com', regex: 'default'}, {url: 'https://broken.example.com', regex: 'default'}],
    });
    await render();

    expect(texts('.judge-item .judge-result')).toEqual(['1,234 alive97% elite', '0 alive']);
    const split = host.querySelector<HTMLElement>('.judge-result__split')!;
    split.focus();
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(document.querySelector('[role="tooltip"]')!.textContent).toContain('1,200 elite, 30 anonymous, 4 transparent');
    expect(texts('.judge-item .judge-result.is-bad')).toEqual(['0 alive']);
    expect(texts('.field-error')).toEqual(['No proxy works through this judge. Check the URL.']);
  });

  it('says nothing about judges without results after a save, until the next round of checks is over', async () => {
    const settings = settingsStub();
    const judges = [{url: 'https://example.com', regex: 'default'}, {url: 'https://new.example.com', regex: 'default'}];
    (TestBed.inject(GraphqlService) as unknown as GraphqlServiceStub).rows =
      [{judgeUrl: 'https://example.com', eliteProxies: 10, anonymousProxies: 0, transparentProxies: 0}];
    spyOn(TestBed.inject(WorkspaceService), 'current').and.returnValue({id: 7, role: 'owner', allowances: {check_interval_seconds: 600}} as any);
    spyOn(settings, 'saveUserSettings').and.callFake(({judges}) => {
      settings.setUserSettings({...settings.getUserSettings()!, judges});
      return of({message: 'saved'});
    });
    const now = Date.now();
    const clock = spyOn(Date, 'now').and.returnValue(now);

    await render();
    await click('.judge-add');
    await type(host.querySelector<HTMLInputElement>('#judge-url-1')!, judges[1].url);
    await click('button[type="submit"]');
    expect(settings.getUserSettings()!.judges).toEqual(judges);
    expect(texts('.judge-item .judge-result')).toEqual(['10 alive100% elite', '']);
    expect(texts('.field-error')).toEqual([]);

    // Leaving the page or reloading it does not bring the results any sooner.
    clock.and.returnValue(now + 599_000);
    fixture.destroy();
    await render();
    expect(texts('.field-error')).toEqual([]);

    clock.and.returnValue(now + 600_000);
    fixture.destroy();
    await render();
    expect(texts('.judge-item .judge-result.is-bad')).toEqual(['0 alive']);
    expect(texts('.field-error').length).toBe(1);
  });

  it('restores removed and edited judges on discard', async () => {
    const settings = settingsStub();
    const judges = [{url: 'https://a.example', regex: 'default'}, {url: 'http://b.example', regex: 'ip'}];
    settings.setUserSettings({...settings.getUserSettings()!, judges});
    await render();

    await click('.judge-remove');
    await type(host.querySelector<HTMLInputElement>('#judge-url-0')!, 'http://c.example');
    await click('.judge-add');
    expect(urls()).toEqual(['http://c.example', '']);
    expect(component.hasUnsavedChanges()).toBeTrue();

    await click('app-save-bar button');
    expect(urls()).toEqual(['https://a.example', 'http://b.example']);
    expect(host.querySelector<HTMLInputElement>('#judge-regex-1')!.value).toBe('ip');
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(saveButton()).toBeNull();
  });

  it('keeps edits when the settings arrive again, even while a failing save runs', async () => {
    await render();
    await type(host.querySelector<HTMLInputElement>('#judge-url-0')!, 'https://edited.example');
    const settings = settingsStub();
    const refresh = () => settings.setUserSettings({...settings.getUserSettings()!});
    refresh();
    await fixture.whenStable();
    expect(urls()).toEqual(['https://edited.example']);

    const response = new Subject<any>();
    spyOn(settings, 'saveUserSettings').and.returnValue(response);
    spyOn(console, 'error');
    await click('button[type="submit"]');
    refresh();
    response.error({error: {error: 'Save failed'}});
    await fixture.whenStable();
    expect(urls()).toEqual(['https://edited.example']);
    expect(component.hasUnsavedChanges()).toBeTrue();
  });

  it('says what happens without judges', async () => {
    await render();
    await click('.judge-remove');
    expect(host.querySelector('.judge-empty')!.textContent).toContain('Proxies are not checked until you add one.');
    expect(texts('.judge-gap')).toEqual([]);
  });

  it('shows viewers the judges without any way to change them', async () => {
    spyOn(TestBed.inject(WorkspaceService), 'canOperate').and.returnValue(false);
    await render();
    expect(host.querySelector('.settings-readonly')!.textContent).toContain('Viewer access');
    expect(host.querySelector<HTMLInputElement>('#judge-url-0')!.readOnly).toBeTrue();
    expect(texts('.judge-item .judge-mode')).toEqual(['Header check']);
    expect(host.querySelector('button')).toBeNull();
  });
});

describe('judge validation', () => {
  it('accepts RE2 syntax that JavaScript lacks', () => {
    expect(judgeRegexError('(?i)origin')).toBeNull();
    expect(judgeRegexError('(?P<ip>\\d+\\.\\d+)')).toBeNull();
  });

  it('rejects patterns the checker cannot run', () => {
    expect(judgeRegexError('(?<=ip)\\d')).toContain('lookahead, lookbehind');
    expect(judgeRegexError('("ip"')).toContain('does not compile');
    expect(judgeRegexError(' ')).toBe('Enter a pattern.');
  });

  it('requires an http or https URL', () => {
    expect(judgeUrlError('azenv.net/judge')).toBe('Start the URL with http:// or https://.');
    expect(judgeUrlError('http://azenv.net')).toBeNull();
  });
});
