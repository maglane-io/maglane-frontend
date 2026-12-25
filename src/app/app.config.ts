import {
  ApplicationConfig,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection
} from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';
import { DATE_PIPE_DEFAULT_OPTIONS } from '@angular/common';
import { TIMESTAMP_FORMAT } from './shared/date-formats';

import { routes } from './app.routes';
import {
  HTTP_INTERCEPTORS,
  provideHttpClient,
  withFetch,
  withInterceptorsFromDi
} from '@angular/common/http';
import {AuthInterceptor} from './services/auth-interceptor.interceptor';
import {BootstrapPrefetchInterceptor} from './services/bootstrap-prefetch.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'de-DE' },
    { provide: DATE_PIPE_DEFAULT_OPTIONS, useValue: { dateFormat: TIMESTAMP_FORMAT } },
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    // Keeps the browser history in step when the user stays on a page with unsaved changes.
    provideRouter(routes, withRouterConfig({canceledNavigationResolution: 'computed'})),
    provideHttpClient(withFetch(), withInterceptorsFromDi()),
    { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: BootstrapPrefetchInterceptor, multi: true }]
};
