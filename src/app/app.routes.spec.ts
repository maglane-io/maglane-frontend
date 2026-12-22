import {UrlSegment} from '@angular/router';
import {workspaceSection} from './app.routes';

describe('workspaceSection', () => {
  const match = (path: string) => workspaceSection(path.split('/').map(part => new UrlSegment(part, {})));

  it('matches the workspace pages with one route', () => {
    expect(match('workspace')?.posParams).toBeUndefined();
    expect(match('workspace')).not.toBeNull();
    expect(match('workspace/members')?.posParams?.['section'].path).toBe('members');
    expect(match('workspace/settings')?.posParams?.['section'].path).toBe('settings');
  });

  it('leaves other URLs to the remaining routes', () => {
    for (const path of ['workspace/unknown', 'workspace/members/4', 'proxies', '']) {
      expect(match(path)).withContext(path).toBeNull();
    }
  });
});
