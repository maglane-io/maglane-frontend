import {Type} from '@angular/core';
import {Route, Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {AccountComponent} from '../account/account.component';
import {CheckerJudgesComponent} from '../checker/judges/checker-judges.component';
import {CheckerSettingsComponent} from '../checker/settings/checker-settings.component';
import {AuthGuardService} from '../services/authorization/auth-guard.service';
import {WorkspaceInvitationsComponent} from '../workspace-invitations/workspace-invitations.component';
import {WorkspaceComponent} from '../workspace/workspace.component';
import {SettingsLayoutComponent} from './settings-layout/settings-layout.component';
import {unsavedChangesGuard} from './unsaved-changes/unsaved-changes.guard';

const authGuard = [AuthGuardService];

function settingsPage(path: string, component: Type<unknown>): Route {
  return {path, component, canActivate: authGuard, canDeactivate: [unsavedChangesGuard]};
}

/** One route for the workspace pages, so moving between them keeps the loaded workspace. */
export function workspaceSection(segments: UrlSegment[]): UrlMatchResult | null {
  const [root, section] = segments;
  if (root?.path !== 'workspace' || segments.length > 2) {
    return null;
  }
  if (!section) {
    return {consumed: segments};
  }
  return ['members', 'settings'].includes(section.path)
    ? {consumed: segments, posParams: {section}}
    : null;
}

export const SETTINGS_ROUTES: Routes = [
  {
    path: '',
    component: SettingsLayoutComponent,
    children: [
      settingsPage('checker/settings', CheckerSettingsComponent),
      settingsPage('checker/judges', CheckerJudgesComponent),
      {matcher: workspaceSection, component: WorkspaceComponent, canActivate: authGuard, canDeactivate: [unsavedChangesGuard]},
      settingsPage('account', AccountComponent),
      settingsPage('invitations', WorkspaceInvitationsComponent),
      {path: '', loadChildren: () => import('./admin.routes').then(m => m.ADMIN_SETTINGS_ROUTES)},
    ],
  },
];
