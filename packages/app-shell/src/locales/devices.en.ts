/**
 * Devices strings: welcome, pairing, this-device setup, the profile picker and the gate (v0.5).
 * The English source; Spanish is in `devices.es.json`. The product names the gate: override
 * `shell.devices.gate.button` and `shell.devices.gate.title` in its catalogs (BuffCore's default is "Members").
 */
export default {
  'shell.devices.welcome.title': 'Welcome',
  'shell.devices.welcome.heading': "This device isn't set up yet",
  'shell.devices.welcome.intro':
    'Sign in with your account, or enter a code from a device that is already signed in.',
  'shell.devices.welcome.signIn': 'Sign in',
  'shell.devices.welcome.signInSub': 'Use your email and password.',
  'shell.devices.welcome.code': 'Enter a code',
  'shell.devices.welcome.codeSub': 'Set this device up for profiles, with no password.',

  'shell.devices.enterCode.title': 'Enter a code',
  'shell.devices.enterCode.intro':
    'Ask a member to make a code on their device, then enter it here.',
  'shell.devices.enterCode.label': 'Code',
  'shell.devices.enterCode.help': '{digits, plural, one {# digit} other {# digits}}',
  'shell.devices.enterCode.wrong': "That code didn't work. It may have expired: ask for a new one.",
  'shell.devices.enterCode.tooMany':
    'Too many tries from here. Wait a few minutes, then try again.',
  'shell.devices.name': 'Name for this device',
  'shell.devices.nameHelp': 'Members see this name in their list of devices.',
  'shell.devices.enterCode.submit': 'Set up this device',

  'shell.devices.showCode.title': 'Set up another device',
  'shell.devices.showCode.intro':
    'On the other device, choose “Enter a code” and type this code. It works once.',
  'shell.devices.showCode.for': 'For {names}',
  'shell.devices.showCode.codeLabel': 'Code {digits}',
  'shell.devices.showCode.expires': 'Works for {time} more',
  'shell.devices.showCode.expired': 'This code has expired.',
  'shell.devices.showCode.newCode': 'Make a new code',
  'shell.devices.showCode.done': 'Done',

  'shell.devices.thisDevice.title': 'Use this device for profiles',
  'shell.devices.thisDevice.intro':
    'The profiles you choose use this device with no password. Your account stays closed until someone enters the PIN.',
  'shell.devices.thisDevice.profiles': 'Who can use it',
  'shell.devices.thisDevice.pinNeeded':
    'Set a PIN first. It keeps your account closed while profiles use this device.',
  'shell.devices.thisDevice.setPin': 'Set a PIN',
  'shell.devices.thisDevice.start': 'Use for profiles',
  'shell.devices.thisDevice.another': 'Set up another device',

  'shell.devices.picker.title': 'Who’s using this device?',

  'shell.devices.gate.button': 'Members',
  'shell.devices.gate.title': 'Members only',
  'shell.devices.gate.message': 'Enter the PIN to leave profile mode.',
  'shell.devices.gate.close': 'Close',
  'shell.devices.pin.entered': '{count} of {length} digits entered',
  'shell.devices.pin.delete': 'Delete',
  'shell.devices.gate.wrong':
    "That's not the PIN. {tries, plural, one {# more try} other {# more tries}} before a short wait.",
  'shell.devices.gate.locked': 'Too many tries. Try again in {time}.',

  'shell.devices.choices.title': 'Profile mode is closed',
  'shell.devices.choices.intro':
    'This device is set up for profiles. Sign in to use your account here, or remove the device.',
  'shell.devices.choices.signIn': 'Sign in',
  'shell.devices.choices.signInSub': 'Use your account on this device.',
  'shell.devices.choices.remove': 'Remove this device',
  'shell.devices.choices.removeSub': "Profiles can't use it until it's set up again.",
  'shell.devices.choices.back': 'Back to profiles',
  'shell.devices.remove.title': 'Remove this device?',
  'shell.devices.remove.body': "Profiles can't use this device until a member sets it up again.",
  'shell.devices.remove.confirm': 'Remove',
  'shell.devices.remove.cancel': 'Keep it',

  'shell.devices.setPin.title': 'Set a PIN',
  'shell.devices.setPin.changeTitle': 'Change the PIN',
  'shell.devices.setPin.enter':
    'Choose a {length}-digit PIN. Members enter it to leave profile mode.',
  'shell.devices.setPin.confirm': 'Enter the same PIN again.',
  'shell.devices.setPin.mismatch': "Those PINs don't match. Try again.",
  'shell.devices.setPin.next': 'Next',
  'shell.devices.setPin.save': 'Save PIN',
  'shell.devices.setPin.signInIntro':
    'To change the PIN, sign in again first. It keeps the PIN safe if someone else has this device.',
  'shell.devices.setPin.signIn': 'Sign in again',
} satisfies Record<string, string>;
