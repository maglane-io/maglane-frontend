/** What happened to the requests clients sent through rotating proxies. Every request has one outcome. */
export interface RotatorTrafficCounts {
  bytes: number;
  /** Got an answer, whatever its status, or a tunnel. */
  succeeded: number;
  /** Of those, the answers with an error status, from the target or the proxy. */
  http4xx: number;
  http5xx: number;
  noProxy: number;
  upstreamFailed: number;
  timedOut: number;
  internalFailed: number;
  /** The client left before the outcome. */
  cancelled: number;
  // The succeeded requests by milliseconds to the answer or the tunnel.
  le100: number;
  le250: number;
  le500: number;
  le1000: number;
  le2500: number;
  le5000: number;
  le10000: number;
  gt10000: number;
}

/** A kind that was not used is null. */
export interface RotatorTrafficByKind {
  http: RotatorTrafficCounts | null;
  tunnel: RotatorTrafficCounts | null;
}

export interface RotatorTrafficStep {
  start: string;
  succeeded: number;
  failed: number;
}

/** The current rotating proxies' traffic. Steps and rotating proxies without any are left out. */
export interface RotatorTraffic {
  from: string;
  to: string;
  stepSeconds: number;
  /** Where the `recent` counts start: 15 to 30 minutes ago. */
  recentFrom: string;
  /** This calendar month's bytes, deleted rotating proxies included. */
  monthBytes: number;
  series: RotatorTrafficStep[];
  rotators: {id: number; range: RotatorTrafficByKind; recent: RotatorTrafficByKind}[];
}

export type RotatorTrafficHours = 24 | 168;
