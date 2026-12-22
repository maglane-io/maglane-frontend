import {durationLabel, inLargerUnits} from './duration-label';

describe('duration labels', () => {
  it('names every part that is set', () => {
    expect(durationLabel({days: 1, hours: 6, minutes: 0, seconds: 30})).toBe('1 day 6 hours 30 seconds');
    expect(durationLabel({days: 0, hours: 0, minutes: 0, seconds: 0})).toBe('');
  });

  it('converts only amounts that reach a larger unit', () => {
    expect(inLargerUnits(168, 'hours')).toBe('7 days');
    expect(inLargerUnits(2160, 'hours')).toBe('90 days');
    expect(inLargerUnits(100, 'minutes')).toBe('1 hour 40 minutes');
    expect(inLargerUnits(23, 'hours')).toBe('');
    expect(inLargerUnits(0, 'minutes')).toBe('');
    expect(inLargerUnits(null as unknown as number, 'minutes')).toBe('');
  });
});
