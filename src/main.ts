import { bootstrapApplication } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { prefetchInitialRoute } from './app/app.routes';
import { getAuthToken } from './app/services/authorization/auth-token-storage';
import { migrateBrowserStorage } from './app/shared/browser-storage-migration';

registerLocaleData(localeDe);
migrateBrowserStorage();
if (typeof window !== 'undefined') {
  prefetchInitialRoute(window.location.pathname, !!getAuthToken());
}

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));
