import {DatePipe, DecimalPipe} from '@angular/common';
import {afterNextRender, Component, computed, DestroyRef, inject, Injector, OnInit, signal, viewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmDropdownMenuImports} from '@spartan-ng/helm/dropdown-menu';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {HlmTableImports} from '@spartan-ng/helm/table';
import {HlmTooltip} from '@spartan-ng/helm/tooltip';
import {forkJoin, Subscription} from 'rxjs';

import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {RotatingProxy, RotatingProxyInstance} from '../models/RotatingProxy';
import {UserSettings} from '../models/UserSettings';
import {ClipboardService} from '../services/clipboard.service';
import {HttpService} from '../services/http.service';
import {NotificationService} from '../services/notification-service.service';
import {WorkspaceService} from '../services/workspace.service';
import {getHttpErrorMessage} from '../shared/http-error';
import {PageLoadErrorComponent} from '../shared/page-load-error/page-load-error.component';
import {formatHostPort} from '../shared/proxy-address';
import {loadProxyFilterOptions} from '../shared/proxy-filter-options';
import {formatTimeAgo} from '../shared/time-ago';
import {ConfirmDialogComponent} from '../shared/ui/confirm-dialog.component';
import {ConfirmationService} from '../shared/ui/confirmation.service';
import {connectionUrl, describeProtocol, listenHost, normalizeRotator, protocolLabel, rotatorAddress} from './rotator-connection';
import {RotatorConnectionSheetComponent} from './rotator-connection-sheet.component';
import {RotatorCreateSheetComponent} from './rotator-create-sheet.component';
import {describeLimits} from './rotator-filters';
import {RotatorFiltersSheetComponent} from './rotator-filters-sheet.component';

/** Shorter lists are quicker to read than to search. */
const searchThreshold = 10;

@Component({
  selector: 'app-rotating-proxies',
  imports: [
    DatePipe, DecimalPipe, HlmButton, HlmDropdownMenuImports, HlmSkeleton, HlmTableImports, HlmTooltip,
    ConfirmDialogComponent, PageLoadErrorComponent,
    RotatorConnectionSheetComponent, RotatorCreateSheetComponent, RotatorFiltersSheetComponent,
  ],
  providers: [ConfirmationService],
  templateUrl: './rotating-proxies.component.html',
  styleUrl: './rotating-proxies.component.scss',
})
export class RotatingProxiesComponent implements OnInit {
  readonly workspaces = inject(WorkspaceService);
  private readonly http = inject(HttpService);
  private readonly clipboard = inject(ClipboardService);
  private readonly notification = inject(NotificationService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  readonly rotators = signal<RotatingProxy[]>([]);
  readonly instances = signal<RotatingProxyInstance[]>([]);
  readonly filterOptions = signal<ProxyFilterOptions | undefined>(undefined);
  readonly enabledProtocols = signal<string[]>([]);
  readonly loading = signal(false);
  readonly hasLoaded = signal(false);
  readonly loadError = signal('');
  readonly rotating = signal<ReadonlySet<number>>(new Set());
  readonly copiedId = signal<number | null>(null);
  readonly search = signal('');
  /** Where clients reach Maglane. Changed in the connection sheet, kept until the page is left. */
  readonly host = signal(listenHost);
  readonly skeletonRows = [0, 1, 2, 3];

  readonly createSheet = viewChild.required(RotatorCreateSheetComponent);
  readonly connectionSheet = viewChild.required(RotatorConnectionSheetComponent);
  readonly filtersSheet = viewChild.required(RotatorFiltersSheetComponent);

  private readonly now = signal(Date.now());
  private copiedTimer?: ReturnType<typeof setTimeout>;
  private listRequest?: Subscription;

  /** The API leaves out instances without a free port, but their rotating proxies still name them. */
  readonly severalInstances = computed(() => new Set([
    ...this.instances().map(instance => instance.id),
    ...this.rotators().map(rotator => rotator.instance_id).filter(Boolean),
  ]).size > 1);

  readonly searchable = computed(() => this.rotators().length > searchThreshold);
  private readonly rows = computed(() => this.rotators().map(rotator => {
    const limits = describeLimits(rotator, this.filterOptions(), 2);
    const clients = describeProtocol(rotator.listen_protocol, rotator.listen_transport_protocol);
    const proxies = protocolLabel(rotator.protocol);
    return {
      rotator,
      address: rotatorAddress(rotator, this.host()),
      protocol: clients === proxies ? clients : `${clients} → ${proxies}`,
      protocolTitle: `Clients connect with ${clients}, the proxies use ${proxies}`,
      limits: limits.slice(0, 2).join('\u00a0· ') + (limits.length > 2 ? ` +${limits.length - 2}` : ''),
      allLimits: describeLimits(rotator, this.filterOptions()).join(' · '),
      lastUsed: formatTimeAgo(rotator.last_rotation_at, this.now()),
      copyLabel: !connectionUrl(rotator, this.host()) ? 'Copy address' : rotator.auth_required ? 'Copy URL with login' : 'Copy URL',
    };
  }));
  readonly visibleRows = computed(() => {
    const term = this.search().trim().toLowerCase();
    if (!term || !this.searchable()) return this.rows();
    return this.rows().filter(({rotator, address, protocol, allLimits}) =>
      [rotator.name, address, protocol, allLimits].some(text => text.toLowerCase().includes(term)));
  });

  constructor() {
    const clock = setInterval(() => this.now.set(Date.now()), 30_000);
    this.destroyRef.onDestroy(() => {
      clearInterval(clock);
      clearTimeout(this.copiedTimer);
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set('');
    loadProxyFilterOptions(this.http, this.notification)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({filters}) => this.filterOptions.set(filters));
    // An older response could bring back what was deleted in the meantime.
    this.listRequest?.unsubscribe();
    this.listRequest = forkJoin({
      rotators: this.http.getRotatingProxies(),
      settings: this.http.getUserSettings(),
      instances: this.http.getRotatingProxyInstances(),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({rotators, settings, instances}) => {
        this.rotators.set((rotators ?? []).map(normalizeRotator));
        this.instances.set(instances ?? []);
        this.enabledProtocols.set(enabledProtocols(settings));
        this.now.set(Date.now());
        this.loading.set(false);
        this.hasLoaded.set(true);
      },
      error: err => {
        this.loading.set(false);
        const message = getHttpErrorMessage(err);
        // A failed refresh keeps the list on screen.
        if (this.hasLoaded()) this.notification.showError('Could not load rotating proxies: ' + message);
        else this.loadError.set(message);
      },
    });
  }

  showCreated(created: RotatingProxy): void {
    const rotator = normalizeRotator(created);
    this.rotators.update(list => [rotator, ...list.filter(item => item.id !== rotator.id)]);
    this.connectionSheet().open(rotator, true);
    this.load();
  }

  async copyConnection(rotator: RotatingProxy): Promise<void> {
    const url = connectionUrl(rotator, this.host());
    if (!await this.clipboard.copyText(url ?? rotatorAddress(rotator, this.host()))) {
      this.notification.showWarn('Could not copy to clipboard.');
      return;
    }
    this.copiedId.set(rotator.id);
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.copiedId.set(null), 1400);
    this.notification.showSuccess(
      !url ? 'Address copied.' : rotator.auth_required ? 'Connection URL copied, including username and password.' : 'Connection URL copied.');
  }

  nextProxy(rotator: RotatingProxy): void {
    if (this.rotating().has(rotator.id)) return;
    this.setRotating(rotator.id, true);
    this.http.getNextRotatingProxy(rotator.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: proxy => {
        this.setRotating(rotator.id, false);
        const address = formatHostPort(proxy.ip, proxy.port);
        this.now.set(Date.now());
        this.rotators.update(list => list.map(item => item.id === rotator.id
          ? {...item, last_served_proxy: address, last_rotation_at: new Date().toISOString()}
          : item));
        this.notification.showSuccess(`Next proxy of ${rotator.name}: ${address} (${protocolLabel(proxy.protocol)})`);
      },
      error: err => {
        this.setRotating(rotator.id, false);
        this.notification.showError('Could not get the next proxy: ' + getHttpErrorMessage(err));
      },
    });
  }

