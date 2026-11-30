import { ok, type RouteDef, route } from '@buffcore/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RIGHTS_CHECK, type RightsCheck } from './access.ts';
import { RULE_STEP, type RuleStep, type Waiting } from './actions.ts';
import { resolveComposition } from './composition.ts';
import { runAction } from './doors.ts';
import { AppError } from './errors.ts';
import { offered, type Used, useAction } from './extension-uses.ts';
import {
  type Actor,
  type AuditEntry,
  type Ctx,
  defineExtension,
  defineModule,
  type ExtensionManifest,
  handle,
} from './module.ts';
import { createTestApp, type TestApp } from './testing.ts';

const description = 'Do a test thing with the supplied value and return its checked value.';
const doThing = route({
  method: 'POST',
  path: '/v1/ext/a/things/:thingId',
  name: 'do_thing',
  description,
  mcp: true,
  params: z.object({ thingId: z.string() }),
  body: z.object({ value: z.string() }),
  response: z.object({ value: z.string() }),
  roles: ['support'],
  part: { type: 'thing', param: 'thingId' },
  action: { risk: 'low' },
});
const read = route({
  method: 'GET',
  path: '/v1/ext/a/read',
  name: 'read',
  description: 'Read the test thing without input and return whether it is available.',
  mcp: true,
  response: ok,
});
const secret = route({
  ...read,
  path: '/v1/ext/a/secret',
  name: 'secret',
  carries: ['content'],
});
const call = route({
  method: 'POST',
  path: '/v1/ext/b/call',
  name: 'call',
  body: z.object({
    key: z.string(),
    input: z.object({ params: z.unknown(), body: z.unknown() }).optional(),
  }),
  response: z.unknown(),
});
const person: Actor = { kind: 'operator', id: 'operator-1', roles: ['support'] };
const input = { params: { thingId: 'thing-1' }, body: { value: 'checked' } };
const waiting: Waiting = { waiting: { itemId: 'approval-1', displayId: 'D-1' } };
const ran: { actor: Actor | null; extension?: string; value?: string }[] = [];
const audits: { actor: Actor | null; entry: AuditEntry }[] = [];
const rights: { actor: Actor | null; key: string; part: object }[] = [];
const asked: { actor: Actor | null; key: string }[] = [];
let hasRight = true;
let answer: Waiting | null | 'refuse' = null;

const a = (more: Partial<ExtensionManifest> = {}) =>
  defineExtension({
    key: 'a',
    description: 'The extension offering an action and reads.',
    reads: ['content'],
    offers: ['a.do_thing', 'a.read', 'a.secret'],
    routes: [
      handle(
        doThing,
        async ({ body }, ctx) => {
          ran.push({ actor: ctx.actor, extension: ctx.extension, value: body.value });
          return { value: body.value };
        },
        {
          check({ body }, ctx) {
            if (body.value === 'unlisted') {
              expect(ctx.extension).toBe('a');
              throw new AppError('not_found');
            }
          },
        },
      ),
      handle(read, async () => ({ ok: true })),
      handle(secret, async (_req, ctx) => {
        ran.push({ actor: ctx.actor, extension: ctx.extension });
        return { ok: true };
      }),
    ],
    ...more,
  });
const b = (more: Partial<ExtensionManifest> = {}) =>
  defineExtension({
    key: 'b',
    description: 'The extension using the first extension by key.',
    uses: ['a.do_thing', 'a.read', 'a.secret', 'a.unlisted', 'rules.absent'],
    routes: [handle(call, ({ body }, ctx) => useAction(ctx, body.key, body.input))],
    ...more,
  });
const product = {
  extensions: {
    a: { package: '@test/a', reads: ['content'], hosts: [] },
    // A wider grant alone doesn't give b a kind it didn't declare.
    b: { package: '@test/b', reads: ['content'], hosts: [] },
  },
};
const step: RuleStep = async (ctx, action) => {
  asked.push({ actor: ctx.actor, key: action.action });
  if (answer === 'refuse') throw new AppError('rule_refused');
  return answer;
};
const held: RightsCheck = async (ctx, key, part) => {
  rights.push({ actor: ctx.actor, key, part });
  return hasRight;
};
const rules = defineModule({
  key: 'rules',
  description: 'The same rule hook every door calls.',
  contributes: [{ to: RULE_STEP, answer: step }],
  hooks: {
    'server.audit': async (ctx, entry) => void audits.push({ actor: ctx.actor, entry }),
  },
});
const identity = defineModule({
  key: 'identity',
  description: 'The same rights hook every door calls.',
  contributes: [{ to: RIGHTS_CHECK, answer: held }],
});
const start = (first = a(), second = b()) =>
  resolveComposition({ modules: [first, second], product });

