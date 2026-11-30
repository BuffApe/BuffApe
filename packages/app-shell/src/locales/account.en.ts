/**
 * Account strings: consent, devices, notification settings and list, export and deletion (v0.5).
 * The English source; Spanish is in `account.es.json`.
 */
export default {
  'shell.account.keep': 'Keep it',
  'shell.account.tryAgain': 'Something went wrong. Nothing changed: try again.',

  'shell.account.consent.title': 'Consent',
  'shell.account.consent.forProfile': 'Consent for {name}',
  'shell.account.consent.forAccount': 'Consent for this account',
  'shell.account.consent.language': 'Read it in',
  'shell.account.consent.verify': "Confirm it's you",
  'shell.account.consent.testMethod':
    'Development only: the test method passes without a check. It never works in production.',
  'shell.account.consent.agree': 'I agree',
  'shell.account.consent.notVerified':
    "That check didn't pass, so nothing was recorded. Try again.",
  'shell.account.consent.changed':
    'This text was just updated. Read the new version, then agree to it.',

  'shell.account.consents.title': 'Consents given',
  'shell.account.consents.intro':
    'Each consent records who gave it, when, and the text they read. You can withdraw one at any time.',
  'shell.account.consents.empty': 'No consent has been given yet.',
  'shell.account.consents.forProfile': 'For {name}',
  'shell.account.consents.forAccount': 'For the account',
  'shell.account.consents.given': '{about}: given by {name} on {date}',
  'shell.account.consents.withdrawnBy': '{about}: withdrawn by {name} on {date}',
  'shell.account.consents.someone': 'another member',
  'shell.account.consents.withdrawn': 'Withdrawn',
  'shell.account.consents.withdraw': 'Withdraw',
  'shell.account.consents.ask': 'Withdraw consent?',
  'shell.account.consents.stopsProfile':
    "{name} stops using the app at once, and can't use it again until someone gives consent again.",
  'shell.account.consents.stopsAccount':
    "The account stops being used at once, and can't be used again until someone gives consent again.",
  'shell.account.consents.stopsOptional': 'It stops counting at once.',
  'shell.account.consents.kept': 'The record stays, marked as withdrawn.',
  'shell.account.consents.confirm': 'Withdraw',

  'shell.account.devices.title': 'Devices',
  'shell.account.devices.intro':
    'These devices are set up for profiles. Remove one you no longer use, or have lost.',
  'shell.account.devices.empty': 'No devices are set up for profiles yet.',
  'shell.account.devices.used': '{names} · used {when}',
  'shell.account.devices.notUsed': '{names} · not used yet',
  'shell.account.devices.thisDevice': 'This device',
  'shell.account.devices.remove': 'Remove',
  'shell.account.devices.add': 'Set up a device',
  'shell.account.devices.ask': 'Remove {name}?',
  'shell.account.devices.askBody':
    'It stops working for {names} at once. To use it again, set it up with a new code.',
  'shell.account.devices.confirm': 'Remove',

  'shell.account.notifications.title': 'Notifications',
  'shell.account.notifications.empty': 'Nothing here yet.',
  'shell.account.notifications.unread': 'Unread',
  'shell.account.notifications.readAll': 'Mark all read',
  'shell.account.notifications.settings': 'Notification settings',

  'shell.account.settings.title': 'Notification settings',
  'shell.account.settings.intro': 'Choose how each kind of message reaches you.',
  'shell.account.settings.none': 'There is nothing to turn off here.',
  'shell.account.settings.channel.email': 'Email',
  'shell.account.settings.channel.push': 'Phone notifications',
  'shell.account.settings.channel.in-app': 'In the app',
  'shell.account.settings.quiet': 'Quiet hours',
  'shell.account.settings.quietHelp':
    'Phone notifications wait until quiet hours end. Emails and messages in the app arrive as usual.',
  'shell.account.settings.from': 'From',
  'shell.account.settings.to': 'Until',
  'shell.account.settings.zone': 'Times are in {zone}.',
  'shell.account.settings.close': 'Close',
  'shell.account.settings.save': 'Save',
  'shell.account.settings.saved': 'Saved',
  // Push on this device (with `push` on): its state, and turning it on from a tap
  'shell.account.settings.device': 'Notifications on this device',
  'shell.account.settings.device.on': 'On. Phone notifications reach you here.',
  'shell.account.settings.device.off': 'Off. Turn them on to get phone notifications here.',
  'shell.account.settings.device.blocked':
    "Blocked. Allow notifications for this app in this device's settings.",
  'shell.account.settings.device.unavailable': "This device can't get phone notifications.",
  'shell.account.settings.device.turnOn': 'Turn on',
  'shell.account.settings.device.isOn': 'On',

  'shell.account.privacy.title': 'Privacy',
  'shell.account.privacy.copy': 'A copy of your data',
  'shell.account.privacy.copyIntro':
    'Everything this account holds, as a ZIP file. We email you when it is ready.',
  'shell.account.privacy.ask': 'Ask for a copy',
  'shell.account.privacy.waiting': 'We are making your copy. We will email you when it is ready.',
  'shell.account.privacy.making': 'Being made',
  'shell.account.privacy.ready': 'Your copy is ready. You can download it until {date}.',
  'shell.account.privacy.download': 'Download',
  'shell.account.privacy.expired':
    'Your last copy could be downloaded until {date}. Ask for a new one.',
  'shell.account.privacy.failed': "We couldn't make your copy, and nothing changed. Ask again.",
  'shell.account.privacy.delete': 'Delete the account',
  'shell.account.privacy.deleteIntro':
    'Deleting the account removes its profiles, their progress and its settings. It stops being used at once and is deleted after {days, plural, one {# day} other {# days}}. Until then you can cancel.',
  'shell.account.privacy.deleteAsk': 'Delete the account?',
  'shell.account.privacy.deleteAskBody':
    'Nobody can use it from now on. Everything is deleted in {days, plural, one {# day} other {# days}}, and you can cancel until then.',
  'shell.account.privacy.deleteConfirm': 'Delete',
  'shell.account.privacy.held': 'This account will be deleted on {date}',
  'shell.account.privacy.heldBody':
    'Until then nobody can use it, and you can keep it by cancelling the deletion.',
  'shell.account.privacy.cancel': 'Keep the account',
  'shell.account.privacy.signInTitle': 'Sign in again first',
  'shell.account.privacy.signInBody':
    'To keep the account safe, a copy or a deletion needs a sign-in from the last few minutes.',
  'shell.account.privacy.signIn': 'Sign in',
  'shell.account.privacy.notNow': 'Not now',
} satisfies Record<string, string>;
