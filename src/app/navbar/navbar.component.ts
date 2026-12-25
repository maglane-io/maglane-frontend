import {HlmDropdownMenuImports} from '@spartan-ng/helm/dropdown-menu';
import {Component, computed, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {filter, map} from 'rxjs/operators';
import {observeMediaQuery} from '../shared/media-query';
import {NgIcon, provideIcons} from '@ng-icons/core';
import {lucideChevronsUpDown} from '@ng-icons/lucide';
import {NavigationEnd, Router, RouterLink, RouterLinkActive} from '@angular/router';
import {MaglaneLogoComponent} from '../ui-elements/maglane-logo/maglane-logo.component';
import {UserService} from "../services/authorization/user.service";
import {RoutePrefetchService} from '../services/route-prefetch.service';
import {settingsItemForUrl} from '../settings/settings-navigation';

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
export class NavbarComponent {
  protected readonly isMobile = observeMediaQuery('(max-width: 768px)', false);

  private readonly router = inject(Router);
  private readonly routePrefetch = inject(RoutePrefetchService);
  private readonly url = toSignal(this.router.events.pipe(
    filter(event => event instanceof NavigationEnd),
    map(() => this.router.url),
  ), {initialValue: this.router.url});
  protected readonly settingsActive = computed(() => !!settingsItemForUrl(this.url()));

  constructor(protected user: UserService) {}

  protected prefetch(path: string): void {
    this.routePrefetch.prefetchPath(path);
  }
}
