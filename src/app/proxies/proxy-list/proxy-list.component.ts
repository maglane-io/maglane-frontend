import {HlmButton} from '@spartan-ng/helm/button';
import {HlmPopoverImports} from '@spartan-ng/helm/popover';
import {TablePageEvent} from '../../shared/ui/pagination.component';
import {readPageSize, writePageSize} from '../../shared/table-pagination';
import {loadProxyFilterOptions} from '../../shared/proxy-filter-options';
import {
  afterNextRender,
  Component,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  computed,
  signal
} from '@angular/core';
import {FormBuilder, FormGroup, FormsModule, ReactiveFormsModule} from '@angular/forms';
import {HttpService} from '../../services/http.service';
import {ProxyInfo} from '../../models/ProxyInfo';
import {SelectionModel} from '@angular/cdk/collections';

import {NotificationService} from '../../services/notification-service.service';
import {Observable, Subscription} from 'rxjs';
import {filter, finalize, takeUntil} from 'rxjs/operators';
import {ExportProxiesComponent} from './export-proxies/export-proxies.component';
import {AddProxiesComponent} from './add-proxies/add-proxies.component';
import {ActivatedRoute, NavigationStart, Router} from '@angular/router';
import {DeleteProxiesComponent} from './delete-proxies/delete-proxies.component';

import {ProxyListFilters} from '../../models/ProxyListFilters';
import {ProxyFilterOptions} from '../../models/ProxyFilterOptions';
import {UserSettings} from '../../models/UserSettings';
import {ProxyFilterPanelComponent} from '../../shared/proxy-filter-panel/proxy-filter-panel.component';
import {ProxyTableComponent} from '../../shared/proxy-table/proxy-table.component';
import {
  DEFAULT_PROXY_TABLE_COLUMNS,
  PROXY_TABLE_COLUMN_DEFINITIONS,
  ProxyTableColumnId,
  normalizeProxyTableColumns,
} from '../../shared/proxy-table/proxy-table-columns';
import {SettingsService} from '../../services/settings.service';
import {ColumnPickerPanelComponent} from '../../shared/column-picker-panel/column-picker-panel.component';
import {UserService} from '../../services/authorization/user.service';
import {
  ProxyFilterOption,
  ProxyListAppliedFilters,
  ProxyListFilterFormValues,
  PROXY_REPUTATION_OPTIONS,
  PROXY_STATUS_OPTIONS,
  activeProxyFilterCount,
  buildFiltersFromFormValue,
  buildProxyListFilterPayload,
  createDefaultProxyFilterValues,
  createProxyFilterControls,
  createDefaultProxyListAppliedFilters,
  normalizeIdSelection,
  normalizeProxyStateFilter,
  normalizeNumber,
  normalizePercentage,
  normalizeSelection,
  proxyFiltersFromQuery,
  syncFilterFormWithApplied,
} from '../../shared/proxy-filters';
import {ProxyTagService} from '../../services/proxy-tag.service';
import {ProxyTagManagerComponent} from '../../shared/proxy-tag-manager/proxy-tag-manager.component';
import {WorkspaceService} from '../../services/workspace.service';
import {InteractivePanelKey, RoutePrefetchService} from '../../services/route-prefetch.service';
import {ManagedProxyState} from '../../models/Workspace';
import {InventoryPageShellComponent} from '../../shared/inventory-page-shell/inventory-page-shell.component';

@Component({
  selector: 'app-proxy-list',
  standalone: true,
  imports: [
    HlmButton,
    HlmPopoverImports,
    ReactiveFormsModule,
    FormsModule,

    AddProxiesComponent,
    ExportProxiesComponent,
    DeleteProxiesComponent,
    ProxyFilterPanelComponent,
    ProxyTableComponent,
    ColumnPickerPanelComponent,
    ProxyTagManagerComponent,
    InventoryPageShellComponent,
  ],
  templateUrl: './proxy-list.component.html',
  styleUrls: ['./proxy-list.component.scss']
})
export class ProxyListComponent implements OnInit, OnDestroy {

