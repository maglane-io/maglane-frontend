import {TablePageEvent} from '../ui/pagination.component';
import {CdkMenuTrigger} from '@angular/cdk/menu';
import {HlmCheckbox} from '@spartan-ng/helm/checkbox';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {HlmDropdownMenuImports} from '@spartan-ng/helm/dropdown-menu';
import {HlmTableImports} from '@spartan-ng/helm/table';
import {PaginationComponent} from '../ui/pagination.component';
import {PageScrollTarget, scrollTableToPageTarget} from '../table-pagination';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  inject,
  Injector,
  LOCALE_ID,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  signal,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import {DecimalPipe, NgClass} from '@angular/common';
import {SelectionModel} from '@angular/cdk/collections';

import {ProxyInfo} from '../../models/ProxyInfo';
import {ProxyReputation} from '../../models/ProxyReputation';
import {ClipboardService} from '../../services/clipboard.service';
import {HealthBarCellComponent} from '../health-bar-cell/health-bar-cell.component';
import {addressBreakParts, formatHostPort, splitHostPort} from '../proxy-address';
import {formatDate} from '@angular/common';
import {TIMESTAMP_FORMAT} from '../date-formats';
import {ProxyTag} from '../../models/ProxyTag';
import {ProxyTagSelectorComponent} from '../proxy-tag-selector/proxy-tag-selector.component';
import {ManagedProxyState} from '../../models/Workspace';
import {
  DEFAULT_PROXY_TABLE_COLUMNS,
  ProxyTableColumnDefinition,
  ProxyTableColumnId,
  getProxyTableColumnDefinition,
  normalizeProxyTableColumns,
} from './proxy-table-columns';

interface ProxyRowMeta {
  address: string;
  hostParts: string[];
  hasReputation: boolean;
  reputationBadgeClass: string;
  reputationLabel: string;
  reputationScore: string;
  latestCheckLabel: string;
}

type ProxyRow = ProxyInfo & { __meta?: ProxyRowMeta };

