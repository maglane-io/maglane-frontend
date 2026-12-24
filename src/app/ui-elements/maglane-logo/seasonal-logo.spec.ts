import {SeasonalLogo, seasonalLogo} from './seasonal-logo';

describe('seasonalLogo', () => {
  const on = (year: number, month: number, day: number, hour = 12) =>
    seasonalLogo(new Date(year, month - 1, day, hour));

  /** Each run of the same logo between two days, as "logo first-last". */
  function runs(from: Date, to: Date): Array<{logo: SeasonalLogo; first: string; days: number}> {
    const result: Array<{logo: SeasonalLogo; first: string; days: number}> = [];
    let previous: SeasonalLogo | null = null;
    for (const day = new Date(from); day <= to; day.setDate(day.getDate() + 1)) {
      const logo = seasonalLogo(day);
      if (logo && logo === previous) {
        result[result.length - 1].days++;
      } else if (logo) {
        result.push({logo, first: `${day.getMonth() + 1}/${day.getDate()}`, days: 1});
      }
      previous = logo;
    }
    return result;
  }

  it('shows each event of a year on its days', () => {
    expect(runs(new Date(2027, 0, 2, 12), new Date(2028, 0, 2, 12))).toEqual([
      {logo: 'fasching', first: '2/6', days: 4},
      {logo: 'valentines', first: '2/14', days: 1},
      {logo: 'spring', first: '3/20', days: 4},
      {logo: 'easter', first: '3/26', days: 4},
      {logo: 'april-fools', first: '4/1', days: 1},
      {logo: 'anniversary', first: '10/18', days: 1},
      {logo: 'witch-hat', first: '10/29', days: 3},
      {logo: 'winter', first: '12/1', days: 4},
      {logo: 'santa-hat', first: '12/24', days: 3},
      {logo: 'fireworks', first: '12/31', days: 2},
    ]);
  });

  it('never shows an event for more than four days', () => {
    const tooLong = runs(new Date(2026, 0, 1, 12), new Date(2060, 11, 31, 12)).filter(run => run.days > 4);
    expect(tooLong).toEqual([]);
  });

  it('starts and ends at local midnight', () => {
    expect(seasonalLogo(new Date(2026, 11, 23, 23, 59, 59))).toBeNull();
    expect(on(2026, 12, 24, 0)).toBe('santa-hat');
    expect(seasonalLogo(new Date(2026, 11, 26, 23, 59, 59))).toBe('santa-hat');
    expect(on(2026, 12, 27, 0)).toBeNull();
  });

  it('follows the moving Easter date', () => {
    expect(on(2026, 4, 5)).toBe('easter');
    expect(on(2028, 4, 16)).toBe('easter');
    expect(on(2038, 4, 25)).toBe('easter');
  });

  it('lets a single day win over a longer event', () => {
    // 14 February 2026 was Carnival Saturday, 1 April 2029 is Easter Sunday.
    expect(on(2026, 2, 14)).toBe('valentines');
    expect(on(2026, 2, 15)).toBe('fasching');
    expect(on(2029, 4, 1)).toBe('april-fools');
    expect(on(2029, 4, 2)).toBe('easter');
  });
});
