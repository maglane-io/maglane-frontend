import {ChangeDetectionStrategy, Component, computed, ElementRef, input, signal, viewChild} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {formatTimeAgo} from '../../../shared/time-ago';
import {AlertCoverage, AttentionItem} from '../../dashboard-data';

const VISIBLE_ITEMS = 4;

/** Problems that need a person, or a statement that there are none as far as the data goes. */
@Component({
  selector: 'app-attention-card',
  imports: [HlmSkeleton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attention-card.component.html',
  styleUrl: './attention-card.component.scss',
})
export class AttentionCardComponent {
  readonly items = input.required<AttentionItem[]>();
  /** Some checks are still loading, so an empty list does not mean all clear yet. */
  readonly loading = input(false);
  /** Some parts could not be loaded at all, so an empty list says nothing. */
  readonly incomplete = input(false);
  /** Why the list may leave something out. */
  readonly notes = input<string[]>([]);
  /** What the alert rules watch; null while they are not available. */
  readonly coverage = input<AlertCoverage | null>(null);
  /** Offer to create the first alert rule. */
  readonly suggestAlerts = input(false);
  readonly now = input.required<number>();

  readonly showAll = signal(false);
  readonly visible = computed(() => this.showAll() ? this.items() : this.items().slice(0, VISIBLE_ITEMS));
  readonly hiddenCount = computed(() => this.items().length - this.visible().length);
  readonly coverageLabel = computed(() => {
    const coverage = this.coverage();
    if (!coverage?.on) return null;
    return [
      `${coverage.on} alert ${coverage.on === 1 ? 'rule' : 'rules'} on`,
      coverage.withoutData ? `${coverage.withoutData} without data` : '',
      coverage.pastLimit ? `${coverage.pastLimit} past ${coverage.pastLimit === 1 ? 'its' : 'their'} limit` : '',
    ].filter(Boolean).join(', ');
  });
  readonly quietLabel = computed(() => {
    const coverage = this.coverage();
    const limited = this.notes().length > 0 || !!coverage?.withoutData || !!coverage?.pastLimit;
    return limited ? 'No problems found in the data available' : 'No problems found';
  });
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  /** Brings the card into view, also for keyboard and screen reader users. */
  focusHeading(): void {
    const heading = this.heading().nativeElement;
    heading.focus({preventScroll: true});
    heading.scrollIntoView({block: 'start'});
  }

  timeAgo(value: string | undefined): string | null {
    return formatTimeAgo(value, this.now());
  }
}
