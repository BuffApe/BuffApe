/** Identity strings: the English source. */
export default {
  'identity.actions.reset_operator_sign_in': 'Reset an operator’s sign-in',
  'identity.actions.add_operator': 'Add an operator',
  'identity.actions.update_operator': 'Change an operator’s access',
  'identity.actions.create_invite_code': 'Create a sign-up invitation code',
  'identity.errors.partOfferInvalid':
    'This offer has expired, was revoked, or has already been accepted.',
  'identity.errors.partOfferOpen':
    'This part already has an open offer. Revoke it before making another.',
  'identity.errors.partNotMovable': 'This part cannot be moved to another account.',
  'identity.errors.outsideNotConnected': 'Connect this account first, or connect it again.',
  'identity.errors.outsideEmailUnverified':
    'This account has no confirmed email address. Confirm one with the provider, then try again.',
  'identity.errors.lastSignIn':
    'This is the only way to sign in to this person. Add another before removing it.',
  'identity.errors.partSameAccount': 'Choose a different account for this part.',
  'identity.actions.offer_part': 'Offer to move a part',
  'identity.actions.revoke_part_offer': 'Revoke a part offer',
  'identity.actions.accept_part': 'Accept a part',
  'identity.actions.list_part_offers': 'See pending part offers',
  'identity.effects.offerPart':
    'Email an offer to move one part to an account the recipient owns. Nothing moves until they accept.',
  'identity.undo.offerPart': 'Revoke the offer before it is accepted.',
  'identity.effects.revokePartOffer': 'The pending offer stops working.',
  'identity.effects.acceptPart':
    'Move the part and all its rows to your chosen account. All single rights on it in the old account end.',
  'identity.undo.acceptPart':
    'The new account’s Owner can offer to move it back. Earlier rights must be given again.',
  'identity.mail.partOfferSubject': 'An offer to move a part in {product}',
  'identity.mail.partOfferIntro':
    'A person offered to move a part to you. Sign in with this email and choose an account you own to accept it.',
  'identity.mail.partOfferLink': 'Open the offer: {link}',
  'identity.mail.partOfferToken': 'Your one-time acceptance token: {token}',
  'identity.mail.partOfferExpires':
    'Accept before {at} (UTC). If you do not want this part, ignore this email.',
  'identity.errors.inviteInvalid':
    'This invitation has expired, was revoked, or has already been accepted.',
  'identity.errors.inviteLinkMember': 'Sign in as a member to request an invitation link.',
  'identity.errors.inviteLinkUnavailable': 'An invitation link is unavailable for this app.',
  'identity.errors.alreadyMember':
    'This person already belongs to the account. Change their rights instead.',
  'identity.errors.ownAccount':
    'This is the account they signed up with, so nobody else can remove them from it or change their role.',
  'identity.actions.invite_member': 'Invite a person',
  'identity.actions.resend_invite': 'Resend an invitation',
  'identity.actions.change_invite': 'Change an invitation',
  'identity.actions.revoke_invite': 'Revoke an invitation',
  'identity.actions.accept_invite': 'Accept an invitation',
  'identity.actions.leave_account': 'Leave an account',
  'identity.actions.leave_part': 'Leave a part',
  'identity.actions.remove_member': 'Remove a member',
  'identity.actions.remove_part_rights': 'Remove rights on a part',
  'identity.actions.list_account_invites': 'See pending invitations',
  'identity.errors.botCheckFailed': "We couldn't check that you're a person. Try again.",
  'identity.errors.passwordLeaked':
    'That password has shown up in leaks from other sites. Choose another.',
  'identity.errors.passwordOff': 'Sign up with your email. We send you a code; no password needed.',
  'identity.errors.passwordNeeded': 'Choose a password to sign up.',
  'identity.warnings.passkeyHost':
    "Members' passkeys are offered, but the app's host ({app}) is not the console's host ({console}) or under it: members' passkeys won't work there. Put the app on the console's host or a subdomain of it.",
  'identity.errors.signInCodeInvalid': "That sign-in didn't finish in time. Try again.",
  'identity.errors.lastOwner': 'Keep at least one active Owner. Make someone else an Owner first.',
  'identity.errors.signInAgain': 'For your safety, sign in again to do this.',
  'identity.errors.emailConfirmed': 'This address is already confirmed.',
  // Operators' passkeys (W17).
  'identity.errors.lastPasskey':
    'Passkeys are required here, so your last one stays. Add another before removing this one.',
  'identity.errors.ownSignIn': 'You can’t reset your own sign-in. Another Owner can.',
  // People's safe action on a member (v0.6): its title and what its AI draft says.
  'identity.actions.resend_email_check': 'Resend the email check',
  'identity.effects.resendEmailCheck':
    'A member of account {account} gets a new 6-digit code by email to confirm their address.',
  'identity.effects.resendEarlier': 'An earlier code stops working.',
  'identity.undo.resendEmailCheck': 'Nothing to undo: a code nobody uses simply expires.',
  // Rights in an account (W9): refusals, the actions' titles and what their AI drafts say.
  'identity.errors.ownerRoleFixed': 'Owner holds every right, so it can’t be changed.',
  'identity.errors.roleInUse': 'Someone still holds this role. Give them another one first.',
  'identity.errors.accountOwnerNeeded':
    'An account keeps at least one Owner. Make someone else an Owner first.',
  'identity.actions.list_rights': 'See who can do what',
  'identity.actions.save_role': 'Change a role',
  'identity.actions.remove_role': 'Remove a role',
  'identity.actions.set_rights': 'Change a person’s rights',
  'identity.effects.saveRole':
    'Role {role} in account {account} gives {count, plural, =0 {no actions} one {# action} other {# actions}}.',
  'identity.undo.saveRole': 'Change the role back, or reset it.',
  'identity.effects.removeRole':
    'Role {role} in account {account} goes back to the product’s, or goes if it is the account’s own.',
  'identity.undo.removeRole': 'Change the role again.',
  'identity.effects.setRights':
    'A member of account {account} holds the role {role}, with {count, plural, =0 {no other rights} one {# more right} other {# more rights}}.',
  'identity.undo.setRights': 'Give them their earlier role and rights again.',
} satisfies Record<string, string>;
