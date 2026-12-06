/** Operations strings: the English source. */
export default {
  'ops.actions.set_service_fields': 'Change a service’s settings',
  'ops.actions.turn_service_on': 'Turn on a service',
  'ops.actions.turn_service_off': 'Turn off a service',
  'ops.actions.test_service': 'Test a service',
  'ops.errors.serviceIncomplete': 'Fill in every field this service needs first.',
  'ops.errors.serviceFieldUnknown': "This service doesn't have that field.",
  'ops.errors.secretUnavailable': 'The secret for {service}.{field} is unavailable.',
  'ops.errors.secretTimedOut': 'The secret for {service}.{field} timed out.',
  'ops.errors.providerReasonWithheld':
    '{service} failed; its reason is withheld because {service}.{field} is held by the host.',
  'ops.errors.serviceNeeds': 'Turn on the service this one needs first.',
  'ops.errors.serviceNeeded': 'Another service that is on needs this one: turn that one off first.',
  'ops.errors.channelTaken':
    'Only one service of this channel can be on at a time: turn off {service} first.',
  'ops.errors.maintenance': "We're doing some maintenance. Please try again soon.",
  'ops.errors.maintenanceUntil': "We're doing some maintenance. We'll be back by {backBy}.",
  'ops.status.more': 'and {count, number} more',
  // Actions offered to machines: their titles, and what each changes, on an AI draft
  'ops.actions.switch_off': 'Switch off a kill switch',
  'ops.actions.switch_on': 'Switch a kill switch back on',
  'ops.effects.switchOff':
    '{key} stops within seconds, and its fallback answers until it is switched back on.',
  'ops.effects.appsOff':
    'The apps go into maintenance mode within seconds: they show the maintenance notice, and the admin console keeps working.',
  'ops.effects.switchOn': '{key} works again within seconds.',
  'ops.effects.appsOn': 'The apps leave maintenance mode within seconds.',
  'ops.actions.retry_dead_job': 'Run a failed job again',
  'ops.actions.drop_dead_job': 'Drop a failed job',
  'ops.effects.retryJob':
    'The job runs now, with its tries afresh. If it fails again, it comes back to Failed jobs.',
  'ops.effects.dropJob': 'The job never runs, and leaves Failed jobs.',
  'ops.undo.switchOff': 'Switch {key} back on.',
  'ops.undo.switchOn': 'Switch {key} off again.',
  'ops.switches.apps':
    'The apps: off puts them in maintenance mode; the admin console keeps working.',
} satisfies Record<string, string>;
