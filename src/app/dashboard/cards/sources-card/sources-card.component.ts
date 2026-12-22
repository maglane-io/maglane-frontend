import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {ScrapeSourceInfo} from '../../../models/ScrapeSourceInfo';
import {scrapeStatusLabel, scrapeStatusTone} from '../../../models/ScrapeSourceStatus';
import {formatTimeAgo} from '../../../shared/time-ago';
import {DashboardPart, sourceName} from '../../dashboard-data';

const VISIBLE_SOURCES = 5;

/** The scrape sources that supply the most alive proxies. */
@Component({
  selector: 'app-sources-card',
  imports: [DecimalPipe, HlmSkeleton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sources-card.component.html',
  styles: [':host { display: block; height: 100%; }'],
})
export class SourcesCardComponent {
  /** Sorted by alive proxies, the most first. */
  readonly sources = input.required<DashboardPart<ScrapeSourceInfo[]>>();
  readonly now = input.required<number>();

  readonly visible = computed(() => (this.sources() ?? []).slice(0, VISIBLE_SOURCES).map(source => ({
    id: source.id,
    url: source.url,
    name: sourceName(source.url),
    alive: source.alive_count,
    total: source.proxy_count,
    status: this.statusLabel(source),
  })));

  private statusLabel(source: ScrapeSourceInfo): string {
    const label = scrapeStatusLabel(source.last_scrape_status);
    const ago = formatTimeAgo(source.last_scraped_at, this.now());
    if (!ago) return label;
    return scrapeStatusTone(source.last_scrape_status) === 'good' ? `${label} ${ago}` : `${label}, ${ago}`;
  }
}
