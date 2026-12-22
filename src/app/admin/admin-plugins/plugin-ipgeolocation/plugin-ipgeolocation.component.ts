import {DatePipe, DecimalPipe} from '@angular/common';
import {ChangeDetectorRef, Component, OnDestroy, OnInit, signal} from '@angular/core';
import {FormBuilder, ReactiveFormsModule, Validators} from '@angular/forms';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {interval, Subject} from 'rxjs';
import {takeUntil} from 'rxjs/operators';
import {IPGeolocationPluginSettings, IPGeolocationStatus} from '../../../models/GlobalSettings';
import {HttpService} from '../../../services/http.service';
import {NotificationService} from '../../../services/notification-service.service';
import {SettingsService} from '../../../services/settings.service';
import {HasUnsavedChanges} from '../../../settings/unsaved-changes/unsaved-changes.service';
import {SaveBarComponent} from '../../../shared/save-bar/save-bar.component';
import {PasswordComponent} from '../../../shared/ui/password.component';
import {inLargerUnits} from '../../duration-label';
import {PluginHeaderComponent} from '../plugin-header/plugin-header.component';
import {PluginUsageComponent} from '../plugin-usage.component';

const DEFAULTS: IPGeolocationPluginSettings = {
  enabled: false, api_key: '', include_security: false, daily_credit_limit: 300, cache_hours: 168
};

@Component({
  selector: 'app-plugin-ipgeolocation', standalone: true,
  imports: [
    DatePipe, DecimalPipe, HlmInput, HlmSwitch, PasswordComponent, PluginHeaderComponent, PluginUsageComponent,
    ReactiveFormsModule, SaveBarComponent,
  ],
  templateUrl: './plugin-ipgeolocation.component.html',
  styleUrl: '../plugin-detail.scss'
})
export class PluginIPGeolocationComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  private destroy$ = new Subject<void>();
  status = signal<IPGeolocationStatus | null>(null);
  saved = signal<IPGeolocationPluginSettings | null>(null);
  statusError = signal('');
  saving = signal(false);
  loaded = signal(false);
  readonly form;

  constructor(private fb: FormBuilder, private settings: SettingsService, private http: HttpService,
              private notification: NotificationService, private cdr: ChangeDetectorRef) {
    this.form = this.fb.nonNullable.group({
      enabled: false, api_key: '', include_security: false,
      daily_credit_limit: [300, [Validators.required, Validators.min(1), Validators.max(100000), Validators.pattern(/^\d+$/)]],
      cache_hours: [168, [Validators.required, Validators.min(1), Validators.max(720), Validators.pattern(/^\d+$/)]]
    });
  }

  ngOnInit(): void {
    this.settings.settings$.pipe(takeUntil(this.destroy$)).subscribe(settings => {
      this.loaded.set(!!settings);
      if (!settings) { return; }
      const saved = {...DEFAULTS, ...settings.plugins.ipgeolocation};
      this.saved.set(saved);
      if (!this.form.dirty) { this.patchForm(saved); }
    });
    this.refreshStatus();
    interval(60000).pipe(takeUntil(this.destroy$)).subscribe(() => this.refreshStatus());
  }

  ngOnDestroy(): void { this.destroy$.next(); this.destroy$.complete(); }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  get missingKey(): boolean {
    const value = this.form.getRawValue();
    return value.enabled && !value.api_key.trim();
  }

  /** Security lookups cost 3 credits, so a smaller budget would never allow one. */
  get budgetTooSmall(): boolean {
    const value = this.form.getRawValue();
    return value.include_security && value.daily_credit_limit < 3;
  }

  /** Hidden while the plugin is off, unless a value in there keeps the form from being saved. */
  get showOptions(): boolean {
    return this.form.getRawValue().enabled || this.form.invalid || this.budgetTooSmall;
  }

  get cacheLabel(): string {
    const hours = this.form.getRawValue().cache_hours;
    return inLargerUnits(hours, 'hours') || `${hours} hours`;
  }

  invalid(): boolean {
    return !this.loaded() || this.form.invalid || this.missingKey || this.budgetTooSmall;
  }

  onSubmit(): void {
    if (this.invalid() || this.saving()) { return; }
    const raw = this.form.getRawValue();
    this.saving.set(true);
    this.settings.saveGlobalSettings({plugins: {ipgeolocation: {...raw, api_key: raw.api_key.trim()}}})
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: () => {
          this.form.markAsPristine(); this.saving.set(false);
          this.notification.showSuccess('IPGeolocation.io settings saved');
          this.refreshStatus(); this.cdr.markForCheck();
        },
        error: err => {
          this.saving.set(false);
          this.notification.showError(err?.error?.error ?? 'Could not save IPGeolocation.io settings');
        }
      });
  }

  discardChanges(): void {
    const saved = this.saved();
    if (saved) { this.patchForm(saved); }
  }

  refreshStatus(): void {
    this.http.getIPGeolocationStatus().pipe(takeUntil(this.destroy$)).subscribe({
      next: status => { this.status.set(status); this.statusError.set(''); },
      error: () => this.statusError.set('Status is unavailable. Check the backend connection and database migrations.')
    });
  }

  private patchForm(saved: IPGeolocationPluginSettings): void {
    this.form.reset(saved, {emitEvent: false});
    this.cdr.markForCheck();
  }
}