@Component({
  selector: 'app-proxy-table',
  standalone: true,
  imports: [HlmDropdownMenuImports, HlmCheckbox, HlmSkeleton, HlmTableImports, PaginationComponent,
    NgClass,
    DecimalPipe,

    HealthBarCellComponent,
    ProxyTagSelectorComponent,
  ],
  templateUrl: './proxy-table.component.html',
  styleUrls: ['./proxy-table.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProxyTableComponent implements OnChanges, OnDestroy {
  @ViewChild('tableRoot', { read: ElementRef }) private tableRoot?: ElementRef<HTMLElement>;
  @ViewChild('activeActionsTrigger', { read: CdkMenuTrigger }) private activeActionsTrigger?: CdkMenuTrigger;

  private _proxies: ProxyRow[] = [];
  private _columns: ProxyTableColumnId[] = [...DEFAULT_PROXY_TABLE_COLUMNS];
  private _visibleColumns: ProxyTableColumnDefinition[] =
    DEFAULT_PROXY_TABLE_COLUMNS.map(column => getProxyTableColumnDefinition(column));
  private readonly locale = inject(LOCALE_ID);
  private readonly injector = inject(Injector);
  readonly activeActionsProxyId = signal<number | null>(null);

  @Input()
  set proxies(value: ProxyInfo[]) {
    this._proxies = (value ?? []) as ProxyRow[];
    this.decorateProxies();
  }
  get proxies(): ProxyRow[] {
    return this._proxies;
  }
  @Input()
  set columns(value: ProxyTableColumnId[]) {
    this._columns = normalizeProxyTableColumns(value);
    this._visibleColumns = this._columns.map(column => getProxyTableColumnDefinition(column));
  }
  get columns(): ProxyTableColumnId[] {
    return this._columns;
  }
  @Input() loading = false;
  @Input() hasLoaded = false;
  @Input() page = 1;
  @Input() pageSize = 20;
  @Input() totalRecords = 0;
  @Input() rowsPerPageOptions: number[] = [20, 50];
  @Input() skeletonRows: unknown[] = [];

  @Input() selectionEnabled = false;
  @Input() selection: ProxyInfo[] = [];
  @Input() selectionModel?: SelectionModel<ProxyInfo>;
  @Input() isAllSelected = false;

  @Input() sortable = false;
  @Input() sortField: string | null = null;
  @Input() sortOrder: number | null = null;
  @Input() checkingProxyIds: Record<number, boolean> = {};
  @Input() savingTagProxyIds: Record<number, boolean> = {};
  @Input() availableTags: readonly ProxyTag[] = [];
  @Input() tagEditingEnabled = true;
  @Input() checkEnabled = false;
  @Input() lifecycleEnabled = false;
  @Input() lifecycleChangingIds: Record<number, boolean> = {};

  @Input() emptyReputationLabel = '—';
  @Input() missingReputationScoreLabel: string | null = null;
  @Input() virtualScroll = false;
  @Input() scrollHeight: string | null = null;
  @Input() pageScrollTargetStorageKey: string | null = null;

  @Output() lazyLoad = new EventEmitter<TablePageEvent>();
  @Output() toggleSelection = new EventEmitter<ProxyInfo>();
  @Output() masterToggle = new EventEmitter<void>();
  @Output() sort = new EventEmitter<{ field: string; order: number }>();
  @Output() checkNow = new EventEmitter<ProxyInfo>();
  @Output() viewProxy = new EventEmitter<ProxyInfo>();
  @Output() tagSelectionChange = new EventEmitter<{proxy: ProxyInfo; tagIds: number[]}>();
  @Output() manageTags = new EventEmitter<void>();
  @Output() lifecycleChange = new EventEmitter<{proxy: ProxyInfo; state: ManagedProxyState}>();

  copiedValueKey: string | null = null;
  pageScrollTarget: PageScrollTarget = 'top';
  private copyFeedbackTimeout?: ReturnType<typeof setTimeout>;
  private pendingPageScroll = false;
  /** True while the table renders rows as phone cards (matches the 640px container query). */
  cardLayout = false;
  private sizeObserver?: ResizeObserver;

  constructor(
    private cdr: ChangeDetectorRef,
    private clipboardService: ClipboardService,
    host: ElementRef<HTMLElement>,
  ) {
    afterNextRender(() => {
      this.sizeObserver = new ResizeObserver(entries => {
        const width = entries[0]?.contentRect.width ?? 0;
        const cardLayout = width > 0 && width <= 640;
        if (cardLayout !== this.cardLayout) {
          this.cardLayout = cardLayout;
          this.cdr.markForCheck();
        }
      });
      this.sizeObserver.observe(host.nativeElement);
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['page']) {
      if (!changes['page'].firstChange) {
        this.pendingPageScroll = true;
        if (!this.loading) {
          this.applyPendingPageScroll();
        }
      }
    }

    if (changes['loading'] && changes['loading'].previousValue === true && !this.loading) {
      this.applyPendingPageScroll();
    }

    if (changes['emptyReputationLabel'] || changes['missingReputationScoreLabel']) {
      this.decorateProxies();
    }

  }

  ngOnDestroy(): void {
    this.sizeObserver?.disconnect();
    if (this.copyFeedbackTimeout) {
      clearTimeout(this.copyFeedbackTimeout);
    }
  }

  openActionsMenu(proxy: ProxyInfo): void {
    this.activeActionsProxyId.set(proxy.id);
    this.cdr.markForCheck();
    afterNextRender(() => {
      this.activeActionsTrigger?.open();
    }, { injector: this.injector });
  }

  get columnCount(): number {
    return this.visibleColumns.length + (this.selectionEnabled ? 1 : 0);
  }

  get visibleColumns(): ProxyTableColumnDefinition[] {
    return this._visibleColumns;
  }

  get scoreFallback(): string {
    return this.missingReputationScoreLabel ?? this.emptyReputationLabel;
  }

  onMasterToggle(): void {
    if (!this.selectionEnabled) {
      return;
    }
    this.masterToggle.emit();
  }

  isSomeSelected(): boolean {
    if (!this.selectionEnabled || !this.selectionModel) {
      return false;
    }
    const count = this.selectionModel.selected.length;
    return count > 0 && !this.isAllSelected;
  }

  onToggleSelection(proxy: ProxyInfo): void {
    if (!this.selectionEnabled) {
      return;
    }
    this.toggleSelection.emit(proxy);
  }

  sortColumn(field: string): void {
    this.onSort({field, order: this.sortField === field && this.sortOrder === 1 ? -1 : 1});
  }

  onSort(event: { field: string; order: number }): void {
    if (!this.sortable) {
      return;
    }
    this.sort.emit(event);
  }

  isCheckingProxy(proxyId: number): boolean {
    return this.checkingProxyIds[proxyId];
  }

  isSavingProxyTags(proxyId: number): boolean {
    return !!this.savingTagProxyIds[proxyId];
  }

  managedState(proxy: ProxyInfo): ManagedProxyState {
    return proxy.state === 'paused' || proxy.state === 'archived' ? proxy.state : 'active';
  }

  isChangingLifecycle(proxyId: number): boolean {
    return !!this.lifecycleChangingIds[proxyId];
  }

  lifecycleLabel(proxy: ProxyInfo): string {
    return this.managedState(proxy) === 'active' ? 'Pause' : 'Activate';
  }

  lifecycleIcon(proxy: ProxyInfo): string {
    return this.managedState(proxy) === 'active' ? 'icon-pause' : 'icon-play';
  }

  onLifecycleChange(event: Event | undefined, proxy: ProxyInfo, state: ManagedProxyState): void {
    event?.stopPropagation();
    if (!this.lifecycleEnabled || this.isChangingLifecycle(proxy.id)) {
      return;
    }
    this.lifecycleChange.emit({proxy, state});
  }

  onTagSelectionChange(proxy: ProxyInfo, tagIds: number[]): void {
    this.tagSelectionChange.emit({proxy, tagIds});
  }

  onCheckNow(event: Event | { originalEvent?: Event }, proxy: ProxyInfo): void {
    if ((event as { originalEvent?: Event }).originalEvent) {
      (event as { originalEvent?: Event }).originalEvent?.stopPropagation?.();
    } else {
      (event as Event)?.stopPropagation?.();
    }
    this.checkNow.emit(proxy);
  }

  trackByColumn(_index: number, column: ProxyTableColumnDefinition): ProxyTableColumnId {
    return column.id;
  }

  skeletonWidth(column: ProxyTableColumnDefinition): string {
    return column.skeletonWidth ?? '6rem';
  }

  hasHealthValue(value: number | null | undefined): boolean {
    return typeof value === 'number' && Number.isFinite(value);
  }

  healthDeadPercent(value: number | null | undefined): number {
    if (!this.hasHealthValue(value)) {
      return 0;
    }
    return Math.max(0, 100 - (value as number));
  }

  onViewProxy(event: Event | { originalEvent?: Event }, proxy: ProxyInfo): void {
    if ((event as { originalEvent?: Event }).originalEvent) {
      (event as { originalEvent?: Event }).originalEvent?.stopPropagation?.();
    } else {
      (event as Event)?.stopPropagation?.();
    }
    this.viewProxy.emit(proxy);
  }

  isCopied(proxy: ProxyInfo, field: 'ip' | 'ip_port' | 'port'): boolean {
    return this.copiedValueKey === this.getCopyValueKey(proxy, field);
  }

  async copyProxyValue(event: MouseEvent | undefined, proxy: ProxyInfo, field: 'ip' | 'ip_port' | 'port'): Promise<void> {
    event?.stopPropagation();
    const value = this.resolveCopyValue(proxy, field);
    if (!value) {
      return;
    }
    const key = this.getCopyValueKey(proxy, field);
    this.showCopyFeedback(key);
    await this.clipboardService.copyText(value);
  }

  formatProxyAddress(proxy: ProxyInfo): string {
    return (proxy as ProxyRow).__meta?.address ?? formatHostPort(proxy.ip, proxy.port);
  }

  /** Host part of the address (IPv6 in brackets), split at readable line-break points. */
  hostParts(proxy: ProxyInfo): string[] {
    return (proxy as ProxyRow).__meta?.hostParts ?? addressBreakParts(splitHostPort(this.formatProxyAddress(proxy)).host);
  }

  private decorateProxies(): void {
    if (!this._proxies.length) {
      return;
    }
    for (const proxy of this._proxies) {
      this.buildMeta(proxy);
    }
  }

  private buildMeta(proxy: ProxyRow): ProxyRowMeta {
    const address = formatHostPort(proxy.ip, proxy.port);
    const hostParts = addressBreakParts(splitHostPort(address).host);
    const reputation = this.getPrimaryReputation(proxy);
    if (!reputation) {
      proxy.__meta = {
        address,
        hostParts,
        hasReputation: false,
        reputationBadgeClass: 'reputation-badge reputation-badge--unknown',
        reputationLabel: 'Unknown',
        reputationScore: this.scoreFallback,
        latestCheckLabel: this.formatLatestCheck(proxy.latest_check),
      };
      return proxy.__meta;
    }

    const rawLabel = `${reputation.label ?? ''}`.trim();
    const label = rawLabel.length > 0 ? rawLabel : 'Unknown';
    const normalized = label.toLowerCase();
    let badgeClass = 'reputation-badge reputation-badge--unknown';
    if (normalized === 'good') {
      badgeClass = 'reputation-badge reputation-badge--good';
    } else if (normalized === 'neutral') {
      badgeClass = 'reputation-badge reputation-badge--neutral';
    } else if (normalized === 'poor') {
      badgeClass = 'reputation-badge reputation-badge--poor';
    }

    const score = reputation.score === null || reputation.score === undefined
      ? this.scoreFallback
      : Math.round(reputation.score).toString();

    proxy.__meta = {
      address,
      hostParts,
      hasReputation: true,
      reputationBadgeClass: badgeClass,
      reputationLabel: label,
      reputationScore: score,
      latestCheckLabel: this.formatLatestCheck(proxy.latest_check),
    };
    return proxy.__meta;
  }

  private formatLatestCheck(value: unknown): string {
    if (!value) {
      return '—';
    }
    const date = value instanceof Date ? value : new Date(value as string);
    if (!Number.isFinite(date.getTime())) {
      return '—';
    }
    return formatDate(date, TIMESTAMP_FORMAT, this.locale);
  }

  private getPrimaryReputation(proxy: ProxyInfo): ProxyReputation | null {
    const reputation = proxy.reputation;
    if (!reputation) {
      return null;
    }

    if (reputation.overall) {
      return reputation.overall;
    }

    if (reputation.protocols) {
      for (const rep of Object.values(reputation.protocols)) {
        if (rep) {
          return rep;
        }
      }
    }

    return null;
  }

  private resolveCopyValue(proxy: ProxyInfo, field: 'ip' | 'ip_port' | 'port'): string {
    if (field === 'ip_port') {
      return this.formatProxyAddress(proxy);
    }
    if (field === 'port') {
      return `${proxy.port}`;
    }
    return proxy.ip;
  }

  private getCopyValueKey(proxy: ProxyInfo, field: 'ip' | 'ip_port' | 'port'): string {
    return `${proxy.id}:${field}`;
  }

  private showCopyFeedback(key: string): void {
    this.copiedValueKey = key;
    if (this.copyFeedbackTimeout) {
      clearTimeout(this.copyFeedbackTimeout);
    }
    this.copyFeedbackTimeout = setTimeout(() => {
      if (this.copiedValueKey === key) {
        this.copiedValueKey = null;
        this.cdr.markForCheck();
      }
    }, 1400);
    this.cdr.markForCheck();
  }

  private applyPendingPageScroll(): void {
    if (!this.pendingPageScroll) {
      return;
    }

    this.pendingPageScroll = false;
    setTimeout(() => this.scrollToPageTarget(), 0);
  }

  private scrollToPageTarget(): void {
    scrollTableToPageTarget(this.tableRoot?.nativeElement, this.pageScrollTarget);
  }

}
