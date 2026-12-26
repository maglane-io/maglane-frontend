import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {FastestAliveProxy} from '../../../services/graphql.service';
import {formatHostPort} from '../../../shared/proxy-address';
import {formatTimeAgo} from '../../../shared/time-ago';
import {CopyButtonComponent} from '../../../shared/ui/copy-button.component';
import {countryName} from '../../dashboard-data';

/** The quickest alive proxies, ready to copy. */
@Component({
  selector: 'app-fastest-card',
  imports: [CopyButtonComponent, DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './fastest-card.component.html',
  styleUrl: './fastest-card.component.scss',
})
export class FastestCardComponent {
  /** Fastest first; null while no results have been built. */
  readonly proxies = input.required<FastestAliveProxy[] | null>();
  /** The proxy list can show the alive proxies; it hides them until check results are current. */
  readonly healthCurrent = input(true);
  /** The rows are results from earlier checker settings. */
  readonly healthOutdated = input(false);
  readonly now = input.required<number>();

  readonly rows = computed(() => (this.proxies() ?? []).map(proxy => {
    const reputation = ['good', 'neutral', 'poor'].includes(proxy.reputationLabel) ? proxy.reputationLabel : 'unknown';
    return {
      id: proxy.id,
      address: formatHostPort(proxy.ip, proxy.port),
      country: countryName(proxy.country),
      reputation: reputation[0].toUpperCase() + reputation.slice(1),
      reputationColor: `var(--reputation-${reputation})`,
      checked: formatTimeAgo(proxy.latestCheck, this.now()) ?? 'Check time unknown',
      responseTime: proxy.responseTime,
    };
  }));
}
