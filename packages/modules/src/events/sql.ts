/**
 * Events as another package's SQL may count them (Analytics; kernel contract §7): a subquery with
 * the columns it offers. `props` stays here.
 */
export const EVENTS_SQL = {
  /** `name`, `at`, `locale`, `subject_type`, `subject_id`, `actor_kind`, `actor_id`: each event. */
  events: '(select name, at, locale, subject_type, subject_id, actor_kind, actor_id from events)',
} as const;
