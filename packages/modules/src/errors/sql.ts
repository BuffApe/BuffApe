/** Errors as another package's SQL may count them (the weekly summary; kernel contract §7). */
export const ERRORS_SQL = {
  /** `first_seen_at`: each error group. */
  groups: '(select first_seen_at from error_groups)',
} as const;
