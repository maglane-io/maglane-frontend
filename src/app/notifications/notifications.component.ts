import {DialogComponent} from '../shared/ui/dialog.component';
import {PageLoadErrorComponent} from '../shared/page-load-error/page-load-error.component';
import { CommonModule, DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';

import { marked } from 'marked';
import { BuildInfo, ReleaseNote, UpdateNotificationService } from '../services/update-notification.service';
import { LoadingComponent } from '../ui-elements/loading/loading.component';
import {NotificationReadService} from '../services/notification-read.service';

const RELEASE_SECTION_HEADINGS = new Set([
  "what's changed",
  'whats changed',
  'added',
  'improved',
  'fixed',
  'changed',
  'removed',
  'security',
  'breaking changes',
  'notes'
]);

/**
 * Plain-text preview of a changelog: drops boilerplate headings ("What's Changed"),
 * list markers, link targets and paired emphasis markers, and joins items with " · ".
 * Underscores inside words (DB_USERNAME) are kept.
 */
export function releasePreview(body: string | null | undefined): string {
  const items = (body ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !/^#{1,6}\s*(what'?s changed|changes|changelog|added|fixed)\s*:?$/i.test(line))
    .map(line => line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
      .replace(/(^|[^\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?!\w)/g, '$1$2')
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1')
      .trim())
    .filter(Boolean);
  return items.length ? items.join(' · ') : 'No changelog text provided.';
}

function looksLikeMarkdown(body: string): boolean {
  return /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|```|> )/.test(body) || /\[[^\]]+\]\([^)]+\)/.test(body);
}

function normalizeReleaseBodyToMarkdown(body: string): string {
  const normalized = body.replace(/\r\n/g, '\n').trim();
  if (!normalized || looksLikeMarkdown(normalized)) {
    return normalized;
  }

  const lines = normalized.split('\n').map((line) => line.trimRight());
  const output: string[] = [];
  let inListSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      output.push('');
      inListSection = false;
      continue;
    }

    const lower = line.toLowerCase();
    if (RELEASE_SECTION_HEADINGS.has(lower)) {
      output.push(`${lower === "what's changed" || lower === 'whats changed' ? '##' : '###'} ${line}`);
      inListSection = lower !== "what's changed" && lower !== 'whats changed';
      continue;
    }

    if (inListSection) {
      output.push(`- ${line}`);
      continue;
    }

    output.push(line);
  }

  return output.join('\n');
}

function normalizeTag(tag: string | null | undefined): string {
  return (tag ?? '').trim().replace(/^v/i, '').toLowerCase();
}

@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [DialogComponent, PageLoadErrorComponent, CommonModule, DatePipe, LoadingComponent],
  host: {
    '(window:focus)': 'refreshReadStatus()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.scss'
})
export class NotificationsComponent implements OnInit {
  status = signal<{ loading: boolean; error?: string | null }>({ loading: true, error: null });
  allReleases = signal<ReleaseNote[]>([]);
  readonly newReleases = computed(() => this.allReleases().filter(release => this.notificationReads.isUnread(`release-${release.id}`)));
  readonly latestReadTag = computed(() => this.allReleases().find(release => this.notificationReads.isRead(`release-${release.id}`))?.tagName ?? null);
  readonly readStatusReady = computed(() => this.allReleases().every(release => this.notificationReads.hasStatus(`release-${release.id}`)));
  latestTag = signal<string | null>(null);
  backendBuild = signal<BuildInfo | null>(null);
  selectedRelease = signal<ReleaseNote | null>(null);
  releaseDialogVisible = signal(false);
  readonly hasNewReleases = computed(() => this.newReleases().length > 0);
  readonly newReleaseCount = computed(() => this.newReleases().length);
  readonly totalReleaseCount = computed(() => this.allReleases().length);
  readonly buildVersionLabel = computed(() => this.backendBuild()?.buildVersion || 'dev');
  /** Where the installed build sits in the release feed, which lists the newest release first. */
  readonly buildStatus = computed<{label: string; tone: 'current' | 'behind' | 'unknown'}>(() => {
    const installed = normalizeTag(this.backendBuild()?.buildVersion);
    if (!installed || installed === 'dev') {
      return {label: 'Development build', tone: 'unknown'};
    }

    const behind = this.allReleases().findIndex(release => normalizeTag(release.tagName) === installed);
    if (behind === 0) {
      return {label: 'Up to date', tone: 'current'};
    }
    if (behind > 0) {
      return {label: `${behind} release${behind === 1 ? '' : 's'} behind`, tone: 'behind'};
    }
    return {label: 'Unpublished build', tone: 'unknown'};
  });
  readonly archiveCountLabel = computed(() => {
    const count = this.totalReleaseCount();
    return `${count} release${count === 1 ? '' : 's'} in archive`;
  });
  readonly buildTimestamp = computed<Date | null>(() => {
    const builtAt = this.backendBuild()?.builtAt;
    if (!builtAt || builtAt === 'unknown') {
      return null;
    }

    const parsed = new Date(builtAt);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  });
  protected readonly releasePreview = releasePreview;
  readonly selectedReleaseMarkdown = computed(() => {
    const release = this.selectedRelease();
    const body = normalizeReleaseBodyToMarkdown(release?.body?.trim() || 'No changelog text provided.');
    return marked.parse(body, {
      async: false,
      breaks: true,
      gfm: true
    }) as string;
  });
  private requestedReleaseId: number | null = null;
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private updates: UpdateNotificationService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    readonly notificationReads: NotificationReadService,
  ) {}

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      this.requestedReleaseId = Number(params.get('release')) || null;
      if (this.requestedReleaseId) this.openRequestedRelease();
      else this.onReleaseDialogVisibleChange(false);
    });
    this.loadReleases();
  }

  markAllRead(): void {
    for (const release of this.newReleases()) this.notificationReads.markRead(`release-${release.id}`);
  }

  refreshReadStatus(): void {
    this.notificationReads.load(this.allReleases().map(release => `release-${release.id}`));
  }

  onVisibilityChange(): void {
    if (document.visibilityState === 'visible') this.refreshReadStatus();
  }

  retry(): void {
    this.loadReleases();
  }

  openReleaseDialog(release: ReleaseNote): void {
    this.notificationReads.markRead(`release-${release.id}`);
    this.selectedRelease.set(release);
    this.releaseDialogVisible.set(true);
  }

  onReleaseDialogVisibleChange(visible: boolean): void {
    this.releaseDialogVisible.set(visible);
    if (!visible) {
      this.requestedReleaseId = null;
      this.selectedRelease.set(null);
      if (this.route.snapshot.queryParamMap.has('release')) {
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: {release: null},
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    }
  }

  private openRequestedRelease(): void {
    const release = this.allReleases().find(candidate => candidate.id === this.requestedReleaseId);
    if (release) this.openReleaseDialog(release);
  }

  private loadReleases(): void {
    this.status.set({ loading: true, error: null });

    this.updates.fetchReleaseFeed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (feed) => {
        this.allReleases.set(feed.releases);
        this.refreshReadStatus();
        this.latestTag.set(feed.latestTag);
        this.backendBuild.set(feed.backendBuild);
        this.status.set({ loading: false, error: null });
        this.openRequestedRelease();
      },
      error: (err: Error) => {
        this.status.set({
          loading: false,
          error: err?.message ?? 'Failed to load release notes'
        });
      }
    });
  }
}
