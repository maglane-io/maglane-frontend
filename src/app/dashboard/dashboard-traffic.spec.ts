import {RotatorTraffic, RotatorTrafficCounts} from '../models/RotatorTraffic';
import {
  bothKinds, decidedRequests, failedLabel, failedRequests, failureReasons, formatTraffic, latencySentence, sumCounts, trafficBars, trafficLine,
} from './dashboard-traffic';

const counts = (changes: Partial<RotatorTrafficCounts>): RotatorTrafficCounts => ({...sumCounts([]), ...changes});
const format = (value: number) => new Intl.NumberFormat('en-US', {maximumFractionDigits: 1}).format(value);

describe('rotator traffic counts', () => {
  it('adds both kinds and leaves cancelled requests out of the decided ones', () => {
    const both = bothKinds({http: counts({succeeded: 5, noProxy: 1, bytes: 10}), tunnel: counts({succeeded: 2, internalFailed: 3, cancelled: 7})});
    expect([both.succeeded, both.bytes, both.cancelled]).toEqual([7, 10, 7]);
    expect(failedRequests(both)).toBe(4);
    expect(decidedRequests(both)).toBe(11);
    expect(bothKinds({http: null, tunnel: null})).toEqual(counts({}));
  });

  it('shows a share only from 20 requests up', () => {
    expect(failedLabel(counts({succeeded: 17, timedOut: 2}), format)).toBe('2 failed');
    expect(failedLabel(counts({succeeded: 18, timedOut: 2}), format)).toBe('10% failed');
    expect(failedLabel(counts({succeeded: 18}), format)).toBe('none failed');
  });

  it('never rounds a few failures to none or a few answers to none', () => {
    expect(failedLabel(counts({succeeded: 9999, timedOut: 1}), format)).toBe('under 0.1% failed');
    expect(failedLabel(counts({succeeded: 1, timedOut: 9999}), format)).toBe('over 99.9% failed');
    expect(failedLabel(counts({timedOut: 9999}), format)).toBe('100% failed');
    expect(failedLabel(counts({succeeded: 964, timedOut: 36}), format)).toBe('3.6% failed');
  });

  it('lists the reasons that occurred, the most common first', () => {
    expect(failureReasons(counts({noProxy: 4, timedOut: 9})).map(reason => reason.label)).toEqual(['Timed out', 'No eligible proxy']);
  });

  it('describes a rotating proxy with requests, only cancelled ones, only open tunnels, or nothing', () => {
    expect(trafficLine(counts({succeeded: 1}), format)).toBe('1 request, none failed');
    expect(trafficLine(counts({succeeded: 12_028, upstreamFailed: 372, cancelled: 9}), format)).toBe('12,400 requests, 3% failed');
    expect(trafficLine(counts({cancelled: 2}), format)).toBe('2 requests cancelled by the client');
    expect(trafficLine(counts({bytes: 1_200_000}), format)).toBe('1.2 MB through open tunnels');
    expect(trafficLine(counts({}), format)).toBeNull();
  });

  it('writes traffic in decimal units', () => {
    expect([0, 999, 1000, 1_250_000, 999_960, 84_300_000_000, 123_400_000_000].map(bytes => formatTraffic(bytes, format)))
      .toEqual(['0 B', '999 B', '1 KB', '1.3 MB', '1 MB', '84.3 GB', '123 GB']);
  });
});

describe('latencySentence', () => {
  const of = 'Of the answered requests and opened tunnels, ';
  const sentence = (bands: Partial<RotatorTrafficCounts>) =>
    latencySentence(counts({...bands, succeeded: Object.values(bands).reduce((sum, count) => sum + count, 0)}), format);

  it('gives the bounds that half and 95% stay within', () => {
    expect(sentence({le100: 30, le250: 30, le500: 20, le1000: 15, le5000: 5}))
      .toBe(`${of}at least half took 250 ms or less and at least 95% took 1 s or less.`);
    expect(sentence({le100: 50, le2500: 50})).toBe(`${of}at least half took 100 ms or less and at least 95% took 2.5 s or less.`);
    expect(sentence({le100: 99, le250: 1})).toBe(`${of}at least 95% took 100 ms or less.`);
  });

  it('has no upper bound past ten seconds', () => {
    expect(sentence({le100: 90, gt10000: 10})).toBe(`${of}at least half took 100 ms or less and more than 5% took over 10 s.`);
    expect(sentence({le100: 40, gt10000: 60})).toBe(`${of}more than half took over 10 s.`);
  });

  it('says nothing about fewer than 20', () => {
    expect(sentence({le100: 19})).toBeNull();
    expect(sentence({le100: 20})).not.toBeNull();
  });
});

describe('trafficBars', () => {
  const traffic = (changes: Partial<RotatorTraffic>) => ({
    from: '2026-12-25T15:00:00Z', to: '2026-12-26T14:37:00Z', stepSeconds: 3600, series: [], ...changes,
  }) as unknown as RotatorTraffic;

  it('fills the steps the API leaves out, up to the running one', () => {
    const bars = trafficBars(traffic({series: [{start: '2026-12-26T14:00:00Z', succeeded: 5, failed: 2}]}));
    expect(bars.length).toBe(24);
    expect(bars[0]).toEqual({start: Date.parse('2026-12-25T15:00:00Z'), end: Date.parse('2026-12-25T16:00:00Z'), succeeded: 0, failed: 0, total: 0});
    expect(bars[23].total).toBe(7);
  });

  it('includes a step that starts right now', () => {
    expect(trafficBars(traffic({to: '2026-12-26T14:00:00Z'})).length).toBe(24);
    expect(trafficBars(traffic({from: '2026-12-19T18:00:00Z', to: '2026-12-26T14:37:00Z', stepSeconds: 21_600})).length).toBe(28);
    expect(trafficBars(traffic({from: ''}))).toEqual([]);
  });
});
