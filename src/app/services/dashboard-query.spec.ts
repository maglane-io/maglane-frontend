// @ts-expect-error TypeScript has no type for a page imported as text.
import indexHtml from '../../index.html' with {loader: 'text'};
import {DASHBOARD_QUERY} from './graphql.service';

it('requests the same dashboard data in index.html as in the app', () => {
  const normalize = (query: string) => query.replace(/^#graphql/, '').replace(/\s+/g, ' ').trim();
  const prefetched = /query: '(query DashboardData [^']+)'/.exec(indexHtml as string)?.[1] ?? '';
  expect(normalize(prefetched)).toBe(normalize(DASHBOARD_QUERY));
});
