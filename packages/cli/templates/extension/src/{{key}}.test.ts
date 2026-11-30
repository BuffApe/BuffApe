// @vitest-environment node
import { defineProduct } from '@buffcore/config';
import { migrateUp, revertModule } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteItems, exportItems } from './privacy.ts';
import extension from './server.ts';

// This package tests its own small product, independent of the sample product's settings.
const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['api-keys'],
  extensions: { {{key}}: { package: '{{key}}-extension', reads: ['content'], hosts: [] } },
});
const machine = {
  kind: 'client',
  id: 'k1',
  roles: ['owner'],
  via: 'api-key',
  credentialId: 'k1',
} as const;

describe('{{key}}', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp({ product, modules: [...buffcoreModules(product), extension] });
  });
  afterAll(() => t?.close());

  const create = (title: string, as: object = owner, accountId = MINIMAL.account.id) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/admin/ext/{{key}}/items',
      payload: { title, accountId },
      headers: actAs(as as never),
    });
  const list = (as = owner) =>
    t.server.inject({ url: '/v1/admin/ext/{{key}}/items', headers: actAs(as) });

  it('round-trips its first migration: up, down, up', async () => {
    const set = t.app.migrationSets().find(({ module }) => module === '{{key}}');
    expect(set).toBeDefined();
    if (!set) throw new Error('Missing extension migration');
    const em = t.app.orm.em.fork();
    expect(await revertModule(em, set)).toEqual(['{{key}}/0001-init']);
    expect(await em.execute('select to_regclass(?) as name', ['{{key}}_items'])).toEqual([
      { name: null },
    ]);
    expect(await migrateUp(em, [set])).toEqual(['{{key}}/0001-init']);
    expect((await list()).json()).toEqual({ items: [] });
  });

  it('refuses a member and invalid input; an Owner creates an item and its event', async () => {
    expect((await create('Member item', member)).statusCode).toBe(403);
    expect((await create('   ')).statusCode).toBe(400);
    const made = await create('  First item  ');
    expect(made.statusCode, made.body).toBe(200);
    const events = await t.app.orm.em
      .fork()
      .execute("select subject_id from events where name = '{{key}}.created'");
    expect(events).toEqual([{ subject_id: made.json().id }]);
    expect((await list()).json().items).toEqual([{ id: made.json().id, title: 'First item' }]);
  });

  it('runs the same action for a machine under its default rule; reads stay audited', async () => {
    const made = await create('Machine item', machine);
    expect(made.statusCode, made.body).toBe(200);
    expect((await list()).json().items).toHaveLength(2);
    expect((await list(member)).statusCode).toBe(403);
    const audits = await t.app.orm.em
      .fork()
      .execute("select action from audit_log where action = '{{key}}.list_items'");
    expect(audits.length).toBeGreaterThan(0);
  });

  it('describes the effect before someone approves a call', async () => {
    const describe = extension.routes?.find(({ route }) => route.name === 'create_item')?.describe;
    expect(describe).toBeDefined();
    if (!describe) throw new Error('Missing action description');
    const input = {
      params: {},
      query: {},
      body: { accountId: MINIMAL.account.id, title: 'Draft' },
    };
    expect(await describe(input, t.app.ctx())).toEqual({
      effects: ['Create an item in this account.'],
      undo: null,
    });
  });

  it('exports and deletes only the requested account through its privacy handlers', async () => {
    const otherAccount = '01928c6e-0000-7000-8000-00000000ffff';
    expect((await create('Other account', owner, otherAccount)).statusCode).toBe(200);
    const people = { accountId: MINIMAL.account.id, userIds: [MINIMAL.member.id], subjects: {} };
    const exported = await exportItems(t.app.ctx(), people);
    expect(exported.json['{{key}}/items.json'].map(({ title }) => title)).toEqual([
      'First item',
      'Machine item',
    ]);
    await deleteItems(t.app.ctx(), { ...people, anonymousId: 'anon' });
    expect((await exportItems(t.app.ctx(), people)).json['{{key}}/items.json']).toEqual([]);
    expect((await list()).json().items.map((item: { title: string }) => item.title)).toEqual([
      'Other account',
    ]);
  });
});
