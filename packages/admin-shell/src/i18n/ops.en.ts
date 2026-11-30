/**
 * Operations strings: kill switches, Status and the apps switch (maintenance mode). The English source;
 * Spanish is in `ops.es.json`.
 */
export default {
  // Rail
  'admin.rail.killSwitches': 'Kill switches',
  'admin.rail.status': 'Status',

  // Kill switches
  'admin.switches.sub':
    'Switch off an AI purpose or a service when it misbehaves. While a switch is off, its work stops and its fallback answers.',
  'admin.switches.listLabel': 'Kill switches',
  'admin.switches.cols.switch': 'Switch',
  'admin.switches.cols.kind': 'Kind',
  'admin.switches.cols.state': 'State',
  'admin.switches.cols.changed': 'Last change',
  'admin.switches.cols.action': 'Change',
  'admin.switches.kinds.purpose': 'AI purpose',
  'admin.switches.kinds.module': 'Module',
  'admin.switches.on': 'On',
  'admin.switches.off': 'Off',
  'admin.switches.neverChanged': 'Never changed',
  'admin.switches.formerOperator': 'No longer an operator',
  'admin.switches.switchOff': 'Switch off',
  'admin.switches.switchOn': 'Switch on',
  'admin.switches.switchOffNamed': 'Switch off {key}',
  'admin.switches.switchOnNamed': 'Switch on {key}',
  'admin.switches.empty':
    'No switches yet: this product has no AI purposes, and no module names a switch.',

  // The banner the console shows while any switch is off
  'admin.switches.banner.title':
    '{count, plural, one {A kill switch is off} other {# kill switches are off}}',
  'admin.switches.banner.body':
    '{count, plural, one {{keys} is stopped, and its fallback answers until it is switched back on.} other {{keys} are stopped, and their fallbacks answer until they are switched back on.}}',
  'admin.switches.banner.open': 'Open kill switches',

  // Asking first
  'admin.switches.confirm.offTitle': 'Switch off {key}?',
  'admin.switches.confirm.offPurpose':
    'Calls to {key} stop reaching AI. Its fallback answers instead; where it has none, the caller gets no answer.',
  'admin.switches.confirm.offModule': '{key} stops its work. {description}',
  'admin.switches.confirm.reach': 'Every server follows within about 5 seconds.',
  'admin.switches.confirm.offUndo': 'Switch it back on at any time.',
  'admin.switches.confirm.offDone': '{key} is off.',
  'admin.switches.confirm.onTitle': 'Switch {key} back on?',
  'admin.switches.confirm.onPurpose': 'Calls to {key} reach AI again.',
  'admin.switches.confirm.onModule': '{key} starts its work again.',
  'admin.switches.confirm.onUndo': 'Switch it off again at any time.',
  'admin.switches.confirm.onDone': '{key} is on again.',

  // Status and the apps switch (maintenance mode), v0.6
  'admin.ops.status.sub':
    'How each part of the product runs now. A process reports every 15 seconds: one not heard from for 45 seconds is Down, one never heard from is Unknown.',
  'admin.ops.status.refresh': 'Check again',
  'admin.ops.status.checkedAt': 'Checked {date}.',
  'admin.ops.status.allHealthy': 'Everything checked is healthy.',
  'admin.ops.status.downTitle': '{count, plural, one {# part is down} other {# parts are down}}',
  'admin.ops.status.downBody':
    '{names}: {count, plural, one {look at it first.} other {look at these first.}}',
  'admin.ops.status.unsureTitle':
    '{count, plural, one {# part is degraded or unknown} other {# parts are degraded or unknown}}',
  'admin.ops.status.unsureBody':
    '{names}: {count, plural, one {it isn’t known to be healthy.} other {they aren’t known to be healthy.}}',
  'admin.ops.status.processes': 'Processes',
  'admin.ops.status.stores': 'Database and Redis',
  'admin.ops.status.traffic': 'Outside services',
  'admin.ops.status.cols.state': 'State',
  'admin.ops.status.cols.heartbeat': 'Heartbeat',
  'admin.ops.status.cols.last15': 'Last 15 minutes',
  'admin.ops.status.cols.detail': 'Details',
  'admin.ops.status.module.line': '{module}: {line}',
  'admin.ops.status.module.neverSeen': 'Nothing reported yet',
  'admin.ops.status.neverSeen': 'Never heard from since the stack started',
  'admin.ops.status.lastSeen': 'Last heard {date}',
  'admin.ops.status.store.database': 'Database',
  'admin.ops.status.store.redis': 'Redis',
  'admin.ops.status.kind.ai': 'AI provider',
  'admin.ops.status.kind.email': 'Email',
  'admin.ops.status.kind.push': 'Push notifications',
  'admin.ops.status.none.ai': 'No calls, so its state isn’t known',
  'admin.ops.status.none.email': 'No emails sent, so its state isn’t known',
  'admin.ops.status.none.push': 'No notifications sent, so its state isn’t known',
  'admin.ops.status.failed.ai':
    '{failed} of {total} {count, plural, one {call} other {calls}} failed',
  'admin.ops.status.failed.email':
    '{failed} of {total} {count, plural, one {email} other {emails}} failed',
  'admin.ops.status.failed.push':
    '{failed} of {total} {count, plural, one {notification} other {notifications}} failed',
  'admin.ops.status.backups.title': 'Backups',
  'admin.ops.status.backups.last': 'Last backup',
  'admin.ops.status.backups.test': 'Last restore test',
  'admin.ops.status.backups.backupNever': 'No backup yet',
  'admin.ops.status.backups.testNever': 'Never tested',
  'admin.ops.status.backups.backupOk': 'Saved',
  'admin.ops.status.backups.backupFailed': 'Failed',
  'admin.ops.status.backups.testOk': 'Restored and matched',
  'admin.ops.status.backups.testFailed': 'Failed',
  'admin.ops.status.backups.help':
    'A backup is proven only once it is restored: the test restores the newest into a scratch database, compares the rows and removes it.',
  'admin.ops.status.process.api': 'API',
  'admin.ops.status.process.worker': 'Worker',
  'admin.ops.status.provider.anthropic': 'Anthropic',
  'admin.ops.status.provider.openai': 'OpenAI',
  'admin.ops.status.provider.google-vertex': 'Google Vertex AI',
  'admin.ops.status.off': 'Off',
  'admin.ops.status.noService': 'No service is on',
  'admin.ops.status.testFailed': 'Nothing sent, and the last test failed ({date})',
  'admin.ops.status.noTraffic':
    'No outside service is on: AI is off, and no email or push service is set up.',
  'admin.ops.status.backups.lateBadge': 'Late',
  'admin.ops.status.backups.late':
    '{count, plural, one {It is more than # day old.} other {It is more than # days old.}}',
  'admin.ops.status.backups.lastOk': 'The last one that worked: {date}',
  'admin.ops.status.backups.backupNeverOk': 'No backup has worked yet.',
  'admin.ops.status.backups.testNeverOk': 'No restore test has passed yet.',
  'admin.ops.status.backups.reason.bad_key': 'The backup key is missing or isn’t valid.',
  'admin.ops.status.backups.reason.wrong_key': 'The backup key doesn’t open this backup.',
  'admin.ops.status.backups.reason.dump_failed': 'Reading the database failed.',
  'admin.ops.status.backups.reason.upload_failed': 'The storage bucket refused the backup.',
  'admin.ops.status.backups.reason.no_backup': 'There was no backup to test.',
  'admin.ops.status.backups.reason.missing_backup':
    'The backup is no longer in the storage bucket.',
  'admin.ops.status.backups.reason.download_failed': 'Downloading the backup failed.',
  'admin.ops.status.backups.reason.restore_failed': 'Restoring the backup failed.',
  'admin.ops.status.backups.reason.counts_differ':
    'The restored rows or files don’t match the backup’s.',
  'admin.ops.status.backups.reason.failed':
    'It failed for another reason: see the command’s output.',
  'admin.switches.apps.title': 'Switch off the apps?',
  'admin.switches.apps.notice':
    'Members and devices see the maintenance notice, in their language, instead of the app.',
  'admin.switches.apps.sessions': 'No new live session starts.',
  'admin.switches.apps.console': 'This console keeps working, with the banner over every screen.',
  'admin.switches.apps.undo': 'Switch apps back on: the apps work again within seconds.',
  'admin.switches.apps.ok': 'Switch off the apps',
  'admin.switches.apps.backBy': 'Back by (optional)',
  'admin.switches.apps.noTime': 'Don’t give a time',
  'admin.switches.apps.in':
    '{minutes, plural, =30 {In 30 minutes} =60 {In 1 hour} =120 {In 2 hours} =240 {In 4 hours} =480 {In 8 hours} other {In # minutes}}',
  'admin.switches.apps.backByHelp': 'The notice says the apps are back by {date}.',
  'admin.switches.apps.noTimeHelp': 'The notice says the apps are back soon, without a time.',
  'admin.switches.apps.backByRow': 'The notice says back by {date}.',
  'admin.switches.banner.apps': 'The apps show the maintenance notice; this console keeps working.',
} satisfies Record<string, string>;
