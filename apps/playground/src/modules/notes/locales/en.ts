/**
 * The notes module's strings (the server's): the English source. "Note ready" never quotes the
 * note: push goes through outside providers, so the message says only that one is there.
 */
export default {
  'notes.errors.profileNote': 'A note written by a profile cannot move to another account.',
  'notes.errors.profileImage':
    'This image is missing, belongs to a profile, or is no longer in this account, so the note cannot move.',
  'notes.errors.sharedImage':
    'Another note uses this image, so the note cannot move to another account.',
  // Operations › Status
  'notes.name': 'Notes',
  'notes.status.purposes': 'AI purposes',
  'notes.status.calls': '{calls, plural, one {# call} other {# calls}}, {failed, number} failed',
  // Its name in notification settings and People › Messages
  'notes.ready.label': 'New notes from shared devices',
  'notes.ready.title': 'A new note',
  'notes.ready.body': 'A note was written on a shared device.',
  'notes.ready.subject': 'A new note in {product}',
  'notes.ready.email': 'A note was written on a shared device. Open {product} to read it.',
  // The `family` consent kind's name, in the account's consent list and People › Consent
  'notes.consent.family': 'Consent for a profile',
  'notes.errors.imageNotFound': "That image isn't one of this account's uploads.",
  // The offered action, as its AI draft and dial name it, and what running it changes
  'notes.actions.remove_note': 'Remove a note',
  // A member's action on one note, a right "Who can do what" gives (W9)
  'notes.actions.delete_note': 'Delete a note',
  'notes.effects.remove': "Removes one note from its account. It can't be brought back.",
} satisfies Record<string, string>;
