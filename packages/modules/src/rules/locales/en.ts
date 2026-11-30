/** Rules strings: the English source. */
export default {
  'rules.actions.set_rules': 'Change an action’s rules',
  'rules.actions.approve_call': 'Approve a waiting action',
  'rules.actions.reject_call': 'Decline a waiting action',
  'rules.errors.approvalClosed':
    'Someone already approved or rejected this. Open it again to see how.',
  'rules.errors.notEditable': "This can't be edited: it runs as asked, or not at all.",
  'rules.errors.actionUnavailable':
    "The action this asks for isn't available any more, so it can't run. Reject it.",
  'rules.errors.noApprover':
    "This needs a person's approval, and no one can approve it here yet (Approvals are off), so it was refused.",
  'rules.errors.requesterGone':
    'Whoever asked for this is gone: their key was revoked or expired, their account was removed, or they lost their account role. It can’t run as them now. Decline it.',
} satisfies Record<string, string>;
