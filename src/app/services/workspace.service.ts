import {computed, Injectable, signal} from '@angular/core';
import {Observable, of, Subject} from 'rxjs';
import {finalize, shareReplay, takeUntil, tap} from 'rxjs/operators';
import {Workspace, WorkspaceRole} from '../models/Workspace';
import {HttpService} from './http.service';
import {clearBootstrapPrefetch} from './bootstrap-prefetch.interceptor';
import {WorkspaceInvitationService} from './workspace-invitation.service';

const workspaceStorageKey = 'maglane-workspace-id';

@Injectable({providedIn: 'root'})
export class WorkspaceService {
  readonly workspaces = signal<Workspace[]>([]);
  readonly current = signal<Workspace | null>(null);
  readonly loading = signal(false);
  readonly canOperate = computed(() => this.roleRank(this.current()?.role) >= this.roleRank('operator'));
  readonly canAdminister = computed(() => this.roleRank(this.current()?.role) >= this.roleRank('admin'));
  readonly isOwner = computed(() => this.current()?.role === 'owner');

  private loadRequest?: Observable<Workspace[]>;
  private loadedAt = 0;
  private readonly sessionReset = new Subject<void>();
  private sessionVersion = 0;
  private loadRequestId = 0;

  constructor(
    private readonly http: HttpService,
    private readonly invitations: WorkspaceInvitationService,
  ) {}

  /**
   * Returns the cached workspaces, loading them when there are none, when
   * forced, or when they are older than maxAgeMs. Pages that show metered
   * usage pass a max age so allowances and cadence do not stay stale.
   */
  load(force = false, maxAgeMs = Number.POSITIVE_INFINITY): Observable<Workspace[]> {
    const fresh = Date.now() - this.loadedAt < maxAgeMs;
    if (!force && fresh && this.workspaces().length > 0) {
      return of(this.workspaces());
    }
    if (!force && this.loadRequest) {
      return this.loadRequest;
    }

    this.loading.set(true);
    const sessionVersion = this.sessionVersion;
    const requestId = ++this.loadRequestId;
    this.loadRequest = this.http.getWorkspaces().pipe(
      takeUntil(this.sessionReset),
      tap(workspaces => {
        if (!this.isCurrentRequest(sessionVersion, requestId)) {
          return;
        }
        this.workspaces.set(workspaces);
        this.loadedAt = Date.now();
        this.setInitialWorkspace(workspaces);
      }),
      finalize(() => {
        if (!this.isCurrentRequest(sessionVersion, requestId)) {
          return;
        }
        this.loading.set(false);
        this.loadRequest = undefined;
      }),
      shareReplay({bufferSize: 1, refCount: false}),
    );
    return this.loadRequest;
  }

  switchTo(workspaceId: number): Observable<void> {
    const workspace = this.workspaces().find(candidate => candidate.id === workspaceId);
    if (!workspace || workspace.id === this.current()?.id) {
      return of(undefined);
    }

    return this.http.selectWorkspace(workspace.id).pipe(
      tap(() => {
        clearBootstrapPrefetch();
        this.persistWorkspaceId(workspace.id);
        this.current.set(workspace);
        this.reloadPage();
      }),
    );
  }

  refresh(): Observable<Workspace[]> {
    return this.load(true);
  }

  reset(): void {
    clearBootstrapPrefetch();
    this.sessionVersion += 1;
    this.loadRequestId += 1;
    this.sessionReset.next();
    this.loadRequest = undefined;
    this.loadedAt = 0;
    this.loading.set(false);
    this.workspaces.set([]);
    this.current.set(null);
    this.invitations.reset();
    this.clearWorkspaceId();
  }

  private setInitialWorkspace(workspaces: Workspace[]): void {
    if (workspaces.length === 0) {
      this.current.set(null);
      this.clearWorkspaceId();
      return;
    }

    const storedId = this.readWorkspaceId();
    const selected = workspaces.find(workspace => workspace.id === storedId)
      ?? workspaces.find(workspace => workspace.is_default)
      ?? workspaces[0];
    const previousId = this.current()?.id;
    this.current.set(selected);
    this.persistWorkspaceId(selected.id);
    if (previousId !== undefined && previousId !== selected.id) {
      // The user lost access to the open workspace, whose data other services still hold.
      this.reloadPage();
    }
  }

  /** Every service caches data of the open workspace, so a different one needs a fresh page. */
  protected reloadPage(): void {
    window.location.reload();
  }

  private isCurrentRequest(sessionVersion: number, requestId: number): boolean {
    return sessionVersion === this.sessionVersion && requestId === this.loadRequestId;
  }

  private roleRank(role?: WorkspaceRole): number {
    switch (role) {
      case 'owner': return 4;
      case 'admin': return 3;
      case 'operator': return 2;
      case 'viewer': return 1;
      default: return 0;
    }
  }

  private readWorkspaceId(): number | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const parsed = Number(window.localStorage.getItem(workspaceStorageKey));
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }

  private persistWorkspaceId(workspaceId: number): void {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(workspaceStorageKey, workspaceId.toString());
    }
  }

  private clearWorkspaceId(): void {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(workspaceStorageKey);
    }
  }
}
