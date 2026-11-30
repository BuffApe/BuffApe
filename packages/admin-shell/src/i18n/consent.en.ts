/**
 * Consent strings (the `consent` feature): an account's consents. The English source; Spanish is
 * in `consent.es.json`.
 */
export default {
  'admin.people.tabs.consent': 'Consent',
  'admin.consent.sub':
    'What members agreed to, and how it was checked. Members give and withdraw consent in the app; nothing here changes it.',
  'admin.consent.listLabel': 'Consent records',
  'admin.consent.cols.kind': 'Consent',
  'admin.consent.cols.method': 'Checked by',
  'admin.consent.cols.text': 'Text read',
  'admin.consent.cols.given': 'Given by',
  'admin.consent.cols.state': 'Standing',
  'admin.consent.about': 'For {name}',
  'admin.consent.aboutAccount': 'For the account',
  'admin.consent.version': 'Version {version}',
  // BuffCore's own methods; a product names its methods in its catalog
  // (`admin.consent.method.<key>`), or they show by key. Kinds show by their labels.
  'admin.consent.method.test': 'Test (development only)',
  'admin.consent.method.seed': 'Sample data (a seed)',
  'admin.consent.given': 'Given',
  'admin.consent.withdrawn': 'Withdrawn',
  'admin.consent.withdrawnBy': 'By {name}, {date}',
  'admin.consent.empty': 'No consent recorded yet.',
} satisfies Record<string, string>;
