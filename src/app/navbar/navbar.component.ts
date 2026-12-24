import {HlmDropdownMenuImports} from '@spartan-ng/helm/dropdown-menu';
import {AfterViewInit, Component, computed, ElementRef, inject, OnDestroy} from '@angular/core';
import {BreakpointObserver} from '@angular/cdk/layout';
import {toSignal} from '@angular/core/rxjs-interop';
import {filter, map} from 'rxjs/operators';
import {NgIcon, provideIcons} from '@ng-icons/core';
import {lucideChevronsUpDown} from '@ng-icons/lucide';
import {NavigationEnd, Router, RouterLink, RouterLinkActive} from '@angular/router';
import {MaglaneLogoComponent} from '../ui-elements/maglane-logo/maglane-logo.component';
import {UserService} from "../services/authorization/user.service";
import {settingsItemForUrl} from '../settings/settings-navigation';

import {gsap} from 'gsap';

@Component({
  selector: 'app-navbar',
  imports: [HlmDropdownMenuImports, NgIcon,
    RouterLink,
    RouterLinkActive,
    MaglaneLogoComponent,
  ],
  providers: [provideIcons({lucideChevronsUpDown})],
  templateUrl: './navbar.component.html',
  styleUrl: './navbar.component.scss'
})
export class NavbarComponent implements AfterViewInit, OnDestroy {
  protected readonly isMobile = toSignal(
    inject(BreakpointObserver).observe('(max-width: 768px)').pipe(map(result => result.matches)),
    {initialValue: false},
  );
  private motionContext?: gsap.Context;

  private readonly router = inject(Router);
  private readonly url = toSignal(this.router.events.pipe(
    filter(event => event instanceof NavigationEnd),
    map(() => this.router.url),
  ), {initialValue: this.router.url});
  protected readonly settingsActive = computed(() => !!settingsItemForUrl(this.url()));

  constructor(protected user: UserService,
              private elementRef: ElementRef) {}

  ngAfterViewInit() {
    if (typeof window !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.motionContext = gsap.context(() => {
        gsap.from('.navbar-brand__mark', {opacity: 0, scale: 0.82, duration: 0.55, ease: 'power3.out'});
        gsap.from('.navbar-brand__copy', {opacity: 0, x: -8, duration: 0.5, delay: 0.08, ease: 'power3.out'});
        gsap.from('.nav-section', {
          opacity: 0,
          y: 10,
          duration: 0.42,
          delay: 0.12,
          stagger: 0.055,
          ease: 'power2.out',
        });
        gsap.from('.account-section', {opacity: 0, y: 8, duration: 0.45, delay: 0.3, ease: 'power2.out'});
      }, this.elementRef.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.motionContext?.revert();
  }
}