  confirmDelete(rotator: RotatingProxy): void {
    if (!this.workspaces.canOperate()) return;
    this.confirmation.confirm({
      header: `Delete "${rotator.name}"?`,
      message: `Clients using ${rotatorAddress(rotator, this.host())} stop working immediately. This cannot be undone.`,
      acceptLabel: 'Delete rotating proxy',
      accept: () => this.delete(rotator),
    });
  }

  private delete(rotator: RotatingProxy): void {
    this.http.deleteRotatingProxy(rotator.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.rotators.update(list => list.filter(item => item.id !== rotator.id));
        this.recoverFocus();
        this.notification.showSuccess(`${rotator.name} deleted.`);
        // The deletion freed a port.
        this.load();
      },
      error: err => this.notification.showError('Could not delete the rotating proxy: ' + getHttpErrorMessage(err)),
    });
  }

  /**
   * The button that opened a dialog can be gone when it closes. Focus then moves to the page instead of getting lost.
   * A dialog that is still closing would hand focus back to that missing button, so it counts as lost too.
   */
  recoverFocus(): void {
    afterNextRender(() => {
      const active = document.activeElement;
      if (active === document.body || active?.closest('.app-dialog-panel[data-state="closed"]')) {
        document.getElementById('main-content')?.focus({preventScroll: true});
      }
    }, {injector: this.injector});
  }

  private setRotating(id: number, active: boolean): void {
    this.rotating.update(ids => {
      const next = new Set(ids);
      if (active) next.add(id);
      else next.delete(id);
      return next;
    });
  }
}

function enabledProtocols(settings: UserSettings | null | undefined): string[] {
  return [
    settings?.http_protocol && 'http',
    settings?.https_protocol && 'https',
    settings?.socks4_protocol && 'socks4',
    settings?.socks5_protocol && 'socks5',
  ].filter(protocol => typeof protocol === 'string');
}