describe('offers and uses at start', () => {
  it('carries the declarations without making uses an install dependency', () => {
    const first = a();
    const second = b({ uses: ['absent.action'] });
    expect(first.extension?.offers).toEqual(['a.do_thing', 'a.read', 'a.secret']);
    expect(second.extension?.uses).toEqual(['absent.action']);
    expect(first).not.toHaveProperty('offers');
    expect(second).not.toHaveProperty('uses');
    expect(() => start(first, second)).not.toThrow();
    expect(() => resolveComposition({ modules: [second], product })).not.toThrow();
  });

  it.each(['a.absent', 'b.call', 'ax.read'])(
    'refuses an offer %s that is not one of its own routes',
    (key) => {
      expect(() => start(a({ offers: [key] }))).toThrow(
        `Extension "a" (@test/a): Offer "${key}" must name one of its own routes`,
      );
    },
  );

  it('refuses an offered write without an action mark', () => {
    const write = route({ ...doThing, action: undefined, mcp: undefined });
    expect(() =>
      start(a({ offers: ['a.do_thing'], routes: [handle(write, async () => ({ value: '' }))] })),
    ).toThrow(
      'Offer "a.do_thing" (POST /v1/ext/a/things/:thingId) must declare an action for a write',
    );
  });

  it.each([
    [undefined, '/v1/ext/a/read', 'must declare an AI description'],
    ['   ', '/v1/ext/a/read', 'must declare an AI description'],
    [' Read. ', '/v1/ext/a/read', 'in at least 40 characters'],
    [
      'GET /v1/ext/a/long-enough-to-fit-the-description',
      '/v1/ext/a/long-enough-to-fit-the-description',
      'beyond its method and path',
    ],
  ] as const)('names the rule for an invalid offer description (%s)', (text, path, problem) => {
    const undescribed = route({ ...read, path, description: text });
    const invalid = () =>
      start(a({ offers: ['a.read'], routes: [handle(undescribed, async () => ({ ok: true }))] }));
    expect(invalid).toThrow(`Offer "a.read" (GET ${path})`);
    expect(invalid).toThrow(problem);
  });

  it.each(['send', 'send_thing'])('requires carries for an offered %s write', (name) => {
    const send = route({ ...doThing, name });
    const offers = [`a.${name}`];
    const bound = (carries?: RouteDef['carries']) =>
      a({ offers, routes: [handle(route({ ...send, carries }), async () => ({ value: '' }))] });
    expect(() => start(bound())).toThrow(
      `Offer "a.${name}" (POST /v1/ext/a/things/:thingId) must declare carries for a send route`,
    );
    expect(() => start(bound([]))).not.toThrow();
    expect(() => start(bound(['content']))).not.toThrow();
  });

  it('reports all failed offer rules once per extension', () => {
    const first = a({
      offers: ['a.send', 'a.read', 'a.send'],
      routes: [
        handle(route({ ...doThing, name: 'send', description: '' }), async () => ({ value: '' })),
        handle(route({ ...read, description: 'Read.' }), async () => ({ ok: true })),
      ],
    });
    const secondRoute = route({ ...read, path: '/v1/ext/b/read', description: '' });
    const second = b({
      offers: ['b.read'],
      routes: [handle(secondRoute, async () => ({ ok: true }))],
    });
    expect(() => start(first, second)).toThrow(
      new Error(
        [
          'Extension "a" (@test/a): Offer "a.send" (POST /v1/ext/a/things/:thingId) must declare carries for a send route (use [] when none) and must declare an AI description. Offer "a.read" (GET /v1/ext/a/read) must describe what the route does in at least 40 characters beyond its method and path.',
          'Extension "b" (@test/b): Offer "b.read" (GET /v1/ext/b/read) must declare an AI description.',
        ].join('\n'),
      ),
    );
  });

  it('uses the Spanish offer diagnostic at startup', () => {
    vi.stubEnv('LC_ALL', 'es-ES');
    try {
      const undescribed = route({ ...read, description: 'Leer.' });
      expect(() =>
        start(a({ offers: ['a.read'], routes: [handle(undescribed, async () => ({ ok: true }))] })),
      ).toThrow(
        'Extensión "a" (@test/a): La oferta "a.read" (GET /v1/ext/a/read) debe explicar qué hace la ruta en al menos 40 caracteres',
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('also requires an AI description on an offered action', () => {
    const undescribed = route({ ...doThing, description: undefined });
    expect(() =>
      start(
        a({ offers: ['a.do_thing'], routes: [handle(undescribed, async () => ({ value: '' }))] }),
      ),
    ).toThrow('Offer "a.do_thing" (POST /v1/ext/a/things/:thingId) must declare an AI description');
  });

  it('refuses uses in its own prefix, while allowing a different key that starts the same', () => {
    expect(() => start(a(), b({ uses: ['b.call'] }))).toThrow(
      'Extension "b" (@test/b): "b.call" in uses must name a route from another package',
    );
    expect(() => start(a(), b({ uses: ['box.read'] }))).not.toThrow();
  });
});

describe('useAction through the caller rights, rules and audit', () => {
  let t: TestApp;
  let off: TestApp;
  let unoffered: TestApp;
  let granted: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [a(), b(), rules, identity], product });
    off = await createTestApp({ modules: [b(), rules], product });
    unoffered = await createTestApp({ modules: [a({ offers: [] }), b(), rules], product });
    granted = await createTestApp({ modules: [a(), b({ reads: ['content'] }), rules], product });
  });
  afterAll(async () => {
    for (const app of [t, off, unoffered, granted]) await app?.close();
  });
  beforeEach(() => {
    ran.length = 0;
    audits.length = 0;
    rights.length = 0;
    asked.length = 0;
    hasRight = true;
    answer = null;
  });

  const invoke = (key = 'a.do_thing', app = t, actor = person) =>
    runAction(app.app.ctx({ actor }), 'b.call', { body: { key, input } });

  it('runs as the person, validates input, checks their right and audits the target', async () => {
    const result: Used = (await invoke()) as Used;
    expect(result).toEqual({ done: { value: 'checked' } });
    expect(ran).toEqual([{ actor: person, extension: 'a', value: 'checked' }]);
    expect(rights).toEqual([
      { actor: person, key: 'a.do_thing', part: { type: 'thing', id: 'thing-1' } },
    ]);
    expect(asked).toEqual([{ actor: person, key: 'a.do_thing' }]);
    expect(audits).toEqual([
      {
        actor: person,
        entry: { action: 'a.do_thing', objectType: 'thing', objectId: 'thing-1', result: 'ok' },
      },
    ]);
    await expect(
      runAction(t.app.ctx({ actor: person }), 'b.call', {
        body: { key: 'a.do_thing', input: { params: input.params, body: { value: 7 } } },
      }),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    expect(ran).toHaveLength(1);
  });

  it('gives a machine door no route its own door would not reach', async () => {
    // An MCP client acting as its operator: `a.secret` is offered to b but not to machines (no `mcp`).
    const door = { ...person, via: 'mcp' as const, credentialId: 'client-1' };
    await expect(
      useAction({ ...t.app.ctx({ actor: door }), extension: 'b' }, 'a.secret', {}),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(ran).toEqual([]);
  });

  it('checks an offered account read when a member uses it through their API key', async () => {
    const actor: Actor = {
      kind: 'member',
      id: 'member-1',
      accountIds: ['grant-1'],
      via: 'api-key',
      credentialId: 'key-1',
    };
    const ctx = { ...t.app.ctx({ actor }), extension: 'b' };
    hasRight = false;
    await expect(useAction(ctx, 'a.read')).rejects.toMatchObject({
      code: 'forbidden',
      details: { right: 'a.read' },
    });
    expect(rights).toEqual([{ actor, key: 'a.read', part: { type: 'account', id: 'grant-1' } }]);
    hasRight = true;
    await expect(useAction(ctx, 'a.read')).resolves.toEqual({ done: { ok: true } });
  });

  it("checks input in the offering extension's context before holding an action", async () => {
    answer = waiting;
    await expect(
      useAction({ ...t.app.ctx({ actor: person }), extension: 'b' }, 'a.do_thing', {
        params: input.params,
        body: { value: 'unlisted' },
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(rights).toHaveLength(1);
    expect(asked).toEqual([]);
    expect(ran).toEqual([]);
  });

  it('checks edited input again when an approved action resumes', async () => {
    answer = waiting;
    expect(await invoke()).toEqual(waiting);
    const ctx = t.app.ctx({ actor: person });
    ctx.approval = { action: 'a.do_thing', itemId: waiting.waiting.itemId, approvedBy: 'owner-1' };

    await expect(
      runAction(ctx, 'a.do_thing', { params: input.params, body: { value: 'unlisted' } }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(asked).toHaveLength(1);
    expect(ran).toEqual([]);
  });

  it('gives a job with no actor no more than runAction does: it is refused', async () => {
    await expect(
      useAction({ ...t.app.ctx({ actor: null }), extension: 'b' }, 'a.do_thing', input),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(ran).toEqual([]);
  });

  it('refuses the person missing the target right before its rule or handler', async () => {
    hasRight = false;
    await expect(invoke()).rejects.toMatchObject({
      code: 'forbidden',
      details: { right: 'a.do_thing' },
    });
    expect(ran).toEqual([]);
    expect(asked).toEqual([]);
    expect(audits[0]).toMatchObject({
      actor: person,
      entry: { action: 'a.do_thing', result: 'denied' },
    });
  });

  it('also keeps the target role check', async () => {
    await expect(invoke('a.do_thing', t, { ...person, roles: [] })).rejects.toMatchObject({
      code: 'forbidden',
      details: { needs: ['support'] },
    });
    expect(ran).toEqual([]);
    expect(rights).toEqual([]);
  });

  it('returns waiting directly when the action rule holds it for a person', async () => {
    answer = waiting;
    expect(await invoke()).toEqual(waiting);
    expect(ran).toEqual([]);
    expect(asked).toEqual([{ actor: person, key: 'a.do_thing' }]);
    expect(audits[0]).toMatchObject({
      actor: person,
      entry: { detail: { waiting: 'approval-1' } },
    });
  });

  it('keeps the action rule refusal', async () => {
    answer = 'refuse';
    await expect(invoke()).rejects.toMatchObject({ code: 'rule_refused' });
    expect(ran).toEqual([]);
  });

  it('finds only an active offer, and returns not_installed with the offering package off', async () => {
    expect(offered(t.app, 'a.do_thing')).toBe(true);
    expect(offered(off.app, 'a.do_thing')).toBe(false);
    expect(await invoke('a.do_thing', off)).toEqual({ missing: 'not_installed' });
    expect(ran).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('returns not_offered for a present package without that offer or route', async () => {
    expect(offered(unoffered.app, 'a.do_thing')).toBe(false);
    expect(offered(t.app, 'a.unlisted')).toBe(false);
    expect(await invoke('a.do_thing', unoffered)).toEqual({ missing: 'not_offered' });
    expect(await invoke('a.unlisted')).toEqual({ missing: 'not_offered' });
    expect(await invoke('rules.absent')).toEqual({ missing: 'not_offered' });
    expect(ran).toEqual([]);
  });

  it('throws for an undeclared use, even when the target is missing', async () => {
    await expect(invoke('a.undeclared')).rejects.toThrow('declare "a.undeclared" in uses');
    await expect(invoke('absent.action')).rejects.toThrow('declare "absent.action" in uses');
    await expect(useAction(t.app.ctx({ actor: person }), 'a.do_thing', input)).rejects.toThrow(
      'calling extension',
    );
    const ctx: Ctx = { ...t.app.ctx({ actor: person }), extension: 'absent' };
    await expect(useAction(ctx, 'a.do_thing', input)).rejects.toThrow('calling extension');
  });

  it('refuses a carried kind outside the caller grant before it calls the handler', async () => {
    expect(offered(t.app, 'a.secret')).toBe(true);
    await expect(invoke('a.secret')).rejects.toMatchObject({
      code: 'forbidden',
      details: { carries: ['content'] },
    });
    expect(ran).toEqual([]);
  });

  it('lets a caller granted the carried kind read, without running an action rule', async () => {
    expect(await invoke('a.secret', granted)).toEqual({ done: { ok: true } });
    expect(ran).toEqual([{ actor: person, extension: 'a' }]);
    expect(asked).toEqual([]);
  });

  it('wraps an offered read result as done', async () => {
    expect(await invoke('a.read')).toEqual({ done: { ok: true } });
    expect(asked).toEqual([]);
  });
});
