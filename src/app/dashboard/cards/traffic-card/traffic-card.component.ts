import {ChangeDetectionStrategy, Component, computed, inject, input, LOCALE_ID, output, signal} from '@angular/core';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {RotatorTraffic, RotatorTrafficCounts, RotatorTrafficHours} from '../../../models/RotatorTraffic';
import {DashboardPart} from '../../dashboard-data';
import {
  decidedRequests, failedLabel, failedRequests, failureReasons, formatTraffic, latencySentence, requestsLabel, sumCounts, trafficBars,
} from '../../dashboard-traffic';
import {TrafficChartComponent} from './traffic-chart.component';

/** The requests clients sent through the rotating proxies, and why some failed. */
@Component({
  selector: 'app-traffic-card',
  imports: [HlmButton, HlmSkeleton, TrafficChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './traffic-card.component.html',
  styleUrl: './traffic-card.component.scss',
})
export class TrafficCardComponent {
  /** Traffic of the chosen range. */
  readonly traffic = input.required<DashboardPart<RotatorTraffic>>();
  readonly hours = input.required<RotatorTrafficHours>();
  /** There is a rotating proxy to show the connection details of. */
  readonly canConnect = input(false);
  readonly hoursChange = output<RotatorTrafficHours>();
  readonly connect = output<void>();

  readonly ranges: readonly {hours: RotatorTrafficHours; label: string}[] = [{hours: 24, label: '24 h'}, {hours: 168, label: '7 d'}];
  readonly showsDetails = signal(false);

  private readonly locale = inject(LOCALE_ID);
  private readonly numberFormat = new Intl.NumberFormat(this.locale, {maximumFractionDigits: 1});
  private readonly timeFormat = new Intl.DateTimeFormat(this.locale, {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  private readonly count = (value: number) => this.numberFormat.format(value);

  private readonly kinds = computed(() => {
    const rotators = this.traffic()?.rotators ?? [];
    return {
      http: sumCounts(rotators.map(rotator => rotator.range.http)),
      tunnel: sumCounts(rotators.map(rotator => rotator.range.tunnel)),
    };
  });
  readonly totals = computed(() => sumCounts([this.kinds().http, this.kinds().tunnel]));
  readonly since = computed(() => {
    const from = Date.parse(this.traffic()?.from ?? '');
    return Number.isNaN(from) ? '' : this.timeFormat.format(from);
  });
  readonly requests = computed(() => decidedRequests(this.totals()));
  /** Something was recorded, even if only cancelled requests or the bytes of tunnels opened earlier. */
  readonly recorded = computed(() => this.requests() > 0 || this.totals().cancelled > 0 || this.totals().bytes > 0);
  readonly headline = computed(() => {
    const totals = this.totals();
    return {
      requests: this.requests() ? requestsLabel(this.requests(), this.count) : 'No answered, opened or failed requests',
      failed: this.requests() ? failedLabel(totals, this.count) : null,
      bytes: totals.bytes ? formatTraffic(totals.bytes, this.count) : null,
      cancelled: !this.requests() && totals.cancelled ? `${this.count(totals.cancelled)} cancelled by the client` : null,
    };
  });
  readonly bars = computed(() => {
    const traffic = this.traffic();
    return traffic && this.requests() ? trafficBars(traffic) : [];
  });
  readonly chartSummary = computed(() => {
    const busiest = Math.max(0, ...this.bars().map(bar => bar.total));
    return `${this.count(this.totals().succeeded)} answered or opened, ${this.count(failedRequests(this.totals()))} failed, ` +
      `at most ${this.count(busiest)} in one step.`;
  });
  readonly reasons = computed(() => failureReasons(this.totals()).map(reason => ({...reason, count: this.count(reason.count)})));
  /** Answers with an error status count as answered; the status may come from the target or from the proxy. */
  readonly errorStatuses = computed(() => {
    const {http4xx, http5xx} = this.totals();
    if (!http4xx && !http5xx) return null;
    if (!http5xx) return `${this.count(http4xx)} answered with HTTP 4xx`;
    return http4xx
      ? `${this.count(http4xx)} answered with HTTP 4xx, ${this.count(http5xx)} with 5xx`
      : `${this.count(http5xx)} answered with HTTP 5xx`;
  });
  readonly latency = computed(() => latencySentence(this.totals(), this.count));
  readonly details = computed(() => {
    const {http, tunnel} = this.kinds();
    const row = (label: string, value: (counts: RotatorTrafficCounts) => string) => ({label, http: value(http), tunnel: value(tunnel)});
    return [
      row('Answered or opened', counts => this.count(counts.succeeded)),
      {label: 'Answered with HTTP 4xx', http: this.count(http.http4xx), tunnel: '—'},
      {label: 'Answered with HTTP 5xx', http: this.count(http.http5xx), tunnel: '—'},
      row('No eligible proxy', counts => this.count(counts.noProxy)),
      row('Connection failed', counts => this.count(counts.upstreamFailed)),
      row('Timed out', counts => this.count(counts.timedOut)),
      row('Internal error', counts => this.count(counts.internalFailed)),
      row('Cancelled by the client', counts => this.count(counts.cancelled)),
      row('Traffic', counts => formatTraffic(counts.bytes, this.count)),
    ];
  });
}
