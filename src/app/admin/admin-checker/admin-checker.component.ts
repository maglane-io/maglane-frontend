import {DecimalPipe} from '@angular/common';
import {ChangeDetectorRef, Component, OnDestroy, OnInit, signal, viewChild} from '@angular/core';
import {FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {Subject} from 'rxjs';
import {filter, finalize, takeUntil} from 'rxjs/operators';

import {createJudgeGroup, hasMarkedJudges, serializeJudges, uniqueJudges} from '../../checker/judges/judge-form';
import {JudgeListComponent} from '../../checker/judges/judge-list/judge-list.component';
import {GlobalSettings} from '../../models/GlobalSettings';
import {NotificationService} from '../../services/notification-service.service';
import {SettingsService} from '../../services/settings.service';
import {HasUnsavedChanges} from '../../settings/unsaved-changes/unsaved-changes.service';
import {formatApproximateDuration} from '../../shared/cadence-format';
import {DurationInputComponent} from '../../shared/duration-input/duration-input.component';
import {SaveBarComponent} from '../../shared/save-bar/save-bar.component';
import {ConfirmDialogComponent} from '../../shared/ui/confirm-dialog.component';
import {ConfirmationService} from '../../shared/ui/confirmation.service';
import {formValue, MAX_THREADS, valuesToSave, wholeNumber} from '../../shared/number-fields';

/** Shown and saved for fields the backend does not send. */
const DEFAULTS = {
  dynamic_threads: false,
  threads: 250,
  max_threads: 250,
  save_responses: true,
  retries: 2,
  timeout: 7500,
  monthly_checks_per_workspace: 1_500_000,
  unlimited_monthly_checks: false,
  judge_timer: {days: 0, hours: 0, minutes: 30, seconds: 0},
  use_https_for_socks: true,
};

@Component({
  selector: 'app-admin-checker',
  standalone: true,
  imports: [
    DecimalPipe,
    HlmButton,
    HlmInput,
    HlmSwitch,
    ReactiveFormsModule,
    ConfirmDialogComponent,
    DurationInputComponent,
    JudgeListComponent,
    SaveBarComponent,
  ],
  providers: [ConfirmationService],
  templateUrl: './admin-checker.component.html',
  styleUrl: './admin-checker.component.scss',
})
export class AdminCheckerComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly settingsForm: FormGroup;
  readonly protocolOptions = [
    {label: 'HTTP', control: 'http'},
    {label: 'HTTPS', control: 'https'},
    {label: 'SOCKS4', control: 'socks4'},
    {label: 'SOCKS5', control: 'socks5'},
  ];
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly requeueing = signal(false);
  readonly maxThreads = MAX_THREADS;

  private readonly judgeList = viewChild(JudgeListComponent);
  private savedSettings?: GlobalSettings;
  private savedValue = '';
  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private changeDetector: ChangeDetectorRef,
    private settingsService: SettingsService,
    private notification: NotificationService,
    private confirmationService: ConfirmationService,
  ) {
    this.settingsForm = this.createForm();
  }

  ngOnInit(): void {
    this.settingsForm.get('dynamic_threads')!.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(dynamic => this.updateThreadControlState(!!dynamic));
    this.settingsForm.get('unlimited_monthly_checks')!.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(unlimited => this.updateMonthlyAllowanceControlState(!!unlimited));

    this.settingsService.settings$
      .pipe(filter((settings): settings is GlobalSettings => !!settings), takeUntil(this.destroy$))
      .subscribe(settings => {
        this.savedSettings = settings;
        // Settings can arrive again while the user is editing. Their edits stay.
        if (!this.hasUnsavedChanges()) {
          this.populate(settings);
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  hasUnsavedChanges(): boolean {
    return this.settingsForm.dirty && formValue(this.settingsForm) !== this.savedValue;
  }

  get judges(): FormArray<FormGroup> {
    return this.settingsForm.get('judges') as FormArray<FormGroup>;
  }

  get dynamicThreads(): boolean {
    return this.settingsForm.get('dynamic_threads')?.value === true;
  }

  get unlimitedMonthlyChecks(): boolean {
    return this.settingsForm.get('unlimited_monthly_checks')?.value === true;
  }

  get monthlyChecks(): number {
    return Number(this.settingsForm.get('monthly_checks_per_workspace')?.value);
  }

  /** How often the allowance covers 1,000 proxies on one protocol in a 30-day month. */
  get cadenceExample(): string {
    return formatApproximateDuration(Math.max(60, (30 * 24 * 3600 * 1000) / this.monthlyChecks));
  }

  get noProtocols(): boolean {
    return !this.protocolOptions.some(({control}) => this.settingsForm.get(`protocols.${control}`)?.value);
  }

  get hostSummary(): string {
    const responses = this.settingsForm.get('save_responses')?.value ? 'saved' : 'not saved';
    const lookup = String(this.settingsForm.get('iplookup')?.value ?? '').trim();
    return `Responses ${responses} · Public IP from ${lookup.replace(/^https?:\/\//, '') || 'no service'}`;
  }

  /** Whether the page shows an error. */
  get hasErrors(): boolean {
    return hasMarkedJudges(this.judges)
      || Object.entries(this.settingsForm.controls).some(([name, control]) => name !== 'judges' && control.invalid);
  }

  numberError(name: string): string | null {
    return this.settingsForm.get(name)?.errors?.['wholeNumber'] ?? null;
  }

  setDynamicThreads(dynamic: boolean): void {
    const control = this.settingsForm.get('dynamic_threads');
    if (!control || control.value === dynamic) {
      return;
    }
    control.setValue(dynamic);
    control.markAsDirty();
  }

  setLimitedMonthlyChecks(limited: boolean): void {
    const control = this.settingsForm.get('unlimited_monthly_checks');
    const unlimited = !limited;
    if (!control || control.value === unlimited) {
      return;
    }
    control.setValue(unlimited);
    control.markAsDirty();
  }

  toggleProtocol(controlName: string): void {
    const control = this.settingsForm.get(`protocols.${controlName}`);
    if (!control) {
      return;
    }
    control.setValue(!control.value);
    control.markAsDirty();
  }

  get lookupInvalid(): boolean {
    return !!this.settingsForm.get('iplookup')?.invalid;
  }

  discardChanges(): void {
    if (this.savedSettings && !this.saving()) {
      this.populate(this.savedSettings);
    }
  }

  onSubmit(): void {
    if (!this.loaded() || this.saving()) {
      return;
    }
    if (this.settingsForm.invalid) {
      this.judgeList()?.showErrors();
      return;
    }

    this.saving.set(true);
    this.settingsService
      .saveGlobalSettings({...valuesToSave(this.settingsForm), judges: serializeJudges(this.judges)})
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: resp => {
          this.notification.showSuccess(resp.message);
          // The service has already pushed the saved settings back through settings$.
          this.populate(this.savedSettings!);
        },
        error: err => {
          console.error('Error saving settings:', err);
          const reason = err?.error?.message ?? err?.error?.error ?? 'Failed to save settings!';
          this.notification.showError(reason);
        },
      });
  }

  confirmRequeueAllProxies(): void {
    if (this.requeueing()) {
      return;
    }

    this.confirmationService.confirm({
      header: 'Requeue all proxies?',
      message: 'Every queued proxy gets a new check time based on the saved checker settings.'
        + (this.hasUnsavedChanges() ? ' The unsaved changes on this page are not used.' : ''),
      acceptLabel: 'Requeue all proxies',
      destructive: false,
      accept: () => this.requeueAllProxies(),
    });
  }

  private requeueAllProxies(): void {
    this.requeueing.set(true);
    this.settingsService.requeueAllProxies()
      .pipe(finalize(() => this.requeueing.set(false)))
      .subscribe({
        next: resp => {
          const count = Number(resp?.proxy_count ?? 0);
          const suffix = Number.isFinite(count) ? ` (${count} proxies)` : '';
          this.notification.showSuccess(`${resp?.message ?? 'Queued proxies were requeued successfully'}${suffix}`);
        },
        error: err => {
          this.notification.showError(err?.error?.message ?? err?.error?.error ?? 'Failed to requeue all proxies.');
        },
      });
  }

  private createForm(): FormGroup {
    return this.fb.group({
      dynamic_threads: [DEFAULTS.dynamic_threads],
      threads: [DEFAULTS.threads, wholeNumber(1, MAX_THREADS)],
      max_threads: [DEFAULTS.max_threads, wholeNumber(1, MAX_THREADS)],
      save_responses: [DEFAULTS.save_responses],
      retries: [DEFAULTS.retries, wholeNumber(0)],
      timeout: [DEFAULTS.timeout, wholeNumber(1)],
      protocols: this.fb.group({http: [false], https: [true], socks4: [false], socks5: [false]}),
      monthly_checks_per_workspace: [DEFAULTS.monthly_checks_per_workspace, wholeNumber(1)],
      unlimited_monthly_checks: [DEFAULTS.unlimited_monthly_checks],
      judge_timer: [DEFAULTS.judge_timer],
      judges: this.fb.array<FormGroup>([], uniqueJudges),
      use_https_for_socks: [DEFAULTS.use_https_for_socks],
      iplookup: ['', Validators.required],
    });
  }

  private populate({checker, protocols}: GlobalSettings): void {
    const sent = Object.fromEntries(Object.entries(checker).filter(([, value]) => value != null)) as Partial<GlobalSettings['checker']>;
    this.settingsForm.patchValue({
      ...DEFAULTS,
      max_threads: sent.threads ?? DEFAULTS.max_threads,
      ...sent,
      iplookup: sent.ip_lookup ?? '',
      judges: [],
      protocols,
    });
    this.judges.clear();
    (sent.judges ?? []).forEach(judge => this.judges.push(createJudgeGroup(this.fb, judge)));

    this.savedValue = formValue(this.settingsForm);
    this.settingsForm.markAsPristine();
    this.settingsForm.markAsUntouched();
    this.loaded.set(true);
    this.changeDetector.markForCheck();
  }

  /** The fields of the other mode are hidden, so they are disabled and never keep the page from being saved. */
  private updateThreadControlState(dynamic: boolean): void {
    for (const name of ['max_threads', 'timeout', 'retries']) {
      this.settingsForm.get(name)?.[dynamic ? 'enable' : 'disable']({emitEvent: false});
    }
    this.settingsForm.get('threads')?.[dynamic ? 'disable' : 'enable']({emitEvent: false});
  }

  private updateMonthlyAllowanceControlState(unlimited: boolean): void {
    const control = this.settingsForm.get('monthly_checks_per_workspace');
    if (unlimited) {
      control?.disable({emitEvent: false});
    } else {
      control?.enable({emitEvent: false});
    }
  }
}
