import {DecimalPipe, formatNumber} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {pointsInRange, POOL_RANGES, PoolRange} from '../../pool-ranges';
import {aliveChangeInDay, PoolPoint, PoolSummary} from '../../dashboard-data';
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

  readonly ranges = POOL_RANGES;
  readonly range = signal<PoolRange>('24h');
  private readonly locale = inject(LOCALE_ID);

  readonly aliveShare = computed(() => {
    const {alive, active} = this.pool();
    return alive === null || !active ? null : Math.min(100, alive / active * 100);
  });
  readonly change = computed(() => aliveChangeInDay(this.recent(), this.pool().alive));
  readonly visiblePoints = computed(() =>
    pointsInRange(this.range() === '24h' ? this.recent() : this.month(), POOL_RANGES.find(range => range.id === this.range())!.hours));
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
