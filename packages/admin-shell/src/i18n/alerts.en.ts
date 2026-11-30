/**
 * Operator alerts (BR4): the operator menu's two switches. What an alert says is in the emails'
 * catalog (`@buffcore/emails`, `emails.alerts.*`). The English source; Spanish is in
 * `alerts.es.json`.
 */
export default {
  'admin.menu.alerts.title': 'Alerts',
  'admin.menu.alerts.urgent': 'Urgent alerts',
  'admin.menu.alerts.urgentHelp':
    'At once, by email and push, when something goes down, and once more when it recovers.',
  'admin.menu.alerts.digest': 'Daily digest',
  'admin.menu.alerts.digestHelp': 'One email a day with what went wrong, when anything did.',
  'admin.menu.alerts.none': 'No alerts come to you. Status still shows everything.',
  'admin.menu.alerts.failed': 'That change didn’t save. Try again.',
} satisfies Record<string, string>;
