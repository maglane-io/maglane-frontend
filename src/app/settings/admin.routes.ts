import {Type} from '@angular/core';
import {Route, Routes} from '@angular/router';
import {AdminBlacklistComponent} from '../admin/admin-blacklist/admin-blacklist.component';
import {AdminCheckerComponent} from '../admin/admin-checker/admin-checker.component';
import {AdminPluginsComponent} from '../admin/admin-plugins/admin-plugins.component';
import {PluginAbuseIPDBComponent} from '../admin/admin-plugins/plugin-abuseipdb/plugin-abuseipdb.component';
import {PluginGeoliteComponent} from '../admin/admin-plugins/plugin-geolite/plugin-geolite.component';
import {PluginIPGeolocationComponent} from '../admin/admin-plugins/plugin-ipgeolocation/plugin-ipgeolocation.component';
import {PluginSearXNGComponent} from '../admin/admin-plugins/plugin-searxng/plugin-searxng.component';
import {AdminScraperComponent} from '../admin/admin-scraper/admin-scraper.component';
import {AuthGuardService} from '../services/authorization/auth-guard.service';
import {unsavedChangesGuard} from './unsaved-changes/unsaved-changes.guard';

function adminSettingsPage(path: string, component: Type<unknown>): Route {
  return {
    path,
    component,
    canActivate: [AuthGuardService],
    canDeactivate: [unsavedChangesGuard],
    data: {requiresAdmin: true},
  };
}

export const ADMIN_SETTINGS_ROUTES: Routes = [
  adminSettingsPage('global/checker', AdminCheckerComponent),
  adminSettingsPage('global/scraper', AdminScraperComponent),
  adminSettingsPage('global/blacklist', AdminBlacklistComponent),
  adminSettingsPage('plugins', AdminPluginsComponent),
  adminSettingsPage('plugins/geolite', PluginGeoliteComponent),
  adminSettingsPage('plugins/abuseipdb', PluginAbuseIPDBComponent),
  adminSettingsPage('plugins/ipgeolocation', PluginIPGeolocationComponent),
  adminSettingsPage('plugins/searxng', PluginSearXNGComponent),
];
