import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {WorkspaceAllowances} from '../../../models/Workspace';
import {formatApproximateDuration} from '../../../shared/cadence-format';
import {DashboardPart, hasCurrentPacing} from '../../dashboard-data';
import {formatTraffic} from '../../dashboard-traffic';

interface UsageMeter {
  label: string;
  used: number;
  /** Null without a monthly limit. */
  allowance: number | null;
  percent: number;
  tone: 'good' | 'warn' | 'bad';
  /** How often it runs; empty while it is paused. */
  cadence: string;
  /** Whether the allowance lasts; empty when nothing uses it. */
  outlook: string;
}

interface UsageFigures {
  label: string;
  used: number;
  allowance: number | null;
  exhausted: boolean;
  perCycle: number;
  intervalSeconds: number;
  needsInterval: boolean;
  runOutAt?: string;
}

/** What the workspace has used of its monthly checks and scrapes, and whether the rest lasts. */
@Component({
  selector: 'app-usage-card',
  imports: [DecimalPipe, HlmSkeleton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './usage-card.component.html',
  styleUrl: './usage-card.component.scss',
})
export class UsageCardComponent {
  readonly allowances = input.required<DashboardPart<WorkspaceAllowances>>();
  /** Checks this month from the live meter; newer than the figure in the allowances. */
  readonly checksThisMonth = input.required<number>();
  /** Bytes through rotating proxies this calendar month; null while unknown. */
  readonly trafficBytes = input<number | null>(null);
  /** May change how often checks and scrapes run. */
  readonly canOperate = input(false);
  readonly now = input.required<number>();
  private readonly locale = inject(LOCALE_ID);
  private readonly dayFormat = new Intl.DateTimeFormat(this.locale, {day: '2-digit', month: '2-digit'});
  private readonly numberFormat = new Intl.NumberFormat(this.locale, {maximumFractionDigits: 1});

  readonly trafficLabel = computed(() => {
    const bytes = this.trafficBytes();
    return bytes ? formatTraffic(bytes, value => this.numberFormat.format(value)) : null;
  });

  /** Empty while the allowance figures are missing or belong to another month. */
  readonly meters = computed<UsageMeter[]>(() => {
    const allowances = this.allowances();
    if (!allowances || !hasCurrentPacing(allowances, this.now())) return [];
    const reset = this.day(allowances.period_end);
    return [
      this.meter({
        label: 'Checks', used: this.checksThisMonth(), allowance: allowances.unlimited_checks ? null : allowances.monthly_checks,
        exhausted: allowances.checks_exhausted, perCycle: allowances.checks_per_cycle, intervalSeconds: allowances.check_interval_seconds,
        needsInterval: allowances.needs_check_interval, runOutAt: allowances.checks_run_out_at,
      }, reset),
      this.meter({
        label: 'Scrapes', used: allowances.used_scrapes, allowance: allowances.unlimited_scrapes ? null : allowances.monthly_scrapes,
        exhausted: allowances.scrapes_exhausted, perCycle: allowances.scrapes_per_cycle, intervalSeconds: allowances.scrape_interval_seconds,
        needsInterval: allowances.needs_scrape_interval, runOutAt: allowances.scrapes_run_out_at,
      }, reset),
    ];
  });
  readonly resetLabel = computed(() => {
    const end = this.allowances()?.period_end;
    return end && Date.parse(end) > this.now() ? this.day(end) : null;
  });

  private meter(figures: UsageFigures, reset: string): UsageMeter {
    const {label, used, allowance, exhausted, perCycle, intervalSeconds} = figures;
    const runs = perCycle > 0 && intervalSeconds > 0;
    let cadence = '', outlook = '';
    if (exhausted) {
      outlook = `Paused until ${reset}`;
    } else if (!runs) {
      cadence = `No ${label.toLowerCase()} scheduled`;
    } else {
      cadence = `Runs ${formatApproximateDuration(intervalSeconds)}${figures.needsInterval ? ' until an interval is chosen' : ''}`;
      if (allowance !== null) outlook = figures.runOutAt ? `Runs out around ${this.day(figures.runOutAt)}` : 'Lasts until the reset';
    }
    return {
      label, used, allowance, cadence, outlook,
      percent: allowance ? Math.min(100, used / allowance * 100) : 0,
      tone: exhausted ? 'bad' : runs && allowance !== null && figures.runOutAt ? 'warn' : 'good',
    };
  }

  private day(iso: string): string {
    return this.dayFormat.format(Date.parse(iso));
  }
}
