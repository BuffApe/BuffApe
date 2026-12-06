import { route } from '@buffcore/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { auditEntry, callerAccountId, checkAccess, checkCall, isAudited, viaOf } from './access.ts';
import {
  ACTOR_KINDS_REGISTRY,
  type ActorKindDef,
  actsAsMachine,
  addedKindOf,
  checkActor,
} from './actor-kinds.ts';
import { type App, LOG_REDACT } from './app.ts';
import type { Actor, Ctx } from './module.ts';

const response = z.object({});
const memberRoute = route({ name: 'get_notes', method: 'GET', path: '/v1/notes', response });
const kioskRoute = route({
  name: 'get_kiosk',
  method: 'GET',
  path: '/v1/kiosk',
  response,
  actors: ['kiosk', 'guest'],
});
const staffRoute = route({
  name: 'get_staff',
  method: 'GET',
  path: '/v1/admin/staff',
  response,
  roles: ['support'],
  actors: ['guest'],
});
const publicRoute = route({
  name: 'get_legal',
  method: 'GET',
  path: '/v1/legal',
  response,
  access: 'public',
});

// Kinds a package adds (identity's `actorKinds`): one that acts for no account, one for one.
const kiosk: Actor = { kind: 'kiosk', id: 'k1', claims: { shelf: 3 } };
const guest: Actor = { kind: 'guest', id: 'g1', accountId: 'a1' };
/** The registry as a composed app holds it: the kiosk says nothing of rules, the guest is a person. */
const kinds = new Map<string, ActorKindDef>([
  ['kiosk', { description: 'A kiosk' }],
  ['guest', { description: 'A guest at the till', rulesAs: 'people', subject: 'guest' }],
]);
const registries = new Map([[ACTOR_KINDS_REGISTRY, kinds]]);
const app = { composition: { registries } } as unknown as App;
const code = (fn: () => void) => {
  try {
    fn();
    return 'ok';
  } catch (error) {
    return (error as { code?: string }).code;
  }
};

