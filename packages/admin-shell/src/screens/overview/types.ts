// What the Overview shows (v0.6, version P1): the shapes its view takes. The container reads the
// inbox's open items and high flags, status, AI spend (v0.4) and, with `automation`, the weekly
// summary (`GET /v1/admin/automation/summary`).
import type { ServiceStatus } from '../../components/Badge.tsx';

/** Where the Overview leads: an inbox view, or Operations › Status. */
export type OverviewTarget = 'safety' | 'support' | 'drafts' | 'alerts' | 'reviews' | 'status';

/** What waits in each inbox view. */
export interface OverviewNeeds {
  /** Open flags, and how many of them are high. */
  safety: number;
  high: number;
  support: number;
  /** Null without the `automation` feature (no AI drafts view). */
  drafts: number | null;
  alerts: number;
  reviews: number;
  /** Views with more open items than were counted: their count reads "100+". */
  more?: readonly OverviewTarget[];
}

/** AI spend in millionths of a US dollar; the cap is the sum of today's daily caps, when set. */
export interface OverviewSpend {
  todayMicro: number;
  capMicro: number | null;
  monthMicro: number;
}

/** One service or process and its honest state (Unknown is never green). */
export interface OverviewService {
  key: string;
  /** Its name, in the reader's language. */
  name: string;
  status: ServiceStatus;
}

/** The last full week: the numbers, and the summary written for the reader's language. */
export interface OverviewWeek {
  /** The week's first and last days, `YYYY-MM-DD`. */
  from: string;
  to: string;
  /** Null without `analytics`. */
  activeUsers: number | null;
  /** Null without `realtime` (or `analytics`). */
  sessions: number | null;
  reports: number;
  flags: number;
  /** Null without `ai`. */
  aiCostMicro: number | null;
  newErrors: number;
  /** Null until the first summary is written. With AI off it has no text: the numbers are it. */
  summary: { writtenAt: string; paragraphs: readonly string[] } | null;
}
