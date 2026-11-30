import { describe, expect, it } from 'vitest';
import { callerAccountId } from './access.ts';
import { replayCaller, selectAccount } from './acting-account.ts';
import { checkActor } from './actor-kinds.ts';
import type { Actor } from './module.ts';

const [primary, other, guest] = [
  '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d',
  '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4e',
  '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4f',
] as const;
const member: Actor = Object.freeze({
  kind: 'member',
  id: 'member',
  accountIds: [primary, other],
  rightsOnlyAccountIds: [guest],
});

it('replays a path-account write under the same key when the default account changes', () => {
  const reordered = { ...member, accountIds: [other, primary] };
  const path = { accountId: primary };
  expect(replayCaller(member, 'ip', path)).toBe(member.id);
  expect(replayCaller(reordered, 'ip', path)).toBe(member.id);
  expect(replayCaller(member, 'ip', {})).not.toBe(replayCaller(reordered, 'ip', {}));
});

describe('selectAccount', () => {
  it('uses the canonical account ID on a new actor for this request', () => {
    const actor = selectAccount(member, other.toUpperCase());
    expect(callerAccountId({ actor })).toBe(other);
    expect(actor).not.toBe(member);
    expect(selectAccount(member, undefined)).toBe(member);
    expect(callerAccountId({ actor: member })).toBe(primary);
  });

  it('refuses invalid and out-of-scope choices by the same code', () => {
    for (const value of [guest, 'invalid', [primary, other], `${primary}, ${other}`]) {
      expect(() => selectAccount(member, value)).toThrow(
        expect.objectContaining({ code: 'forbidden' }),
      );
    }
    expect(() => selectAccount({ ...member, accountIds: ['invalid'] }, 'invalid')).toThrow(
      expect.objectContaining({ code: 'forbidden' }),
    );
  });

  it('refuses account selection without a member session', () => {
    const operator: Actor = { kind: 'operator', id: 'operator', accountIds: [primary] };
    for (const actor of [null, operator, { ...member, preview: {} }]) {
      expect(() => selectAccount(actor, primary)).toThrow(
        expect.objectContaining({ code: 'forbidden' }),
      );
    }
  });

  it('keeps the actors for added kinds and machine credentials intact', () => {
    const added: Actor = { kind: 'kiosk', id: 'kiosk', accountId: primary };
    const key: Actor = { kind: 'member', id: 'member', accountIds: [primary], via: 'api-key' };
    const agent: Actor = { kind: 'agent', id: 'agent' };
    for (const actor of [added, key, agent]) expect(selectAccount(actor, other)).toBe(actor);
    expect(() => checkActor({ ...added, actingAccountId: other })).toThrow(/carries/);
  });
});
