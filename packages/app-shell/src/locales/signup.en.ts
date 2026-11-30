/**
 * Sign-up strings (E2): the link from sign-in, Apple and Google, the form, the emailed code that
 * confirms the address, done, the errors, and sign-in's locked-out state. Apple's and Google's
 * button words are their owners' own. The English source; Spanish is in `signup.es.json`.
 */
export default {
  'shell.providers.apple': 'Continue with Apple',
  'shell.providers.google': 'Continue with Google',
  'shell.providers.or': 'or',
  'shell.signUp.open': 'New here? Create an account',
  'shell.signUp.title': 'Create your account',
  'shell.signUp.name': 'Your name',
  'shell.signUp.email': 'Email',
  'shell.signUp.password': 'Password',
  'shell.signUp.passwordHelp': 'At least {min, plural, one {# character} other {# characters}}.',
  'shell.signUp.terms':
    'By creating an account, you agree to the terms of use and the privacy policy.',
  'shell.signUp.readTerms': 'Read the terms of use',
  'shell.signUp.readPrivacy': 'Read the privacy policy',
  'shell.signUp.submit': 'Create account',
  'shell.signUp.codeTitle': 'Check your email',
  'shell.signUp.codeIntro':
    'We sent a 6-digit code to {email}. Enter it to confirm your email. It works for 10 minutes.',
  'shell.signUp.codeAlready':
    'Already have an account with this email? We emailed you how to sign in instead.',
  'shell.signUp.code': 'Code',
  'shell.signUp.confirm': 'Confirm',
  'shell.signUp.resend': 'Send a new code',
  'shell.signUp.resent': 'We sent a new code.',
  'shell.signUp.doneTitle': 'Account ready',
  'shell.signUp.doneHeading': 'Welcome, {name}',
  'shell.signUp.done': 'Your email is confirmed and your account is ready.',
  'shell.signUp.start': 'Get started',
  'shell.signUp.badEmail': 'Check your email address. It should look like name@example.com.',
  'shell.signUp.tooShort':
    'Use a password of at least {min, plural, one {# character} other {# characters}}.',
  'shell.signUp.tooCommon':
    'That password is too easy to guess: it has shown up in leaks from other sites. Choose another.',
  'shell.signUp.wrongCode': "That code didn't work. Check it, or send a new one.",
  'shell.signUp.tooMany': 'Too many tries. Wait a minute, then try again.',
  'shell.signUp.botCheck': "We couldn't check that you're a person. Try again.",
  'shell.signUp.providerFailed': "That didn't work. Try again, or sign up with your email.",
  'shell.providers.failed': "That didn't work. Try again, or sign in with your email.",
  'shell.signIn.locked':
    'Too many tries with a wrong password. To keep the account safe, signing in with a password is paused for {minutes, plural, one {# minute} other {# minutes}}. You can reset your password now.',
} satisfies Record<string, string>;
