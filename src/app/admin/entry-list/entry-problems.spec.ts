import {countProblems, findSourceProblems, findWebsiteProblems} from './entry-problems';

describe('entry problems', () => {
  it('flags invalid, duplicate, and blocked sources', () => {
    const problems = findSourceProblems(
      ['https://a.example/list.txt', 'a.example/list.txt', 'https://a.example/list.txt', 'https://raw.githubusercontent.com/x.txt', 'ftp://b.example/x', ''],
      ['githubusercontent.com'],
    );
    expect(problems).toEqual([
      null,
      'Not an http or https URL',
      'Listed twice',
      'raw.githubusercontent.com is on the website blacklist',
      'Not an http or https URL',
      null,
    ]);
    expect(countProblems(problems, ['Listed twice', null])).toBe(5);
  });

  it('compares websites by hostname like the backend', () => {
    expect(findWebsiteProblems(['Example.com', 'https://example.com/path', 'europa eu', 'www.example.com']))
      .toEqual([null, 'Listed twice', 'Not a hostname', null]);
  });
});
