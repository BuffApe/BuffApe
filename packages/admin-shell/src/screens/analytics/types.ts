// What Analytics shows (v0.6, version P2): the shapes its view takes. The container (S20) reads
// them from the analytics routes (S10): Owner-only counts over existing tables, no one named.

/** One calendar day (`YYYY-MM-DD`, UTC) and its number. */
export interface DayValue {
  day: string;
  value: number;
}

export interface AnalyticsData {
  /** The days shown, oldest first; the last one is today, so far. */
  from: string;
  to: string;
  /** The product's activity events that count a person as active (default `app_opened`). */
  activity: readonly string[];
  /** People active today, in the last 7 days and in the last 30 days. */
  active: { day: number; week: number; month: number; daily: readonly DayValue[] };
  /** Live sessions and their minutes over the days shown; null without `realtime`. */
  sessions: {
    count: number;
    minutes: number;
    daily: readonly DayValue[];
    dailyMinutes: readonly DayValue[];
  } | null;
  /** People active in the last 30 days by the language they use, most first. */
  languages: readonly { locale: string; people: number }[];
}
