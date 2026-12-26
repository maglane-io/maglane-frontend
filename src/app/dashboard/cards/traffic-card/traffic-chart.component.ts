import {formatNumber} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID} from '@angular/core';
import {AppChartDefinition, ChartComponent} from '../../../shared/ui/chart.component';
import {buildTrafficChart} from '../../dashboard-charts';
import {TrafficBar} from '../../dashboard-traffic';

/** Lazy-loaded like the pool chart, so `@tanstack/charts` stays off the Dashboard critical path. */
@Component({
  selector: 'app-traffic-chart',
  imports: [ChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: block; width: 100%; height: 100%; } app-chart { display: block; width: 100%; height: 100%; }`,
  template: `<app-chart [definition]="chart()" label="Requests through rotating proxies over time" [summary]="summary()" />`,
})
export class TrafficChartComponent {
  readonly bars = input.required<TrafficBar[]>();
  readonly summary = input('');

  private readonly locale = inject(LOCALE_ID);

  readonly chart = computed(() =>
    buildTrafficChart(this.bars(), this.locale, value => formatNumber(value, this.locale, '1.0-0')) as AppChartDefinition);
}
