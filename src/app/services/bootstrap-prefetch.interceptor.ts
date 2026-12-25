import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandler,
  HttpHeaders,
  HttpInterceptor,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import {Injectable} from '@angular/core';
import {Observable, of, throwError} from 'rxjs';

export interface BootstrapPrefetchResult {
  status: number;
  statusText: string;
  body: unknown;
  headers: Record<string, string>;
}

export interface BootstrapPrefetchEntry {
  method: string;
  url: string;
  body: string | null;
  token: string;
  workspaceId: string | null;
  createdAt: number;
  resolved?: BootstrapPrefetchResult;
  promise: Promise<BootstrapPrefetchResult>;
}

declare global {
  interface Window {
    __maglaneBootstrap?: BootstrapPrefetchEntry[];
  }
}

const PREFETCH_MAX_AGE_MS = 15_000;

export function clearBootstrapPrefetch(): void {
  if (typeof window !== 'undefined' && window.__maglaneBootstrap) {
    window.__maglaneBootstrap.length = 0;
  }
}

function normalizeGraphqlBody(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as {query?: unknown; variables?: unknown};
    if (typeof parsed?.query !== 'string') {
      return null;
    }
    const query = parsed.query.replace(/#[^\n]*/g, '').replace(/\s+/g, ' ').trim();
    return JSON.stringify({query, variables: parsed.variables ?? null});
  } catch {
    return null;
  }
}

function bodiesMatch(url: string, requestBody: unknown, prefetchedBody: string | null): boolean {
  if (requestBody === null || requestBody === undefined) {
    return prefetchedBody === null;
  }
  if (prefetchedBody === null) {
    return false;
  }
  const serialized = typeof requestBody === 'string' ? requestBody : JSON.stringify(requestBody);
  if (serialized === prefetchedBody) {
    return true;
  }
  if (url.endsWith('/graphql')) {
    const a = normalizeGraphqlBody(serialized);
    const b = normalizeGraphqlBody(prefetchedBody);
    return a !== null && a === b;
  }
  return false;
}

/**
 * Consumes single-use API responses prefetched by index.html during initial
 * page load so bootstrap, auth validation, and route data overlap in one RTT.
 */
@Injectable()
export class BootstrapPrefetchInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (typeof window === 'undefined' || !window.__maglaneBootstrap?.length) {
      return next.handle(req);
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const workspaceId = req.headers.get('X-Workspace-ID');
    const now = Date.now();
    const entries = window.__maglaneBootstrap;

    const index = entries.findIndex(entry =>
      entry.method === req.method &&
      entry.url === req.urlWithParams &&
      entry.token === token &&
      entry.workspaceId === workspaceId &&
      now - entry.createdAt <= PREFETCH_MAX_AGE_MS &&
      bodiesMatch(req.urlWithParams, req.body, entry.body),
    );

    if (index === -1) {
      return next.handle(req);
    }

    const [entry] = entries.splice(index, 1);

    const toEvent = (result: BootstrapPrefetchResult) => {
      const headers = new HttpHeaders(result.headers);
      if (result.status >= 200 && result.status < 300) {
        return {
          ok: true as const,
          response: new HttpResponse({
            body: result.body,
            headers,
            status: result.status,
            statusText: result.statusText,
            url: req.urlWithParams,
          }),
        };
      }
      return {
        ok: false as const,
        error: new HttpErrorResponse({
          error: result.body,
          headers,
          status: result.status,
          statusText: result.statusText,
          url: req.urlWithParams,
        }),
      };
    };

    // Emit synchronously when the bootstrap fetch already settled before Angular subscribed,
    // avoiding an extra skeleton-render frame and immediate teardown.
    if (entry.resolved) {
      const event = toEvent(entry.resolved);
      return event.ok ? of(event.response) : throwError(() => event.error);
    }

    return new Observable<HttpEvent<unknown>>(subscriber => {
      let active = true;
      entry.promise.then(
        result => {
          if (!active) return;
          const event = toEvent(result);
          if (event.ok) {
            subscriber.next(event.response);
            subscriber.complete();
          } else {
            subscriber.error(event.error);
          }
        },
        () => {
          if (!active) return;
          // If the speculative fetch failed before bootstrap (e.g. network hiccup), fall back normally.
          next.handle(req).subscribe(subscriber);
        },
      );
      return () => {
        active = false;
      };
    });
  }
}
