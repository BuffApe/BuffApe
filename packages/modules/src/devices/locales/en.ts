/** Devices strings: the English source. */
export default {
  // The PIN-changed message's name in settings and in People › Messages
  'devices.notifications.pinChanged': 'Profile PIN changed',
  'devices.errors.deviceUnknown': "This device isn't set up anymore. Set it up again.",
  'devices.errors.profileNotOnDevice': "That profile can't use this device.",
  'devices.errors.pairingCodeInvalid': "That code doesn't work. Check it, or ask for a new one.",
  'devices.errors.pinRequired': 'Set a PIN before you use profile mode.',
  'devices.errors.pinInvalid':
    '{digits, plural, one {The PIN is # digit.} other {The PIN is # digits.}}',
  'devices.errors.pinWrong':
    "That PIN isn't right. {triesLeft, plural, one {# try left.} other {# tries left.}}",
  'devices.errors.gateLocked':
    'Too many tries. Try again in {seconds, plural, one {# second} other {# seconds}}.',
  // The Owner's removal as a safe action (v0.6): its title and what its AI draft says.
  'devices.actions.remove_device': 'Remove a device',
  'devices.effects.removeDevice':
    'A device of account {account} stops working at once: its next request is refused.',
  'devices.effects.removeGone': 'This device was already removed: nothing more changes.',
  'devices.effects.removeLive':
    'A live session open on it ends when it next reconnects, within a few minutes.',
  'devices.undo.removeDevice': 'A member can set it up again in the app.',
} satisfies Record<string, string>;
