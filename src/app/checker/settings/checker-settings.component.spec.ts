import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';

import {BehaviorSubject, of, Subject} from 'rxjs';
import {provideZonelessChangeDetection, signal} from '@angular/core';
import {ProxyTagService} from '../../services/proxy-tag.service';
import {NotificationService} from '../../services/notification-service.service';
import {CheckerSettingsComponent} from './checker-settings.component';
import {SettingsService} from '../../services/settings.service';
import {UserSettings} from '../../models/UserSettings';
import {WorkspaceAllowances} from '../../models/Workspace';
import {WorkspaceService} from '../../services/workspace.service';
import {HttpService} from '../../services/http.service';
import {UserService} from '../../services/authorization/user.service';
import {HlmToaster} from '@spartan-ng/helm/sonner';
import {toast} from '@spartan-ng/brain/sonner';

class SettingsServiceStub {
  settings: UserSettings = {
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
  userSettings$ = of(this.settings);
  lastPayload: any;
  response?: Subject<any>;

  getUserSettings(): UserSettings | undefined {
    return this.settings;
  }

  saveUserSettings(payload: any) {
    this.lastPayload = payload;
    return this.response ?? of({ message: 'saved' });
  }
}

describe('CheckerSettingsComponent', () => {
  let component: CheckerSettingsComponent;
  let fixture: ComponentFixture<CheckerSettingsComponent>;

  const saveButton = () => fixture.nativeElement.querySelector('app-save-bar .save-button') as HTMLButtonElement | null;
  const rowOf = (selector: string) => fixture.nativeElement.querySelector(selector)?.closest('.setting-row') as HTMLElement | null;
  const warnings = () => Array.from(fixture.nativeElement.querySelectorAll('.row-warning') as NodeListOf<HTMLElement>, warning => warning.textContent);

  async function type(selector: string, value: string): Promise<HTMLInputElement> {
    const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    await fixture.whenStable();
    return input;
  }

  async function click(selector: string): Promise<void> {
    fixture.nativeElement.querySelector(selector).click();
    await fixture.whenStable();
  }

  /** Renders the page again with two stored tag rules. */
  async function renderWithRules(): Promise<void> {
    fixture.destroy();
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    service.settings = {
      ...service.settings,
      checker_settings: {
        defaults: {protocols: ['http', 'https'], transport: 'tcp', timeout: 7500, retries: 2},
        rules: [
          {tag_id: 2, mode: 'replace', protocols: ['http']},
          {tag_id: 1, mode: 'add', protocols: ['socks5'], timeout: 3000},
        ],
      },
    };
    service.userSettings$ = of(service.settings);
    fixture = TestBed.createComponent(CheckerSettingsComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CheckerSettingsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: SettingsService, useClass: SettingsServiceStub },
        { provide: WorkspaceService, useValue: {canOperate: () => true, current: () => ({role: 'viewer'})} },
        { provide: ProxyTagService, useValue: {loading: signal(false), tags: signal([{id: 1, name: 'One', color: '#22C55E'}, {id: 2, name: 'Two', color: '#22C55E'}]), load: () => of([])} },
        { provide: NotificationService, useValue: {showError: jasmine.createSpy(), showSuccess: jasmine.createSpy()} },
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(CheckerSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
    expect(component.settingsForm.value.HTTPProtocol).toBeTrue();
    expect(component.settingsForm.value.AutoRemoveFailingProxies).toBeFalse();
    expect(component.settingsForm.getRawValue().AutoRemoveFailureThreshold).toBe(3);
    expect(component.settingsForm.getRawValue().FailureAction).toBe('pause');
    expect(component.settingsForm.get('FailureAction')?.disabled).toBeTrue();
  });

  it('renders safely and blocks saving until asynchronous settings arrive', () => {
    fixture.destroy();
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    const stored = service.getUserSettings()!;
    const updates = new Subject<UserSettings>();
    service.userSettings$ = updates;
    const getSettings = spyOn(service, 'getUserSettings').and.returnValue(undefined);
    fixture = TestBed.createComponent(CheckerSettingsComponent);
    component = fixture.componentInstance;

    expect(() => fixture.detectChanges()).not.toThrow();
    expect(component.settingsForm).toBeTruthy();
    expect(component.settingsLoaded).toBeFalse();
    expect((fixture.nativeElement.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBeTrue();
    // Built-in defaults must not pass for the stored settings.
    expect(fixture.nativeElement.querySelector('.protocol-choice')).toBeNull();
    component.onSubmit();
    expect(service.lastPayload).toBeUndefined();

    getSettings.and.returnValue(stored);
    updates.next(stored);
    fixture.detectChanges();
    expect(component.settingsLoaded).toBeTrue();
    expect(component.settingsForm.get('HTTPProtocol')?.value).toBeTrue();
    expect(Array.from(fixture.nativeElement.querySelectorAll('.protocol-choice') as NodeListOf<HTMLElement>, choice => choice.getAttribute('aria-pressed')))
      .toEqual(['true', 'true', 'false', 'false']);
    expect((fixture.nativeElement.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBeFalse();
  });

  it('shows no tabs and no save bar while there is only the Default profile', () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelectorAll('.settings-card').length).toBe(2);
    expect(element.querySelectorAll('.profile-tab').length).toBe(0);
    expect(element.textContent).not.toContain('Tag rules do not change these settings');
    expect(element.querySelectorAll('.protocol-choice').length).toBe(4);
    expect(element.querySelectorAll('input#timeout').length).toBe(1);
    expect(element.querySelectorAll('input#retries').length).toBe(1);
    expect(element.querySelectorAll('app-select[formControlName=TransportProtocol]').length).toBe(1);
    expect(element.querySelectorAll('hlm-switch').length).toBe(2);
    expect(element.querySelector('.failure-sentence')).toBeNull();
    expect(saveButton()).toBeNull();
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('says which card tag rules do not change once there is a rule', async () => {
    await renderWithRules();
    const element = fixture.nativeElement as HTMLElement;
    expect(Array.from(element.querySelectorAll('.profile-tab'), tab => tab.textContent?.trim())).toEqual(['Default', 'Two', 'One']);
    expect(element.querySelector('.profile-tab.is-active')?.textContent?.trim()).toBe('Default');
    expect(element.querySelector('#all-proxies-heading')?.textContent).toBe('All proxies');
  });

  it('restores deleted and reordered rules on discard', async () => {
    await renderWithRules();
    const saved = component.serializeProfiles();
    component.moveRule(0, 1);
    component.selectProfile(1);
    component.setMode('remove');
    component.removeRule();
    await fixture.whenStable();
    expect(component.hasUnsavedChanges()).toBeTrue();
    expect(component.serializeProfiles().rules.map(rule => rule.tag_id)).toEqual([2]);

    (fixture.nativeElement.querySelector('app-save-bar button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(component.serializeProfiles()).toEqual(saved);
    expect(component.settingsForm.pristine).toBeTrue();
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect(saveButton()).toBeNull();
  });

  it('does not count edits that were undone by hand, and names only the profiles that differ', async () => {
    await renderWithRules();
    const message = () => fixture.nativeElement.querySelector('.save-bar__message')?.textContent.trim();
    await type('#timeout', '5000');
    expect(message()).toBe('Unsaved changes to Default');
    component.selectProfile(1);
    component.setInherited('Retries', false);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(message()).toBe('Unsaved changes to Default and One');
    component.setInherited('Retries', true);
    component.selectProfile(0);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(message()).toBe('Unsaved changes to Default');
    await type('#timeout', '7500');
    expect(message()).toBeUndefined();
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('opens the profile with an invalid field instead of saving', async () => {
    await renderWithRules();
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    component.selectProfile(1);
    component.profileForm.get('Timeout')?.setValue(0);
    component.profileForm.get('Timeout')?.markAsDirty();
    component.selectProfile(0);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(component.shownProfileInvalid).toBeFalse();

    saveButton()!.click();
    await fixture.whenStable();
    expect(service.lastPayload).toBeUndefined();
    expect(component.selectedProfile.value).toBe(1);
    expect(component.shownProfileInvalid).toBeTrue();
    expect(fixture.nativeElement.querySelector('.field-error').textContent).toContain('from 1 to 65535');
  });

  it('warns when no protocol is selected', async () => {
    for (const button of fixture.nativeElement.querySelectorAll('.protocol-choice.is-active')) { button.click(); }
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.row-warning').textContent).toContain('proxies are not checked');
  });

  for (const value of ['', '0', '1.5', '256']) {
    it(`refuses to save the failure threshold "${value}" instead of changing it`, async () => {
      const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
      await click('#auto-remove-failing');
      const threshold = await type('#failure-threshold', value);
      expect(fixture.nativeElement.querySelector('#failure-threshold-error').textContent).toContain('from 1 to 255');

      saveButton()!.click();
      component.onSubmit();
      expect(service.lastPayload).toBeUndefined();
      expect(threshold.value).toBe(value);
    });
  }

  it('goes back to the stored failure threshold when the switch hides an unfinished one', async () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    await click('#auto-remove-failing');
    await type('#failure-threshold', '');
    await click('#auto-remove-failing');
    await type('#timeout', '5000');
    saveButton()!.click();
    expect(service.lastPayload.AutoRemoveFailureThreshold).toBe(3);
  });

  it('warns about a timeout that hardly any proxy meets, but saves it', async () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    await type('#timeout', '1000');
    expect(warnings()).toEqual([]);
    await type('#timeout', '900');
    expect(warnings().length).toBe(1);
    expect(rowOf('#timeout')!.querySelector('.row-warning')).not.toBeNull();
    saveButton()!.click();
    expect(service.lastPayload.checker_settings.defaults.timeout).toBe(900);
  });

  it('says that SOCKS needs TCP, also for what a tag rule takes over from Default', async () => {
    component.settingsForm.patchValue({TransportProtocol: 'quic'});
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(warnings()).toEqual([]);

    component.toggleProtocol('SOCKS5Protocol');
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.field-error').textContent).toBe('SOCKS4 and SOCKS5 need TCP.');
    saveButton()!.click();
    component.onSubmit();
    expect((TestBed.inject(SettingsService) as unknown as SettingsServiceStub).lastPayload).toBeUndefined();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#transport-protocol'));

    // The new rule starts like Default. Without SOCKS it is fine, and Add brings the SOCKS of Default back.
    component.addRuleFor(1);
    expect(component.socksWithoutTcp(component.selectedRule)).toBeTrue();
    component.toggleProtocol('SOCKS5Protocol');
    expect(component.socksWithoutTcp(component.selectedRule)).toBeFalse();
    component.setMode('add');
    expect(component.socksWithoutTcp(component.selectedRule)).toBeTrue();
    component.setInherited('TransportProtocol', false);
    component.profileForm.patchValue({TransportProtocol: 'tcp'});
    expect(component.socksWithoutTcp(component.selectedRule)).toBeFalse();
  });

  describe('check interval', () => {
    const computed = {computed_at: '2026-12-22T00:00:00Z', checks_per_cycle: 480, check_interval_seconds: 1740, requested_check_interval_seconds: 0};
    for (const [text, allowances] of [
      ['Not known yet', undefined],
      ['Automatic · not calculated yet', {requested_check_interval_seconds: 0}],
      ['Automatic · every 29 minutes', computed],
      ['Fixed · every 1 hour', {...computed, check_interval_seconds: 3600, requested_check_interval_seconds: 3600}],
      ['Automatic · no active proxies', {...computed, checks_per_cycle: 0}],
      ['Stopped · monthly checks used up', {...computed, checks_exhausted: true}],
      ['No interval chosen · every hour for now', {...computed, needs_check_interval: true}],
    ] as [string, Partial<WorkspaceAllowances> | undefined][]) {
      it(`shows "${text}"`, async () => {
        fixture.destroy();
        spyOn(TestBed.inject(WorkspaceService), 'current').and.returnValue({role: 'operator', allowances} as any);
        fixture = TestBed.createComponent(CheckerSettingsComponent);
        await fixture.whenStable();
        expect(rowOf('a[href="/workspace?schedule="]')!.querySelector('.row-value')!.textContent).toBe(text);
      });
    }

    it('belongs to Default and has no link for viewers', async () => {
      await renderWithRules();
      expect(rowOf('a[href="/workspace?schedule="]')).toBeTruthy();
      component.selectProfile(1);
      fixture.componentRef.changeDetectorRef.markForCheck();
      await fixture.whenStable();
      expect(rowOf('a[href="/workspace?schedule="]')).toBeFalsy();

      spyOn(TestBed.inject(WorkspaceService), 'canOperate').and.returnValue(false);
      fixture.destroy();
      fixture = TestBed.createComponent(CheckerSettingsComponent);
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Check interval');
      expect(rowOf('a[href="/workspace?schedule="]')).toBeFalsy();
    });
  });

  it('enables and saves Delete when automatic handling is enabled', () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    component.settingsForm.patchValue({AutoRemoveFailingProxies: true, FailureAction: 'delete'});
    fixture.detectChanges();

    expect(component.settingsForm.get('FailureAction')?.enabled).toBeTrue();

    component.onSubmit();

    expect(service.lastPayload.FailureAction).toBe('delete');
    expect(service.lastPayload.AutoRemoveFailingProxies).toBeTrue();
  });

  it('retains the selected action while automatic handling is disabled', () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    component.settingsForm.patchValue({AutoRemoveFailingProxies: true, FailureAction: 'delete'});
    component.settingsForm.get('AutoRemoveFailingProxies')?.setValue(false);

    expect(component.settingsForm.get('FailureAction')?.disabled).toBeTrue();
    expect(component.settingsForm.get('AutoRemoveFailureThreshold')?.disabled).toBeTrue();

    component.onSubmit();

    expect(service.lastPayload.FailureAction).toBe('delete');
    expect(service.lastPayload.AutoRemoveFailingProxies).toBeFalse();
  });

  it('prevents a viewer from changing the failure action or saving settings', () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    const workspaces = TestBed.inject(WorkspaceService);
    spyOn(workspaces, 'canOperate').and.returnValue(false);
    component.settingsForm.get('AutoRemoveFailingProxies')?.setValue(true);
    component.settingsForm.markAsDirty();
    fixture.destroy();
    fixture = TestBed.createComponent(CheckerSettingsComponent);
    fixture.detectChanges();

    expect(component.settingsForm.get('FailureAction')?.disabled).toBeTrue();
    expect(fixture.nativeElement.querySelector('.settings-readonly').textContent).toContain('Viewer access');
    expect(fixture.nativeElement.querySelector('app-save-bar')).toBeNull();
    expect(fixture.nativeElement.querySelector('.add-rule-button')).toBeNull();

    component.onSubmit();

    expect(service.lastPayload).toBeUndefined();
  });

  it('toggles protocol choices through the card controls', () => {
    expect(component.settingsForm.value.SOCKS4Protocol).toBeFalse();

    component.toggleProtocol('SOCKS4Protocol');

    expect(component.settingsForm.value.SOCKS4Protocol).toBeTrue();
    expect(component.settingsForm.dirty).toBeTrue();
  });

  it('summarizes the configured retry window', () => {
    component.settingsForm.patchValue({Retries: 2, Timeout: 7500});

    expect(component.totalAttempts).toBe(3);
    expect(component.configuredAttemptWindow).toBe('23 sec');
  });
  it('retains drafts when switching profiles and saves all profiles in priority order', () => {
    component.settingsForm.patchValue({SOCKS5Protocol: true, Timeout: 4000});
    component.selectedProfile.setValue(1);
    component.addRule();
    component.setMode('add');
    component.setInherited('Timeout', false);
    component.setInherited('Retries', false);
    component.profileForm.patchValue({HTTPProtocol: true, Timeout: 2000, Retries: 0});
    component.selectedProfile.setValue(2);
    component.addRule();
    component.setMode('remove');
    component.profileForm.get('SOCKS5Protocol')?.setValue(true);
    component.moveRule(1, 0);
    component.selectedProfile.setValue(1);
    expect(component.profileForm.get('Timeout')?.value).toBe(2000);
    component.selectedProfile.setValue(0);
    expect(component.settingsForm.get('Timeout')?.value).toBe(4000);
    component.onSubmit();
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    expect(service.lastPayload.checker_settings.rules).toEqual([
      {tag_id: 2, mode: 'remove', protocols: ['socks5']},
      {tag_id: 1, mode: 'add', protocols: ['http'], timeout: 2000, retries: 0},
    ]);
    expect(service.lastPayload.SOCKS5Protocol).toBeTrue();
  });

  it('inherits fields independently and preserves an explicit zero retries', () => {
    component.selectedProfile.setValue(1);
    component.addRule();
    component.setInherited('Timeout', false);
    component.setInherited('Retries', false);
    component.profileForm.patchValue({Timeout: 1200, Retries: 0});
    const rule = {tag_id: 1, mode: 'replace' as const, protocols: ['http' as const, 'https' as const]};
    expect(component.serializeProfiles().rules[0]).toEqual({...rule, timeout: 1200, retries: 0});
    component.setInherited('Timeout', true);
    expect(component.serializeProfiles().rules[0]).toEqual({...rule, retries: 0});
    component.setInherited('Retries', true);
    expect(component.serializeProfiles().rules[0]).toEqual(rule);
  });

  it('keeps an emptied field of a tag rule in place until it has a number again', async () => {
    await renderWithRules();
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    component.selectProfile(1);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    const timeout = fixture.nativeElement.querySelector('#timeout') as HTMLInputElement;
    timeout.focus();
    await type('#timeout', '');
    expect(fixture.nativeElement.querySelector('#timeout')).toBe(timeout);
    expect(document.activeElement).toBe(timeout);
    expect(fixture.nativeElement.querySelector('#timeout-error')).not.toBeNull();
    component.onSubmit();
    expect(service.lastPayload).toBeUndefined();

    await type('#timeout', '4000');
    component.onSubmit();
    expect(service.lastPayload.checker_settings.rules[1]).toEqual({tag_id: 1, mode: 'add', protocols: ['socks5'], timeout: 4000});
  });

  it('shows what a tag rule leaves as in Default', async () => {
    await renderWithRules();
    component.selectProfile(2);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(Array.from(fixture.nativeElement.querySelectorAll('.row-value') as NodeListOf<HTMLElement>, value => value.textContent))
      .toEqual(['TCP, as in Default', '7500 ms, as in Default', '2, as in Default']);
  });

  it('starts a tag rule with the protocols of Default, and keeps it without effect in every mode', async () => {
    component.addRuleFor(1);
    await fixture.whenStable();
    expect(component.serializeProfiles().rules).toEqual([{tag_id: 1, mode: 'replace', protocols: ['http', 'https']}]);
    expect(warnings()).toEqual([]);
    component.setMode('remove');
    expect(component.serializeProfiles().rules[0].protocols).toEqual([]);
    component.setMode('add');
    expect(component.serializeProfiles().rules[0].protocols).toEqual([]);
    component.setMode('replace');
    expect(component.serializeProfiles().rules[0].protocols).toEqual(['http', 'https']);

    // Protocols the user chose stay when the mode changes.
    component.toggleProtocol('HTTPProtocol');
    component.setMode('remove');
    expect(component.serializeProfiles().rules[0].protocols).toEqual(['https']);
  });

  it('brings the tab of a new rule into view', async () => {
    const scroll = spyOn(Element.prototype, 'scrollIntoView');
    component.addRuleFor(2);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve));
    expect((scroll.calls.mostRecent().object as Element).id).toBe('profile-tab-2');
  });

  it('unlocks the page and keeps drafts and their priority after a failed save', async () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    service.response = new Subject();
    component.selectedProfile.setValue(1);
    component.addRule();
    component.toggleProtocol('HTTPSProtocol');
    const draft = component.serializeProfiles();
    fixture.detectChanges();
    saveButton()!.click();
    await fixture.whenStable();
    expect(component.saving()).toBeTrue();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeTrue();
    service.response.error({error: {error: 'Save failed'}});
    await fixture.whenStable();
    expect(component.saving()).toBeFalse();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeFalse();
    expect(component.settingsForm.dirty).toBeTrue();
    expect(component.serializeProfiles()).toEqual(draft);
    const protocolButton = fixture.nativeElement.querySelectorAll('.protocol-choice')[1] as HTMLButtonElement;
    protocolButton.click();
    await fixture.whenStable();
    expect(component.serializeProfiles().rules[0].protocols).toEqual(['http', 'https']);
    expect(protocolButton.getAttribute('aria-pressed')).toBe('true');
    expect(saveButton()!.disabled).toBeFalse();
  });

  it('keeps edits when the settings arrive again, even while a failing save runs', async () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    fixture.destroy();
    const settings$ = new BehaviorSubject(service.settings);
    service.userSettings$ = settings$;
    service.response = new Subject();
    fixture = TestBed.createComponent(CheckerSettingsComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
    component.selectedProfile.setValue(1);
    component.addRule();
    component.toggleProtocol('HTTPSProtocol');
    const draft = component.serializeProfiles();

    settings$.next({...service.settings});
    await fixture.whenStable();
    expect(component.serializeProfiles()).toEqual(draft);

    saveButton()!.click();
    await fixture.whenStable();
    settings$.next({...service.settings});
    service.response.error({error: {error: 'Save failed'}});
    await fixture.whenStable();
    expect(component.serializeProfiles()).toEqual(draft);
    expect(component.hasUnsavedChanges()).toBeTrue();
  });

  it('unlocks the page and retains edits if the save completes without a response', async () => {
    const service = TestBed.inject(SettingsService) as unknown as SettingsServiceStub;
    service.response = new Subject();
    (fixture.nativeElement.querySelector('.protocol-choice') as HTMLButtonElement).click();
    await fixture.whenStable();
    const draft = component.serializeProfiles();
    saveButton()!.click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeTrue();

    service.response.complete();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBeFalse();
    expect(component.settingsForm.dirty).toBeTrue();
    expect(component.serializeProfiles()).toEqual(draft);
    expect(saveButton()!.disabled).toBeFalse();
  });

  it('removes a deleted tag rule without dropping edits to other profiles', () => {
    component.settingsForm.patchValue({Timeout: 1234});
    component.selectedProfile.setValue(1);
    component.addRule();
    const tags = TestBed.inject(ProxyTagService);
    (tags.tags as any).set([{id: 2, name: 'Two', color: '#22C55E'}]);
    component.onTagsChanged();
    expect(component.rules.length).toBe(0);
    expect(component.selectedProfile.value).toBe(0);
    expect(component.settingsForm.get('Timeout')?.value).toBe(1234);
  });

  it('shows tag rules as tabs in priority order and adds rules only for tags without one', () => {
    expect(component.tagsWithoutRule.map(tag => tag.id)).toEqual([1, 2]);
    component.addRuleFor(2);
    component.addRuleFor(1);
    fixture.detectChanges();
    const names = Array.from(fixture.nativeElement.querySelectorAll('.profile-tab') as NodeListOf<HTMLElement>).map(tab => tab.textContent?.trim());
    expect(names).toEqual(['Default', 'Two', 'One']);
    expect(component.selectedProfile.value).toBe(1);
    expect(component.tagsWithoutRule).toEqual([]);
    expect(fixture.nativeElement.querySelector('.rule-head h2').textContent).toContain('Rule for One');
    expect(fixture.nativeElement.querySelectorAll('.settings-card').length).toBe(1);
  });
  it('switches rule modes, hides shared settings for Remove and returns to Default after deleting a rule', () => {
    component.addRuleFor(1);
    component.setMode('remove');
    fixture.detectChanges();
    expect(component.selectedRule?.get('Mode')?.value).toBe('remove');
    expect(fixture.nativeElement.querySelector('input#timeout')).toBeNull();
    expect(fixture.nativeElement.querySelector('.setting-row h3').textContent).toContain('Stop checking these protocols');
    component.removeRule();
    expect(component.rules.length).toBe(0);
    expect(component.selectedProfile.value).toBe(0);
  });
  it('overrides and resets an inherited transport', () => {
    component.addRuleFor(1);
    expect(component.inherits('TransportProtocol')).toBeTrue();
    component.setInherited('TransportProtocol', false);
    expect(component.profileForm.get('TransportProtocol')?.value).toBe('tcp');
    expect(component.serializeProfiles().rules[0].transport).toBe('tcp');
    component.setInherited('TransportProtocol', true);
    expect(component.serializeProfiles().rules[0].transport).toBeUndefined();
  });
  it('moves focus to the field that Change opens', async () => {
    await renderWithRules();
    component.selectProfile(2);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    for (const [change, field] of [['#change-Retries', 'retries'], ['#change-TransportProtocol', 'transport-protocol']]) {
      fixture.nativeElement.querySelector(change).click();
      await fixture.whenStable();
      // Focus follows in a timer once the field is there.
      await new Promise(resolve => setTimeout(resolve));
      expect(document.activeElement?.id).toBe(field);
    }
  });
  it('discards unsaved edits and drafted rules', () => {
    component.settingsForm.patchValue({Timeout: 999});
    component.settingsForm.get('Timeout')?.markAsDirty();
    component.addRuleFor(1);
    expect(component.unsavedSummary).toBe('Unsaved changes to Default and One');
    expect(component.hasUnsavedChanges()).toBeTrue();
    component.discardChanges();
    expect(component.settingsForm.dirty).toBeFalse();
    expect(component.settingsForm.get('Timeout')?.value).toBe(7500);
    expect(component.rules.length).toBe(0);
    expect(component.selectedProfile.value).toBe(0);
  });
  it('applies drag order while preserving profile drafts', () => {
    component.selectedProfile.setValue(1); component.addRule();
    component.setInherited('Timeout', false);
    component.profileForm.patchValue({Timeout: 1400});
    component.selectedProfile.setValue(2); component.addRule();
    expect(component.serializeProfiles().rules.map(rule => rule.tag_id)).toEqual([1, 2]);
    component.dropRule({previousIndex: 0, currentIndex: 1, isPointerOverContainer: true} as any);
    expect(component.serializeProfiles().rules.map(rule => rule.tag_id)).toEqual([2, 1]);
    component.selectedProfile.setValue(1);
    expect(component.serializeProfiles().rules[1].timeout).toBe(1400);
    expect(component.settingsForm.dirty).toBeTrue();
  });
  it('allows tags to override shared settings without changing protocol selection', () => {
    component.selectedProfile.setValue(1); component.addRule();
    component.setMode('add');
    component.setInherited('Timeout', false);
    component.setInherited('TransportProtocol', false);
    component.profileForm.patchValue({Timeout: 1600});
    expect(component.serializeProfiles().rules[0]).toEqual({tag_id: 1, mode: 'add', protocols: [], transport: 'tcp', timeout: 1600});
  });
  it('enables loaded settings when workspace permissions arrive later', () => {
    fixture.destroy();
    const permission = signal(false);
    const workspaces = TestBed.inject(WorkspaceService);
    spyOn(workspaces, 'canOperate').and.callFake(permission);
    fixture = TestBed.createComponent(CheckerSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    expect(component.settingsForm.get('Timeout')?.disabled).toBeTrue();
    permission.set(true);
    fixture.detectChanges();
    expect(component.settingsForm.get('Timeout')?.enabled).toBeTrue();
    expect(component.settingsForm.get('Retries')?.enabled).toBeTrue();
    expect(component.settingsForm.get('TransportProtocol')?.enabled).toBeTrue();
    expect(component.settingsForm.get('FailureAction')?.disabled).toBeTrue();
    permission.set(false);
    fixture.detectChanges();
    expect(component.settingsForm.disabled).toBeTrue();
  });

});

describe('CheckerSettingsComponent with SettingsService', () => {
  afterEach(() => toast.dismiss());

  for (const {profile, empty} of [
    {profile: 'Default', empty: true},
    {profile: 'tag', empty: true},
    {profile: 'Default', empty: false},
    {profile: 'tag', empty: false},
  ]) {
    it(`can edit and save ${profile} repeatedly after saving ${empty ? 'no protocols' : 'enabled protocols'}`, async () => {
      spyOn(UserService, 'isLoggedIn').and.returnValue(true);
      spyOn(UserService, 'isAdmin').and.returnValue(false);
      const response = new Subject<{message: string}>();
      const http = jasmine.createSpyObj<HttpService>('HttpService', ['getUserSettings', 'saveUserSettings']);
      http.getUserSettings.and.returnValue(of(new SettingsServiceStub().getUserSettings()!));
      http.saveUserSettings.and.returnValue(response);
      await TestBed.configureTestingModule({
        imports: [CheckerSettingsComponent, HlmToaster],
        providers: [
          provideZonelessChangeDetection(),
          provideRouter([]),
          SettingsService,
          {provide: HttpService, useValue: http},
          {provide: UserService, useValue: {role$: of('user')}},
          {provide: WorkspaceService, useValue: {canOperate: () => true, current: () => ({role: 'owner'})}},
          {provide: ProxyTagService, useValue: {loading: signal(false), tags: signal([{id: 1, name: 'One', color: '#22C55E'}]), load: () => of([])}},
          NotificationService,
        ],
      }).compileComponents();
      const notification = TestBed.inject(NotificationService);
      spyOn(notification, 'showSuccess').and.callThrough();
      const toasterFixture = TestBed.createComponent(HlmToaster);
      const fixture = TestBed.createComponent(CheckerSettingsComponent);
      const component = fixture.componentInstance;
      await fixture.whenStable();
      if (profile === 'tag') {
        component.selectedProfile.setValue(1);
        component.addRule();
        fixture.detectChanges();
      }
      for (const button of fixture.nativeElement.querySelectorAll('.protocol-choice.is-active')) {
        if (empty || (button as HTMLButtonElement).querySelector('strong')?.textContent?.trim() === 'HTTP') {
          (button as HTMLButtonElement).click();
        }
      }
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelectorAll('.protocol-choice.is-active').length).toBe(empty ? 0 : 1);
      const saveButton = () => fixture.nativeElement.querySelector('app-save-bar .save-button') as HTMLButtonElement | null;
      const fieldset = fixture.nativeElement.querySelector('fieldset') as HTMLFieldSetElement;
      saveButton()!.click();
      await fixture.whenStable();
      expect(fieldset.disabled).toBeTrue();

      response.next({message: 'saved'});
      response.complete();
      await fixture.whenStable();

      expect(TestBed.inject(NotificationService).showSuccess).toHaveBeenCalledWith('saved');
      expect(toasterFixture.nativeElement.textContent).toContain('saved');
      expect(fixture.nativeElement.querySelectorAll('.protocol-choice.is-active').length).toBe(empty ? 0 : 1);
      expect(fieldset.disabled).toBeFalse();
      expect(saveButton()).toBeNull();
      const protocolButton = fixture.nativeElement.querySelector('.protocol-choice') as HTMLButtonElement;
      expect(protocolButton.matches(':disabled')).toBeFalse();
      protocolButton.click();
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelectorAll('.protocol-choice.is-active').length).toBe(empty ? 1 : 2);
      expect(protocolButton.getAttribute('aria-pressed')).toBe('true');
      expect(component.settingsForm.dirty).toBeTrue();
      expect(saveButton()!.disabled).toBeFalse();

      http.saveUserSettings.and.returnValue(of({message: 'saved again'}));
      saveButton()!.click();
      await fixture.whenStable();
      expect(http.saveUserSettings).toHaveBeenCalledTimes(2);
      const saved = TestBed.inject(SettingsService).getUserSettings()!.checker_settings!;
      expect(profile === 'Default' ? saved.defaults.protocols : saved.rules[0].protocols).toEqual(empty ? ['http'] : ['http', 'https']);
      expect(component.settingsForm.pristine).toBeTrue();
      expect(fieldset.disabled).toBeFalse();
    });
  }
});
