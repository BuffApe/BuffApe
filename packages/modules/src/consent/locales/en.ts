/** Consent strings: the English source. */
export default {
  'consent.errors.kindUnknown': "There's no consent of that kind.",
  'consent.errors.profileNeeded': 'Choose who this consent is for.',
  'consent.errors.profileUnexpected': 'This consent is for the whole account, not one profile.',
  'consent.errors.methodRefused': "That way of checking isn't accepted for this consent.",
  'consent.errors.textUnavailable': "This text isn't available in that language yet.",
  'consent.errors.textChanged':
    'The text has changed since you opened it. Read the new version, then agree again.',
  'consent.errors.alreadyGiven': 'This consent has already been given.',
  'consent.errors.alreadyWithdrawn': 'This consent was already withdrawn.',
  'consent.errors.notVerified': "The check didn't go through. Try again, or choose another way.",
  'consent.errors.required': 'This needs consent from the account first.',
  'consent.errors.profileRequired': 'This profile needs consent from the account first.',
} satisfies Record<string, string>;
