import {
  createEnvironmentInjector,
  DestroyRef,
  EnvironmentInjector,
  inject,
  Injectable,
  Provider,
} from '@angular/core';
import {Overlay, OVERLAY_DEFAULT_CONFIG} from '@angular/cdk/overlay';
import {BrnOverlayService} from '@spartan-ng/brain/overlay';

/**
 * Configures CDK overlays with `usePopover: false` (so overlays stay below fixed toasts)
 * without statically importing `@angular/cdk/overlay` from `app.config.ts` into `main.js`.
 *
 * Scoped to a root-provided tree-shakable service so `BrnOverlayService` keeps a single
 * shared overlay stack across popovers, selects, and tooltips while resetting cleanly in tests.
 */
@Injectable({providedIn: 'root'})
export class AppOverlayFactory {
  private readonly env = createEnvironmentInjector(
    [
      {provide: OVERLAY_DEFAULT_CONFIG, useValue: {usePopover: false}},
      Overlay,
      BrnOverlayService,
    ],
    inject(EnvironmentInjector),
  );

  readonly overlay = this.env.get(Overlay);
  readonly brnOverlay = this.env.get(BrnOverlayService);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.env.destroy());
  }
}

export const APP_OVERLAY_PROVIDERS: Provider[] = [
  {provide: OVERLAY_DEFAULT_CONFIG, useValue: {usePopover: false}},
  {provide: Overlay, useFactory: () => inject(AppOverlayFactory).overlay},
  {provide: BrnOverlayService, useFactory: () => inject(AppOverlayFactory).brnOverlay},
];
