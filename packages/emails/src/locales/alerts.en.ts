/**
 * Operator alerts (BR4): the urgent notice and its recovery notice (email and push), the daily
 * digest, and the names of BuffCore's own Status lines. The English source.
 */
export default {
  'emails.alerts.open': 'What happened, and what to check: {link}',
  'emails.alerts.urgent.subject':
    '{product}: {state, select, down {{name} is down} degraded {{name} is degraded} other {{name} isn’t reporting}}',
  'emails.alerts.urgent.body':
    '{state, select, down {{name} went down at {from}.} degraded {{name} has been degraded since {from}.} other {{name} stopped reporting at {from}.}}',
  'emails.alerts.urgent.next':
    'You’ll get one more message when it recovers, and nothing else about it until then.',
  'emails.alerts.urgent.pushTitle':
    '{state, select, down {{name} is down} degraded {{name} is degraded} other {{name} isn’t reporting}}',
  'emails.alerts.urgent.pushBody': 'Since {from}. Open it to see what to check.',
  'emails.alerts.recovered.subject': '{product}: {name} is healthy again',
  'emails.alerts.recovered.body':
    '{name} is healthy again since {to}. {state, select, down {It went down} degraded {It became degraded} other {It stopped reporting}} at {from}.',
  'emails.alerts.recovered.next': 'Nothing more to do unless it happens again.',
  'emails.alerts.recovered.pushTitle': '{name} is healthy again',
  'emails.alerts.recovered.pushBody': 'Since {to}.',
  'emails.alerts.digest.subject':
    '{product}: {count, plural, one {# incident} other {# incidents}} on {day}',
  'emails.alerts.digest.intro': 'What went wrong on {day}:',
  'emails.alerts.digest.item':
    '{name}: {state, select, down {down} degraded {degraded} other {not reporting}} from {from} to {to}.',
  'emails.alerts.digest.itemOpen':
    '{name}: {state, select, down {down} degraded {degraded} other {not reporting}} since {from}, not recovered yet.',
  'emails.alerts.digest.status': 'Everything as it is now: {link}',
  'emails.alerts.line.api': 'API',
  'emails.alerts.line.worker': 'Worker',
  'emails.alerts.line.database': 'Database',
  'emails.alerts.line.redis': 'Redis',
  'emails.alerts.line.email': 'Email',
  'emails.alerts.line.push': 'Push notifications',
  'emails.alerts.line.backup': 'Backups',
  'emails.alerts.line.restore_test': 'Restore tests',
} satisfies Record<string, string>;
