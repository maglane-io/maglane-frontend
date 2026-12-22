export interface SettingsNavigationItem {
  label: string;
  routerLink: string;
}

export interface SettingsNavigationGroup {
  /** Who the settings apply to. */
  label: string;
  adminOnly?: boolean;
  items: readonly SettingsNavigationItem[];
}

/** Every settings page, grouped by who it affects. */
export const SETTINGS_NAVIGATION: readonly SettingsNavigationGroup[] = [
  {
    label: 'Workspace',
    items: [
      {label: 'Checker', routerLink: '/checker/settings'},
      {label: 'Judges', routerLink: '/checker/judges'},
      {label: 'Usage', routerLink: '/workspace'},
      {label: 'Members', routerLink: '/workspace/members'},
      {label: 'General', routerLink: '/workspace/settings'},
    ],
  },
  {
    label: 'You',
    items: [
      {label: 'Account', routerLink: '/account'},
      {label: 'Invitations', routerLink: '/invitations'},
    ],
  },
  {
    label: 'Admin',
    adminOnly: true,
    items: [
      {label: 'Global checker', routerLink: '/global/checker'},
      {label: 'Global scraper', routerLink: '/global/scraper'},
      {label: 'Global blacklist', routerLink: '/global/blacklist'},
      {label: 'Plugins', routerLink: '/plugins'},
    ],
  },
];

const pathOf = (url: string) => url.split(/[?#]/, 1)[0].replace(/\/+$/, '');

/** The settings page a URL belongs to. Subpages such as /plugins/geolite belong to their parent. */
export function settingsItemForUrl(url: string): SettingsNavigationItem | undefined {
  const path = pathOf(url);
  return SETTINGS_NAVIGATION
    .flatMap(group => group.items)
    .filter(item => path === item.routerLink || path.startsWith(item.routerLink + '/'))
    .sort((a, b) => b.routerLink.length - a.routerLink.length)[0];
}
