import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID} from '@angular/core';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {WorkspaceAllowances} from '../../../models/Workspace';
import {formatApproximateDuration} from '../../../shared/cadence-format';
import {formatTimeAgo} from '../../../shared/time-ago';
import {DashboardPart} from '../../dashboard-data';

interface UsageMeter {
  label: string;
  used: number;
  /** Null without a monthly limit. */
  allowance: number | null;
  percent: number;
  exhausted: boolean;
  /** How often it runs and when it last did; empty when neither is known. */
  note: string;
}

/** What the workspace has used of its monthly checks and scrapes. */
@Component({
  selector: 'app-usage-card',
  imports: [DecimalPipe, HlmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './usage-card.component.html',
  styleUrl: './usage-card.component.scss',
})
export class UsageCardComponent {
  readonly allowances = input.required<DashboardPart<WorkspaceAllowances>>();
  /** Checks this month from the live meter; newer than the figure in the allowances. */
  readonly checksThisMonth = input.required<number>();
  readonly lastCheck = input<string | null | undefined>(null);
  readonly now = input.required<number>();
  private readonly locale = inject(LOCALE_ID);

  readonly meters = computed<UsageMeter[]>(() => {
    const allowances = this.allowances();
    if (!allowances) return [];
    return [
      this.meter('Checks', this.checksThisMonth(), allowances.unlimited_checks ? null : allowances.monthly_checks,
        allowances.checks_exhausted, allowances.check_interval_seconds, formatTimeAgo(this.lastCheck(), this.now())),
      this.meter('Scrapes', allowances.used_scrapes, allowances.unlimited_scrapes ? null : allowances.monthly_scrapes,
        allowances.scrapes_exhausted, allowances.scrape_interval_seconds),
    ];
  });
  readonly resetLabel = computed(() => {
    const end = Date.parse(this.allowances()?.period_end ?? '');
    return Number.isNaN(end) ? null : new Intl.DateTimeFormat(this.locale, {day: '2-digit', month: '2-digit'}).format(end);
  });

  private meter(
    label: string, used: number, allowance: number | null, exhausted: boolean, intervalSeconds: number, last: string | null = null,
  ): UsageMeter {
    const cadence = exhausted ? 'Paused, allowance used up' : intervalSeconds > 0 ? `Runs ${formatApproximateDuration(intervalSeconds)}` : '';
    return {
      label, used, allowance, exhausted,
      percent: allowance ? Math.min(100, used / allowance * 100) : 0,
      note: [cadence, last && `${cadence ? 'last' : 'Last'} check ${last}`].filter(Boolean).join(', '),
    };
  }
}
