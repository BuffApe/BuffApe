/** Safety strings: the English source. */
export default {
  'safety.errors.flagDecided': 'Someone already decided this flag. Open it again to see how.',
  'safety.actions.decide_flag': 'Decide a safety flag',
  'safety.notifications.page': 'Safety pages',
  'safety.page.title': 'Safety flag {displayId}',
  'safety.page.body':
    '{severity, select, high {High} medium {Medium} other {Low}} severity. Open it in the console.',
  'safety.page.againTitle': 'Still open: {displayId}',
  'safety.page.againBody':
    'Nobody has opened it in {minutes, plural, one {# minute} other {# minutes}}.',
} satisfies Record<string, string>;
