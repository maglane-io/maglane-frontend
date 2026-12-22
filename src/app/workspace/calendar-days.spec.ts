import {calendarDaysUntil} from './calendar-days';

describe('calendarDaysUntil', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

  it('counts calendar days, not 24-hour periods', () => {
    expect(calendarDaysUntil(at(31, 19), at(31, 8))).toBe(0);
    expect(calendarDaysUntil(at(31, 1), at(30, 23, 59))).toBe(1);
    expect(calendarDaysUntil(at(31, 23), at(30, 0, 1))).toBe(1);
    expect(calendarDaysUntil(at(32, 1), at(22, 3))).toBe(10);
  });

  it('is zero once the time has passed', () => {
    expect(calendarDaysUntil(at(28, 12), at(31, 12))).toBe(0);
  });

  it('counts days across a change of the clock', () => {
    for (let month = 0; month < 12; month++) {
      expect(calendarDaysUntil(new Date(2026, month + 1, 1).getTime(), new Date(2026, month, 1, 23).getTime()))
        .toBe(new Date(2026, month + 1, 0).getDate());
    }
  });
});
