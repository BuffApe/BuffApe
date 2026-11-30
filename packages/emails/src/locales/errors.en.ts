/** Errors emails (the alert to the Owner): the English source. */
export default {
  'emails.errorAlert.subjectNew': 'New error in {product}',
  'emails.errorAlert.subjectBack': 'An error came back in {product}',
  'emails.errorAlert.introNew': 'A new kind of error happened:',
  'emails.errorAlert.introBack': 'An error you resolved happened again:',
  'emails.errorAlert.where': 'Where: {where}. Seen {count, plural, one {# time} other {# times}}.',
  'emails.errorAlert.open': 'Open it in the admin console: {link}',
} satisfies Record<string, string>;
