import {ChangeDetectionStrategy, Component, computed, signal} from '@angular/core';
import {SeasonalLogo, seasonalLogo} from './seasonal-logo';

/** Variants that draw around the bird or flip it, but put nothing on it. */
const WITHOUT_GAP: ReadonlySet<SeasonalLogo> = new Set<SeasonalLogo>(['fireworks', 'april-fools']);

/** The Maglane bird, dressed up for a few days around some events. Fills its host element. */
@Component({
  selector: 'app-maglane-logo',
  templateUrl: './maglane-logo.component.html',
  styleUrl: './maglane-logo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    // A tab can stay open past an event, so check the date again when the user returns to it.
    '(document:visibilitychange)': 'refresh()',
  },
})
export class MaglaneLogoComponent {
  protected readonly variant = signal<SeasonalLogo | null>(seasonalLogo(new Date()));
  protected readonly hasGap = computed(() => {
    const variant = this.variant();
    return variant !== null && !WITHOUT_GAP.has(variant);
  });

  protected refresh(): void {
    this.variant.set(seasonalLogo(new Date()));
  }
}
