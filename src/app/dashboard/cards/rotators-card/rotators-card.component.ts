import {DecimalPipe} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {RotatingProxy} from '../../../models/RotatingProxy';
import {listenHost, rotatorAddress} from '../../../rotating-proxies/rotator-connection';
import {formatTimeAgo} from '../../../shared/time-ago';
import {CopyButtonComponent} from '../../../shared/ui/copy-button.component';
import {DashboardPart} from '../../dashboard-data';

const VISIBLE_ROTATORS = 5;

/** The workspace's rotating proxies: where to connect, and how many proxies stand behind each. */
@Component({
  selector: 'app-rotators-card',
  imports: [CopyButtonComponent, DecimalPipe, HlmSkeleton, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rotators-card.component.html',
  styles: [':host { display: block; height: 100%; }'],
})
export class RotatorsCardComponent {
  readonly rotators = input.required<DashboardPart<RotatingProxy[]>>();
  /** Alive counts are current; while they are not, a zero is not marked as a problem. */
  readonly healthCurrent = input(true);
  readonly now = input.required<number>();

  /** Most recently used first, so the ones in service stay visible. */
  readonly visible = computed(() => [...this.rotators() ?? []]
    .sort((a, b) => (b.last_rotation_at ?? '').localeCompare(a.last_rotation_at ?? '') || a.name.localeCompare(b.name))
    .slice(0, VISIBLE_ROTATORS));

  endpoint(rotator: RotatingProxy): string {
    return rotatorAddress(rotator, listenHost);
  }

  lastUsed(rotator: RotatingProxy): string {
    const ago = formatTimeAgo(rotator.last_rotation_at, this.now());
    return ago ? `Used ${ago}` : 'Not used yet';
  }
}
