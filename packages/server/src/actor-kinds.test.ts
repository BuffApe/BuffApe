// Added actor kinds (the kernel contract §8): a package adds a closed kind through identity's
// `actorKinds` registry; the kernel refuses one that carries a member's or an operator's fields.
// A route admits one by naming it in `actors` (`access.test.ts`).
import { describe, expect, it } from 'vitest';
import { checkActor, isAddedKind } from './actor-kinds.ts';
import type { Actor } from './module.ts';

describe('an added actor kind', () => {
  it('is any kind but the kernel five', () => {
    expect(isAddedKind({ kind: 'kiosk', id: 'k1' })).toBe(true);
    for (const kind of ['member', 'operator', 'client', 'agent', 'system']) {
      expect(isAddedKind({ kind, id: 'x' })).toBe(false);
    }
    expect(isAddedKind(null)).toBe(false);
  });

  it('passes when it carries only its own fields', () => {
    const guest: Actor = { kind: 'guest', id: 'g1', accountId: 'a1', claims: { seat: 2 } };
    expect(checkActor(guest)).toBe(guest);
    expect(checkActor(null)).toBeNull();
    const member: Actor = { kind: 'member', id: 'm1', accountIds: ['a1'] };
    expect(checkActor(member)).toBe(member);
  });

  it("is refused when it carries a member's or an operator's fields", () => {
    for (const more of [
      { accountIds: ['a1'] },
      { roles: ['owner'] },
      { needsTwoFactor: false },
      { via: 'mcp' as const },
      { credentialId: 'c1' },
    ]) {
      expect(() => checkActor({ kind: 'guest', id: 'g1', ...more })).toThrow(
        "carries a member's or an operator's fields",
      );
    }
  });
});
