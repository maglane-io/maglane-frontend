import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, input, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {ScrapeSourceInfo} from '../../../models/ScrapeSourceInfo';
import {scrapeStatusLabel, scrapeStatusTone} from '../../../models/ScrapeSourceStatus';
import {formatTimeAgo} from '../../../shared/time-ago';
import {DashboardPart, hasScrapeIssue, SOURCE_PAGE_SIZE, sourceCoverageNote, sourceName} from '../../dashboard-data';

const VISIBLE_SOURCES = 5;

/** The scrape sources that supply the most alive proxies, and the ones whose last scrape brought nothing. */
@Component({
  selector: 'app-sources-card',
  imports: [DecimalPipe, HlmSkeleton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sources-card.component.html',
  styleUrl: './sources-card.component.scss',
})
export class SourcesCardComponent {
  /** Sorted by alive proxies, the most first. */
  readonly sources = input.required<DashboardPart<ScrapeSourceInfo[]>>();
  /** While check results are not current, the API reports every alive count as zero and cannot rank by it. */
  readonly healthCurrent = input(true);
  readonly canOperate = input(false);
  readonly now = input.required<number>();

  private readonly issues = computed(() => (this.sources() ?? []).filter(hasScrapeIssue));
  readonly issueLabel = computed(() =>
    `Issues (${this.issues().length}${(this.sources()?.length ?? 0) >= SOURCE_PAGE_SIZE ? '+' : ''})`);
  readonly hasIssues = computed(() => this.issues().length > 0);
  readonly issuesChosen = signal(false);
  /** Back to the full list once the last issue is gone. */
  readonly showsIssues = computed(() => this.issuesChosen() && this.hasIssues());
  /** Both lists take the room of the longer one, so choosing the other does not move the page. */
  readonly rowsReserved = computed(() => Math.min(VISIBLE_SOURCES, this.sources()?.length ?? 0));
  readonly coverageNote = computed(() => this.showsIssues() ? sourceCoverageNote(this.sources(), this.healthCurrent()) : null);

  readonly visible = computed(() => (this.showsIssues() ? this.issues() : this.sources() ?? []).slice(0, VISIBLE_SOURCES).map(source => ({
    id: source.id,
    url: source.url,
    name: sourceName(source.url),
    alive: source.alive_count,
    total: source.proxy_count,
    share: this.healthCurrent() && source.proxy_count > 0 ? Math.min(100, source.alive_count / source.proxy_count * 100) : null,
    status: this.showsIssues() && source.last_scrape_error ? source.last_scrape_error : this.statusLabel(source),
  })));

  private statusLabel(source: ScrapeSourceInfo): string {
    const label = scrapeStatusLabel(source.last_scrape_status);
    const ago = formatTimeAgo(source.last_scraped_at, this.now());
    if (!ago) return label;
    return scrapeStatusTone(source.last_scrape_status) === 'good' ? `${label} ${ago}` : `${label}, ${ago}`;
  }
}
