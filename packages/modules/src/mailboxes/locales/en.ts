/** Mailboxes strings: the English source. One fixed sentence per refusal; none names a host or an address. */
export default {
  'mailboxes.name': 'Mailboxes',
  'mailboxes.status.line': 'Connected mailboxes',
  'mailboxes.status.value':
    '{connected} of {wanted} connected, {attention} needing attention, {retrying} retrying, {limited} over the limit',
  'mailboxes.reason.private': 'This server name points inside a private network, so it is refused.',
  'mailboxes.reason.unresolved': 'This server name could not be found. Check how it is spelled.',
  'mailboxes.reason.port': 'This port is not one a mail server uses here.',
  'mailboxes.reason.name':
    'Check what was typed: the address, the server name, the user name or the message.',
  'mailboxes.reason.timeout': 'The mail server took too long to answer. Try again in a moment.',
  'mailboxes.reason.login': 'The mail server did not accept the user name or the password.',
  'mailboxes.reason.tls':
    'The connection must be encrypted and the server’s certificate must be valid.',
  'mailboxes.reason.limit':
    'No more mailboxes can be connected: the limit is reached, or this address is already connected.',
  'mailboxes.reason.size': 'This message exceeds the mailbox size limit.',
  'mailboxes.reason.retrying': 'The connection was interrupted. The worker will try again.',
  'mailboxes.reason.uid_validity': 'The folder changed. Reading resumed from the newest messages.',
  'mailboxes.reason.unavailable':
    'The mail server could not take this just now. Check the details and try again.',
};
