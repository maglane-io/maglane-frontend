import {DecimalPipe, formatNumber} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {pointsInRange, POOL_RANGES, PoolRange} from '../../pool-ranges';
import {aliveChange, PoolPart, poolParts, PoolPoint, PoolSummary} from '../../dashboard-data';

const PART_LABELS: Record<PoolPart['id'], string> = {
  alive: 'Alive', dead: 'Dead', unchecked: 'Not checked yet', inactive: 'Paused or archived',
};
import {PoolHistoryChartComponent} from './pool-history-chart.component';

/** How many proxies work now, and how that number moved. */
@Component({
  selector: 'app-pool-card',
  imports: [PoolHistoryChartComponent, DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pool-card.component.html',
  styleUrl: './pool-card.component.scss',
})
export class PoolCardComponent {
  readonly pool = input.required<PoolSummary>();
  /** The last two days, for the 24 h chart and the comparison with the day before. */
  readonly recent = input.required<PoolPoint[]>();
  /** The last 30 days with fewer samples, for the longer charts. */
  readonly month = input.required<PoolPoint[]>();
  /** The workspace's limit for active proxies; null without a limit. */
  readonly proxyLimit = input<number | null>(null);
  /** The alive, dead and unchecked counts are results under the current checker settings. */
  readonly healthCurrent = input(true);
  /** They are results from earlier checker settings. */
  readonly healthOutdated = input(false);
  /** When the alive count was taken. */
  readonly countedAt = input<string | null>(null);

  readonly ranges = POOL_RANGES;
  readonly range = signal<PoolRange>('24h');
  private readonly locale = inject(LOCALE_ID);

  readonly aliveShare = computed(() => {
    const {alive, active} = this.pool();
    return !this.healthCurrent() || alive === null || !active ? null : Math.min(100, alive / active * 100);
  });
  private readonly history = computed(() => this.range() === '24h' ? this.recent() : this.month());
  private readonly rangeHours = computed(() => POOL_RANGES.find(range => range.id === this.range())!.hours);
  /** Against the start of the chosen range, worded with the real age of the sample. */
  readonly change = computed(() => {
    const change = this.healthCurrent()
      ? aliveChange(this.history(), this.pool().alive, Date.parse(this.countedAt() ?? ''), this.rangeHours())
      : null;
    if (!change) return null;
    const ago = change.hoursAgo < 36 ? `${Math.round(change.hoursAgo)} h ago` : `${Math.round(change.hoursAgo / 24)} d ago`;
    return {difference: change.difference, ago};
  });
  readonly visiblePoints = computed(() => pointsInRange(this.history(), this.rangeHours()));
  /** The bar's parts; null while they are not known or do not belong together. */
  readonly parts = computed(() => {
    const parts = this.healthCurrent() ? poolParts(this.pool()) : null;
    return parts?.some(part => part.count) ? parts : null;
  });
  readonly facts = computed(() => {
    const pool = this.pool();
    // The proxy list has no filter for unchecked proxies, and hides check results until they are current.
    const byStatus = (status: string) => this.healthCurrent() ? {state: 'active', status} : null;
    return ([
      ['alive', byStatus('alive')], ['dead', byStatus('dead')], ['unchecked', null], ['inactive', {state: ['paused', 'archived']}],
    ] as const).map(([id, filter]) => ({id, label: PART_LABELS[id], count: pool[id], filter}));
  });
  readonly chartSummary = computed(() => {
    const points = this.visiblePoints();
    if (!points.length) return '';
    const counts = points.map(point => point.alive);
    return `From ${this.format(counts[0])} to ${this.format(counts[counts.length - 1])}, ` +
      `lowest ${this.format(Math.min(...counts))}, highest ${this.format(Math.max(...counts))}.`;
  });

  absolute(value: number): number {
    return Math.abs(value);
  }

  private format(value: number): string {
    return formatNumber(value, this.locale, '1.0-0');
  }
}
