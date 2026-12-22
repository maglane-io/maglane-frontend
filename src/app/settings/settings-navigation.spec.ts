import {settingsItemForUrl} from './settings-navigation';

describe('settingsItemForUrl', () => {
  it('finds the most specific settings page for a URL', () => {
    expect(settingsItemForUrl('/workspace')?.label).toBe('Usage');
    expect(settingsItemForUrl('/workspace/members?invite=1')?.label).toBe('Members');
    expect(settingsItemForUrl('/checker/judges#top')?.label).toBe('Judges');
    expect(settingsItemForUrl('/plugins/geolite')?.label).toBe('Plugins');
  });

  it('does not match pages outside settings', () => {
    for (const url of ['/', '/proxies', '/scraper/4', '/rotating', '/alerts', '/accounting']) {
      expect(settingsItemForUrl(url)).toBeUndefined();
    }
  });
});
