import { migrateDown, migrateUp } from '@buffcore/db';
import {
  type App,
  defineModule,
  resolveComposition,
  type ServiceFields,
  type ServiceTestResult,
} from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { deviceOn, profileOn } from '../shared/test/kinds.ts';
import ops from './manifest.ts';
import { declaredServices, SERVICE_CACHE_MS, serviceConfig } from './services.ts';
import { noneOn } from './services-admin.ts';

const OWNER_ID = '01928c6e-0000-7000-8000-00000000000a';
/** Made-up credentials: nothing here is a real provider's. */
const SECRET = 'mk_made_up_0123456789abcdef';
const NEW_SECRET = 'mk_made_up_fedcba9876543210';

/** What the made-up email service's test answers next, and what it ran with. */
let answer: ServiceTestResult | Error = { ok: true };
let during: (() => Promise<unknown>) | undefined;
const tested: ServiceFields[] = [];
let made = 0;

/** The status the console shows, read from `on` and `lastTest` as Admin › Services does. */
const state = (r: { on: boolean; lastTest: { ok: boolean } | null }) =>
  !r.on ? 'off' : !r.lastTest ? 'untested' : r.lastTest.ok ? 'passed' : 'failed';

/**
 * A product module with made-up services. The email one is keyed `resend`, the one key Admin ›
 * Environment can name, but it calls nothing: its test answers whatever the test sets.
 */
