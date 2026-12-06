/**
 * Identity emails (the sign-in code, a new device's code, an address that already has an account,
 * an invitation into an account): the English source.
 */
export default {
  'emails.signInCode.subject': '{code} is your {product} code',
  'emails.signInCode.intro': 'Use this code to continue:',
  'emails.signInCode.expires': 'It works for {minutes, plural, one {# minute} other {# minutes}}.',
  'emails.signInCode.ignore': "If you didn't ask for it, you can ignore this email.",
  'emails.newDeviceCode.subject': '{code} confirms your new device on {product}',
  'emails.newDeviceCode.intro':
    'Someone signed in to {product} with your password from a new device. If it was you, confirm the device with this code:',
  'emails.newDeviceCode.device': 'The device: {name}.',
  'emails.newDeviceCode.notYou':
    "If it wasn't you, someone knows your password: change it now. Without this code, they can't sign in.",
  'emails.accountExists.subject': 'You already have a {product} account',
  'emails.accountExists.intro':
    'Someone just tried to create a {product} account with this email, which already has one.',
  'emails.accountExists.signIn':
    'If it was you, sign in with your password. Forgot it? Choose “Forgot your password?” on the sign-in screen.',
  'emails.accountExists.notYou': "If it wasn't you, you can ignore this email. Nothing changed.",
  'emails.accountInvite.subject': 'Your invitation to {product}',
  'emails.accountInvite.intro':
    'You have been invited to an account in {product}. Sign in, or sign up free and keep your own account, then accept.',
  'emails.accountInvite.open': 'Accept it here: {link}',
  'emails.accountInvite.token': 'Or accept with this invitation token:',
  'emails.accountInvite.expires': 'Accept before {at} (UTC).',
  'emails.accountInvite.ignore': "If you didn't expect it, you can ignore this email.",
} satisfies Record<string, string>;
