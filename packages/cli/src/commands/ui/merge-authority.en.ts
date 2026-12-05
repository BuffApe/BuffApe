export const en = {
  'ui.merge.publicationLock': 'The Autopilot merge publication lock could not be cleared.',
  'ui.merge.signIn': 'A host merge authority requires signIn.',
  'ui.merge.identity': 'A host merge needs the verified sending person and their build right.',
  'ui.merge.config':
    'The host merge configuration conflicts or its timeout is not an integer from 1 to 30000 milliseconds.',
  'ui.merge.stopped':
    'The last merge of this change ended without an answer (the studio stopped). Merge again.',
  'ui.merge.pending': 'Waiting for the host to merge.',
  'ui.merge.since':
    'Waiting for the host to merge. Asked {at}, {hours, plural, =0 {{minutes, plural, one {# minute} other {# minutes}}} one {# hour} other {# hours}} ago.',
  'ui.merge.settleRefused': 'The host could not settle this merge request. Reason: {code}.',
  'ui.merge.settleHeld':
    'Autopilot merges are held, so the host could not settle this merge request.',
  'ui.merge.withdrawn': 'The merge request was withdrawn. The change can be merged again.',
  'ui.merge.notWithdrawn':
    'There is no merge request to withdraw, or main already holds the change.',
  'ui.merge.refused': 'The host did not merge this change. Reason: {code}.',
  'ui.merge.error': 'The host merge could not be confirmed. Check its result before continuing.',
  'ui.merge.timeout': 'The host did not answer in time. Check its result before continuing.',
  'ui.merge.invalid': 'The host returned an invalid merge answer.',
  'ui.merge.changed': 'The checked merge artifact changed. Check the change before continuing.',
  'ui.merge.unobserved':
    'The host reported a merge, but main has not been observed containing this change.',
  'ui.merge.record':
    'The result of asking the host could not be saved. Check the change; the merge can be asked again after a short wait.',
  'ui.merge.observed': 'The host merged {head}.',
  'ui.merge.merged': 'The host merged {head}. Receipt: {receipt}',
};
