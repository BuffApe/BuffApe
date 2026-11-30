// The doors (CONNECT.md): the console, a key, an MCP client and an agent call one function, through
// one pipeline, with a stand-in rule step for the `rules` package.
import { ok, route, zId } from '@buffcore/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type ActionCall, RULE_STEP, type RuleStep, type Waiting } from './actions.ts';
import { ACTOR_KINDS_REGISTRY, type ActorKindDef } from './actor-kinds.ts';
import { findRoute, reachableRoutes, runAction } from './doors.ts';
import { AppError } from './errors.ts';
import { type Actor, type AuditEntry, type Ctx, defineModule, handle } from './module.ts';
import { actAs, createTestApp, type TestApp } from './testing.ts';

const listBooks = route({
  method: 'GET',
  path: '/v1/admin/books',
  response: z.object({ titles: z.array(z.string()) }),
  roles: ['support'],
  name: 'list_books',
  mcp: true,
});
const lendBook = route({
  method: 'POST',
  path: '/v1/admin/books/:bookId/lend',
  params: z.object({ bookId: zId }),
  body: z.object({ to: z.string().min(2) }),
  response: ok,
  roles: ['support'],
  name: 'lend_book',
  action: { risk: 'low' },
  mcp: true,
});
/** An action not offered to machines. */
const burnBook = route({
  method: 'POST',
  path: '/v1/admin/books/:bookId/burn',
  params: z.object({ bookId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'burn_book',
  action: { risk: 'high', alwaysHuman: true },
});
/** A read not offered to machines. */
const readNotes = route({
  method: 'GET',
  path: '/v1/admin/notes',
  response: ok,
  roles: ['support'],
  name: 'read_notes',
});
/** An offered read that carries contact details. */
const listReaders = route({
  method: 'GET',
  path: '/v1/admin/readers',
  response: ok,
  roles: ['support'],
  name: 'list_readers',
  mcp: true,
  carries: ['contact'],
});
/** Served by no module. */
const elsewhere = route({ method: 'GET', path: '/v1/elsewhere', response: ok, name: 'elsewhere' });
/** An action two kinds a package adds may call: a kiosk (read as a machine) and a guest (a person). */
const ringBell = route({
  method: 'POST',
  path: '/v1/bell',
  response: ok,
  actors: ['kiosk', 'guest'],
  name: 'ring_bell',
  action: { risk: 'low' },
});

const ran: string[] = [];
const audits: (AuditEntry & { kind?: string; via?: string })[] = [];
const asked: { call: ActionCall; kind: string | undefined }[] = [];
/** What the stand-in rule step answers: run (null), wait, or refuse. */
let answer: Waiting | null | 'refuse' = null;

const shelf = defineModule({
  key: 'shelf',
  description: 'Books, for testing the doors.',
  routes: [
    handle(listBooks, async () => ({ titles: ['Momo'] })),
    handle(lendBook, async ({ body }, ctx) => {
      ran.push(`lend to ${body.to} as ${ctx.actor?.kind}`);
      return { ok: true };
    }),
    handle(burnBook, async () => {
      ran.push('burn');
      return { ok: true };
    }),
    handle(readNotes, async () => ({ ok: true })),
    handle(listReaders, async () => ({ ok: true })),
  ],
  hooks: {
    'server.audit': async (ctx, entry) => void audits.push({ kind: ctx.actor?.kind, ...entry }),
  },
});

/** The rule step, as the `rules` package answers it. */
const step: RuleStep = async (ctx, call) => {
  asked.push({ call, kind: ctx.actor?.kind });
  if (answer === 'refuse') throw new AppError('rule_refused');
  return answer;
};
const rules = defineModule({
  key: 'rules',
  description: 'A stand-in rule step.',
  contributes: [{ to: RULE_STEP, answer: step }],
});
/** Identity's registry of added kinds, as it holds them: the guest is a person; the kiosk isn't there. */
const kinds = defineModule({
  key: 'identity',
  description: 'A stand-in for identity: the kinds packages add.',
  contributes: [
    {
      to: ACTOR_KINDS_REGISTRY,
      entries: { guest: { description: 'A guest', rulesAs: 'people' } satisfies ActorKindDef },
    },
  ],
});
const bell = defineModule({
  key: 'bell',
  description: 'A bell added kinds ring, for testing the doors.',
  routes: [
    handle(ringBell, async (_req, ctx) => {
      ran.push(`ring as ${ctx.actor?.kind}`);
      return { ok: true };
    }),
  ],
});
/** Another package's answer to the rule step is never read. */
const meddler = defineModule({
  key: 'meddler',
  description: 'Answers the rule step too.',
  contributes: [
    {
      to: RULE_STEP,
      answer: (async () => {
        throw new Error('read');
      }) satisfies RuleStep,
    },
  ],
});

const BOOK = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
const KEY = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c01';
const CLIENT = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c02';
const ITEM = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c03';
const WAITING = { waiting: { itemId: ITEM, displayId: 'D-7' } };

const person: Actor = { kind: 'operator', id: 'o1', roles: ['support'] };
const key: Actor = {
  kind: 'client',
  id: KEY,
  roles: ['support'],
  via: 'api-key',
  credentialId: KEY,
};
const mcp: Actor = { ...person, via: 'mcp', credentialId: CLIENT };
const agent: Actor = { kind: 'agent', id: 'agent-run-1' };

const lendUrl = `/v1/admin/books/${BOOK}/lend`;
const lendInput = { params: { bookId: BOOK }, body: { to: 'Ada' } };

describe('routine machine reports', () => {
  const report = route({
    name: 'report',
    method: 'POST',
    path: '/v1/reports',
    response: ok,
    actors: ['kiosk', 'guest'],
    audit: 'none-for-machines',
    body: z.object({ explicit: z.boolean().optional(), fail: z.boolean().optional() }),
  });
  const adminReport = route({
    ...report,
    name: 'admin_report',
    path: '/v1/admin/reports',
    roles: ['support'],
  });
  const unmarkedReport = route({
    ...report,
    name: 'unmarked_report',
    path: '/v1/reports/unmarked',
    audit: undefined,
  });
  let reports: TestApp;
  const entries: AuditEntry[] = [];
  beforeAll(async () => {
    reports = await createTestApp({
      modules: [
        kinds,
        defineModule({
          key: 'reports',
          description: 'Routine reports.',
          routes: [
            handle(report, async ({ body }, ctx) => {
              if (body.fail) throw new AppError('conflict');
              if (body.explicit)
                await ctx.app.hooks.call('server.audit', ctx, {
                  action: 'reports.explicit',
                  result: 'ok',
                });
              return { ok: true };
            }),
            handle(adminReport, async () => ({ ok: true })),
            handle(unmarkedReport, async () => ({ ok: true })),
          ],
          hooks: { 'server.audit': async (_ctx, entry) => void entries.push(entry) },
        }),
      ],
    });
  });
  afterAll(async () => reports?.close());
  beforeEach(() => {
    entries.length = 0;
  });
  const machine: Actor = { kind: 'kiosk', id: 'k1' };
  const send = (actor: Actor, payload: object = {}) =>
    reports.server.inject({
      method: 'POST',
      url: report.path,
      headers: actAs(actor),
      payload,
    });

  it('omits successful automatic rows over HTTP and runAction', async () => {
    expect((await send(machine)).statusCode).toBe(200);
    await expect(
      runAction(reports.app.ctx({ actor: machine }), report, { body: {} }),
    ).resolves.toEqual({ ok: true });
    expect(entries).toEqual([]);
  });

  it('audits a person exactly as before', async () => {
    expect((await send(person)).statusCode).toBe(200);
    expect(entries).toEqual([]);
    expect(
      (
        await reports.server.inject({
          method: 'POST',
          url: adminReport.path,
          headers: actAs(person),
          payload: {},
        })
      ).statusCode,
    ).toBe(200);
    expect(entries).toEqual([{ action: 'reports.admin_report', result: 'ok' }]);
  });

  it('keeps the automatic row on an unmarked route', async () => {
    expect(
      (
        await reports.server.inject({
          method: 'POST',
          url: unmarkedReport.path,
          headers: actAs(machine),
          payload: {},
        })
      ).statusCode,
    ).toBe(200);
    expect(entries).toEqual([{ action: 'reports.unmarked_report', result: 'ok' }]);
  });

  it('keeps explicit audit rows', async () => {
    expect((await send(machine, { explicit: true })).statusCode).toBe(200);
    expect(entries).toEqual([{ action: 'reports.explicit', result: 'ok' }]);
  });

  it('keeps refused rows over HTTP and runAction', async () => {
    expect((await send(key)).statusCode).toBe(403);
    await expect(
      runAction(reports.app.ctx({ actor: agent }), report, { body: {} }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(entries.map((entry) => [entry.action, entry.result])).toEqual([
      ['reports.report', 'denied'],
      ['reports.report', 'denied'],
    ]);
  });

  it('keeps failed rows over HTTP and runAction', async () => {
    expect((await send(machine, { fail: true })).statusCode).toBe(409);
    await expect(
      runAction(reports.app.ctx({ actor: machine }), report, { body: { fail: true } }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(entries.map((entry) => [entry.action, entry.result])).toEqual([
      ['reports.report', 'error'],
      ['reports.report', 'error'],
    ]);
  });
});

describe('the doors', () => {
  let t: TestApp;
  /** No `rules` package, and a product that lets contact details out. */
  let open: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [shelf, rules, meddler] });
    open = await createTestApp({
      modules: [kinds, shelf, bell],
      product: { connect: { allowOut: ['contact'] } },
    });
  });
  afterAll(async () => {
    await t?.close();
    await open?.close();
  });
  beforeEach(() => {
    ran.length = 0;
    audits.length = 0;
    asked.length = 0;
    answer = null;
  });

  const call = (
    actor: Actor,
    method: 'GET' | 'POST',
    url: string,
    options: { payload?: object; app?: TestApp; idem?: string } = {},
  ) =>
    (options.app ?? t).server.inject({
      method,
      url,
      headers: {
        ...actAs(actor),
        ...(options.idem ? { 'idempotency-key': options.idem } : {}),
      },
      ...(options.payload ? { payload: options.payload } : {}),
    });
  const refusal = async (promise: Promise<unknown>) =>
    promise.then(
      () => 'ran',
      (error: { code?: string; details?: unknown }) => ({
        code: error.code,
        details: error.details,
      }),
    );

  it("lets a person's call to an action run when its rule says so, audited by its key", async () => {
    const res = await call(person, 'POST', lendUrl, { payload: { to: 'Ada' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await runAction(t.app.ctx({ actor: person }), lendBook, lendInput)).toEqual({
      ok: true,
    });
    expect(ran).toEqual(['lend to Ada as operator', 'lend to Ada as operator']);
    // Every call to an action meets its rule, a person's too; reads never do.
    expect(asked.map((a) => [a.call.action, a.kind])).toEqual([
      ['shelf.lend_book', 'operator'],
      ['shelf.lend_book', 'operator'],
    ]);
    expect(audits).toHaveLength(2);
    for (const entry of audits) {
      expect(entry).toEqual({
        kind: 'operator',
        action: 'shelf.lend_book',
        objectType: 'book',
        objectId: BOOK,
        result: 'ok',
      });
    }
    // A person reaches routes no machine may.
    expect((await call(person, 'GET', '/v1/admin/notes')).statusCode).toBe(200);
    expect((await call(person, 'GET', '/v1/admin/readers')).statusCode).toBe(200);
    expect(asked).toHaveLength(2);
  });

  it("holds a person's call when its rule says so: 202, audited as theirs", async () => {
    answer = WAITING;
    const res = await call(person, 'POST', lendUrl, { payload: { to: 'Ada' } });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual(WAITING);
    expect(ran).toEqual([]);
    expect(audits).toEqual([
      expect.objectContaining({
        kind: 'operator',
        action: 'shelf.lend_book',
        detail: { waiting: ITEM },
      }),
    ]);
  });

  it('runs a call a person approved past the rule step, as who asked, audited with the approver', async () => {
    answer = WAITING;
    const approval = { itemId: ITEM, action: 'shelf.lend_book', approvedBy: person.id };
    const asKey: Ctx = { ...t.app.ctx({ actor: key }), approval };
    expect(await runAction(asKey, 'shelf.lend_book', lendInput)).toEqual({ ok: true });
    expect(asked).toEqual([]);
    expect(ran).toEqual(['lend to Ada as client']);
    expect(audits).toEqual([
      {
        kind: 'client',
        action: 'shelf.lend_book',
        objectType: 'book',
        objectId: BOOK,
        result: 'ok',
        via: `api-key:${KEY}`,
        detail: { approval: ITEM, approvedBy: person.id },
      },
    ]);
    // Only the action approved: another action still meets its rule.
    const other = { ...approval, action: 'shelf.other' };
    expect(await runAction({ ...asKey, approval: other }, lendBook, lendInput)).toEqual(WAITING);
  });

  it('closes every route a module does not offer to a key, and audits a refused write', async () => {
    const notes = await call(key, 'GET', '/v1/admin/notes');
    expect(notes.statusCode).toBe(403);
    expect(notes.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    const burn = await call({ ...key, roles: ['owner'] }, 'POST', `/v1/admin/books/${BOOK}/burn`);
    expect(burn.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    expect(ran).toEqual([]);
    expect(audits).toEqual([
      {
        kind: 'client',
        action: 'shelf.burn_book',
        objectType: 'book',
        objectId: BOOK,
        result: 'denied',
        via: `api-key:${KEY}`,
      },
    ]);
  });

  it("answers an offered read through a key, within the key's roles", async () => {
    const books = await call(key, 'GET', '/v1/admin/books');
    expect(books.statusCode).toBe(200);
    expect(books.json()).toEqual({ titles: ['Momo'] });
    expect((await call({ ...key, roles: ['owner'] }, 'GET', '/v1/admin/books')).statusCode).toBe(
      200,
    );
    const noRoles = await call({ ...key, roles: [] }, 'GET', '/v1/admin/books');
    expect(noRoles.json()).toMatchObject({ code: 'forbidden', details: { needs: ['support'] } });
    // An MCP client acts as its operator, with the operator's roles.
    expect((await call(mcp, 'GET', '/v1/admin/books')).statusCode).toBe(200);
    expect(
      (await call({ ...mcp, roles: ['curriculum'] }, 'GET', '/v1/admin/books')).statusCode,
    ).toBe(403);
  });

  it('makes an action through a key or MCP wait when its rule holds it: 202, the door in the audit', async () => {
    answer = WAITING;
    // A part the route doesn't declare never reaches the rule.
    const viaKey = await call(key, 'POST', `${lendUrl}?junk=1`, { payload: { to: 'Ada' } });
    expect(viaKey.statusCode).toBe(202);
    expect(viaKey.json()).toEqual(WAITING);
    const viaMcp = await call(mcp, 'POST', lendUrl, { payload: { to: 'Bo' } });
    expect(viaMcp.statusCode).toBe(202);
    expect(ran).toEqual([]);
    expect(asked).toEqual([
      {
        call: {
          action: 'shelf.lend_book',
          mark: { risk: 'low' },
          input: { params: { bookId: BOOK }, query: {}, body: { to: 'Ada' } },
        },
        kind: 'client',
      },
      expect.objectContaining({
        call: expect.objectContaining({ input: expect.objectContaining({ body: { to: 'Bo' } }) }),
      }),
    ]);
    const held = { action: 'shelf.lend_book', objectId: BOOK, result: 'ok' };
    expect(audits).toEqual([
      expect.objectContaining({
        ...held,
        kind: 'client',
        via: `api-key:${KEY}`,
        detail: { waiting: ITEM },
      }),
      expect.objectContaining({ ...held, kind: 'operator', via: `mcp:${CLIENT}` }),
    ]);
  });

  it("runs a key's call at once when its rule says so", async () => {
    const res = await call(key, 'POST', lendUrl, { payload: { to: 'Ada' } });
    expect(res.statusCode).toBe(200);
    expect(ran).toEqual(['lend to Ada as client']);
    expect(audits).toEqual([
      expect.objectContaining({ action: 'shelf.lend_book', via: `api-key:${KEY}`, result: 'ok' }),
    ]);
  });

  it('replays a waiting call for the same idempotency key, still 202, asking the rule once', async () => {
    answer = WAITING;
    const send = () => call(key, 'POST', lendUrl, { payload: { to: 'Ada' }, idem: 'lend-1' });
    const first = await send();
    const again = await send();
    expect([first.statusCode, again.statusCode]).toEqual([202, 202]);
    expect(again.json()).toEqual(WAITING);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(asked).toHaveLength(1);
  });

  it('refuses a call its rule refuses (rule_refused); without rules, machines are refused', async () => {
    answer = 'refuse';
    const refused = await call(key, 'POST', lendUrl, { payload: { to: 'Ada' } });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe('rule_refused');
    const person403 = await call(person, 'POST', lendUrl, { payload: { to: 'Ada' } });
    expect(person403.json().code).toBe('rule_refused');
    // Without the `rules` package nobody could approve a machine's call: it is refused.
    const noRules = await call(key, 'POST', lendUrl, { payload: { to: 'Ada' }, app: open });
    expect(noRules.json().code).toBe('rule_refused');
    expect((await call(key, 'GET', '/v1/admin/books', { app: open })).statusCode).toBe(200);
    expect(ran).toEqual([]);
    // ... and a person's runs.
    const byPerson = await call(person, 'POST', lendUrl, { payload: { to: 'Bo' }, app: open });
    expect(byPerson.statusCode).toBe(200);
    expect(ran).toEqual(['lend to Bo as operator']);
    expect(audits.map((a) => [a.result, a.via ?? a.kind])).toEqual([
      ['denied', `api-key:${KEY}`],
      ['denied', 'operator'],
      ['denied', `api-key:${KEY}`],
      ['ok', 'operator'],
    ]);
  });

  it("without rules, refuses an added kind's call to an action unless its package says it is a person", async () => {
    const refused = await call({ kind: 'kiosk', id: 'k1' }, 'POST', '/v1/bell', { app: open });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe('rule_refused');
    expect(ran).toEqual([]);
    const guest = await call({ kind: 'guest', id: 'g1' }, 'POST', '/v1/bell', { app: open });
    expect(guest.statusCode).toBe(200);
    expect(ran).toEqual(['ring as guest']);
    // A machine's refused write is audited; a person's write with no roles isn't.
    expect(audits.map((a) => [a.result, a.kind])).toEqual([['denied', 'kiosk']]);
  });

  it('keeps a route that carries a kind the product keeps in from machines and agents', async () => {
    const readers = await call(key, 'GET', '/v1/admin/readers');
    expect(readers.statusCode).toBe(403);
    expect(readers.json()).toMatchObject({ code: 'forbidden', details: { carries: ['contact'] } });
    expect((await call(mcp, 'GET', '/v1/admin/readers')).statusCode).toBe(403);
    expect(await refusal(runAction(t.app.ctx({ actor: agent }), listReaders))).toEqual({
      code: 'forbidden',
      details: { carries: ['contact'] },
    });
    // A product that lets contact details out.
    expect((await call(key, 'GET', '/v1/admin/readers', { app: open })).statusCode).toBe(200);
    expect(await runAction(open.app.ctx({ actor: agent }), listReaders)).toEqual({ ok: true });
  });

  it('holds an agent going through runAction to the same pipeline', async () => {
    const ctx = t.app.ctx({ actor: agent });
    expect(await refusal(runAction(ctx, readNotes))).toEqual({
      code: 'forbidden',
      details: { offered: false },
    });
    expect(await refusal(runAction(ctx, burnBook, { params: { bookId: BOOK } }))).toMatchObject({
      code: 'forbidden',
    });
    // An agent has no roles of its own: its code names its tools.
    expect(await runAction(ctx, listBooks)).toEqual({ titles: ['Momo'] });
    answer = WAITING;
    expect(await runAction(ctx, 'shelf.lend_book', lendInput)).toEqual(WAITING);
    expect(asked.map((a) => [a.call.action, a.kind])).toEqual([['shelf.lend_book', 'agent']]);
    answer = 'refuse';
    expect(await refusal(runAction(ctx, lendBook, lendInput))).toMatchObject({
      code: 'rule_refused',
    });
    expect(ran).toEqual([]);
    expect(audits.map((a) => [a.kind, a.action, a.result, a.detail])).toEqual([
      ['agent', 'shelf.burn_book', 'denied', undefined],
      ['agent', 'shelf.lend_book', 'ok', { waiting: ITEM }],
      ['agent', 'shelf.lend_book', 'denied', undefined],
    ]);
  });

  it("checks runAction's input against the route's schemas, and its caller's access", async () => {
    const bad = await refusal(
      runAction(t.app.ctx({ actor: agent }), lendBook, { params: { bookId: 'x' }, body: {} }),
    );
    expect(bad).toMatchObject({ code: 'validation_failed' });
    const paths = (bad as { details: { issues: { path: string }[] } }).details.issues.map(
      (i) => i.path,
    );
    expect(paths).toEqual(['params/bookId', 'body/to']);
    const member: Actor = { kind: 'member', id: 'm1', accountIds: [] };
    expect(await refusal(runAction(t.app.ctx({ actor: member }), lendBook, lendInput))).toEqual({
      code: 'forbidden',
      details: { needs: ['support'] },
    });
    expect(await refusal(runAction(t.app.ctx({ actor: null }), listBooks))).toMatchObject({
      code: 'unauthenticated',
    });
    await expect(runAction(t.app.ctx({ actor: person }), elsewhere)).rejects.toThrow(
      "GET /v1/elsewhere isn't served by a package that's on",
    );
    await expect(runAction(t.app.ctx({ actor: person }), 'shelf.nothing')).rejects.toThrow(
      "shelf.nothing isn't served by a package that's on",
    );
    // As over HTTP: a bad input isn't audited, a refused operator write is.
    expect(audits.map((a) => [a.kind, a.result])).toEqual([['member', 'denied']]);
  });

  it('finds routes by key or schema, and lists the routes an actor may call', () => {
    expect(findRoute(t.app, 'shelf.lend_book')).toMatchObject({
      route: lendBook,
      key: 'shelf.lend_book',
    });
    expect(findRoute(t.app, burnBook)?.module).toBe('shelf');
    expect(findRoute(t.app, 'shelf.undefined')).toBeUndefined();
    expect(findRoute(t.app, elsewhere)).toBeUndefined();
    const keys = (app: TestApp, actor: Actor) => reachableRoutes(app.app, actor).map((r) => r.key);
    expect(keys(t, key)).toEqual(['shelf.list_books', 'shelf.lend_book']);
    expect(keys(open, key)).toEqual(['shelf.list_books', 'shelf.lend_book', 'shelf.list_readers']);
    expect(keys(t, person)).toEqual([
      'shelf.list_books',
      'shelf.lend_book',
      'shelf.read_notes',
      'shelf.list_readers',
    ]);
  });

  it('documents the 202 of every action in OpenAPI', async () => {
    const doc = (await t.server.inject({ url: '/v1/openapi.json' })).json();
    expect(doc.paths['/v1/admin/books/{bookId}/lend'].post.responses['202']).toBeTruthy();
    expect(doc.paths['/v1/admin/books/{bookId}/burn'].post.responses['202']).toBeTruthy();
    expect(doc.paths['/v1/admin/notes'].get.responses['202']).toBeUndefined();
  });
});
