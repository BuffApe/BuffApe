// BuffCore's offered routes through machine doors (CONNECT.md): an MCP client and an API key read
// what is offered and nothing else (not the failed jobs), and a call to switch work off or on
// waits for a person, who approves it in the console. Made-up IDs only.
import { uuidv7 } from '@buffcore/db';
import { type Actor, defineModule, enqueue } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiModule } from './ai/manifest.ts';
import audit from './audit/manifest.ts';
import { automationModule } from './automation/manifest.ts';
import { connectModule } from './connect/manifest.ts';
import content from './content/manifest.ts';
import errors from './errors/manifest.ts';
import { closeAuth } from './identity/auth.ts';
import { Operator } from './identity/entities.ts';
import { identityModule } from './identity/manifest.ts';
import { inboxModule } from './inbox/manifest.ts';
import ops from './ops/manifest.ts';
import rules from './rules/manifest.ts';

const OWNER = uuidv7();
type Headers = Record<string, string>;
const ownerActor: Actor = { kind: 'operator', id: OWNER, roles: ['owner'] };
const owner = actAs(ownerActor);
/** An MCP client acting for the Owner, and one of the Owner's API keys. */
const mcp = actAs({ ...ownerActor, via: 'mcp', credentialId: uuidv7() });
const apiKey = actAs({
  kind: 'client',
  id: uuidv7(),
  roles: ['owner'],
  via: 'api-key',
  credentialId: uuidv7(),
});

/** A module switch besides `apps`, and a job that fails its one try. */
const desk = defineModule({
  key: 'desk',
  description: 'A switch of its own.',
  switches: { 'desk.exports': { description: 'Exports' } },
  jobs: [
    {
      name: 'desk.export',
      tries: 1,
      run: async () => {
        throw new Error('the export failed');
      },
    },
  ],
});

