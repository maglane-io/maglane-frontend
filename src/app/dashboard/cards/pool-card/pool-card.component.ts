import {DecimalPipe, formatNumber} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {ChartComponent} from '../../../shared/ui/chart.component';
import type {AppChartDefinition} from '../../../shared/ui/chart.component';
import {buildPoolChart, pointsInRange, POOL_RANGES, PoolRange} from '../../dashboard-charts';
import {aliveChangeInDay, PoolPoint, PoolSummary} from '../../dashboard-data';

/** How many proxies work now, and how that number moved. */
@Component({
  selector: 'app-pool-card',
  imports: [ChartComponent, DecimalPipe, RouterLink],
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
  readonly chart = computed(() =>
    buildPoolChart(this.visiblePoints(), this.locale, value => this.format(value)) as AppChartDefinition);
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
