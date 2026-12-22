import {
  ApplicationConfig,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection
} from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';
import { DATE_PIPE_DEFAULT_OPTIONS } from '@angular/common';
import { DEFAULT_DIALOG_CONFIG, DialogConfig } from '@angular/cdk/dialog';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { TIMESTAMP_FORMAT } from './shared/date-formats';

import { routes } from './app.routes';
import {
  HTTP_INTERCEPTORS,
  provideHttpClient,
  withFetch,
  withInterceptorsFromDi
} from '@angular/common/http';
import {AuthInterceptor} from './services/auth-interceptor.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'de-DE' },
    { provide: DATE_PIPE_DEFAULT_OPTIONS, useValue: { dateFormat: TIMESTAMP_FORMAT } },
    // Dialogs in the browser's top layer would cover the toasts.
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
    // A page takes its dialogs with it. When the page stays open because of unsaved changes, so do they.
    { provide: DEFAULT_DIALOG_CONFIG, useValue: { ...new DialogConfig(), closeOnNavigation: false } },
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    // Keeps the browser history in step when the user stays on a page with unsaved changes.
    provideRouter(routes, withRouterConfig({canceledNavigationResolution: 'computed'})),
    provideHttpClient(withFetch(), withInterceptorsFromDi()),
    { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }]
};
