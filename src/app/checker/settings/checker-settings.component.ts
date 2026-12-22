import {HlmButton} from '@spartan-ng/helm/button';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {HlmDropdownMenuImports} from '@spartan-ng/helm/dropdown-menu';
import {CdkDragDrop, DragDropModule, moveItemInArray} from '@angular/cdk/drag-drop';
import {HlmInput} from '@spartan-ng/helm/input';
import {SelectComponent} from '../../shared/ui/select.component';
import {ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, computed, effect, signal} from '@angular/core';
import {FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {RouterLink} from '@angular/router';

import {SettingsService} from '../../services/settings.service';
import {NotificationService} from '../../services/notification-service.service';
import {CheckerProtocol, CheckerSettings, TagCheckerRule, UserSettings} from '../../models/UserSettings';
import {ProxyTagService} from '../../services/proxy-tag.service';
import {ProxyTagManagerComponent} from '../../shared/proxy-tag-manager/proxy-tag-manager.component';
import {Subject} from 'rxjs';
import {filter, finalize, takeUntil} from 'rxjs/operators';
import {WorkspaceService} from '../../services/workspace.service';
import {HasUnsavedChanges} from '../../settings/unsaved-changes/unsaved-changes.service';
import {SaveBarComponent} from '../../shared/save-bar/save-bar.component';
import {formatApproximateDuration} from '../../shared/cadence-format';

/** The fields a tag rule can set itself, with their API names. The others stay as in Default. */
const RULE_FIELDS = {TransportProtocol: 'transport', Timeout: 'timeout', Retries: 'retries'} as const;
type RuleField = keyof typeof RULE_FIELDS;
const RULE_FIELD_NAMES = Object.keys(RULE_FIELDS) as RuleField[];

/** Below this almost no proxy answers in time. */
const SHORT_TIMEOUT_MS = 1000;

@Component({
  selector: 'app-checker-settings',
  standalone: true,
  imports: [HlmButton, HlmInput, HlmSwitch, HlmDropdownMenuImports, SelectComponent, ReactiveFormsModule, ProxyTagManagerComponent, DragDropModule, RouterLink, SaveBarComponent],
  templateUrl: './checker-settings.component.html',
  styleUrls: ['./checker-settings.component.scss']
})
export class CheckerSettingsComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  settingsForm: FormGroup;
  readonly selectedProfile = new FormControl<number>(0, {nonNullable: true});
  readonly saving = signal(false);
  /** False until the workspace is known, so the notice does not flash while loading. */
  readonly viewOnly = computed(() => !this.workspaces.canOperate() && !!this.workspaces.current());
  /** How often proxies are checked, worded like the Usage page, where it is changed. */
  readonly checkInterval = computed(() => {
    const allowances = this.workspaces.current()?.allowances;
    if (!allowances) { return 'Not known yet'; }
    if (allowances.needs_check_interval) { return 'No interval chosen · every hour for now'; }
    if (allowances.checks_exhausted) { return 'Stopped · monthly checks used up'; }
    const mode = allowances.requested_check_interval_seconds > 0 ? 'Fixed' : 'Automatic';
    if (!allowances.computed_at) { return `${mode} · not calculated yet`; }
    return `${mode} · ${allowances.checks_per_cycle ? formatApproximateDuration(allowances.check_interval_seconds) : 'no active proxies'}`;
  });
  settingsLoaded = false;
  readonly ruleModes: {label: string; value: TagCheckerRule['mode']}[] = [{label: 'Replace', value: 'replace'}, {label: 'Add', value: 'add'}, {label: 'Remove', value: 'remove'}];
  readonly numericFields = [
    {control: 'Timeout' as const, id: 'timeout', label: 'Timeout per attempt', unit: 'ms', min: 1, max: 65535},
    {control: 'Retries' as const, id: 'retries', label: 'Retries', unit: '', min: 0, max: 255},
  ];
  readonly protocolOptions = [
    {label: 'HTTP', control: 'HTTPProtocol', key: 'http' as CheckerProtocol},
    {label: 'HTTPS', control: 'HTTPSProtocol', key: 'https' as CheckerProtocol},
    {label: 'SOCKS4', control: 'SOCKS4Protocol', key: 'socks4' as CheckerProtocol},
    {label: 'SOCKS5', control: 'SOCKS5Protocol', key: 'socks5' as CheckerProtocol},
  ];
  readonly transportProtocolOptions = [
    {label: 'TCP', value: 'tcp'},
    {label: 'QUIC', value: 'quic'},
    {label: 'HTTP/3', value: 'http3'},
  ];
  readonly failureActionOptions = [
    {label: 'Pause', value: 'pause'},
    {label: 'Delete', value: 'delete'},
  ];
  private savedStates = new Map<number, string>();
  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private changeDetector: ChangeDetectorRef,
    private settingsService: SettingsService,
    private notification: NotificationService,
    readonly workspaces: WorkspaceService,
    readonly tags: ProxyTagService,
    private host: ElementRef<HTMLElement>,
  ) {
    this.settingsForm = this.createForm();
    this.configureAutoRemoveThresholdToggle();
    effect(() => this.syncPermissions(this.workspaces.canOperate()));
  }

  ngOnInit(): void {
    this.populateForm(this.settingsService.getUserSettings());
    this.tags.load().pipe(takeUntil(this.destroy$)).subscribe({
      next: () => this.onTagsChanged(),
      error: error => this.notification.showError(error?.error?.error ?? 'Could not load proxy tags'),
    });

    this.settingsService.userSettings$
      .pipe(
        filter((settings): settings is UserSettings => !!settings),
        takeUntil(this.destroy$)
      )
      .subscribe(settings => this.populateForm(settings));
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Compares values, so an edit that was undone by hand is no change. */
  hasUnsavedChanges(): boolean {
    return this.settingsForm.dirty && JSON.stringify([...this.profileStates()]) !== JSON.stringify([...this.savedStates]);
  }

  get rules(): FormArray<FormGroup> { return this.settingsForm.get('Rules') as FormArray<FormGroup>; }
  get tagsWithoutRule() {
    const used = new Set(this.rules.controls.map(rule => rule.get('TagID')?.value));
    return this.tags.tags().filter(tag => !used.has(tag.id));
  }
  get selectedRule(): FormGroup | undefined { return this.rules.controls.find(rule => rule.get('TagID')?.value === this.selectedProfile.value); }
  get editingDefault(): boolean { return this.selectedProfile.value === 0; }
  get profileForm(): FormGroup { return this.selectedRule ?? this.settingsForm; }
  get removeMode(): boolean { return this.selectedRule?.get('Mode')?.value === 'remove'; }
  get protocolHeading(): string {
    const mode = this.selectedRule?.get('Mode')?.value;
    return mode === 'replace' ? 'Use only these protocols' : mode === 'add' ? 'Also check these protocols' : mode === 'remove' ? 'Stop checking these protocols' : 'Protocols';
  }
  get protocolMark(): 'check' | 'plus' | 'minus' {
    const mode = this.selectedRule?.get('Mode')?.value;
    return mode === 'remove' ? 'minus' : mode === 'add' ? 'plus' : 'check';
  }
  get defaultProtocolList(): string {
    const labels = this.protocolOptions.filter(p => this.settingsForm.get(p.control)?.value).map(p => p.label);
    if (labels.length === 0) { return 'no protocols'; }
    return labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
  }
  get unsavedSummary(): string {
    const names = [...this.profileStates()]
      .filter(([id, state]) => state !== this.savedStates.get(id))
      .map(([id]) => id === 0 ? 'Default' : this.tagName(id));
    if (names.length === 0) { return 'Unsaved changes to tag rules'; }
    if (this.rules.length === 0 && this.savedStates.size === 1) { return 'You have unsaved changes.'; }
    if (names.length > 3) { return `Unsaved changes to ${names.length} profiles`; }
    return `Unsaved changes to ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`}`;
  }
  /** Protocols the shown profile leaves out completely, so its proxies are not checked. */
  get checksNothing(): boolean {
    const mode = this.selectedRule?.get('Mode')?.value ?? 'replace';
    return mode === 'replace' && !this.protocolOptions.some(p => this.profileForm.get(p.control)?.value);
  }
  get shownProfileInvalid(): boolean { return this.profileInvalid(this.selectedProfile.value); }
  /** The backend refuses to save a profile that would check SOCKS over QUIC or HTTP/3. */
  socksWithoutTcp(rule: FormGroup | undefined): boolean {
    const mode = rule?.get('Mode')?.value;
    const inherited = !rule?.get('OwnFields')?.value.includes('TransportProtocol');
    if (mode === 'remove' || (inherited ? this.settingsForm : rule!).get('TransportProtocol')?.value === 'tcp') { return false; }
    const profiles = mode === 'add' ? [this.settingsForm, rule!] : [rule ?? this.settingsForm];
    return profiles.some(profile => profile.get('SOCKS4Protocol')?.value || profile.get('SOCKS5Protocol')?.value);
  }
  get timeoutTooShort(): boolean {
    const timeout = this.profileForm.get('Timeout');
    return !this.inherits('Timeout') && !timeout?.invalid && timeout?.value < SHORT_TIMEOUT_MS;
  }
  get totalAttempts(): number { return Number(this.effectiveValue('Retries')) + 1; }
  get configuredAttemptWindow(): string {
    const timeout = Number(this.effectiveValue('Timeout'));
    const milliseconds = Math.max(0, timeout * this.totalAttempts);
    if (milliseconds < 1000) { return `${Math.round(milliseconds)} ms`; }
    const seconds = milliseconds / 1000;
    return seconds < 60 ? `${Number(seconds.toFixed(seconds >= 10 ? 0 : 1))} sec` : `${Number((seconds / 60).toFixed(1))} min`;
  }
  tagName(id: number): string { return this.tags.tags().find(tag => tag.id === id)?.name ?? `Tag ${id}`; }
  tagColor(id: number): string { return this.tags.tags().find(tag => tag.id === id)?.color ?? 'var(--muted-foreground)'; }
  transportLabel(value: string | null | undefined): string { return this.transportProtocolOptions.find(option => option.value === value)?.label ?? 'TCP'; }
  transportHint(value: string | null | undefined): string {
    if (value === 'quic') { return 'HTTP/3 with datagrams. Proxy and judge both need HTTP/3.'; }
    if (value === 'http3') { return 'HTTP/3 over QUIC streams. Proxy and judge both need HTTP/3.'; }
    return 'Works with the most proxies and judges.';
  }
  rangeError(control: string, min: number, max: number): string | null {
    return this.profileForm.get(control)?.invalid ? `Enter a whole number from ${min} to ${max}.` : null;
  }
  inherits(field: RuleField): boolean {
    return !!this.selectedRule && !this.selectedRule.get('OwnFields')?.value.includes(field);
  }
  private effectiveValue(field: RuleField): unknown {
    return (this.inherits(field) ? this.settingsForm : this.profileForm).get(field)?.value;
  }

  selectProfile(id: number): void { this.selectedProfile.setValue(id); }

  toggleProtocol(controlName: string): void {
    if (!this.workspaces.canOperate() || this.saving()) { return; }
    const control = this.profileForm.get(controlName);
    control?.setValue(!control.value);
    control?.markAsDirty();
  }
  setInherited(field: RuleField, inherit: boolean): void {
    const rule = this.selectedRule;
    if (!this.workspaces.canOperate() || !rule || this.removeMode) { return; }
    const own = rule.get('OwnFields')!;
    own.setValue(own.value.filter((name: RuleField) => name !== field).concat(inherit ? [] : [field]));
    own.markAsDirty();
    if (!inherit) { rule.get(field)!.setValue(this.settingsForm.get(field)?.value); }
    this.syncRuleFields(rule);
    // The button that was used is replaced, so focus moves to what took its place.
    this.focusAfterRender(inherit ? `#change-${field}` : `[data-field="${field}"] :is(input, app-select button)`);
  }
  addRule(): void {
    if (!this.workspaces.canOperate() || this.editingDefault || this.selectedRule) { return; }
    const rule = this.ruleForm({tag_id: this.selectedProfile.value, mode: 'replace', protocols: this.neutralProtocols('replace')});
    this.rules.push(rule);
    rule.markAsDirty();
  }
  addRuleFor(tagId: number): void {
    if (!this.workspaces.canOperate()) { return; }
    this.selectedProfile.setValue(tagId);
    this.addRule();
    // On a phone the new tab can be outside the strip.
    this.afterRender(`#profile-tab-${tagId}`, tab => tab.scrollIntoView({block: 'nearest', inline: 'nearest'}));
  }
  setMode(mode: TagCheckerRule['mode']): void {
    const rule = this.selectedRule;
    const control = rule?.get('Mode');
    if (!this.workspaces.canOperate() || !rule || !control || control.value === mode) { return; }
    // Ticks that change nothing would mean something else in the new mode, such as "check nothing" in Remove.
    const neutral = String(this.selectedProtocols(rule)) === String(this.neutralProtocols(control.value));
    control.setValue(mode);
    control.markAsDirty();
    if (neutral) {
      const protocols = this.neutralProtocols(mode);
      this.protocolOptions.forEach(p => rule.get(p.control)?.setValue(protocols.includes(p.key)));
    }
  }
  removeRule(): void {
    if (!this.workspaces.canOperate() || !this.selectedRule) { return; }
    this.rules.removeAt(this.rules.controls.indexOf(this.selectedRule));
    this.rules.markAsDirty();
    this.selectedProfile.setValue(0);
    this.focusAfterRender(this.rules.length ? '.profile-tab' : '.add-rule-button');
  }
  /** Moves a tag rule in the priority order. The first rule has the highest priority and applies last. */
  moveRule(from: number, to: number): void {
    if (!this.workspaces.canOperate() || from === to || from < 0 || to < 0 || from >= this.rules.length || to >= this.rules.length) { return; }
    const order = [...this.rules.controls];
    moveItemInArray(order, from, to);
    this.settingsForm.setControl('Rules', this.fb.array(order));
    this.rules.markAsDirty();
  }
  moveRuleByKey(event: Event, from: number, to: number): void {
    event.preventDefault();
    this.moveRule(from, to);
    // Moving the tab in the page drops its focus.
    this.focusAfterRender(`#${(event.currentTarget as HTMLElement).id}`);
  }
  dropRule(event: CdkDragDrop<unknown>): void {
    if (!event.isPointerOverContainer) { return; }
    this.moveRule(event.previousIndex, event.currentIndex);
  }
  discardChanges(): void {
    if (this.saving()) { return; }
    this.populateForm(this.settingsService.getUserSettings(), true);
    if (!this.editingDefault && !this.selectedRule) { this.selectedProfile.setValue(0); }
  }
  onTagsChanged(): void {
    const ids = new Set(this.tags.tags().map(tag => tag.id));
    for (let i = this.rules.length - 1; i >= 0; i--) {
      if (!ids.has(this.rules.at(i).get('TagID')?.value)) { this.rules.removeAt(i); this.rules.markAsDirty(); }
    }
    if (!this.editingDefault && !this.selectedRule) { this.selectedProfile.setValue(0); }
  }
  private selectedProtocols(profile: FormGroup): CheckerProtocol[] {
    return this.protocolOptions.filter(p => profile.get(p.control)?.value).map(p => p.key);
  }
  /** The ticks with which a rule in this mode checks the same protocols as Default. */
  private neutralProtocols(mode: TagCheckerRule['mode']): CheckerProtocol[] {
    return mode === 'replace' ? this.selectedProtocols(this.settingsForm) : [];
  }
  private wholeNumber(min: number, max: number) {
    return [Validators.required, Validators.min(min), Validators.max(max), Validators.pattern(/^\d+$/)];
  }
  private profileControls(protocols: readonly CheckerProtocol[], transport: string | null, timeout: number | null, retries: number | null) {
    return {
      ...Object.fromEntries(this.protocolOptions.map(p => [p.control, [protocols.includes(p.key)]])),
      TransportProtocol: [transport, Validators.required],
      Timeout: [timeout, this.wholeNumber(1, 65535)],
      Retries: [retries, this.wholeNumber(0, 255)],
    };
  }
  private ruleForm(rule: TagCheckerRule): FormGroup {
    const group = this.fb.group({
      TagID: [rule.tag_id],
      Mode: [rule.mode],
      // Kept apart from the values, because a field that was just emptied is not "as in Default".
      OwnFields: [RULE_FIELD_NAMES.filter(field => rule[RULE_FIELDS[field]] != null)],
      ...this.profileControls(rule.protocols, rule.transport ?? null, rule.timeout ?? null, rule.retries ?? null),
    });
    group.get('Mode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => this.syncRuleFields(group));
    this.syncRuleFields(group);
    return group;
  }
  /** Disables the fields a rule does not use, so they are never what keeps it from being saved. */
  private syncRuleFields(rule: FormGroup): void {
    const editable = rule.get('Mode')?.value !== 'remove' && this.workspaces.canOperate();
    for (const field of RULE_FIELD_NAMES) {
      const used = editable && rule.get('OwnFields')?.value.includes(field);
      rule.get(field)?.[used ? 'enable' : 'disable']({emitEvent: false});
    }
  }
  serializeProfiles(): CheckerSettings {
    const values = this.settingsForm.getRawValue();
    const rules: TagCheckerRule[] = this.rules.controls.map(group => {
      const fields = group.getRawValue();
      const own = fields.Mode === 'remove' ? [] : RULE_FIELD_NAMES.filter(field => fields.OwnFields.includes(field));
      return {
        tag_id: fields.TagID, mode: fields.Mode, protocols: this.selectedProtocols(group),
        ...Object.fromEntries(own.map(field => [RULE_FIELDS[field], fields[field]])),
      };
    });
    return {defaults: {protocols: this.selectedProtocols(this.settingsForm), transport: values.TransportProtocol, timeout: Number(values.Timeout), retries: Number(values.Retries)}, rules};
  }
  /** What would be saved, per profile. Default has the ID 0. */
  private profileStates(): Map<number, string> {
    const {Rules, ...defaults} = this.settingsForm.getRawValue();
    return new Map([
      [0, JSON.stringify(defaults)],
      ...this.serializeProfiles().rules.map(rule => [rule.tag_id, JSON.stringify(rule)] as const),
    ]);
  }
  private createForm(): FormGroup {
    return this.fb.group({
      ...this.profileControls(['https'], 'tcp', 7500, 2),
      Rules: this.fb.array([]),
      UseHttpsForSocks: [true],
      AutoRemoveFailingProxies: [false],
      AutoRemoveFailureThreshold: [3, this.wholeNumber(1, 255)],
      FailureAction: ['pause'],
    });
  }
  private populateForm(settings: UserSettings | undefined, force = false): void {
    // Settings can arrive again while the user is editing or saving. Their edits stay.
    if (!settings || (this.hasUnsavedChanges() && !force)) { return; }
    const defaults = settings.checker_settings?.defaults ?? {
      protocols: this.protocolOptions.filter(p => settings[p.key + '_protocol' as keyof UserSettings]).map(p => p.key),
      transport: settings.transport_protocol || 'tcp', timeout: settings.timeout, retries: settings.retries,
    };
    this.settingsForm.patchValue({
      ...Object.fromEntries(this.protocolOptions.map(p => [p.control, defaults.protocols.includes(p.key)])),
      Timeout: defaults.timeout, Retries: defaults.retries, TransportProtocol: defaults.transport,
      UseHttpsForSocks: settings.UseHttpsForSocks,
      AutoRemoveFailingProxies: settings.auto_remove_failing_proxies,
      AutoRemoveFailureThreshold: settings.auto_remove_failure_threshold,
      FailureAction: settings.failure_action === 'delete' ? 'delete' : 'pause',
    });
    this.settingsForm.setControl('Rules', this.fb.array((settings.checker_settings?.rules ?? []).map(rule => this.ruleForm(rule))));
    if (!this.workspaces.canOperate()) { this.settingsForm.disable({emitEvent: false}); }
    this.savedStates = this.profileStates();
    this.settingsForm.markAsPristine();
    this.settingsLoaded = true;
    this.changeDetector.markForCheck();
  }
  onSubmit(): void {
    if (!this.workspaces.canOperate() || this.saving() || !this.settingsLoaded) { return; }
    if (this.profileIds.some(id => this.profileInvalid(id))) { this.showInvalidProfile(); return; }
    const payload = {...this.settingsForm.getRawValue(), checker_settings: this.serializeProfiles()};
    this.saving.set(true);
    this.settingsService.saveUserSettings(payload).pipe(
      takeUntil(this.destroy$),
      finalize(() => this.saving.set(false)),
    ).subscribe({
      next: resp => {
        this.notification.showSuccess(resp.message);
        this.populateForm({...this.settingsService.getUserSettings()!, checker_settings: payload.checker_settings}, true);
      },
      error: err => {
        this.settingsForm.markAsDirty();
        this.notification.showError(err?.error?.message ?? err?.error?.error ?? 'Failed to save settings!');
      }
    });
  }

  private get profileIds(): number[] { return [0, ...this.rules.controls.map(rule => rule.get('TagID')?.value)]; }
  private profileInvalid(id: number): boolean {
    const rule = this.rules.controls.find(candidate => candidate.get('TagID')?.value === id);
    if (id !== 0) { return !!rule && (rule.invalid || this.socksWithoutTcp(rule)); }
    return Object.entries(this.settingsForm.controls).some(([name, control]) => name !== 'Rules' && control.invalid)
      || this.socksWithoutTcp(undefined);
  }
  /** The save bar finds invalid fields on the page. This opens the profile when they are on another tab. */
  private showInvalidProfile(): void {
    this.selectProfile([this.selectedProfile.value, ...this.profileIds].find(id => this.profileInvalid(id)) ?? 0);
    this.changeDetector.markForCheck();
    this.focusAfterRender('input.ng-invalid, [data-invalid] button');
  }
  private focusAfterRender(selector: string): void {
    this.afterRender(selector, element => element.focus());
  }
  private afterRender(selector: string, action: (element: HTMLElement) => void): void {
    setTimeout(() => {
      const element = this.host.nativeElement.querySelector<HTMLElement>(selector);
      if (element) { action(element); }
    });
  }

  private syncPermissions(canOperate: boolean): void {
    if (!canOperate) { this.settingsForm.disable({emitEvent: false}); return; }
    this.settingsForm.enable({emitEvent: false});
    this.rules.controls.forEach(rule => this.syncRuleFields(rule));
    if (!this.settingsForm.get('AutoRemoveFailingProxies')?.value) {
      this.settingsForm.get('AutoRemoveFailureThreshold')?.disable({emitEvent: false});
      this.settingsForm.get('FailureAction')?.disable({emitEvent: false});
    }
  }

  private configureAutoRemoveThresholdToggle(): void {
    const autoRemoveControl = this.settingsForm.get('AutoRemoveFailingProxies');
    const thresholdControl = this.settingsForm.get('AutoRemoveFailureThreshold');
    const actionControl = this.settingsForm.get('FailureAction');

    if (!autoRemoveControl || !thresholdControl || !actionControl) {
      return;
    }

    const syncThresholdState = (isEnabled: boolean): void => {
      if (isEnabled && this.workspaces.canOperate()) {
        thresholdControl.enable({emitEvent: false});
        actionControl.enable({emitEvent: false});
      } else {
        // The number is hidden from here on, so an unfinished one goes back to what is stored.
        if (thresholdControl.invalid) {
          thresholdControl.setValue(this.settingsService.getUserSettings()?.auto_remove_failure_threshold ?? 3);
        }
        thresholdControl.disable({emitEvent: false});
        actionControl.disable({emitEvent: false});
      }
    };

    syncThresholdState(!!autoRemoveControl.value);

    autoRemoveControl.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(value => syncThresholdState(!!value));
  }
}
