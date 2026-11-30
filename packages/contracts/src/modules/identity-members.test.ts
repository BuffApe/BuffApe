import { describe, expect, it } from 'vitest';
import {
  acceptInvite,
  changeInvite,
  INVITE_MAX_DAYS,
  InviteMemberInput,
  inviteMember,
  listAccountInvites,
  resendInvite,
} from './identity-members.ts';

describe('account invitation input', () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const base = { email: 'person@example.test', expiresAt: inDays(7) };
  const scope = { part: { type: 'note', id: 'one' }, rights: ['notes.delete_note'] };

  it('requires an account role or single rights on one part, and permits either or both', () => {
    expect(InviteMemberInput.safeParse(base).success).toBe(false);
    expect(InviteMemberInput.safeParse({ ...base, role: 'viewer' }).success).toBe(true);
    expect(InviteMemberInput.safeParse({ ...base, scope }).success).toBe(true);
    expect(InviteMemberInput.safeParse({ ...base, role: 'viewer', scope }).success).toBe(true);
    expect(InviteMemberInput.safeParse({ ...base, scope: { ...scope, rights: [] } }).success).toBe(
      false,
    );
    expect(InviteMemberInput.safeParse({ ...base, role: '' }).success).toBe(false);
  });

  it('works for at most 30 days, and never from the past', () => {
    const at = (expiresAt: string) => InviteMemberInput.safeParse({ ...base, expiresAt, scope });
    expect(INVITE_MAX_DAYS).toBe(30);
    expect(at(inDays(29.9)).success).toBe(true);
    expect(at(inDays(30.1)).success).toBe(false);
    expect(at(inDays(365)).success).toBe(false);
    expect(at(inDays(-1)).success).toBe(false);
  });

  it('requires the type and ID together when listing a part’s invitations', () => {
    expect(listAccountInvites.query.parse({})).toEqual({ limit: 25 });
    expect(listAccountInvites.query.safeParse({ partType: 'note' }).success).toBe(false);
    expect(listAccountInvites.query.safeParse({ partId: 'one' }).success).toBe(false);
    expect(listAccountInvites.query.safeParse({ partType: 'note', partId: 'one' }).success).toBe(
      true,
    );
  });

  it('accepts only the complete random token, with no replay response', () => {
    expect(acceptInvite.body.safeParse({ token: 'a'.repeat(64) }).success).toBe(true);
    expect(acceptInvite.body.safeParse({ token: 'a'.repeat(63) }).success).toBe(false);
    expect(acceptInvite.body.safeParse({ token: 'z'.repeat(64) }).success).toBe(false);
    expect(acceptInvite.noReplay).toBe(true);
  });

  it('takes an explicit link request on create and resend, both with replay disabled', () => {
    expect(inviteMember.body.parse({ ...base, scope, link: true }).link).toBe(true);
    expect(inviteMember.body.safeParse({ ...base, scope, link: false }).success).toBe(false);
    expect(resendInvite.body.parse(undefined)).toEqual({});
    expect(resendInvite.body.parse({ link: true })).toEqual({ link: true });
    expect(resendInvite.body.safeParse({ link: false }).success).toBe(false);
    expect(inviteMember.noReplay).toBe(true);
    expect(resendInvite.noReplay).toBe(true);
  });

  it('takes a role or scope patch, with null to clear either', () => {
    expect(changeInvite.body.parse({ role: 'viewer' })).toEqual({ role: 'viewer' });
    expect(changeInvite.body.parse({ role: null, scope })).toEqual({ role: null, scope });
    expect(changeInvite.body.parse({ scope: null })).toEqual({ scope: null });
    expect(changeInvite.body.safeParse({}).success).toBe(false);
    expect(changeInvite.body.safeParse({ scope: { ...scope, rights: [] } }).success).toBe(false);
  });
});