describe('kernel intake scope', () => {
  const intake = route({
    ...kioskRoute,
    actors: ['machine'],
    path: '/v1/ext/alpha/intake',
    intake: true,
  });
  it('reads the kernel scope without reading package claims, and compares the owning action module', async () => {
    const actor: Actor = {
      kind: 'machine',
      id: 'intake_fixture',
      intakeOf: 'alpha',
      claims: new Proxy(
        {},
        {
          get() {
            throw new Error('Private claims');
          },
        },
      ),
    };
    expect(code(() => checkAccess(intake, actor))).toBe('ok');
    expect(code(() => checkAccess(publicRoute, actor))).toBe('forbidden');
    expect(code(() => checkAccess(intake, kiosk))).toBe('forbidden');
    const ctx = { app, actor } as Ctx;
    await expect(checkCall(ctx, 'alpha.get_kiosk', intake, {}, [])).resolves.toBeUndefined();
    await expect(checkCall(ctx, 'counterfeit.get_kiosk', intake, {}, [])).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});

/** An added actor kind (the kernel contract §8): closed by default. */
describe('checkAccess for a kind a package adds', () => {
  it('reaches only routes that name it, and public ones', () => {
    for (const actor of [kiosk, guest]) {
      expect(code(() => checkAccess(memberRoute, actor))).toBe('forbidden');
      expect(code(() => checkAccess(kioskRoute, actor))).toBe('ok');
      expect(code(() => checkAccess(publicRoute, actor))).toBe('ok');
    }
    expect(code(() => checkAccess(kioskRoute, { ...guest, kind: 'visitor' }))).toBe('forbidden');
  });

  it("never passes an operator's check, even on a route that names it", () => {
    expect(code(() => checkAccess(staffRoute, guest))).toBe('forbidden');
    expect(code(() => checkAccess(staffRoute, { ...guest, roles: ['owner'] }))).toBe('forbidden');
  });

  it('leaves members as they were: a route naming added kinds is a signed-in route to them', () => {
    const member: Actor = { kind: 'member', id: 'm1', accountIds: ['a1'] };
    expect(code(() => checkAccess(memberRoute, member))).toBe('ok');
    expect(code(() => checkAccess(kioskRoute, member))).toBe('ok');
    expect(code(() => checkAccess(kioskRoute, null))).toBe('unauthenticated');
  });

  it("keeps a package's grant header out of logs", () => {
    expect(LOG_REDACT.paths).toContain('req.headers["x-ape-device"]');
  });

  it('acts as a machine unless its package says it is a person, an unregistered one too', () => {
    const visitor: Actor = { kind: 'visitor', id: 'v1' };
    expect(addedKindOf(app, kiosk)?.description).toBe('A kiosk');
    expect(addedKindOf(app, guest)?.rulesAs).toBe('people');
    for (const actor of [visitor, null, { kind: 'member', id: 'm1' }]) {
      expect(addedKindOf(app, actor)).toBeUndefined();
    }
    expect(actsAsMachine(app, kiosk)).toBe(true);
    expect(actsAsMachine(app, visitor)).toBe(true);
    expect(actsAsMachine(app, guest)).toBe(false);
    expect(actsAsMachine(app, { kind: 'member', id: 'm1' })).toBe(false);
    expect(actsAsMachine(app, null)).toBe(false);
    expect(actsAsMachine(app, { kind: 'agent', id: 'a1' })).toBe(true);
    expect(actsAsMachine(app, { kind: 'client', id: 'k1', via: 'api-key' })).toBe(true);
  });

  it("audits a machine's writes, never its reads, and a person's as a member's", () => {
    const write = route({
      method: 'POST',
      path: '/v1/kiosk',
      response,
      name: 'ring',
      actors: ['kiosk', 'guest'],
    });
    for (const actor of [kiosk, { kind: 'visitor', id: 'v1' }]) {
      expect(isAudited(write, { app, actor })).toBe(true);
      expect(isAudited(kioskRoute, { app, actor })).toBe(false);
    }
    expect(isAudited(write, { app, actor: guest })).toBe(false);
  });
});

/** Machine doors and agents (CONNECT.md): offered routes only, carrying only what may leave. */
describe('checkAccess for a machine door or an agent', () => {
  const offered = route({
    name: 'get_admin_a',
    method: 'GET',
    path: '/v1/admin/a',
    response,
    roles: ['support'],
    mcp: true,
  });
  const closed = route({
    name: 'get_admin_b',
    method: 'GET',
    path: '/v1/admin/b',
    response,
    roles: ['support'],
  });
  const contact = route({ ...offered, path: '/v1/admin/c', carries: ['contact', 'content'] });
  const key: Actor = { kind: 'client', id: 'k1', roles: ['support'], via: 'api-key' };
  const mcp: Actor = { kind: 'operator', id: 'o1', roles: ['support'], via: 'mcp' };
  const agent: Actor = { kind: 'agent', id: 'a1' };
  const details = (fn: () => void) => {
    try {
      fn();
      return 'ok';
    } catch (error) {
      return (error as { details?: unknown }).details;
    }
  };

  it('reaches only offered routes, public ones included, and every kind they carry must be let out', () => {
    for (const actor of [key, mcp, agent]) {
      expect(code(() => checkAccess(offered, actor))).toBe('ok');
      expect(details(() => checkAccess(closed, actor))).toEqual({ offered: false });
      expect(details(() => checkAccess(publicRoute, actor))).toEqual({ offered: false });
      expect(details(() => checkAccess(contact, actor))).toEqual({
        carries: ['contact', 'content'],
      });
      expect(details(() => checkAccess(contact, actor, ['contact']))).toEqual({
        carries: ['content'],
      });
      expect(code(() => checkAccess(contact, actor, ['content', 'contact']))).toBe('ok');
    }
    // A client is a machine whatever its door says.
    expect(code(() => checkAccess(closed, { ...key, via: undefined }))).toBe('forbidden');
  });

  it('holds a key to its roles, and lets a person reach every route their roles allow', () => {
    expect(details(() => checkAccess(offered, { ...key, roles: [] }))).toEqual({
      needs: ['support'],
    });
    expect(code(() => checkAccess(offered, { ...key, roles: ['owner'] }))).toBe('ok');
    const person: Actor = { kind: 'operator', id: 'o1', roles: ['support'] };
    for (const def of [offered, closed, contact]) {
      expect(code(() => checkAccess(def, person))).toBe('ok');
    }
    // An agent has no roles: its code names its tools, and each action's rule governs it.
    expect(code(() => checkAccess(route({ ...offered, roles: ['owner'] }), agent))).toBe('ok');
  });

  it('audits every write through a door or by an agent, naming the key, the door and the credential', () => {
    const write = route({ method: 'POST', path: '/v1/notes', response, name: 'add', mcp: true });
    expect(isAudited(write, { app, actor: null })).toBe(false);
    expect(isAudited(write, { app, actor: { kind: 'member', id: 'm1' } })).toBe(false);
    for (const actor of [key, mcp, agent]) expect(isAudited(write, { app, actor })).toBe(true);
    expect(isAudited(offered, { app, actor: key })).toBe(false);
    expect(viaOf({ ...mcp, credentialId: 'c1' })).toBe('mcp:c1');
    expect(viaOf(key)).toBe('api-key');
    expect(viaOf(agent)).toBeUndefined();
    expect(auditEntry('notes.add', { actor: { ...key, credentialId: 'k1' } }, {}, 'ok')).toEqual({
      action: 'notes.add',
      result: 'ok',
      via: 'api-key:k1',
    });
  });

  it('audits a call a person approved, whoever asked, naming who approved', () => {
    const write = route({ method: 'POST', path: '/v1/notes', response, name: 'add' });
    const member: Actor = { kind: 'member', id: 'm1' };
    const approval = { itemId: 'i1', action: 'notes.add', approvedBy: 'o1' };
    expect(isAudited(write, { app, actor: member })).toBe(false);
    expect(isAudited(write, { app, actor: member, approval })).toBe(true);
    const entry = auditEntry('notes.add', { actor: member, approval }, {}, 'ok', { more: 1 });
    expect(entry).toEqual({
      action: 'notes.add',
      result: 'ok',
      detail: { approval: 'i1', approvedBy: 'o1', more: 1 },
    });
  });

  it('keeps a non-UUID record parameter out of the flow audit hook', () => {
    const actor: Actor = { kind: 'member', id: 'm1' };
    const flow = { flowId: 'f1', runId: 'r1', activationId: 'a1', name: 'Example' };
    expect(auditEntry('notes.read', { actor, flow }, { id: 'person@example.test' }, 'ok')).toEqual({
      action: 'notes.read',
      result: 'ok',
      via: 'flow:f1',
    });
  });

  it('keeps no reference for a flow route with two path parameters, whatever the schema order', () => {
    const actor: Actor = { kind: 'member', id: 'm1' };
    const flow = { flowId: 'f1', runId: 'r1', activationId: 'a1', name: 'Example' };
    const id = '4c5b1f0e-7f0e-4c2a-9d57-2b0f6a8f3c11';
    expect(auditEntry('notes.read', { actor, flow }, { id, token: 'secret-token' }, 'ok')).toEqual({
      action: 'notes.read',
      result: 'ok',
      via: 'flow:f1',
    });
    expect(auditEntry('notes.read', { actor, flow }, { id }, 'ok')).toMatchObject({
      objectType: 'id',
      objectId: id,
    });
  });
});

describe('routine machine audit marks', () => {
  const report = route({
    name: 'report',
    method: 'POST',
    path: '/v1/reports',
    response,
    audit: 'none-for-machines',
    roles: ['support'],
  });

  it.each<Actor>([
    kiosk,
    { kind: 'client', id: 'key', via: 'api-key' },
    { kind: 'operator', id: 'operator', via: 'mcp' },
    { kind: 'agent', id: 'agent' },
    { kind: 'machine', id: 'intake', intakeOf: 'reports' },
    { kind: 'machine', id: 'part-key' },
  ])('skips only successful calls acting as a machine: $id', (actor) => {
    const ctx = { app, actor };
    expect(isAudited(report, ctx)).toBe(false);
    expect(isAudited(report, ctx, 'denied')).toBe(true);
    expect(isAudited(report, ctx, 'error')).toBe(true);
    expect(isAudited({ ...report, audit: undefined }, ctx)).toBe(true);
  });

  it('keeps the existing audit decision for people', () => {
    for (const actor of [guest, { kind: 'operator', id: 'o1' }]) {
      expect(isAudited(report, { app, actor })).toBe(true);
      expect(isAudited({ ...report, roles: undefined }, { app, actor })).toBe(false);
    }
  });
});

describe('callerAccountId', () => {
  const member: Actor = { kind: 'member', id: 'm1', accountIds: ['a1', 'a2'] };

  it("is a member's first account, and the one an added kind acts for", () => {
    expect(callerAccountId({ actor: member })).toBe('a1');
    expect(callerAccountId({ actor: guest })).toBe('a1');
    expect(callerAccountId({ actor: { ...guest, accountId: 'a9' } })).toBe('a9');
  });

  it('is nothing for an added kind that acts for no account, an operator or nobody', () => {
    expect(callerAccountId({ actor: kiosk })).toBeUndefined();
    // An added kind's memberships would count for nothing (`checkActor` refuses them first).
    expect(callerAccountId({ actor: { ...kiosk, accountIds: ['a1'] } })).toBeUndefined();
    expect(callerAccountId({ actor: { kind: 'operator', id: 'o1', roles: ['owner'] } })).toBe(
      undefined,
    );
    expect(callerAccountId({ actor: { kind: 'member', id: 'm2', accountIds: [] } })).toBe(
      undefined,
    );
    expect(callerAccountId({ actor: null })).toBeUndefined();
  });

  it('is never an account where the member holds single rights only', () => {
    const invited: Actor = { kind: 'member', id: 'm3', rightsOnlyAccountIds: ['a2'] };
    expect(callerAccountId({ actor: invited })).toBeUndefined();
    expect(callerAccountId({ actor: { ...invited, accountIds: ['a1'] } })).toBe('a1');
  });

  it('refuses an added kind that carries rights-only memberships', () => {
    expect(() => checkActor({ ...kiosk, rightsOnlyAccountIds: ['a1'] })).toThrow(/carries/);
    expect(checkActor(member)).toBe(member);
  });
});

describe('actorsOnly: a route only its listed kinds may call', () => {
  const only = route({ ...kioskRoute, name: 'get_kiosk_only', actorsOnly: true });
  const people: Record<string, Actor> = {
    operator: { kind: 'operator', id: 'o1', roles: ['support'] },
    owner: { kind: 'operator', id: 'o2', roles: ['owner'] },
    member: { kind: 'member', id: 'm1', accountIds: ['a1'] },
    apiKey: { kind: 'client', id: 'c1', roles: ['owner'], via: 'api-key', credentialId: 'c1' },
    agent: { kind: 'agent', id: 'support.draft_reply' },
    preview: { kind: 'member', id: 'm2', accountIds: ['a1'], preview: {} },
  };

  it.each(Object.entries(people))('refuses %s', (_name, actor) => {
    expect(code(() => checkAccess(only, actor))).toBe('forbidden');
  });

  it('lets a listed added kind in, and refuses one it does not list', () => {
    expect(code(() => checkAccess(only, kiosk))).toBe('ok');
    expect(code(() => checkAccess(only, guest))).toBe('ok');
    expect(code(() => checkAccess(only, { kind: 'machine', id: 'k' }))).toBe('forbidden');
    expect(code(() => checkAccess(only, null))).toBe('unauthenticated');
  });

  it('leaves a route without the flag as it was', () => {
    expect(code(() => checkAccess(kioskRoute, people.member as Actor))).toBe('ok');
    expect(code(() => checkAccess(kioskRoute, people.owner as Actor))).toBe('ok');
    expect(code(() => checkAccess(kioskRoute, kiosk))).toBe('ok');
  });
});
