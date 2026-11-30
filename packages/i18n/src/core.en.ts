/** BuffCore's core strings: the English source. Translations live in `locales/<locale>.json`. */
export default {
  'core.errors.validationFailed': 'Some details need fixing.',
  'core.errors.unauthenticated': 'Please sign in to continue.',
  'core.errors.forbidden': "You don't have access to this.",
  'core.errors.ruleRefused': 'A rule refuses this. An Owner sets the rules in the admin console.',
  'core.errors.notFound': "We couldn't find that.",
  'core.errors.conflict': 'That changed while you were working. Reload and try again.',
  'core.errors.rateLimited': 'Too many tries. Wait a moment and try again.',
  'core.errors.twoFactorRequired': 'Turn on two-step sign-in to use the admin console.',
  'core.errors.badRequest': "We couldn't read that request.",
  'core.errors.internal': 'Something went wrong on our side. Try again in a moment.',
  'core.mail.invalidListUnsubscribe': 'Enter a valid HTTPS unsubscribe URL.',
  'core.addressGuard.private': 'Use a host with a public address that this service can connect to.',
  'core.addressGuard.unresolved': "We couldn't find a usable address for that host.",
  'core.addressGuard.port': "That port isn't allowed here.",
  'core.addressGuard.name': 'Enter a plain host name or IP address.',
  'core.addressGuard.timeout': 'Try again in a moment because the host lookup took too long.',
  'core.addressGuard.scheme':
    "That address uses a protocol that isn't allowed here, or a less secure one than the page it came from.",
  'core.addressGuard.redirects': 'That address sent us on too many redirects.',
} satisfies Record<string, string>;
