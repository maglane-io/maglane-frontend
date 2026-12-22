import {DecimalPipe} from '@angular/common';
import {ChangeDetectorRef, Component, OnDestroy, OnInit, signal, viewChild} from '@angular/core';
import {AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmCheckbox} from '@spartan-ng/helm/checkbox';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {Subject} from 'rxjs';
import {filter, finalize, takeUntil} from 'rxjs/operators';

import {GlobalSettings} from '../../models/GlobalSettings';
import {NotificationService} from '../../services/notification-service.service';
import {SettingsService} from '../../services/settings.service';
import {HasUnsavedChanges} from '../../settings/unsaved-changes/unsaved-changes.service';
import {secondsToDuration} from '../../shared/duration-input/duration-input.component';
import {SaveBarComponent} from '../../shared/save-bar/save-bar.component';
import {ConfirmDialogComponent} from '../../shared/ui/confirm-dialog.component';
import {ConfirmationService} from '../../shared/ui/confirmation.service';
import {formValue, MAX_THREADS, valuesToSave, wholeNumber} from '../../shared/number-fields';
import {durationLabel} from '../duration-label';
import {EntryListComponent} from '../entry-list/entry-list.component';
import {countProblems, EntryProblems, findSourceProblems} from '../entry-list/entry-problems';

