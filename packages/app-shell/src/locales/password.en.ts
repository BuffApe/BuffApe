/**
 * Password strings: "Forgot your password?", the emailed code and the new password (v0.6). The
 * English source; Spanish is in `password.es.json`.
 */
export default {
  'shell.password.forgot': 'Forgot your password?',
  'shell.password.title': 'Reset your password',
  'shell.password.emailIntro':
    "Enter your email. We'll send you a 6-digit code to set a new password.",
  'shell.password.email': 'Email',
  'shell.password.send': 'Send code',
  'shell.password.codeIntro':
    'If {email} has an account, a 6-digit code is on its way. It works for 10 minutes.',
  'shell.password.code': 'Code',
  'shell.password.newPassword': 'New password',
  'shell.password.newPasswordHelp':
    'At least {min, plural, one {# character} other {# characters}}.',
  'shell.password.save': 'Set new password',
  'shell.password.resend': 'Send a new code',
  'shell.password.resent': 'We sent a new code.',
  'shell.password.wrongCode': "That code didn't work. Check it, or send a new one.",
  'shell.password.tooMany': 'Too many codes for this email. Wait an hour, then try again.',
  'shell.password.tooCommon':
    'That password is too easy to guess: it has shown up in leaks from other sites. Choose another.',
  'shell.password.leakWarn':
    'This password has shown up in leaks from other sites. Another one would be safer.',
  'shell.password.tooShort': 'Use at least {min, plural, one {# character} other {# characters}}.',
  'shell.password.doneTitle': 'Password changed',
  'shell.password.done':
    "Your new password is set, and you're signed out on every device. Sign in with it now.",
  'shell.password.signIn': 'Sign in',
} satisfies Record<string, string>;
