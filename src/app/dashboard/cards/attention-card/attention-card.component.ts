import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {formatTimeAgo} from '../../../shared/time-ago';
import {AttentionItem} from '../../dashboard-data';

/** Problems that need a person, or a clear statement that there are none. */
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
  /** Names of the parts that could not be loaded, e.g. "alerts". */
  readonly missing = input<string[]>([]);
  /** Offer to create the first alert rule. */
  readonly suggestAlerts = input(false);
  readonly now = input.required<number>();

  readonly missingLabel = computed(() => {
    const names = this.missing();
    if (!names.length) return '';
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `Could not check ${list}.`;
  });

  timeAgo(value: string | undefined): string | null {
    return formatTimeAgo(value, this.now());
  }
}
