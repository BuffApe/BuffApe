/**
 * Passkeys for operators (a prototype until approved): signing in with one, losing every one, the
 * operator's own sign-in page, and an Owner resetting another operator's sign-in. The English
 * source; Spanish is in `passkeys.es.json`.
 */
export default {
  'admin.passkey.signIn': 'Sign in with a passkey',
  'admin.passkey.or': 'or use your password',
  'admin.passkey.requiredHelp':
    '{product} signs operators in with a passkey. Your browser asks you to confirm it is you.',
  'admin.passkey.waitingTitle': 'Waiting for your passkey',
  'admin.passkey.waitingBody':
    'Your browser is asking you to confirm it is you, with your fingerprint, your face, your screen lock or a security key. Look for its window.',
  'admin.passkey.cancelWait': 'Cancel',
  'admin.passkey.cancelledTitle': 'No passkey was used',
  'admin.passkey.cancelledOffer':
    'The passkey window was closed before you confirmed. Try again, or use your password below.',
  'admin.passkey.cancelledRequire':
    'The passkey window was closed before you confirmed. Try again, or get back in if you lost your passkey.',
  'admin.passkey.failedTitle': 'That passkey didn’t work',
  'admin.passkey.failedOffer':
    'It may not be a passkey for {product}, or this browser couldn’t use it. Try again, or use your password below.',
  'admin.passkey.failedRequire':
    'It may not be a passkey for {product}, or this browser couldn’t use it. Try again, or get back in if you lost your passkey.',
  'admin.passkey.tryAgain': 'Try again',
  'admin.passkey.lost': 'Lost your passkey?',
  'admin.passkey.first': 'No passkey yet? Sign in with your password',
  'admin.passkey.firstHelp':
    'Only for an operator with no passkey yet. After your password you set up two-step sign-in if you have none, then add a passkey before the console opens.',
  'admin.passkey.firstBack': 'Use a passkey instead',
  'admin.passkey.firstRefused':
    'That didn’t work. Check your email and password. If you have a passkey, sign in with it instead.',

  'admin.passkey.recover.title': 'Lost your passkey?',
  'admin.passkey.recover.intro':
    'You can still get in, with your password and one of the backup codes you saved. Then you add a new passkey.',
  'admin.passkey.recover.steps': 'What happens next',
  'admin.passkey.recover.step1': 'Sign in with your password.',
  'admin.passkey.recover.step2': 'Enter one of your backup codes.',
  'admin.passkey.recover.step3': 'Add a new passkey.',
  'admin.passkey.recover.noCodes': 'No backup codes left? Ask an Owner to reset your sign-in.',
  'admin.passkey.recover.continue': 'Continue',
  'admin.passkey.recover.back': 'Back to the passkey',

  'admin.passkey.add.title': 'Add a passkey to continue',
  'admin.passkey.add.intro':
    '{product} signs operators in with a passkey. Add one on this device, and you sign in with it from now on.',
  'admin.passkey.add.name': 'Name this passkey',
  'admin.passkey.add.nameHelp': 'So you can tell your passkeys apart, like “Work laptop”.',
  'admin.passkey.add.start': 'Add a passkey',
  'admin.passkey.add.failed':
    'The passkey wasn’t added. Your browser may have closed its window, or couldn’t make one here. Try again.',

  'admin.menu.yourSignIn': 'Your sign-in',
  'admin.menu.yourSignInHelp': 'Your passkeys and two-step sign-in.',
  'admin.you.title': 'Your sign-in',
  'admin.you.sub': 'How you sign in to {product}. Only you see this page.',
  'admin.you.twoStep.title': 'Two-step sign-in',
  'admin.you.twoStep.on': 'On. After your password you enter a code from your authenticator app.',
  'admin.you.twoStep.off': 'Off. Set it up first: passkeys build on it.',
  'admin.you.twoStep.set': 'Set up two-step sign-in',
  'admin.you.twoStep.codes':
    '{count, plural, =0 {No backup codes left} one {# backup code left} other {# backup codes left}}',
  'admin.you.passkeys.title': 'Passkeys',
  'admin.you.passkeys.intro':
    'A passkey signs you in with your fingerprint, your face or your screen lock. Nobody can phish one.',
  'admin.you.passkeys.require':
    '{product} requires a passkey to sign in. Keep two, so losing one never locks you out.',
  'admin.you.passkeys.none': 'You have no passkey yet. You sign in with your password and a code.',
  'admin.you.passkeys.noneRequire':
    'You have no passkey yet. Add one now: without one you can’t sign in.',
  'admin.you.passkeys.one':
    'You have one passkey. Add a second, on a phone or a security key, so losing this one never locks you out.',
  'admin.you.passkeys.needsTwoStep':
    'Set up two-step sign-in first. Its backup codes are how you get back in if you lose every passkey.',
  'admin.you.passkeys.list': 'Your passkeys',
  'admin.you.passkeys.added': 'Added {date}',
  'admin.you.passkeys.used': 'Last used {date}',
  'admin.you.passkeys.notUsed': 'Not used yet',
  'admin.you.passkeys.add': 'Add a passkey',
  'admin.you.passkeys.remove': 'Remove',
  'admin.you.passkeys.removeLabel': 'Remove {name}',
  'admin.you.add.title': 'Add a passkey',
  'admin.you.add.intro':
    'Your browser will ask you to confirm it is you. Do it on the device or key you want to sign in with.',
  'admin.you.add.start': 'Add passkey',
  'admin.you.add.done': '“{name}” was added. You can sign in with it now.',
  'admin.you.remove.title': 'Remove “{name}”?',
  'admin.you.remove.stops': '“{name}” stops signing you in, wherever you use it.',
  'admin.you.remove.left':
    '{count, plural, one {You keep # other passkey.} other {You keep # other passkeys.}}',
  'admin.you.remove.lastOffer':
    'It is your only passkey. You sign in with your password and a code again.',
  'admin.you.remove.lastRequire':
    'It is your last passkey, and {product} requires one. You will need a backup code to get back in and add another.',
  'admin.you.remove.undo': 'Add the passkey again from this page.',
  'admin.you.remove.ok': 'Remove passkey',
  'admin.you.remove.done': '“{name}” was removed.',

  'admin.operators.reset.title': 'Sign-in',
  'admin.operators.reset.body':
    '{state, select, none {{name} has no passkey. If they can’t get in, reset their sign-in: they start again with their password.} other {If {name} lost every passkey and every backup code, reset their sign-in.}}',
  'admin.operators.reset.self': 'You can’t reset your own sign-in. Another Owner can.',
  'admin.operators.reset.button': 'Reset sign-in',
  'admin.operators.reset.confirm': 'Reset {name}’s sign-in?',
  'admin.operators.reset.removes': 'Their passkeys and their two-step sign-in are removed.',
  'admin.operators.reset.ends': 'Every session they have open ends at once.',
  'admin.operators.reset.next':
    'At their next sign-in they use their password, set up two-step sign-in again, then add a passkey.',
  'admin.operators.reset.passkeys': '{count, plural, =0 {None} one {# passkey} other {# passkeys}}',
  'admin.operators.reset.passkeysLabel': 'Passkeys',
  'admin.operators.reset.undo': 'This can’t be undone. They set their sign-in up again.',
  'admin.operators.reset.ok': 'Reset sign-in',
  'admin.operators.reset.done': '{name}’s sign-in was reset.',
} satisfies Record<string, string>;