describe('the offered core routes, through machine doors', () => {
  let t: TestApp;
  const call = (method: 'GET' | 'POST', url: string, headers: Headers, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const get = (url: string, headers = owner) => call('GET', url, headers);
  const switchOf = async (key: string) =>
    (await get('/v1/admin/ops/switches')).json().items.find((s: { key: string }) => s.key === key);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        errors,
        ops,
        inboxModule(),
        rules,
        content,
        aiModule({ classes: { internal: { providers: ['anthropic'] } }, profiles: {} }),
        automationModule({
          classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
        }),
        connectModule(),
        desk,
      ],
      product: { buffcore: '0.6.0', features: ['ai', 'automation', 'api-keys', 'mcp-server'] },
    });
    // The Owner is an active operator: an approved call runs as them only while they are (BC-D23).
    const em = t.app.orm.em.fork();
    em.create(Operator, { userId: OWNER, roles: ['owner'] });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('answer an MCP client and an API key, and keep everything else closed', async () => {
    const reads = [
      '/v1/admin/inbox?kind=flag',
      '/v1/admin/content/sets?state=in_review',
      '/v1/admin/ai/calls/totals',
      '/v1/admin/ai/usage',
      '/v1/admin/ops/switches',
      '/v1/admin/errors',
    ];
    for (const headers of [mcp, apiKey]) {
      for (const url of reads) expect((await get(url, headers)).statusCode, url).toBe(200);
    }
    const id = uuidv7();
    // Their neighbours aren't offered: an item in full, the AI log, an error's occurrences, a
    // set's versions, the audit log; approvals and the writes no one decided to offer.
    const closed = [
      ['GET', `/v1/admin/inbox/${id}`],
      ['GET', '/v1/admin/ai/calls'],
      ['GET', `/v1/admin/errors/${id}`],
      ['GET', `/v1/admin/content/sets/${id}`],
      ['GET', '/v1/admin/audit'],
      ['POST', `/v1/admin/errors/${id}/status`, { status: 'resolved' }],
      ['POST', `/v1/admin/automation/drafts/${id}/approve`, {}],
    ] as const;
    for (const [method, url, payload] of closed) {
      const refused = await call(method, url, apiKey, payload);
      expect(refused.json(), url).toMatchObject({ code: 'forbidden', details: { offered: false } });
    }
  });

  it('switch work off or on only after a person approves, as the dial asks first', async () => {
    const backBy = new Date(Date.now() + 3_600_000).toISOString();
    const off = await call('POST', `/v1/admin/ops/switches/apps/off?backBy=${backBy}`, mcp);
    expect(off.statusCode).toBe(202);
    const { itemId } = off.json().waiting;
    expect(await switchOf('apps')).toMatchObject({ off: false });

    const draft = (headers = owner) => get(`/v1/admin/automation/drafts/${itemId}`, headers);
    expect((await draft()).json()).toMatchObject({
      action: 'ops.switch_off',
      title: 'Switch off a kill switch',
      status: 'open',
      input: { params: { switch: 'apps' }, query: { backBy } },
      effects: [
        'The apps go into maintenance mode within seconds: they show the maintenance notice, and the admin console keeps working.',
      ],
      undo: 'Switch apps back on.',
    });
    expect((await draft({ ...owner, 'accept-language': 'es' })).json()).toMatchObject({
      title: 'Apagar un interruptor de emergencia',
      undo: 'Vuelve a encender apps.',
    });
    // Always human: its dial never goes past Ask first, so a person approves every call.
    const dials = (await get('/v1/admin/automation/dials')).json().items;
    for (const action of ['ops.switch_off', 'ops.switch_on']) {
      expect(dials.find((d: { action: string }) => d.action === action)).toMatchObject({
        alwaysHuman: true,
        dials: ['off', 'draft', 'ask_first'],
      });
    }

    const approve = (id: string) =>
      call('POST', `/v1/admin/automation/drafts/${id}/approve`, owner, {});
    expect((await approve(itemId)).json()).toEqual({ resolution: 'approved' });
    expect(await switchOf('apps')).toMatchObject({ off: true, backBy, changedBy: OWNER });

    const on = await call('POST', '/v1/admin/ops/switches/apps/on', mcp);
    expect(on.statusCode).toBe(202);
    expect(await switchOf('apps')).toMatchObject({ off: true });
    await approve(on.json().waiting.itemId);
    expect(await switchOf('apps')).toMatchObject({ off: false });
  });

  it('run a failed job again or drop it in the console; machine doors are refused', async () => {
    const fail = async (key: string) => {
      await enqueue(t.app.ctx(), 'desk.export', {}, { key });
      await drainJobs(t.app).catch(() => undefined);
    };
    await fail('a');
    await fail('b');
    const jobs = async () => (await get('/v1/admin/ops/jobs')).json().items;
    const [b, a] = await jobs();
    expect(a).toMatchObject({ name: 'desk.export', attempts: 1, lastError: 'the export failed' });
    expect(b?.name).toBe('desk.export');

    // Not offered: an MCP client and an API key can neither read nor decide them.
    for (const headers of [mcp, apiKey]) {
      expect((await get('/v1/admin/ops/jobs', headers)).json()).toMatchObject({
        code: 'forbidden',
        details: { offered: false },
      });
      const drop = await call('POST', `/v1/admin/ops/jobs/${b.id}/drop`, headers);
      expect(drop.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    }

    // The console runs one again at once: it fails again and comes back. Dropping one ends it.
    const retried = await call('POST', `/v1/admin/ops/jobs/${a.id}/retry`, owner);
    expect(retried.json()).toMatchObject({ id: a.id, name: 'desk.export' });
    await drainJobs(t.app).catch(() => undefined);
    expect((await call('POST', `/v1/admin/ops/jobs/${b.id}/drop`, owner)).statusCode).toBe(200);
    expect((await jobs()).map((j: { id: string }) => j.id)).toEqual([a.id]);
    const missing = await call('POST', `/v1/admin/ops/jobs/${b.id}/drop`, owner);
    expect(missing.json().code).toBe('not_found');
    await call('POST', `/v1/admin/ops/jobs/${a.id}/drop`, owner);
  });

  it('say what switching changes for any switch', async () => {
    const off = await call('POST', '/v1/admin/ops/switches/desk.exports/off', apiKey);
    const draft = await get(`/v1/admin/automation/drafts/${off.json().waiting.itemId}`);
    expect(draft.json()).toMatchObject({
      effects: [
        'desk.exports stops within seconds, and its fallback answers until it is switched back on.',
      ],
      undo: 'Switch desk.exports back on.',
    });
    const on = await call('POST', '/v1/admin/ops/switches/desk.exports/on', apiKey);
    const opened = await get(`/v1/admin/automation/drafts/${on.json().waiting.itemId}`, {
      ...owner,
      'accept-language': 'es',
    });
    expect(opened.json()).toMatchObject({
      title: 'Volver a encender un interruptor de emergencia',
      effects: ['desk.exports vuelve a funcionar en unos segundos.'],
      undo: 'Vuelve a apagar desk.exports.',
    });
    expect(await switchOf('desk.exports')).toMatchObject({ off: false });
  });
});
