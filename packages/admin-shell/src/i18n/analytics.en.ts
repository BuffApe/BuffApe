/**
 * Analytics strings (the `analytics` feature, v0.6). The English source; Spanish is in
 * `analytics.es.json`.
 */
export default {
  'admin.rail.analytics': 'Analytics',
  // Analytics (v0.6, version P2)
  'admin.analytics.sub':
    'How many people use the product, and how. Counts only: no one is named here.',
  'admin.analytics.range': 'From {from} to {to}',
  'admin.analytics.aiUsage': 'AI usage and costs',
  'admin.analytics.active.title': 'People active',
  'admin.analytics.active.day': 'Today',
  'admin.analytics.active.week': 'Last 7 days',
  'admin.analytics.active.month': 'Last 30 days',
  'admin.analytics.active.daily': 'People active each day',
  'admin.analytics.active.counted':
    '{count, plural, one {A person counts as active when the app sends this event:} other {A person counts as active when the app sends one of these events:}}',
  'admin.analytics.sessions.title': 'Live sessions',
  'admin.analytics.sessions.count': 'Sessions',
  'admin.analytics.sessions.minutes': 'Minutes',
  'admin.analytics.sessions.average': 'Average',
  'admin.analytics.sessions.minutesEach': '{minutes} min each',
  'admin.analytics.sessions.daily': 'Sessions each day',
  'admin.analytics.sessions.dailyMinutes': 'Minutes each day',
  'admin.analytics.languages.title': 'Language',
  'admin.analytics.languages.people': 'People',
  'admin.analytics.languages.share': 'Share of people active',
  'admin.analytics.languages.none': 'No one was active in the last 30 days.',
} satisfies Record<string, string>;