const demo = defineModule({
  key: 'demo',
  description: 'A product module with made-up services.',
  services: {
    resend: {
      channel: 'email',
      label: 'demo.mail',
      fields: {
        apiKey: { label: 'demo.apiKey', secret: true },
        from: { label: 'demo.from' },
        replyTo: { label: 'demo.replyTo', optional: true },
      },
      test: async (_ctx, fields) => {
        tested.push(fields);
        await during?.();
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    beeper: {
      channel: 'push',
      label: 'demo.beeper',
      fields: {
        publicKey: { label: 'demo.publicKey', generated: true },
        privateKey: { label: 'demo.privateKey', secret: true, generated: true },
        contact: { label: 'demo.contact', optional: true },
      },
      test: async () => ({ ok: true }),
      generate: async () => {
        made += 1;
        return {
          publicKey: `made-up-public-${made}`,
          privateKey: `made-up-private-${made}`,
          contact: 'not-a-generated-field',
          x: 'y',
        };
      },
    },
    whistle: {
      channel: 'push',
      label: 'demo.whistle',
      fields: {},
      test: async () => ({ ok: true }),
    },
  },
});

const owner = actAs({ kind: 'operator', id: OWNER_ID, roles: ['owner'] });

describe('services', () => {
  let t: TestApp;
  /** Every log line the app writes, at trace, so nothing is filtered out. */
  const logged: string[] = [];

  const call = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    body?: object,
    headers: Record<string, string> = owner,
  ) =>
    t.server.inject({
      method,
      url: `/v1/admin/services${url}`,
      headers,
      ...(body ? { body } : {}),
    });
  const row = async (key: string) =>
    (await call('GET', '')).json().items.find((s: { key: string }) => s.key === key);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [audit, ops, demo],
      product: { buffcore: '0.5.0' },
    });
    // pino writes to its stream directly; catch every line here (and keep the output quiet). A test
    // app logs only what is fatal, so turn the level up.
    (t.app.log as unknown as { level: string }).level = 'trace';
    const stream = Object.getOwnPropertySymbols(t.app.log).find(
      (s) => s.description === 'pino.stream',
    );
    const target = (t.app.log as unknown as Record<symbol, { write(line: string): boolean }>)[
      stream as symbol
    ];
    vi.spyOn(target as { write(line: string): boolean }, 'write').mockImplementation((line) => {
      logged.push(line);
      return true;
    });
  });
  afterAll(async () => t?.close());

  it('lists the services of the modules that are on, off and unset, with their translation keys', async () => {
    const res = await call('GET', '');
    expect(res.statusCode).toBe(200);
    const { items, noneOn: none } = res.json();
    expect(none).toBe('kept');
    expect(items.map((s: { key: string }) => s.key)).toEqual(['resend', 'beeper', 'whistle']);
    expect(items[0]).toEqual({
      key: 'resend',
      channel: 'email',
      label: 'demo.mail',
      on: false,
      lastTest: null,
      fields: [
        {
          key: 'apiKey',
          label: 'demo.apiKey',
          secret: true,
          optional: false,
          generated: false,
          choices: null,
          value: null,
          set: false,
        },
        {
          key: 'from',
          label: 'demo.from',
          secret: false,
          optional: false,
          generated: false,
          choices: null,
          value: null,
          set: false,
        },
        {
          key: 'replyTo',
          label: 'demo.replyTo',
          secret: false,
          optional: true,
          generated: false,
          choices: null,
          value: null,
          set: false,
        },
      ],
      changedAt: null,
      needs: null,
      note: null,
      changedBy: null,
    });
    expect(items[1].fields.map((f: { generated: boolean }) => f.generated)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('says what a channel with no service on does in each environment', () => {
    const env = (APE_ENV: string) => ({ ...t.app.env, APE_ENV }) as App['env'];
    // Staging runs production's setup, so the Services screens give it production's wording.
    expect(
      ['test', 'development', 'staging', 'production'].map((name) => noneOn(env(name))),
    ).toEqual(['kept', 'files', 'failed', 'failed']);
  });

  it('turns on only with every field it needs, naming the fields and never a value', async () => {
    const res = await call('POST', '/resend/on');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'service_incomplete',
      message: 'Fill in every field this service needs first.',
      details: { missing: ['apiKey', 'from'] },
    });
    expect((await call('POST', '/resend/test')).statusCode).toBe(409);
    expect((await call('PATCH', '/resend', { fields: { apiKey: SECRET } })).statusCode).toBe(200);
    expect((await call('POST', '/resend/on')).json().details).toEqual({ missing: ['from'] });
  });

  it('stores secrets encrypted, shows them only as set, and a new value replaces the old', async () => {
    const res = await call('PATCH', '/resend', {
      fields: { from: 'Made-up <hello@example.test>', replyTo: ' ' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ on: false, changedBy: OWNER_ID });
    expect(res.json().fields).toEqual([
      expect.objectContaining({ key: 'apiKey', value: null, set: true }),
      expect.objectContaining({ key: 'from', value: 'Made-up <hello@example.test>', set: true }),
      expect.objectContaining({ key: 'replyTo', value: null, set: false }),
    ]);
    expect(res.body).not.toContain(SECRET);

    const [stored] = await t.app.orm.em
      .fork()
      .execute<{ fields: object; secrets: string }[]>(
        "select fields, secrets from ops_services where key = 'resend'",
      );
    expect(stored?.secrets).toMatch(/^v1\./);
    expect(stored?.secrets).not.toContain(SECRET);
    expect(stored?.fields).toEqual({ from: 'Made-up <hello@example.test>' });

    expect((await call('PATCH', '/resend', { fields: { apiKey: NEW_SECRET } })).body).not.toContain(
      NEW_SECRET,
    );
    expect(state((await call('POST', '/resend/on')).json())).toBe('untested');
    expect(await serviceConfig(t.app.ctx(), 'resend')).toEqual({
      apiKey: NEW_SECRET,
      from: 'Made-up <hello@example.test>',
    });
  });

  it('refuses a field the service does not have, and an unknown service', async () => {
    const res = await call('PATCH', '/resend', { fields: { nope: 'x' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'service_field_unknown',
      message: "This service doesn't have that field.",
      details: { field: 'nope' },
    });
    // Names an object already has are no field either (the parser refuses `__proto__` itself).
    for (const field of ['constructor', 'toString', '__proto__'])
      expect((await call('PATCH', '/resend', { fields: { [field]: 'x' } })).statusCode).toBe(400);
    expect((await call('PATCH', '/nope', { fields: {} })).statusCode).toBe(404);
    expect((await call('POST', '/nope/on')).statusCode).toBe(404);
  });

  it('keeps every needed field of a service that is on', async () => {
    const res = await call('PATCH', '/resend', { fields: { apiKey: '' } });
    expect(res.statusCode).toBe(409);
    expect(res.json().details).toEqual({ missing: ['apiKey'] });
    expect(await serviceConfig(t.app.ctx(), 'resend')).toMatchObject({ apiKey: NEW_SECRET });
  });

  it('stores a test result in the list, never shows untested as passing, and keeps secrets out of reasons', async () => {
    expect(state(await row('resend'))).toBe('untested');

    answer = { ok: true };
    const passed = (await call('POST', '/resend/test')).json();
    expect(passed).toMatchObject({ on: true, lastTest: { ok: true, reason: null } });
    expect(Date.parse(passed.lastTest.at)).toBeGreaterThan(Date.now() - 60_000);
    expect(tested.at(-1)).toMatchObject({ apiKey: NEW_SECRET }); // only the service's own code
    expect(state(await row('resend'))).toBe('passed');

    answer = { ok: false, reason: `The key ${NEW_SECRET} was refused` };
    const failed = await call('POST', '/resend/test');
    expect(failed.json()).toMatchObject({
      on: true,
      lastTest: { ok: false, reason: 'The key [secret] was refused' },
    });
    answer = new Error(`connect refused, sent ${NEW_SECRET}`);
    expect((await call('POST', '/resend/test')).json().lastTest.reason).toBe(
      'connect refused, sent [secret]',
    );

    // A change of fields makes it untested again.
    const changed = (
      await call('PATCH', '/resend', { fields: { replyTo: 'help@example.test' } })
    ).json();
    expect(changed).toMatchObject({ on: true, lastTest: null });
  });

  it('keeps a result only for the fields it tested', async () => {
    answer = { ok: true };
    during = () =>
      t.app.orm.em
        .fork()
        .execute(
          "update ops_services set changed_at = changed_at + interval '1 second' where key = 'resend'",
        );
    try {
      expect((await call('POST', '/resend/test')).json()).toMatchObject({
        on: true,
        lastTest: null,
      });
    } finally {
      during = undefined;
    }
  });

  it('turns off and back on keeping fields and the last test; a test while off shows too', async () => {
    await call('POST', '/resend/test');
    const off = (await call('POST', '/resend/off')).json();
    expect(off).toMatchObject({ on: false, lastTest: { ok: true } });
    expect(await serviceConfig(t.app.ctx(), 'resend')).toBeNull();
    answer = { ok: false, reason: 'Domain not verified' };
    expect((await call('POST', '/resend/test')).json()).toMatchObject({
      on: false,
      lastTest: { ok: false, reason: 'Domain not verified' },
    });
    expect((await call('POST', '/resend/on')).json()).toMatchObject({
      on: true,
      lastTest: { ok: false },
      fields: [{ set: true }, { set: true }, { value: 'help@example.test' }],
    });
  });

  it('makes a service’s own fields when first tested, never replaces them, and keeps the test', async () => {
    // Never set: its generated fields don't block a test, which makes them first.
    const first = (await call('POST', '/beeper/test')).json();
    expect(first).toMatchObject({ on: false, lastTest: { ok: true } });
    expect(first.fields).toEqual([
      expect.objectContaining({ key: 'publicKey', value: 'made-up-public-1', set: true }),
      expect.objectContaining({ key: 'privateKey', value: null, set: true }),
      expect.objectContaining({ key: 'contact', value: null, set: false }),
    ]);
    expect(state((await call('POST', '/beeper/on')).json())).toBe('passed');
    await call('POST', '/beeper/off');
    expect((await call('POST', '/beeper/on')).json()).toMatchObject({
      on: true,
      lastTest: { ok: true },
      fields: [{ value: 'made-up-public-1' }, { set: true }, { set: false }],
    });
    expect(await serviceConfig(t.app.ctx(), 'beeper')).toEqual({
      publicKey: 'made-up-public-1',
      privateKey: 'made-up-private-1',
    });
    expect(made).toBe(1);
  });

  it('makes them when first turned on, and again only after they are cleared', async () => {
    await call('POST', '/beeper/off');
    const cleared = await call('PATCH', '/beeper', { fields: { publicKey: '', privateKey: '' } });
    expect(cleared.json()).toMatchObject({
      lastTest: null,
      fields: [{ set: false }, { set: false }, {}],
    });
    expect((await call('POST', '/beeper/on')).json()).toMatchObject({
      on: true,
      lastTest: null,
      fields: [{ value: 'made-up-public-2' }, { set: true }, { set: false }],
    });
    expect(made).toBe(2);
  });

  it('tests a service with no fields before it was ever set', async () => {
    expect((await call('POST', '/whistle/test')).json()).toMatchObject({
      on: false,
      lastTest: { ok: true },
      changedBy: OWNER_ID,
    });
  });

  it('reads a service turned off as nothing within the cache, and refuses an undeclared key', async () => {
    const ctx = t.app.ctx();
    expect(await serviceConfig(ctx, 'resend')).not.toBeNull();
    // Another instance turns it off: this one sees it once its cache is older than the limit.
    await t.app.orm.em
      .fork()
      .execute("update ops_services set enabled = false where key = 'resend'");
    expect(await serviceConfig(ctx, 'resend')).not.toBeNull();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + SERVICE_CACHE_MS + 1);
    try {
      expect(await serviceConfig(ctx, 'resend')).toBeNull();
    } finally {
      clock.mockRestore();
    }
    await expect(serviceConfig(ctx, 'typo')).rejects.toThrow(/Undeclared service "typo"/);
    const partial = { modules: [demo], composition: resolveComposition({ modules: [demo] }) };
    expect(await serviceConfig({ app: partial as unknown as App }, 'resend')).toBeNull();
  });

  it('names the email service that is on in Admin › Environment', async () => {
    const email = async () =>
      (await t.server.inject({ url: '/v1/admin/environment', headers: owner })).json().email;
    expect(await email()).toBe('outbox');
    await call('POST', '/resend/on');
    expect(await email()).toBe('resend');
    await call('POST', '/resend/off');
    expect(await email()).toBe('outbox');
  });

  it('is for the Owner only: a member, another operator, a device and no one are refused', async () => {
    const refused = [
      actAs({
        kind: 'member',
        id: '01928c6e-0000-7000-8000-0000000000b1',
        accountIds: ['01928c6e-0000-7000-8000-0000000000c1'],
      }),
      actAs({ kind: 'operator', id: '01928c6e-0000-7000-8000-0000000000b2', roles: ['support'] }),
      actAs(deviceOn('device-1', 'account-1')),
      actAs(profileOn('device-1', 'account-1', 'profile-1')),
    ];
    for (const headers of [...refused, {}]) {
      const statuses = [
        (await call('GET', '', undefined, headers)).statusCode,
        (await call('PATCH', '/resend', { fields: { apiKey: 'mk_stolen_value_000' } }, headers))
          .statusCode,
        (await call('POST', '/resend/on', undefined, headers)).statusCode,
        (await call('POST', '/resend/off', undefined, headers)).statusCode,
        (await call('POST', '/resend/test', undefined, headers)).statusCode,
      ];
      expect(statuses).toEqual(
        Object.keys(headers).length ? [403, 403, 403, 403, 403] : [401, 401, 401, 401, 401],
      );
    }
    // Nothing they sent was kept.
    await call('POST', '/resend/on');
    expect(await serviceConfig(t.app.ctx(), 'resend')).toMatchObject({ apiKey: NEW_SECRET });
    await call('POST', '/resend/off');
  });

  it('audits every change, and every refused one, without values', async () => {
    const rows = await t.app.orm.em.fork().execute<
      {
        action: string;
        object_type: string;
        object_id: string;
        result: string;
        detail: unknown;
      }[]
    >(
      "select action, object_type, object_id, result, detail from audit_log where action like 'ops.%service%' order by at",
    );
    const actions = new Set(rows.map((r) => r.action));
    expect(actions).toEqual(
      new Set([
        'ops.set_service_fields',
        'ops.turn_service_on',
        'ops.turn_service_off',
        'ops.test_service',
      ]),
    );
    // Four writes each from the member, the operator, the device, the profile and no one.
    expect(rows.filter((r) => r.result === 'denied')).toHaveLength(20);
    expect(rows.every((r) => r.object_type === 'service' && r.detail === null)).toBe(true);
    const text = JSON.stringify(rows);
    for (const value of [
      SECRET,
      NEW_SECRET,
      'made-up-private',
      'mk_stolen_value_000',
      'hello@example.test',
    ])
      expect(text).not.toContain(value);
  });

  it('never writes a secret to the log', () => {
    const text = logged.join('');
    expect(text).toContain('/v1/admin/services/resend');
    for (const value of [SECRET, NEW_SECRET, 'made-up-private', 'mk_stolen_value_000'])
      expect(text).not.toContain(value);
  });

  it('refuses a service declared twice, at start', async () => {
    const twice = { modules: [demo, { ...demo, key: 'again' }] } as unknown as App;
    expect(() => declaredServices(twice)).toThrow(/Service "resend" is declared twice/);
    await expect(ops.plugin?.({} as never, twice)).rejects.toThrow(/declared twice/);
  });

  it('round-trips its migration', async () => {
    const em = t.app.orm.em.fork();
    // Maintenance's "back by" column and backups come after it, so all four go down and up.
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ops/0005-backup-restores');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ops/0004-backups');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ops/0003-maintenance');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('ops/0002-services');
    const backBy =
      "select 1 from information_schema.columns where table_name = 'ops_switches' and column_name = 'back_by'";
    expect(await em.execute(backBy)).toHaveLength(0);
    const [gone] = await em.execute("select to_regclass('ops_services') as name");
    expect(gone?.name).toBeNull();
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'ops/0002-services',
      'ops/0003-maintenance',
      'ops/0004-backups',
      'ops/0005-backup-restores',
    ]);
    expect(await em.execute(backBy)).toHaveLength(1);
    expect((await call('GET', '')).json().items[0]).toMatchObject({ on: false, lastTest: null });
  });
});