  dataSource = signal<ProxyInfo[]>([]);
  selection = new SelectionModel<ProxyInfo>(true, []);
  selectedProxies = signal<ProxyInfo[]>([]);
  page = signal(1);
  pageSize = signal(40);
  readonly rowsPerPageOptions = [20, 40, 60, 100];
  readonly skeletonRows = Array.from({ length: 8 });
  totalItems = signal(0);
  hasLoaded = signal(false);
  isLoading = signal(false);
  searchTerm = signal('');
  filterPanelOpen = signal(false);
  filterOptionsLoaded = signal(false);
  filterOptions = signal<ProxyFilterOptions>({countries: [], types: [], anonymityLevels: [], tags: []});
  countryOptions = signal<ProxyFilterOption[]>([]);
  typeOptions = signal<ProxyFilterOption[]>([]);
  anonymityOptions = signal<ProxyFilterOption[]>([]);
  appliedFilters = signal<ProxyListAppliedFilters>(createDefaultProxyListAppliedFilters());
  displayedColumns = signal<ProxyTableColumnId[]>([...DEFAULT_PROXY_TABLE_COLUMNS]);
  columnPickerColumns = signal(PROXY_TABLE_COLUMN_DEFINITIONS);
  columnPanelOpen = signal(false);
  tagManagerOpenSeq = signal(0);
  exportOpenSeq = signal(0);
  deleteOpenSeq = signal(0);
  deferredActionsReady = signal(false);
  protected readonly routePrefetch = inject(RoutePrefetchService);
  private readonly injector = inject(Injector);
  private notifiedPrefetch = false;
  isSavingColumnPreferences = signal(false);
  checkingProxyIds = signal<Record<number, boolean>>({});
  savingTagProxyIds = signal<Record<number, boolean>>({});
  lifecycleChangingIds = signal<Record<number, boolean>>({});
  readonly activeFilterCount = computed(() => activeProxyFilterCount(this.appliedFilters()));
  filterForm: FormGroup;
  readonly proxyStatusOptions = PROXY_STATUS_OPTIONS;
  readonly proxyReputationOptions = PROXY_REPUTATION_OPTIONS;
  readonly defaultProxyTableColumns = DEFAULT_PROXY_TABLE_COLUMNS;
  isAdmin = signal(UserService.isAdmin());
  private readonly defaultFilterValues: ProxyListFilterFormValues = createDefaultProxyFilterValues();
  private searchDebounceHandle?: ReturnType<typeof setTimeout>;
  private readonly pageSizeStorageKey = 'maglane-proxy-list-page-size';
  private readonly pageStorageKey = 'maglane-proxy-list-page';
  private readonly scrollStorageKey = 'maglane-proxy-list-scroll-y';
  private readonly restoreStateStorageKey = 'maglane-proxy-list-restore-state';
  private readonly filterStorageKey = 'maglane-proxy-list-filters';
  private pendingScrollY: number | null = null;
  private navigationStart$: Observable<NavigationStart>;
  private isNavigatingAway = false;

  sortField = signal<string | null>(null);
  sortOrder = signal<number | null>(null); // 1 for ascending, -1 for descending

  private proxyListSubscription?: Subscription;
  private navigationSubscription?: Subscription;
  private userSettingsSubscription?: Subscription;
  private roleSubscription?: Subscription;

