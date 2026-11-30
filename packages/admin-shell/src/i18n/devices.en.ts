/**
 * Devices strings (the `devices` feature): an account's devices in profile mode. The English
 * source; Spanish is in `devices.es.json`.
 */
export default {
  'admin.people.tabs.devices': 'Devices',
  'admin.devices.sub':
    'Devices a member set up in profile mode. Each acts only as the profiles listed; removing one stops it at once.',
  'admin.devices.listLabel': 'Devices in profile mode',
  'admin.devices.cols.device': 'Device',
  'admin.devices.cols.profiles': 'May act as',
  'admin.devices.cols.paired': 'Set up',
  'admin.devices.cols.lastSeen': 'Last used',
  'admin.devices.cols.action': 'Action',
  'admin.devices.pairedBy': 'by {name}',
  'admin.devices.notUsed': 'Not used yet',
  'admin.devices.remove': 'Remove',
  'admin.devices.removeNamed': 'Remove {name}',
  'admin.devices.empty':
    'No devices in profile mode. A member sets one up in the app, on that device.',
  'admin.devices.confirm.title': 'Remove {name}?',
  'admin.devices.confirm.stops': '{name} stops working at once: its next request is refused.',
  'admin.devices.confirm.profiles': 'It can no longer act as {profiles}.',
  'admin.devices.confirm.live':
    'A live session open on it ends when it next reconnects, within a few minutes.',
  'admin.devices.confirm.undo': 'A member can set it up again in the app.',
  'admin.devices.confirm.done': '{name} was removed.',
} satisfies Record<string, string>;
