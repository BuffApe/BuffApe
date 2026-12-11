export const en = {
  'approvals.config': 'Invalid plan/approvals.md: use a YAML rule per approval kind or merge.',
  'approvals.unsupported':
    'Rules apply today only to brand, prototype, release, places and merge; {kind} is not enforced yet.',
  'approvals.blocked':
    'The check after an agent’s turn couldn’t finish, so no approval counts until a person looks and restarts the studio.',
  'approvals.busy':
    'Git is busy: an agent’s turn changed git’s settings, and the check after it will restore them. No approval counts until then; try again when the turn ends.',
  'approvals.signer': 'This person is not named by the approval rule.',
  'approvals.deadline': 'The approval deadline has passed.',
  'approvals.duplicate': 'This person has already signed this approval.',
  'approvals.artifact': 'Signatures must name the same version, commit and fingerprint.',
  'approvals.complete': 'This approval already holds.',
  'approvals.saved': 'Signature recorded for {change} v{version}.',
};