  constructor(
    private http: HttpService,
    private router: Router,
    private route: ActivatedRoute,
    private fb: FormBuilder,
    private notification: NotificationService,
    private settingsService: SettingsService,
    private userService: UserService,
    readonly tagService: ProxyTagService,
    readonly workspaces: WorkspaceService,
  ) {
    const pagePath = (url: string) => url.split(/[?#]/)[0];
    this.navigationStart$ = this.router.events.pipe(
      filter((event): event is NavigationStart => event instanceof NavigationStart),
      // Only the query changed: the list stays open and must keep its request.
      filter(event => pagePath(event.url) !== pagePath(this.router.url)),
    );
    this.navigationSubscription = this.navigationStart$.subscribe(() => {
      this.isNavigatingAway = true;
      this.proxyListSubscription?.unsubscribe();
    });
    this.filterForm = this.fb.group({
      ...createProxyFilterControls(this.defaultFilterValues),
    });
  }

  ngOnInit(): void {
    this.tagService.load().subscribe({
      error: err => this.notification.showError(
        'Could not load proxy tags: ' + (err?.error?.error ?? err?.message ?? 'Unknown error'),
      ),
    });
    this.columnPickerColumns.set(this.resolveColumnPickerColumns());
    this.syncColumnsFromSettings(this.settingsService.getUserSettings());
    this.userSettingsSubscription = this.settingsService.userSettings$
      .pipe(filter((settings): settings is UserSettings => !!settings))
      .subscribe(settings => this.syncColumnsFromSettings(settings));
    this.roleSubscription = this.userService.role$.subscribe(role => {
      if (role === undefined) {
        return;
      }

      this.isAdmin.set(role === 'admin');
      this.columnPickerColumns.set(this.resolveColumnPickerColumns());
      this.syncColumnsFromSettings(this.settingsService.getUserSettings());
      if (!this.isAdmin()) {
        this.checkingProxyIds.set({});
      }
    });

    const storedPageSize = this.getStoredPageSize();
    if (storedPageSize !== null) {
      this.pageSize.set(storedPageSize);
    }
    const shouldRestoreState = this.consumeRestoreState();
    if (shouldRestoreState) {
      const storedPage = this.getStoredPage();
      if (storedPage !== null) {
        this.page.set(storedPage);
      }
      this.pendingScrollY = this.getStoredScrollY();
      this.clearStoredPageAndScroll();
    } else {
      this.page.set(1);
      this.pendingScrollY = null;
      this.clearStoredPageAndScroll();
    }
    const linkedFilters = proxyFiltersFromQuery(this.route.snapshot.queryParamMap);
    const filters = linkedFilters ?? this.getStoredFilters();
    if (filters) {
      this.appliedFilters.set(filters);
    }
    if (linkedFilters) {
      // From here on they behave like filters set in the panel, so the address must not bring them back.
      this.persistFilters(linkedFilters);
      this.router.navigate([], {relativeTo: this.route, queryParams: {}, replaceUrl: true}).catch(() => {});
    }
    this.getAndSetProxyList();
  }

  getAndSetProxyList(event?: TablePageEvent) {
    this.proxyListSubscription?.unsubscribe();
    this.isNavigatingAway = false;
    this.isLoading.set(true);
    const requestedRows = event?.rows ?? this.pageSize();
    const normalizedRows = Number.isFinite(requestedRows) && requestedRows > 0 ? requestedRows : this.pageSize();
    const rawPage = event ? Math.floor((event.first ?? 0) / normalizedRows) + 1 : this.page();
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const rows = normalizedRows;
    const requestedSortField = this.resolveSortField(event?.sortField);
    const requestedSortOrder = event?.sortOrder ?? this.sortOrder() ?? null;
    const normalizedSortOrder = requestedSortOrder && requestedSortOrder !== 0 ? requestedSortOrder : null;
    const normalizedSortField = normalizedSortOrder ? requestedSortField : null;

    this.sortField.set(normalizedSortField);
    this.sortOrder.set(normalizedSortOrder);

    const trimmedSearch = this.searchTerm().trim();
    const filterPayload = this.buildFilterPayload(this.appliedFilters());
    const includeHealth = this.shouldIncludeHealthInQuery();
    const includeReputation = this.shouldIncludeReputationInQuery();

    this.proxyListSubscription = this.http.getProxyPage(page, {
      rows,
      search: trimmedSearch.length > 0 ? trimmedSearch : undefined,
      filters: filterPayload,
      includeHealth,
      includeReputation,
      sortField: normalizedSortField,
      sortOrder: normalizedSortOrder,
    })
      .pipe(
        takeUntil(this.navigationStart$),
        finalize(() => this.isLoading.set(false))
      )
      .subscribe({
        next: res => {
          if (this.isNavigatingAway) {
            return;
          }
          const data = [...res.proxies];
          this.page.set(page);
          this.pageSize.set(rows);
          this.dataSource.set(data);
          this.totalItems.set(res.total ?? data.length);
          this.pruneSelection();
          this.hasLoaded.set(true);
          this.restoreScrollPosition();
          if (!this.notifiedPrefetch) {
            this.notifiedPrefetch = true;
            afterNextRender(() => {
              this.deferredActionsReady.set(true);
              this.routePrefetch.notifyPageLoaded('proxies');
            }, {injector: this.injector});
          }
        },
        error: err => {
          if (this.isNavigatingAway) {
            return;
          }
          const message = err?.error?.message ?? err?.message ?? 'Unknown error';
          this.notification.showError('Could not get proxy page: ' + message);
          this.hasLoaded.set(true);
        }
      });
  }

  ngOnDestroy(): void {
    this.proxyListSubscription?.unsubscribe();
    this.navigationSubscription?.unsubscribe();
    this.userSettingsSubscription?.unsubscribe();
    this.roleSubscription?.unsubscribe();
    if (this.searchDebounceHandle) {
      clearTimeout(this.searchDebounceHandle);
    }
  }

  onLazyLoad(event: TablePageEvent) {
    const previousSortField = this.sortField();
    const previousSortOrder = this.sortOrder();

    const requestedRows = event.rows ?? this.pageSize();
    const newPageSize = Number.isFinite(requestedRows) && requestedRows > 0 ? requestedRows : this.pageSize();
    const first = event.first ?? 0;
    const newPage = Math.floor(first / newPageSize) + 1;

    const normalizedSortOrder = event.sortOrder && event.sortOrder !== 0 ? event.sortOrder : null;
    const normalizedSortField = normalizedSortOrder ? this.resolveSortField(event.sortField) : null;

    const sortChanged = normalizedSortField !== previousSortField || normalizedSortOrder !== previousSortOrder;
    const pageChanged = newPage !== this.page();
    const pageSizeChanged = newPageSize !== this.pageSize();

    if (!Number.isFinite(newPage) || newPage < 1) {
      return;
    }

    if (sortChanged) {
      return;
    }

    this.page.set(newPage);
    this.pageSize.set(newPageSize);
    this.sortField.set(normalizedSortField);
    this.sortOrder.set(normalizedSortOrder);

    if (pageSizeChanged) {
      this.persistPageSize(newPageSize);
    }

    if (!sortChanged && (pageChanged || pageSizeChanged)) {
      this.getAndSetProxyList(event);
    }
  }

  onSort(event: { field: string; order: number }) {
    const clickedSortField = this.resolveSortField(event.field);
    const isResetClick = clickedSortField === this.sortField() && this.sortOrder() === -1 && event.order === 1;
    const hasOrder = !isResetClick && event.order !== 0 && event.order !== undefined && event.order !== null;
    const normalizedSortField = hasOrder ? clickedSortField : null;
    const normalizedSortOrder = hasOrder ? event.order : null;

    this.page.set(1);
    this.sortField.set(normalizedSortField);
    this.sortOrder.set(normalizedSortOrder);
    this.getAndSetProxyList({
      first: 0,
      rows: this.pageSize(),
      sortField: normalizedSortField ?? undefined,
      sortOrder: normalizedSortOrder ?? undefined,
    });
  }

  toggleSelection(proxy: ProxyInfo): void {
    this.selection.toggle(proxy);
    this.selectedProxies.set([...this.selection.selected]);
  }

  isAllSelected(): boolean {
    const numSelected = this.selection.selected.length;
    const numRows = this.dataSource().length;
    return numSelected === numRows && numRows > 0; // Added numRows > 0 to handle empty table case
  }

  masterToggle(): void {
    this.isAllSelected() ?
      this.selection.clear() :
      this.dataSource().forEach(row => this.selection.select(row));
    this.selectedProxies.set([...this.selection.selected]);
  }

  clearSelection(): void {
    this.selection.clear();
    this.selectedProxies.set([]);
  }

  onProxiesDeleted(): void {
    this.selection.clear();
    this.selectedProxies.set([]);
    this.getAndSetProxyList();
  }

  onSearchTermChange(value: string): void {
    if (this.searchDebounceHandle) {
      clearTimeout(this.searchDebounceHandle);
    }

    this.searchTerm.set(value);
    this.searchDebounceHandle = setTimeout(() => {
      this.page.set(1);
      this.getAndSetProxyList();
    }, 300);
  }

  clearSearch(): void {
    if (!this.searchTerm()) {
      return;
    }
    if (this.searchDebounceHandle) {
      clearTimeout(this.searchDebounceHandle);
      this.searchDebounceHandle = undefined;
    }
    this.searchTerm.set('');
    this.page.set(1);
    this.getAndSetProxyList();
  }

  onFilterPopoverStateChanged(state: string): void {
    if ((state === 'open') !== this.filterPanelOpen()) {
      this.toggleFilterPanel();
    }
  }

  onColumnPopoverStateChanged(state: string): void {
    if ((state === 'open') !== this.columnPanelOpen()) {
      this.openColumnPanel();
    }
  }

  toggleFilterPanel(): void {
    const nextState = !this.filterPanelOpen();
    if (nextState) {
      this.routePrefetch.prefetchPanel('proxyFilter');
      this.syncFilterFormWithApplied();
      this.ensureFilterOptionsLoaded();
      this.columnPanelOpen.set(false);
    }
    this.filterPanelOpen.set(nextState);
  }

  openColumnPanel(): void {
    if (this.columnPanelOpen()) {
      this.columnPanelOpen.set(false);
      return;
    }
    this.routePrefetch.prefetchPanel('columnPicker');
    this.filterPanelOpen.set(false);
    this.columnPanelOpen.set(true);
  }

  closeColumnPanel(): void {
    this.columnPanelOpen.set(false);
  }

  openTagManager(): void {
    this.routePrefetch.prefetchPanel('tagManager');
    this.tagManagerOpenSeq.update(n => n + 1);
  }

  openExportDialog(): void {
    this.routePrefetch.prefetchPanel('exportProxies');
    this.exportOpenSeq.update(n => n + 1);
  }

  openDeleteDialog(): void {
    this.routePrefetch.prefetchPanel('deleteProxies');
    this.deleteOpenSeq.update(n => n + 1);
  }

  prefetchPanel(panel: InteractivePanelKey): void {
    this.routePrefetch.prefetchPanel(panel);
  }

  saveColumnPreferences(nextColumns: string[]): void {
    const previous = this.displayedColumns();
    const next = normalizeProxyTableColumns(nextColumns);
    const previousIncludeHealth = this.columnsNeedHealth(previous);
    const nextIncludeHealth = this.columnsNeedHealth(next);
    const previousIncludeReputation = this.columnsNeedReputation(previous);
    const nextIncludeReputation = this.columnsNeedReputation(next);

    this.displayedColumns.set(next);
    this.columnPanelOpen.set(false);
    this.isSavingColumnPreferences.set(true);

    this.settingsService.saveProxyListColumns(next)
      .pipe(finalize(() => this.isSavingColumnPreferences.set(false)))
      .subscribe({
        next: () => {
          if (
            previousIncludeHealth !== nextIncludeHealth ||
            previousIncludeReputation !== nextIncludeReputation
          ) {
            this.getAndSetProxyList();
          }
        },
        error: err => {
          this.displayedColumns.set(previous);
          const message = err?.error?.message ?? err?.message ?? 'Unknown error';
          this.notification.showError('Could not save column settings: ' + message);
        }
      });
  }

  proxyTableColumns(): ProxyTableColumnId[] {
    return this.displayedColumns().filter(column => this.isAdmin() || column !== 'check_now');
  }

  applyFilters(): void {
    const nextFilters = this.buildFiltersFromForm();
    this.appliedFilters.set(nextFilters);
    this.persistFilters(nextFilters);
    this.page.set(1);
    this.getAndSetProxyList();
    this.filterPanelOpen.set(false);
  }

  clearFilters(): void {
    this.filterForm.reset(this.defaultFilterValues);
    this.appliedFilters.set(createDefaultProxyListAppliedFilters());
    this.clearStoredFilters();
    this.page.set(1);
    this.getAndSetProxyList();
  }

  hasActiveFilters(): boolean {
    return this.activeFilterCount() > 0;
  }

  filterButtonLabel(): string {
    const count = this.activeFilterCount();
    if (count === 0) {
      return 'Filters';
    }
    return `Filters (${count})`;
  }

  private ensureFilterOptionsLoaded(): void {
    if (this.filterOptionsLoaded()) {
      return;
    }
    loadProxyFilterOptions(this.http, this.notification).subscribe(options => {
      this.filterOptions.set(options.filters);
      this.countryOptions.set(options.countries);
      this.typeOptions.set(options.types);
      this.anonymityOptions.set(options.anonymityLevels);
      this.filterOptionsLoaded.set(true);
    });
  }

  private syncFilterFormWithApplied(): void {
    syncFilterFormWithApplied(this.filterForm, this.appliedFilters());
  }

  private buildFiltersFromForm(): ProxyListAppliedFilters {
    const formValue = this.filterForm.getRawValue() as ProxyListFilterFormValues;
    return buildFiltersFromFormValue(formValue);
  }

  private buildFilterPayload(filters: ProxyListAppliedFilters): ProxyListFilters | undefined {
    return buildProxyListFilterPayload(filters);
  }

  private shouldIncludeHealthInQuery(): boolean {
    return this.columnsNeedHealth(this.displayedColumns());
  }

  private shouldIncludeReputationInQuery(): boolean {
    return this.columnsNeedReputation(this.displayedColumns());
  }

  private columnsNeedHealth(columns: readonly ProxyTableColumnId[]): boolean {
    return columns.some((column) =>
      column === 'health_overall' ||
      column === 'health_http' ||
      column === 'health_https' ||
      column === 'health_socks4' ||
      column === 'health_socks5'
    );
  }

  private columnsNeedReputation(columns: readonly ProxyTableColumnId[]): boolean {
    return columns.includes('reputation');
  }

  private resolveSortField(sortField: TablePageEvent['sortField']): string | null {
    if (!sortField) {
      return this.sortField() ?? null;
    }

    return Array.isArray(sortField) ? sortField[0] : sortField;
  }

  onProxiesAdded(): void {
    this.selection.clear();
    this.selectedProxies.set([]);
    this.page.set(1);
    this.getAndSetProxyList();
  }

  onTagSelectionChange(event: {proxy: ProxyInfo; tagIds: number[]}): void {
    const proxy = event.proxy;
    if (!proxy?.id || this.savingTagProxyIds()[proxy.id]) {
      return;
    }

    this.savingTagProxyIds.update(current => ({...current, [proxy.id]: true}));
    this.tagService.replaceProxyTags(proxy.id, event.tagIds).subscribe({
      next: tags => {
        proxy.tags = tags;
        this.dataSource.set([...this.dataSource()]);
      },
      error: err => {
        const message = err?.error?.error ?? err?.message ?? 'Unknown error';
        this.notification.showError('Could not update proxy tags: ' + message);
      },
    }).add(() => {
      this.savingTagProxyIds.update(current => {
        const next = {...current};
        delete next[proxy.id];
        return next;
      });
    });
  }

  onTagCatalogChanged(): void {
    const validTagIds = new Set(this.tagService.tags().map(tag => tag.id));
    const current = this.appliedFilters();
    const tagIds = current.tagIds.filter(id => validTagIds.has(id));
    if (tagIds.length === current.tagIds.length) {
      return;
    }

    const next = {...current, tagIds};
    this.appliedFilters.set(next);
    this.persistFilters(next);
    this.page.set(1);
    this.getAndSetProxyList();
  }

  onLifecycleChange(event: {proxy: ProxyInfo; state: ManagedProxyState}): void {
    const {proxy, state} = event;
    if (!proxy?.id || !this.workspaces.canOperate() || this.lifecycleChangingIds()[proxy.id]) {
      return;
    }
    this.lifecycleChangingIds.update(current => ({...current, [proxy.id]: true}));
    this.http.updateManagedProxyLifecycle(proxy.id, state).subscribe({
      next: () => {
        proxy.state = state;
        proxy.pause_reason = state === 'paused' ? 'manual' : '';
        this.dataSource.set([...this.dataSource()]);
        if (this.appliedFilters().states.length > 0) {
          this.getAndSetProxyList();
        }
        this.workspaces.refresh().subscribe();
        this.notification.showSuccess(
          state === 'active' ? 'Proxy activated' : state === 'paused' ? 'Proxy paused' : 'Proxy archived',
        );
      },
      error: err => {
        const message = err?.error?.error ?? err?.message ?? 'Unknown error';
        this.notification.showError('Could not change proxy lifecycle: ' + message);
      },
    }).add(() => {
      this.lifecycleChangingIds.update(current => {
        const next = {...current};
        delete next[proxy.id];
        return next;
      });
    });
  }

  refreshList(): void {
    if (this.searchDebounceHandle) {
      clearTimeout(this.searchDebounceHandle);
      this.searchDebounceHandle = undefined;
    }

    this.getAndSetProxyList();
  }

  private pruneSelection(): void {
    if (this.selection.isEmpty()) {
      this.selectedProxies.set([]);
      return;
    }

    const ids = new Set(this.dataSource().map(proxy => proxy.id));
    const retained = this.selection.selected.filter(proxy => ids.has(proxy.id));

    this.selection.clear();
    retained.forEach(proxy => this.selection.select(proxy));
    this.selectedProxies.set([...retained]);
  }

  onViewProxy(proxy: ProxyInfo): void {
    this.markRestoreState();
    this.persistPage(this.page());
    this.persistScrollPosition();
    this.router.navigate(['/proxies', proxy.id]).catch(() => {});
  }

  checkProxyNow(proxy: ProxyInfo): void {
    if (!this.isAdmin() || !proxy?.id) {
      return;
    }

    this.checkingProxyIds.update(current => ({
      ...current,
      [proxy.id]: true,
    }));

    this.http.requeueProxy(proxy.id).subscribe({
      next: res => {
        this.notification.showSuccess(res?.message ?? 'Proxy queued successfully');
      },
      error: err => {
        const message = err?.error?.error ?? err?.message ?? 'Unknown error';
        this.notification.showError('Could not queue proxy: ' + message);
      }
    }).add(() => {
      this.checkingProxyIds.update(current => {
        const next = { ...current };
        delete next[proxy.id];
        return next;
      });
    });
  }

  private getStoredPageSize(): number | null {
    return readPageSize(this.pageSizeStorageKey, this.rowsPerPageOptions);
  }

  private persistPageSize(size: number): void {
    writePageSize(this.pageSizeStorageKey, size);
  }

  private getStoredPage(): number | null {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return null;
      }
      const raw = storage.getItem(this.pageStorageKey);
      if (!raw) {
        return null;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 1) {
        return null;
      }
      return Math.floor(parsed);
    } catch {
      return null;
    }
  }