@Component({
  selector: 'app-admin-scraper',
  standalone: true,
  imports: [
    DecimalPipe,
    HlmButton,
    HlmInput,
    HlmSwitch,
    HlmCheckbox,
    ConfirmDialogComponent,
    EntryListComponent,
    ReactiveFormsModule,
    SaveBarComponent,
  ],
  providers: [ConfirmationService],
  templateUrl: './admin-scraper.component.html',
  styleUrl: './admin-scraper.component.scss',
})
export class AdminScraperComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly settingsForm: FormGroup;
  readonly saving = signal(false);
  readonly requeueing = signal(false);
  readonly maxThreads = MAX_THREADS;
  settingsLoaded = false;
  sourceProblems: EntryProblems = [];

  private readonly sourceList = viewChild(EntryListComponent);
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
    this.settingsForm = this.createDefaultForm();
  }

  ngOnInit(): void {
    this.settingsForm.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.syncDependentFields();
      this.updateSourceProblems();
    });

    this.settingsService.settings$
      .pipe(
        filter((settings): settings is GlobalSettings => !!settings),
        takeUntil(this.destroy$),
      )
      .subscribe(settings => {
        this.savedSettings = settings;
        if (!this.hasUnsavedChanges()) {
          this.updateFormWithSettings(settings);
        }
        this.updateSourceProblems();
        this.settingsLoaded = true;
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  hasUnsavedChanges(): boolean {
    return this.settingsForm.dirty && (formValue(this.settingsForm) !== this.savedValue || !!this.sourceList()?.hasDraft());
  }

  private createDefaultForm(): FormGroup {
    const threads = wholeNumber(1, MAX_THREADS);
    return this.fb.group({
      scraper_dynamic_threads: [true],
      scraper_threads: [{value: 250, disabled: true}, threads],
      scraper_max_threads: [500, threads],
      scraper_retries: [2, wholeNumber(0, 100)],
      scraper_timeout: [7500, wholeNumber(1000, 60000)],
      scraper_respect_robots_txt: [true],
      monthly_scrapes_per_workspace: [3000, wholeNumber(1)],
      unlimited_monthly_scrapes: [false],
      scrape_sites: this.fb.array<FormControl<string>>([]),
      proxy_limit_enabled: [false],
      proxy_limit_max_per_user: [{value: 0, disabled: true}, wholeNumber(0, 1000000)],
      proxy_limit_exclude_admins: [{value: true, disabled: true}],
    });
  }

  private updateFormWithSettings(settings: GlobalSettings): void {
    const {scraper, proxy_limits} = settings;
    this.settingsForm.patchValue(
      {
        scraper_dynamic_threads: scraper.dynamic_threads,
        scraper_threads: scraper.threads,
        scraper_max_threads: scraper.max_threads ?? scraper.threads ?? 500,
        scraper_retries: scraper.retries,
        scraper_timeout: scraper.timeout,
        scraper_respect_robots_txt: scraper.respect_robots_txt ?? true,
        monthly_scrapes_per_workspace: scraper.monthly_scrapes_per_workspace ?? 3000,
        unlimited_monthly_scrapes: scraper.unlimited_monthly_scrapes ?? false,
        proxy_limit_enabled: proxy_limits.enabled,
        proxy_limit_max_per_user: proxy_limits.max_per_user,
        proxy_limit_exclude_admins: proxy_limits.exclude_admins,
      },
      {emitEvent: false},
    );

    this.scrapeSites.clear({emitEvent: false});
    (scraper.scrape_sites ?? [])
      .filter(site => site.trim().length > 0)
      .forEach(site => this.scrapeSites.push(this.fb.nonNullable.control(site), {emitEvent: false}));

    this.syncDependentFields();
    this.updateSourceProblems();
    this.savedValue = formValue(this.settingsForm);
    this.settingsForm.markAsPristine();
  }

  /** Fields the current choices hide are disabled, so a leftover value in them never blocks saving. */
  private syncDependentFields(): void {
    const setEnabled = (name: string, enabled: boolean) => {
      const control = this.field(name);
      if (control.enabled !== enabled) {
        control[enabled ? 'enable' : 'disable']({emitEvent: false});
      }
    };
    setEnabled('scraper_threads', !this.dynamicThreads);
    setEnabled('scraper_max_threads', this.dynamicThreads);
    setEnabled('scraper_retries', this.dynamicThreads);
    setEnabled('monthly_scrapes_per_workspace', !this.unlimitedMonthlyScrapes);
    setEnabled('proxy_limit_max_per_user', this.proxyLimitEnabled);
    setEnabled('proxy_limit_exclude_admins', this.proxyLimitEnabled);
  }

  private updateSourceProblems(): void {
    this.sourceProblems = findSourceProblems(this.scrapeSites.getRawValue(), this.savedSettings?.website_blacklist ?? []);
    this.changeDetector.markForCheck();
  }

  private field(name: string): AbstractControl {
    return this.settingsForm.get(name)!;
  }

  numberError(name: string): string | null {
    return this.field(name).errors?.['wholeNumber'] ?? null;
  }

  choose(name: 'scraper_dynamic_threads' | 'unlimited_monthly_scrapes', value: boolean): void {
    const control = this.field(name);
    if (control.value !== value) {
      control.markAsDirty();
      control.setValue(value);
    }
  }

  get dynamicThreads(): boolean {
    return this.field('scraper_dynamic_threads').value === true;
  }

  get scrapeSites(): FormArray<FormControl<string>> {
    return this.field('scrape_sites') as FormArray<FormControl<string>>;
  }

  get unlimitedMonthlyScrapes(): boolean {
    return this.field('unlimited_monthly_scrapes').value === true;
  }

  get proxyLimitEnabled(): boolean {
    return this.field('proxy_limit_enabled').value === true;
  }

  get monthlyScrapes(): number {
    return Number(this.field('monthly_scrapes_per_workspace').value);
  }

  /** How often the allowance covers ten sources in a 30-day month, at the 15-minute floor. */
  get monthlyScrapesInterval(): string {
    const seconds = Math.max(15 * 60, (30 * 24 * 3600 * 10) / this.monthlyScrapes);
    const step = seconds < 24 * 3600 ? 60 : 3600;
    return durationLabel(secondsToDuration(Math.round(seconds / step) * step));
  }

  get hasProblems(): boolean {
    return this.settingsForm.invalid || countProblems(this.sourceProblems) > 0;
  }

  discardChanges(): void {
    if (this.savedSettings) {
      this.updateFormWithSettings(this.savedSettings);
    }
    this.sourceList()?.clearDraft();
  }

  onSubmit(): void {
    if (this.saving() || !this.settingsLoaded || this.hasProblems) {
      return;
    }

    this.saving.set(true);
    this.settingsService
      .saveGlobalSettings(valuesToSave(this.settingsForm))
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: resp => {
          this.notification.showSuccess(resp.message);
          // The service has already pushed the saved settings back through settings$.
          this.updateFormWithSettings(this.savedSettings!);
        },
        error: err => {
          console.error('Error saving settings:', err);
          const reason = err?.error?.message ?? err?.error?.error ?? 'Unknown error';
          this.notification.showError('Failed to save settings: ' + reason);
        },
      });
  }

  confirmRequeueAllScrapeSources(): void {
    this.confirmationService.confirm({
      header: 'Requeue all sources?',
      message: 'Every queued source in every workspace gets a new scrape time from the saved settings. '
        + 'That can be sooner or later than planned now.',
      acceptLabel: 'Requeue all sources',
      destructive: false,
      accept: () => this.requeueAllScrapeSources(),
    });
  }

  private requeueAllScrapeSources(): void {
    this.requeueing.set(true);

    this.settingsService
      .requeueAllScrapeSources()
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => this.requeueing.set(false)),
      )
      .subscribe({
        next: resp => {
          const count = Number(resp?.source_count ?? 0);
          const suffix = Number.isFinite(count) ? ` (${count} sources)` : '';
          this.notification.showSuccess(`${resp?.message ?? 'Queued scrape sources were requeued successfully'}${suffix}`);
        },
        error: err => {
          const reason = err?.error?.message ?? err?.error?.error ?? 'Failed to requeue all scrape sources.';
          this.notification.showError(reason);
        },
      });
  }
}
