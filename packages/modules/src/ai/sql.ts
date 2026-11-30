/**
 * The `ai` module's calls as another package's SQL may read them (kernel contract §7): costs and
 * counts in reports and summaries, a subquery with the columns it offers. Never a payload: the
 * calls' input and output stay in `ai`.
 */
export const AI_SQL = {
  /**
   * `at`, `purpose`, `profile_version`, `provider`, `model`, `status`, `latency_ms`,
   * `cost_micro_usd`, `refs`, `id`, `tokens_in`, `tokens_out`, `fallback_used`, `checks`: each call.
   */
  calls: `(select at, purpose, profile_version, provider, model, status, latency_ms,
    cost_micro_usd, refs, id, tokens_in, tokens_out, fallback_used, checks from ai_calls)`,
} as const;
