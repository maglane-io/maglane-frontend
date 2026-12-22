import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {BreakdownPart} from '../../dashboard-data';

/** Shares of a whole: one bar, and a row per part. */
@Component({
  selector: 'app-breakdown-card',
  imports: [DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './breakdown-card.component.html',
  styleUrl: './breakdown-card.component.scss',
})
export class BreakdownCardComponent {
  readonly heading = input.required<string>();
  /** What the shares refer to, e.g. "Share of passed checks". */
  readonly note = input('');
  /** Null while the counts are not available. */
  readonly parts = input.required<BreakdownPart[] | null>();
  readonly emptyText = input.required<string>();

  readonly rows = computed(() => {
    const parts = this.parts() ?? [];
    const total = parts.reduce((sum, part) => sum + part.count, 0);
    return total > 0 ? parts.map(part => ({...part, share: part.count / total * 100})) : [];
  });
}
