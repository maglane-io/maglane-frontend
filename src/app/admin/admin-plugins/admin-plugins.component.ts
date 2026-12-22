import {formatNumber} from '@angular/common';
import {Component, computed, inject, LOCALE_ID, OnDestroy, OnInit, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {interval, Observable, Subject} from 'rxjs';
import {startWith, takeUntil} from 'rxjs/operators';
import {GlobalSettings, IPGeolocationStatus, SearXNGStatus} from '../../models/GlobalSettings';
import {HttpService} from '../../services/http.service';
import {SettingsService} from '../../services/settings.service';
import {formatTimeAgo} from '../../shared/time-ago';
import {PluginDefinition, PluginId, PLUGINS} from './plugins';

export interface PluginState {
  tone: 'off' | 'good' | 'warn' | 'bad';
  label: string;
  /** How it is doing, such as the quota left today. */
  detail?: string;
}

const NEEDS: Readonly<Record<PluginId, string>> = {
  geolite: 'Needs license key',
  abuseipdb: 'Needs API key',
  ipgeolocation: 'Needs API key',
  searxng: 'Needs setup',
};

const on = (detail: string): PluginState => ({tone: 'good', label: 'On', detail});

@Component({
  selector: 'app-admin-plugins',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './admin-plugins.component.html',
  styleUrl: './admin-plugins.component.scss'
})
export class AdminPluginsComponent implements OnInit, OnDestroy {
  settings = signal<GlobalSettings | undefined>(undefined);
  ipgeolocationStatus = signal<IPGeolocationStatus | null>(null);
  searxngStatus = signal<SearXNGStatus | null>(null);
  private now = signal(Date.now());

  rows = computed<(PluginDefinition & {state: PluginState | null})[]>(() =>
    PLUGINS.map(plugin => ({...plugin, state: this.state(plugin.id)})));

  private readonly locale = inject(LOCALE_ID);
  private readonly http = inject(HttpService);
  private readonly settingsService = inject(SettingsService);
  private destroy$ = new Subject<void>();

  ngOnInit(): void {
    this.settingsService.settings$
      .pipe(takeUntil(this.destroy$))
      .subscribe(settings => this.settings.set(settings));
    // Quotas and update times have moved on since the settings were loaded.
    this.settingsService.refreshGlobalSettings().subscribe({error: () => {}});

    interval(60_000).pipe(startWith(0), takeUntil(this.destroy$)).subscribe(() => {
      this.now.set(Date.now());
      this.load(this.http.getIPGeolocationStatus(), status => this.ipgeolocationStatus.set(status));
      this.load(this.http.getSearXNGStatus(), status => this.searxngStatus.set(status));
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Null until the settings have loaded. */
  private state(id: PluginId): PluginState | null {
    const plugins = this.settings()?.plugins;
    if (!plugins) {
      return null;
    }
    if (!plugins[id]?.enabled) {
      return {tone: 'off', label: 'Off'};
    }
    const ready = id === 'searxng'
      ? !!plugins.searxng?.base_url?.trim() && !!plugins.searxng.target_workspace_id
      : !!plugins[id]?.api_key?.trim();
    if (!ready) {
      return {tone: 'warn', label: NEEDS[id]};
    }

    switch (id) {
      case 'geolite': return this.geoliteState(plugins.geolite);
      case 'abuseipdb': return this.abuseIPDBState(plugins.abuseipdb);
      case 'ipgeolocation': return this.ipgeolocationState();
      case 'searxng': return this.searxngState();
    }
  }

  private geoliteState(geolite: GlobalSettings['plugins']['geolite']): PluginState {
    const updated = formatTimeAgo(geolite.last_updated_at, this.now());
    return on(updated ? `Database updated ${updated}` : 'Waiting for the first download');
  }

  private abuseIPDBState(abuseipdb: GlobalSettings['plugins']['abuseipdb']): PluginState {
    if (abuseipdb.last_error?.trim()) {
      return {tone: 'bad', label: 'Last check failed'};
    }
    if (!abuseipdb.daily_limit) {
      return on('Waiting for the first check');
    }
    return abuseipdb.daily_remaining > 0
      ? on(`${this.number(abuseipdb.daily_remaining)} of ${this.number(abuseipdb.daily_limit)} checks left today`)
      : {tone: 'warn', label: 'Daily limit reached'};
  }

  private ipgeolocationState(): PluginState {
    const status = this.ipgeolocationStatus();
    if (status?.last_error?.trim()) {
      return {tone: 'bad', label: 'Last lookup failed'};
    }
    if (!status?.daily_credit_limit) {
      return on('');
    }
    const left = status.daily_credit_limit - status.used_credits;
    return left > 0
      ? on(`${this.number(left)} of ${this.number(status.daily_credit_limit)} credits left today`)
      : {tone: 'warn', label: 'Daily credits used up'};
  }

  private searxngState(): PluginState {
    const status = this.searxngStatus();
    if (!status) {
      return on('');
    }
    switch (status.last_status) {
      case 'error': return {tone: 'bad', label: 'Last run failed'};
      case 'partial': return {tone: 'warn', label: 'Some searches failed'};
      case 'capped': return on('Source limit reached');
    }
    const ran = formatTimeAgo(status.last_run_at, this.now());
    return on(ran ? `Last run ${ran}` : 'Waiting for the first run');
  }

  private number(value: number): string {
    return formatNumber(value, this.locale, '1.0-0');
  }

  private load<T>(request: Observable<T>, show: (value: T | null) => void): void {
    request.pipe(takeUntil(this.destroy$)).subscribe({next: show, error: () => show(null)});
  }
}
