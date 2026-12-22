import {Component, computed, DestroyRef, inject, signal, viewChild} from '@angular/core';
import {takeUntilDestroyed, toSignal} from '@angular/core/rxjs-interop';
import {NavigationEnd, Router, RouterLink, RouterOutlet} from '@angular/router';
import {filter} from 'rxjs/operators';
import {HlmButton} from '@spartan-ng/helm/button';
import {DialogComponent} from '../../shared/ui/dialog.component';
import {UserService} from '../../services/authorization/user.service';
import {SETTINGS_NAVIGATION, settingsItemForUrl} from '../settings-navigation';
import {UnsavedChangesService} from '../unsaved-changes/unsaved-changes.service';

/** Frame around every settings page: the settings navigation and the unsaved-changes question. */
@Component({
  selector: 'app-settings-layout',
  imports: [RouterOutlet, RouterLink, DialogComponent, HlmButton],
  host: {'(window:beforeunload)': 'warnBeforeUnload($event)'},
  templateUrl: './settings-layout.component.html',
  styleUrl: './settings-layout.component.scss',
})
export class SettingsLayoutComponent {
  protected readonly unsaved = inject(UnsavedChangesService);
  private readonly router = inject(Router);
  private readonly role = toSignal(inject(UserService).role$);
  private readonly outlet = viewChild.required('page', {read: RouterOutlet});
  private readonly url = signal(this.router.url);

  protected readonly current = computed(() => settingsItemForUrl(this.url()));
  protected readonly groups = computed(() =>
    SETTINGS_NAVIGATION.filter(group => !group.adminOnly || this.role() === 'admin'));

  constructor() {
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(() => this.url.set(this.router.url));

    inject(DestroyRef).onDestroy(this.unsaved.watch(() =>
      this.outlet().isActivated ? this.outlet().component : null));
  }

  protected async open(event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    await this.router.navigateByUrl(select.value);
    // The user may have chosen to keep editing, so show the page that is actually open.
    select.value = this.current()?.routerLink ?? '';
  }

  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsaved.pending()) {
      event.preventDefault();
    }
  }
}
