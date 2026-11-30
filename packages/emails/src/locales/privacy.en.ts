/** Privacy emails (export ready, deletion asked, deletion done): the English source. */
export default {
  'emails.privacyExportReady.subject': 'Your {product} data is ready to download',
  'emails.privacyExportReady.intro': "An export of your account's data is ready.",
  'emails.privacyExportReady.download':
    "Download it from your account's privacy page, signed in: {link}",
  'emails.privacyExportReady.days':
    'It stays there for {days, plural, one {# day} other {# days}}.',
  'emails.privacyExportReady.members': 'Only members of your account can download it.',
  'emails.privacyDeletionAsked.subjectAccount': 'Your {product} account will be deleted',
  'emails.privacyDeletionAsked.subjectProfile': "{name}'s profile in {product} will be deleted",
  'emails.privacyDeletionAsked.introAccount':
    'We were asked to delete your account and everything in it.',
  'emails.privacyDeletionAsked.introProfile':
    "We were asked to delete {name}'s profile and everything in it.",
  'emails.privacyDeletionAsked.when': 'It will be deleted on {when}. Until then, it is paused.',
  'emails.privacyDeletionAsked.cancel':
    "Changed your mind? Cancel before then from your account's privacy page: {link}",
  'emails.privacyDeletionDone.subjectAccount': 'Your {product} account was deleted',
  'emails.privacyDeletionDone.subjectProfile': "{name}'s profile was deleted from {product}",
  'emails.privacyDeletionDone.introAccount':
    'As asked, we deleted your account and everything in it.',
  'emails.privacyDeletionDone.introProfile':
    "As asked, we deleted {name}'s profile and everything in it.",
  'emails.privacyDeletionDone.totals':
    'Usage totals stay, but nothing in them says whose they were.',
} satisfies Record<string, string>;
