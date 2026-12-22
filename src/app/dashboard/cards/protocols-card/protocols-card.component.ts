import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {ProtocolCount} from '../../dashboard-data';

/** Alive proxies per protocol. One proxy can support several, so every row has its own bar. */
@Component({
  selector: 'app-protocols-card',
  imports: [DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './protocols-card.component.html',
  styleUrl: './protocols-card.component.scss',
})
export class ProtocolsCardComponent {
  /** Null while the counts are not available. */
  readonly protocols = input.required<ProtocolCount[] | null>();
  readonly any = computed(() => this.protocols()?.some(protocol => protocol.count > 0) ?? false);
}