  private persistPage(page: number): void {
    if (!Number.isFinite(page) || page < 1) {
      return;
    }
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.setItem(this.pageStorageKey, Math.floor(page).toString());
    } catch {
      // ignore persistence errors (private browsing, SSR)
    }
  }

  private clearStoredPageAndScroll(): void {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.removeItem(this.pageStorageKey);
      storage.removeItem(this.scrollStorageKey);
    } catch {
      // ignore persistence errors (private browsing, SSR)
    }
  }

  private markRestoreState(): void {
    try {
      const storage = this.getSessionStorage();
      if (!storage) {
        return;
      }
      storage.setItem(this.restoreStateStorageKey, '1');
    } catch {
      // ignore persistence errors (private browsing, SSR)
    }
  }

  private consumeRestoreState(): boolean {
    try {
      const storage = this.getSessionStorage();
      if (!storage) {
        return false;
      }
      const raw = storage.getItem(this.restoreStateStorageKey);
      if (raw !== '1') {
        return false;
      }
      storage.removeItem(this.restoreStateStorageKey);
      return true;
    } catch {
      return false;
    }
  }

  private getStoredScrollY(): number | null {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return null;
      }
      const raw = storage.getItem(this.scrollStorageKey);
      if (raw === null) {
        return null;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private persistScrollPosition(): void {
    if (typeof window === 'undefined') {
      return;
    }
    const container = this.getScrollContainer();
    const scrollY = container ? container.scrollTop : (window.scrollY ?? window.pageYOffset ?? 0);
    if (!Number.isFinite(scrollY) || scrollY < 0) {
      return;
    }
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.setItem(this.scrollStorageKey, Math.floor(scrollY).toString());
    } catch {
      // ignore persistence errors (private browsing, SSR)
    }
  }

  private restoreScrollPosition(): void {
    if (this.pendingScrollY === null || typeof window === 'undefined') {
      return;
    }
    const target = this.pendingScrollY;
    this.pendingScrollY = null;
    const container = this.getScrollContainer();
    setTimeout(() => {
      if (container) {
        container.scrollTop = target;
      } else {
        window.scrollTo({ top: target, left: 0, behavior: 'auto' });
      }
    }, 0);
  }

  private getScrollContainer(): HTMLElement | null {
    if (typeof document === 'undefined') {
      return null;
    }
    return document.querySelector('main');
  }

  private getSessionStorage(): Storage | null {
    if (typeof window === 'undefined' || !window?.sessionStorage) {
      return null;
    }
    return window.sessionStorage;
  }

  private getStorage(): Storage | null {
    if (typeof window === 'undefined' || !window?.localStorage) {
      return null;
    }
    return window.localStorage;
  }

  private getStoredFilters(): ProxyListAppliedFilters | null {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return null;
      }
      const raw = storage.getItem(this.filterStorageKey);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return this.normalizeStoredFilters(parsed);
    } catch {
      return null;
    }
  }

  private persistFilters(filters: ProxyListAppliedFilters): void {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.setItem(this.filterStorageKey, JSON.stringify(filters));
    } catch {
      // ignore persistence errors (private browsing, SSR)
    }
  }

  private clearStoredFilters(): void {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.removeItem(this.filterStorageKey);
    } catch {
      // ignore persistence errors (private browsing, SSR)
    }
  }

  private normalizeStoredFilters(value: Record<string, unknown> | null): ProxyListAppliedFilters | null {
    if (!value) {
      return null;
    }

    const statusValue = `${value['status'] ?? ''}`;
    const status: ProxyListAppliedFilters['status'] = statusValue === 'alive' || statusValue === 'dead' ? statusValue : 'all';
    const protocolsRaw = Array.isArray(value['protocols']) ? value['protocols'] : [];
    const protocols = normalizeSelection(protocolsRaw.map(item => `${item}`));
    const allowedProtocols = new Set(['http', 'https', 'socks4', 'socks5']);
    const filteredProtocols = protocols.filter(protocol => allowedProtocols.has(protocol));

    const reputationRaw = Array.isArray(value['reputationLabels']) ? value['reputationLabels'] : [];
    const reputationLabels = normalizeSelection(reputationRaw.map(item => `${item}`));
    const allowedReputation = new Set(['good', 'neutral', 'poor', 'unknown']);
    const filteredReputation = reputationLabels.filter(label => allowedReputation.has(label));

    const countriesRaw = Array.isArray(value['countries']) ? value['countries'] : [];
    const typesRaw = Array.isArray(value['types']) ? value['types'] : [];
    const anonymityRaw = Array.isArray(value['anonymityLevels']) ? value['anonymityLevels'] : [];
    const tagIdsRaw = Array.isArray(value['tagIds']) ? value['tagIds'] : [];

    return {
      states: normalizeProxyStateFilter(value['states'] ?? value['state']),
      status,
      protocols: filteredProtocols,
      minHealthOverall: normalizePercentage(value['minHealthOverall'] as number | string | null | undefined),
      minHealthHttp: normalizePercentage(value['minHealthHttp'] as number | string | null | undefined),
      minHealthHttps: normalizePercentage(value['minHealthHttps'] as number | string | null | undefined),
      minHealthSocks4: normalizePercentage(value['minHealthSocks4'] as number | string | null | undefined),
      minHealthSocks5: normalizePercentage(value['minHealthSocks5'] as number | string | null | undefined),
      maxTimeout: normalizeNumber(value['maxTimeout'] as number | string | null | undefined),
      maxRetries: normalizeNumber(value['maxRetries'] as number | string | null | undefined),
      countries: normalizeSelection(countriesRaw.map(item => `${item}`)),
      types: normalizeSelection(typesRaw.map(item => `${item}`)),
      anonymityLevels: normalizeSelection(anonymityRaw.map(item => `${item}`)),
      reputationLabels: filteredReputation,
      tagIds: normalizeIdSelection(tagIdsRaw.map(item => Number(item))),
    };
  }

  private syncColumnsFromSettings(settings: UserSettings | undefined): void {
    const normalized = normalizeProxyTableColumns(settings?.proxy_list_columns ?? DEFAULT_PROXY_TABLE_COLUMNS);
    this.displayedColumns.set(normalized);
  }

  private resolveColumnPickerColumns() {
    if (this.isAdmin()) {
      return PROXY_TABLE_COLUMN_DEFINITIONS;
    }
    return PROXY_TABLE_COLUMN_DEFINITIONS.filter(column => column.id !== 'check_now');
  }

}
