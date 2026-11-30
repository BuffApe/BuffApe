/** Backups as another package's SQL may count them (the weekly summary; kernel contract §7). */
export const OPS_SQL = {
  /** `kind`, `at`, `ok`: each backup run. */
  backups: '(select kind, at, ok from ops_backups)',
} as const;
