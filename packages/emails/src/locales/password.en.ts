/** Password emails (the reset code, the password changed): the English source. */
export default {
  'emails.passwordResetCode.subject': 'Reset your {product} password',
  'emails.passwordResetCode.intro': 'Use this code to choose a new password:',
  'emails.passwordResetCode.expires':
    'It works once, for {minutes, plural, one {# minute} other {# minutes}}.',
  'emails.passwordResetCode.signsOut': 'A new password signs you out everywhere you are signed in.',
  'emails.passwordResetCode.ignore':
    "If you didn't ask for it, you can ignore this email. Your password stays the same.",
  'emails.passwordChanged.subject': 'Your {product} password was changed',
  'emails.passwordChanged.intro': 'The password for your {product} account was just changed.',
  'emails.passwordChanged.wasYou': 'If it was you, there is nothing to do.',
  'emails.passwordChanged.notYou':
    "If it wasn't you, first change your email account's password. Then choose a new {product} password with “Forgot your password?” on the sign-in screen.",
} satisfies Record<string, string>;
