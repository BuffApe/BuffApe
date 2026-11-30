/**
 * Privacy strings (core): exporting and deleting an account's data. The English source; Spanish
 * is in `privacy.es.json`.
 */
export default {
  'admin.people.tabs.privacy': 'Privacy',
  'admin.privacy.sub':
    "Export or delete this account's data. Members can ask for the same in the app.",
  'admin.privacy.export.title': 'Export',
  'admin.privacy.export.body':
    'A ZIP of everything this account holds, kept for {days, plural, one {# day} other {# days}}.',
  'admin.privacy.export.ask': 'Export data',
  'admin.privacy.export.running': 'An export is being made. It shows below when it’s ready.',
  'admin.privacy.delete.title': 'Delete',
  'admin.privacy.delete.body':
    'The account and everything in it, after a hold of {days, plural, one {# day} other {# days}}. It can be cancelled until then.',
  'admin.privacy.delete.ask': 'Delete account',
  'admin.privacy.delete.waiting': 'This account is already waiting to be deleted.',
  'admin.privacy.held.title': 'This account will be deleted on {date}',
  'admin.privacy.held.body':
    '{name} asked. Until then its members can’t sign in and its profiles aren’t used. Cancelling brings everything back.',
  'admin.privacy.requests': 'Exports and deletions',
  // Who asked, when no person did (the product's own job)
  'admin.privacy.bySystem': 'The system',
  'admin.privacy.listLabel': 'Exports and deletions',
  'admin.privacy.cols.request': 'Request',
  'admin.privacy.cols.asked': 'Asked by',
  'admin.privacy.cols.status': 'Where it stands',
  'admin.privacy.cols.action': 'Action',
  'admin.privacy.type.export': 'Export',
  'admin.privacy.type.delete': 'Deletion',
  'admin.privacy.ofAccount': 'The whole account',
  'admin.privacy.ofProfile': 'Profile: {name}',
  'admin.privacy.ofDeletedProfile': 'A profile, now deleted',
  'admin.privacy.status.running': 'Being made',
  'admin.privacy.status.ready': 'Ready',
  'admin.privacy.status.expired': 'Removed',
  'admin.privacy.status.failed': 'Couldn’t be made',
  'admin.privacy.status.held': 'Waiting',
  'admin.privacy.status.cancelled': 'Cancelled',
  'admin.privacy.status.done': 'Deleted',
  'admin.privacy.detail.ready': 'Kept until {date}',
  'admin.privacy.detail.expired': 'Its file was removed on {date}',
  'admin.privacy.detail.failed': 'On {date}; nothing was sent',
  'admin.privacy.detail.held': 'Deleted on {date}',
  'admin.privacy.detail.cancelled': 'On {date}',
  'admin.privacy.detail.done': 'On {date}',
  'admin.privacy.download': 'Download',
  'admin.privacy.cancel': 'Cancel deletion',
  'admin.privacy.tryAgain': 'Export again',
  'admin.privacy.recorded': 'Exporting, deleting, cancelling and downloading are each recorded.',
  'admin.privacy.empty': 'No exports or deletions yet.',
  'admin.privacy.confirm.exportTitle': 'Export this account’s data?',
  'admin.privacy.confirm.exportMakes':
    'A ZIP of everything this account holds is made, in private storage.',
  'admin.privacy.confirm.exportKept':
    'It can be downloaded here and by its members for {days, plural, one {# day} other {# days}}, then it’s removed.',
  'admin.privacy.confirm.exportUndo': 'Nothing to undo: the account doesn’t change.',
  'admin.privacy.confirm.exportDone': 'The export is being made.',
  'admin.privacy.confirm.deleteTitle': 'Delete this account?',
  'admin.privacy.confirm.deleteStops':
    'At once, its members can’t sign in and its profiles and devices stop working.',
  'admin.privacy.confirm.deleteAfter':
    'After {days, plural, one {# day} other {# days}}, everything in it is deleted for good.',
  'admin.privacy.confirm.deleteEmail': 'Its members are emailed when it’s done.',
  'admin.privacy.confirm.deleteUndo':
    'Cancel the deletion here or in the app within {days, plural, one {# day} other {# days}}. After that it can’t be undone.',
  'admin.privacy.confirm.deleteDone': 'The account is waiting to be deleted.',
  'admin.privacy.confirm.cancelTitle': 'Cancel this account’s deletion?',
  'admin.privacy.confirm.cancelProfileTitle': 'Cancel the deletion of {name}?',
  'admin.privacy.confirm.cancelKeeps': 'Nothing is deleted.',
  'admin.privacy.confirm.cancelUse': 'It can be used again at once, as before.',
  'admin.privacy.confirm.cancelUndo': 'Ask for the deletion again; a new hold starts.',
  'admin.privacy.confirm.cancelDone': 'The deletion was cancelled.',
} satisfies Record<string, string>;
