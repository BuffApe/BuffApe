/** Live sessions as another package's SQL may count them (Analytics; kernel contract §7). */
export const REALTIME_SQL = {
  /** Each session's identity and outcome; never what was said. */
  sessions: '(select id, profile_id, started_at, ended_at, preview, outcome from rt_sessions)',
  /** Message kinds and timing only: no payload or turn text. */
  log: "(select session_id, seq, at, payload->>'t' as kind from session_log)",
} as const;
