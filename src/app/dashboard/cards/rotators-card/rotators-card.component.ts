import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, viewChild} from '@angular/core';
import {Router, RouterLink} from '@angular/router';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {RotatingProxy} from '../../../models/RotatingProxy';
import {RotatorConnectionSheetComponent} from '../../../rotating-proxies/rotator-connection-sheet.component';
import {describeProtocol, listenHost, normalizeRotator, rotatorAddress} from '../../../rotating-proxies/rotator-connection';
import {formatTimeAgo} from '../../../shared/time-ago';
import {CopyButtonComponent} from '../../../shared/ui/copy-button.component';
import {DashboardPart} from '../../dashboard-data';

const VISIBLE_ROTATORS = 5;

/** The workspace's rotating proxies: how to connect, and how many proxies stand behind each. */
@Component({
  selector: 'app-rotators-card',
  imports: [CopyButtonComponent, DecimalPipe, HlmButton, HlmSkeleton, RotatorConnectionSheetComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rotators-card.component.html',
  styleUrl: './rotators-card.component.scss',
})
export class RotatorsCardComponent {
  readonly rotators = input.required<DashboardPart<RotatingProxy[]>>();
  /** While check results are not current, the API reports every alive count as zero. */
  readonly healthCurrent = input(true);
  readonly canOperate = input(false);
  readonly now = input.required<number>();
  private readonly router = inject(Router);

  readonly all = computed(() => (this.rotators() ?? []).map(normalizeRotator));
  /** Ones that cannot serve requests first, then the most recently used. */
  readonly visible = computed(() => {
    const empty = (rotator: RotatingProxy) => Number(this.healthCurrent() && rotator.alive_proxy_count === 0);
    return [...this.all()]
      .sort((a, b) => empty(b) - empty(a)
        || (b.last_rotation_at ?? '').localeCompare(a.last_rotation_at ?? '') || a.name.localeCompare(b.name))
      .slice(0, VISIBLE_ROTATORS);
  });

  /** The rotating proxy whose connection details were asked for last. The first request loads the sheet. */
  readonly connecting = signal<RotatingProxy | null>(null);
  // By template name: a query by class would pull the sheet into the dashboard's own chunk.
  private readonly sheet = viewChild<RotatorConnectionSheetComponent>('sheet');
  private readonly requests = signal(0);
  /** The sheet keeps showing its rotating proxy when a reload drops the list; that count is no longer known to be right. */
  readonly sheetHealthCurrent = computed(() =>
    this.healthCurrent() && this.all().some(rotator => rotator.id === this.connecting()?.id));

  constructor() {
    effect(() => {
      const sheet = this.sheet();
      if (sheet && this.requests()) {
        const rotator = this.connecting();
        if (rotator) sheet.open(rotator);
      }
    });
  }

  connect(rotator: RotatingProxy): void {
    this.connecting.set(rotator);
    this.requests.update(count => count + 1);
  }

  editFilters(): void {
    void this.router.navigate(['/rotating']);
  }

  endpoint(rotator: RotatingProxy): string {
    return rotatorAddress(rotator, listenHost);
  }

  protocol(rotator: RotatingProxy): string {
    return describeProtocol(rotator.listen_protocol, rotator.listen_transport_protocol);
  }

  lastUsed(rotator: RotatingProxy): string {
    const ago = formatTimeAgo(rotator.last_rotation_at, this.now());
    return ago ? `Used ${ago}` : 'Not used yet';
  }
}
