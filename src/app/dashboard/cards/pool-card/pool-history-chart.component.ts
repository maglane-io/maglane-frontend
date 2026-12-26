import {formatNumber} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID} from '@angular/core';
import {AppChartDefinition, ChartComponent} from '../../../shared/ui/chart.component';
import {buildPoolChart} from '../../dashboard-charts';
import {PoolPoint} from '../../dashboard-data';

/** Lazy-loaded history chart so `@tanstack/charts` stays off the Dashboard critical path. */
@Component({
  selector: 'app-pool-history-chart',
  imports: [ChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: block; width: 100%; height: 100%; } app-chart { display: block; width: 100%; height: 100%; }`,
  template: `<app-chart [definition]="chart()" [label]="label()" [summary]="summary()" />`,
})
export class PoolHistoryChartComponent {
  readonly points = input.required<PoolPoint[]>();
  readonly label = input('Alive and active proxies over time');
  readonly summary = input('');
  /** The longest time between two samples that is drawn as a line. */
  readonly maxGap = input(Infinity);

  private readonly locale = inject(LOCALE_ID);

  readonly chart = computed(() =>
    buildPoolChart(this.points(), this.locale, value => formatNumber(value, this.locale, '1.0-0'), this.maxGap()) as AppChartDefinition);
}
