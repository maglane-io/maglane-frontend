const DAY_MS = 86_400_000;

/** Days until a point in time by the user's calendar: 0 for later today, 1 for tomorrow. Never negative. */
export function calendarDaysUntil(time: number, now: number): number {
  // As UTC dates, because a local day can have 23 or 25 hours.
  const day = (value: number) => {
    const date = new Date(value);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
  };
  return Math.max(0, day(time) - day(now));
}
